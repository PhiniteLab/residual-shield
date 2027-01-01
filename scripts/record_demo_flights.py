"""Record the flights that the browser demo replays.

Every flight starts at rest on the runway, takes off, climbs, and then flies its route once around: the classic
200 m circle mission or one of the routes that are fixed on the ground (see :mod:`uavsim.routes`). The three
controllers fly each route in calm air and in a crosswind of 4 m/s toward the east; the classic mission is also
flown without the crab-angle correction of the heading. One file holds the three flights of one route in one wind,
sampled at 5 Hz.

Every sample goes through ``build_simulation_frame``, the contract of the live server, and is then
cut down to the fields that the front end reads.

Usage::

    python scripts/record_demo_flights.py --out <web root>/public/demo
"""

from __future__ import annotations

import argparse
import json
from math import dist, hypot
from pathlib import Path
from typing import Any, Literal

from uavsim.disturbance import apply_effects
from uavsim.frames import build_simulation_frame
from uavsim.missions import RouteMission
from uavsim.modes import (
    FIXED_CONTROLLER_MODE,
    Q_LEARNING_CONTROLLER_MODE,
    SHARQ_HJB_CONTROLLER_MODE,
    ControllerMode,
)
from uavsim.runtime import Runtime, RuntimeOptions

SAMPLE_STEPS = 20
SAMPLES_PER_SECOND = 100 // SAMPLE_STEPS
AIRBORNE_ALTITUDE_M = 1.5
LONGEST_FLIGHT_S = 400.0
CLASSIC_PROFILE = "runway_takeoff_accel_200"
CLASSIC_DURATION_S = 80.0
PROFILES = (CLASSIC_PROFILE, "route_figure_eight", "route_racetrack", "route_survey", "route_spiral")

CONTROLLERS: tuple[ControllerMode, ...] = (
    FIXED_CONTROLLER_MODE,
    Q_LEARNING_CONTROLLER_MODE,
    SHARQ_HJB_CONTROLLER_MODE,
)
# Name: wind toward the east in m/s, and what the autopilot steers with.
AIR: dict[str, tuple[float, Literal["heading", "course"]]] = {
    "calm": (0.0, "course"),
    "crosswind": (4.0, "course"),
    "crosswind-uncorrected": (4.0, "heading"),
}

# Frame paths read by the front end, with the decimals that are kept (None: text).
# A path that is left out reads as 0 there; the model has no flaps, spoilers or flexible wing.
FIELDS: dict[str, int | None] = {
    "profile": None,
    "uav_state.position.0": 2,
    "uav_state.position.1": 2,
    "uav_state.position.2": 2,
    "uav_state.attitude.0": 2,
    "uav_state.attitude.1": 2,
    "uav_state.attitude.2": 2,
    "uav_state.pitch_rate_deg_s": 2,
    "uav_state.airspeed": 2,
    "uav_state.mach": 4,
    "uav_state.flight_mode": None,
    "reference_state.autopilot": None,
    "reference_state.target_altitude": 2,
    "reference_state.altitude_error": 2,
    "reference_state.target_airspeed": 2,
    "reference_state.airspeed_error": 2,
    "reference_state.target_pitch_deg": 2,
    "reference_state.target_roll_deg": 2,
    "reference_state.target_heading_deg": 2,
    "reference_state.reference_position_n": 1,
    "reference_state.reference_position_e": 1,
    "reference_state.reference_altitude": 2,
    "reference_state.horizontal_reference_error": 2,
    "reference_state.distance_error": 2,
    "reference_state.circle_diameter_m": 1,
    "reference_state.circle_radius_m": 1,
    "reference_state.circle_direction": 0,
    "reference_state.circle_start_time_s": 2,
    "aero_state.wind_speed": 2,
    "aero_state.angle_of_attack_deg": 2,
    "aero_state.sideslip_deg": 2,
    "aero_state.flight_path_angle_deg": 2,
    "aero_state.load_factor_nz": 3,
    "control_state.aileron_deflection.left": 2,
    "control_state.aileron_deflection.right": 2,
    "control_state.elevator_deflection": 2,
    "control_state.rudder_deflection": 2,
    "control_state.throttle": 3,
}


def read_path(frame: dict[str, Any], path: str) -> Any:
    """Follow a dotted path; a number is an index into a list."""
    value: Any = frame
    for key in path.split("."):
        value = value[int(key)] if isinstance(value, list) else value[key]
    return value


def path_error_m(rt: Runtime) -> float:
    """Distance to the runway line until the climb ends, then to the path that the guidance follows."""
    mission = rt.mission
    n, e = float(rt.x[0]), float(rt.x[1])
    if isinstance(mission, RouteMission):
        return abs(mission.guidance.cross_track_error_m) if mission.progress_m > 0.0 else abs(e)
    if mission.circle_center_n is not None and mission.circle_center_e is not None:
        radius_m = mission.active_config().circle_diameter_m / 2.0
        return abs(hypot(n - mission.circle_center_n, e - mission.circle_center_e) - radius_m)
    if mission.straight_start_n is not None and mission.straight_start_e is not None:
        dn, de = n - mission.straight_start_n, e - mission.straight_start_e
        return abs(de * mission.straight_unit_n - dn * mission.straight_unit_e)
    return abs(e)


def note_phases(rt: Runtime, phases: dict[str, float]) -> None:
    """Write down the time at which a new phase of the flight begins."""
    mission = rt.mission
    if isinstance(mission, RouteMission):
        begun = {"approach": mission.progress_m > 0.0, "route": mission.joined}
    else:
        begun = {"straight": mission.straight_start_time_s is not None, "circle": mission.circle_started}
    for name, has_begun in {"climb": -float(rt.x[2]) > AIRBORNE_ALTITUDE_M, **begun}.items():
        if has_begun and name not in phases:
            phases[name] = round(rt.t, 2)


def finished(rt: Runtime) -> bool:
    """Tell whether the aircraft has flown its route once around."""
    if isinstance(rt.mission, RouteMission):
        return rt.mission.route_progress_m >= rt.mission.route.curve.length_m
    return rt.t >= CLASSIC_DURATION_S - 1e-6


def reference_line(rt: Runtime, circle_start: tuple[float, float]) -> dict[str, Any]:
    """Return the route as the page draws it."""
    mission = rt.mission
    if isinstance(mission, RouteMission):
        return {"points": [[round(value, 1) for value in point] for point in mission.route.message()["points"]]}
    leg_n, leg_e = mission.straight_start_n, mission.straight_start_e
    center_n, center_e = mission.circle_center_n, mission.circle_center_e
    if leg_n is None or leg_e is None or center_n is None or center_e is None:
        raise RuntimeError("the flight did not reach its circle")
    config = mission.active_config()
    unit_n, unit_e = mission.straight_unit_n, mission.straight_unit_e
    length_m = (circle_start[0] - leg_n) * unit_n + (circle_start[1] - leg_e) * unit_e
    return {
        "altitude_m": config.target_altitude_m,
        # The circle is laid where the straight leg of this flight ends.
        "leg": [
            [round(leg_n, 2), round(leg_e, 2)],
            [round(leg_n + length_m * unit_n, 2), round(leg_e + length_m * unit_e, 2)],
        ],
        "circle_center": [round(center_n, 2), round(center_e, 2)],
        "circle_radius_m": config.circle_diameter_m / 2.0,
    }


def record(profile: str, air: str, controller: ControllerMode) -> dict[str, Any]:
    """Fly one demo flight and return its recording."""
    wind_e_mps, heading_reference = AIR[air]
    rt = Runtime.create(profile, RuntimeOptions(heading_reference=heading_reference))
    if rt.profile != profile:
        raise ValueError(f"the simulator does not know {profile}")
    rt.controller_mode = controller
    apply_effects(rt.wind, {"steady_wind_e": wind_e_mps})
    columns: dict[str, list[Any]] = {name: [] for name in FIELDS}
    path_errors: list[float] = []
    phases = {"takeoff": 0.0}
    circle_start = (0.0, 0.0)
    step = 0
    while not (finished(rt) and step % SAMPLE_STEPS == 0):
        if rt.t > LONGEST_FLIGHT_S:
            raise RuntimeError(f"{profile}, {air}, {controller}: the lap did not end")
        info = rt.step()
        step += 1
        known = len(phases)
        note_phases(rt, phases)
        if len(phases) > known and "circle" in phases:
            circle_start = float(rt.x[0]), float(rt.x[1])
        if step % SAMPLE_STEPS:
            continue
        frame = build_simulation_frame(rt=rt, info=info, episode=1, scenario=rt.profile, controller=controller)
        for name, decimals in FIELDS.items():
            value = read_path(frame, name)
            columns[name].append(value if decimals is None else round(value, decimals) + 0.0)
        path_errors.append(round(path_error_m(rt), 2))
    constants = {name: values[0] for name, values in columns.items() if len(set(values)) == 1}
    return {
        "samples": len(path_errors),
        "phases_s": phases,
        "route": reference_line(rt, circle_start),
        "path_error_m": path_errors,
        "constants": constants,
        "columns": {name: values for name, values in columns.items() if name not in constants},
    }


def path_gap_m(flights: list[dict[str, Any]]) -> float:
    """Largest distance from the path of the first flight to a point of another one, from the start of the lap on."""

    def points(flight: dict[str, Any]) -> list[list[float]]:
        axes = [flight["columns"].get(f"uav_state.position.{axis}", [0.0] * flight["samples"]) for axis in range(3)]
        return [list(point) for point in zip(*axes, strict=True)]

    path, *others = [points(flight) for flight in flights]
    # The lap is the last phase.
    start = round(max(flights[0]["phases_s"].values()) * SAMPLES_PER_SECOND)
    # Two flights pass the same place less than a few seconds apart; the last second of a flight may lie beyond the other.
    near = 5 * SAMPLES_PER_SECOND
    return max(
        min(
            distance_to_segment(other[i], path[j], path[j + 1])
            for j in range(max(0, i - near), min(len(path) - 1, i + near))
        )
        for other in others
        for i in range(start, len(other) - SAMPLES_PER_SECOND)
    )


def distance_to_segment(point: list[float], start: list[float], end: list[float]) -> float:
    """Distance from a point to the straight line between two others."""
    along = [b - a for a, b in zip(start, end, strict=True)]
    length2 = sum(d * d for d in along)
    share = (
        0.0
        if length2 == 0.0
        else min(max(sum((p - a) * d for p, a, d in zip(point, start, along, strict=True)) / length2, 0.0), 1.0)
    )
    return dist(point, [a + share * d for a, d in zip(start, along, strict=True)])


def write_json(path: Path, content: Any) -> None:
    """Write compact JSON."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(content, separators=(",", ":")) + "\n", encoding="utf-8")


def main() -> None:
    """Record all flights."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, required=True, help="directory for the recordings")
    args = parser.parse_args()
    for profile in PROFILES:
        for air in AIR:
            if air == "crosswind-uncorrected" and profile != CLASSIC_PROFILE:
                continue
            flights = {controller: record(profile, air, controller) for controller in CONTROLLERS}
            gap_m = path_gap_m(list(flights.values()))
            write_json(
                args.out / f"{profile}.{air}.json",
                {
                    "interval_s": SAMPLE_STEPS / 100.0,
                    "path_gap_m": round(gap_m, 2),
                    "flights": flights,
                },
            )
            fixed = flights[FIXED_CONTROLLER_MODE]
            print(
                f"{profile} {air}: {fixed['samples'] / 5:.0f} s, phases {fixed['phases_s']}, paths on the lap at most {gap_m:.2f} m apart",
                flush=True,
            )


if __name__ == "__main__":
    main()
