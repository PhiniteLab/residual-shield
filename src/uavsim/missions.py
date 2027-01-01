"""Mission profiles and the outer guidance loop that turns them into commands.

The low-level autopilot tracks ``[airspeed, altitude, heading]``. This module
owns everything that decides that nominal command: the named profiles, their
envelopes, and :class:`MissionGuidance`, which keeps the mission state.
"""
from __future__ import annotations

from dataclasses import dataclass
from math import atan2, cos, degrees, hypot, radians, sin, sqrt, tanh
from typing import Literal, NamedTuple, get_args

import numpy as np

from .guidance import GuidanceCommand, orbit_guidance, straight_path_guidance, wrap_deg
from .rotations import R_b_to_v
from .routes import ROUTE_AIRSPEED_MPS, ROUTES, TURN_RADIUS_M, Curve, Route, join, shortest_turns, trace

CRUISE_ALTITUDE_M = 100.0
CRUISE_AIRSPEED_MPS = 200.0
TAKEOFF_ACCEL_TIME_S = 40.0
TAKEOFF_CLIMB_RATE_MPS = 4.0
MISSION_AREA_SIZE_M = 10_000.0
COMPACT_TARGET_ALTITUDE_M = 200.0
COMPACT_STRAIGHT_M = 200.0
COMPACT_TAKEOFF_AIRSPEED_MPS = 90.0
COMPACT_STRAIGHT_AIRSPEED_MPS = 70.0
COMPACT_CIRCLE_DIAMETER_M = 200.0
COMPACT_CIRCLE_AIRSPEED_MPS = 25.0
FIGHT_MODE_PROFILE = "fight_mode"
FIGHT_MODE_TARGET_ALTITUDE_M = 240.0
FIGHT_MODE_BASE_AIRSPEED_MPS = 112.0
FIGHT_MODE_REFERENCE_LEAD_M = 120.0
FIGHT_MODE_LOOKAHEAD_LEAD_M = 260.0
FIGHT_MODE_ALTITUDE_RATE_LIMIT_MPS = 9.0
FIGHT_MODE_THROTTLE_FLOOR = 0.34
WAYPOINT_LOOKAHEAD_M = 80.0
GUIDANCE_SPEED_RATE_LIMIT_MPS2 = 12.0
GRAVITY_MPS2 = 9.80665
# Routes: how far ahead the aircraft looks, and how an offset from the path turns it back.
ROUTE_LOOKAHEAD_S = 0.3
ROUTE_OFFSET_PREVIEW_S = 1.0
ROUTE_OFFSET_GAIN = 0.05
ROUTE_MAX_INTERCEPT_RAD = 0.8
ROUTE_SLOWDOWN_M = 300.0

TRAJECTORY_PROFILES = {
    "runway_takeoff_accel_200",
    "takeoff_climbout_200",
    "high_speed_climb_s_turn_200",
    "straight_climb_altitude_hold",
    "figure_eight",
    "racetrack",
    "loiter_orbit",
    FIGHT_MODE_PROFILE,
}
# Every selectable live route is now a short visible mission profile: runway
# start, climb to 200 m, 200 m straight segment, then a 200 m diameter circle.
TAKEOFF_PROFILES = set(TRAJECTORY_PROFILES)
# The routes fixed on the ground start on the runway too.
RUNWAY_START_PROFILES = frozenset(TAKEOFF_PROFILES | ROUTES.keys())


class MissionConfig(NamedTuple):
    """Reference envelope of one mission; interchangeable with the plain 4-tuple."""

    target_altitude_m: float
    circle_diameter_m: float
    circle_airspeed_mps: float
    circle_direction: int


COMPACT_MISSION_CONFIG = MissionConfig(
    target_altitude_m=COMPACT_TARGET_ALTITUDE_M,
    circle_diameter_m=COMPACT_CIRCLE_DIAMETER_M,
    circle_airspeed_mps=COMPACT_CIRCLE_AIRSPEED_MPS,
    circle_direction=1,
)
CIRCLE_PROFILE_CONFIG: dict[str, MissionConfig] = {
    "runway_takeoff_accel_200": COMPACT_MISSION_CONFIG,
    "takeoff_climbout_200": COMPACT_MISSION_CONFIG,
    "high_speed_climb_s_turn_200": COMPACT_MISSION_CONFIG,
    "straight_climb_altitude_hold": COMPACT_MISSION_CONFIG,
    "figure_eight": COMPACT_MISSION_CONFIG,
    "racetrack": COMPACT_MISSION_CONFIG,
    "loiter_orbit": COMPACT_MISSION_CONFIG,
    # Cinematic dogfight/aerobatic reference. The backend still uses the
    # fixed-gain autopilot; the frontend adds a visual-only roll augmentation
    # so recordings can show inverted/barrel-roll moments without claiming
    # certified aerobatic control authority.
    FIGHT_MODE_PROFILE: MissionConfig(FIGHT_MODE_TARGET_ALTITUDE_M, 480.0, FIGHT_MODE_BASE_AIRSPEED_MPS, 1),
}


def takeoff_speed_command(t: float) -> float:
    """Smooth low-speed takeoff command used after a 0 m/s runway start."""
    tau = float(np.clip(t / TAKEOFF_ACCEL_TIME_S, 0.0, 1.0))
    smooth = tau * tau * (3.0 - 2.0 * tau)
    return 25.0 + (COMPACT_TAKEOFF_AIRSPEED_MPS - 25.0) * smooth


def takeoff_altitude_command(t: float, target_altitude_m: float = 300.0) -> float:
    """Altitude ramp that starts 4 s after brake release and stops at the target."""
    if t < 4.0:
        return 0.0
    return min(target_altitude_m, TAKEOFF_CLIMB_RATE_MPS * (t - 4.0))


def circle_heading_command(elapsed_s: float, diameter_m: float, airspeed_mps: float, direction: int = 1) -> float:
    """Heading sweep whose kinematic radius corresponds to the requested circle.

    A 200 m circle is intentionally a visual/autopilot stress test.  The speed
    is held near 25 m/s so the coordinated-turn bank demand stays inside the
    controller's 45° roll-command envelope.
    """
    radius_m = max(diameter_m / 2.0, 1.0)
    heading_rad = float(direction) * (airspeed_mps / radius_m) * max(elapsed_s, 0.0)
    return degrees(heading_rad)


def mission_circle_commands(profile: str, t: float) -> tuple[float, float, float]:
    """Time-only takeoff command of a circle profile, heading held at zero."""
    target_altitude_m = CIRCLE_PROFILE_CONFIG[profile].target_altitude_m
    Va_c = takeoff_speed_command(t)
    h_c = takeoff_altitude_command(t, target_altitude_m)
    chi_c = 0.0
    return Va_c, h_c, chi_c


def reference_commands(profile: str, t: float) -> np.ndarray:
    """Return ``[Va_c, h_c, heading_c_deg]`` for the named reference profile.

    The third slot keeps the historical ``chi_c``/course variable name used by
    the source Simulink model, but the active autopilot closes the loop on yaw
    heading ``psi``. WebSocket frames therefore expose it as
    ``target_heading_deg`` rather than a ground-track/course target.
    """
    if profile in CIRCLE_PROFILE_CONFIG:
        Va_c, h_c, chi_c = mission_circle_commands(profile, t)
    else:
        Va_c = takeoff_speed_command(t)
        h_c = takeoff_altitude_command(t, COMPACT_TARGET_ALTITUDE_M)
        chi_c = 0.0
    return np.array([Va_c, h_c, chi_c], dtype=float)


class MissionGuidance:
    """Outer guidance loop of one flight and the state it carries.

    The state moves only through :meth:`nominal_command`, :meth:`advance` and
    :meth:`reset`. The aircraft state ``x`` (12 states, NED position first),
    the time ``t`` and the sample time ``Ts`` are passed in, never stored.

    Parameters
    ----------
    profile
        Name of the active trajectory profile.

    Attributes
    ----------
    config_override
        Envelope used instead of the profile's own one. Offline benchmarks set
        it to run richer reference families without changing the live profiles.
    straight_length_m, waypoint_lookahead_m
        Geometry of the straight leg. Both survive :meth:`reset`.
    guidance
        Last path-guidance result; all zero until the straight leg starts.
    """

    def __init__(self, profile: str) -> None:
        self.profile = profile
        self.config_override: tuple[float, float, float, int] | None = None
        self.straight_length_m = COMPACT_STRAIGHT_M
        self.waypoint_lookahead_m = WAYPOINT_LOOKAHEAD_M
        self.reset()

    def reset(self) -> None:
        """Return to the start of the mission; profile, override and geometry stay."""
        self.straight_length_m = max(float(self.straight_length_m), 1.0)
        self.waypoint_lookahead_m = max(float(self.waypoint_lookahead_m), 1.0)
        self.reference_n = 0.0
        self.reference_e = 0.0
        self.reference_h: float | None = None  # None: the height command is the reference
        self.guidance = GuidanceCommand(heading_deg=0.0, reference_n=0.0, reference_e=0.0)
        # Rate-limited commands.
        self.speed_command_mps = 25.0
        self.heading_command_deg: float | None = None
        self.altitude_command_m: float | None = None
        # Straight leg.
        self.straight_start_n: float | None = None
        self.straight_start_e: float | None = None
        self.straight_start_time_s: float | None = None
        self.straight_unit_n = 1.0
        self.straight_unit_e = 0.0
        # Orbit.
        self.circle_started = False
        self.circle_elapsed_s = 0.0
        self.circle_center_n: float | None = None
        self.circle_center_e: float | None = None
        # Fight Mode.
        self.fight_mode_start_time_s: float | None = None
        self.fight_mode_anchor_n = 0.0
        self.fight_mode_anchor_e = 0.0
        self.fight_mode_heading_rad = 0.0

    def active_config(self) -> MissionConfig:
        """Return the current mission reference envelope."""
        if self.config_override is not None:
            target_altitude_m, circle_diameter_m, circle_airspeed_mps, direction = self.config_override
            return MissionConfig(
                float(target_altitude_m),
                float(max(circle_diameter_m, 1.0)),
                float(max(circle_airspeed_mps, 1.0)),
                1 if int(direction) >= 0 else -1,
            )
        return CIRCLE_PROFILE_CONFIG.get(self.profile, COMPACT_MISSION_CONFIG)

    def reference_error_m(self, x: np.ndarray) -> float:
        """Horizontal distance from the aircraft to the current reference point."""
        return sqrt((float(x[0]) - self.reference_n) ** 2 + (float(x[1]) - self.reference_e) ** 2)

    def advance(self, Ts: float) -> None:
        """Advance the mission clock by one sample after the plant has moved."""
        if self.circle_started:
            self.circle_elapsed_s += Ts

    def nominal_command(self, x: np.ndarray, t: float, Ts: float) -> np.ndarray:
        """Return ``[Va_c (m/s), h_c (m), heading_c (deg)]`` before any supervision.

        The command creates moving geometric waypoints/reference points from
        the live aircraft position instead of replaying an open-loop heading
        sweep.  The reference line streamed to the frontend is therefore the
        same path the controller is trying to follow.
        """
        if self.profile not in TAKEOFF_PROFILES:
            return reference_commands(self.profile, t)
        if self.profile == FIGHT_MODE_PROFILE:
            return self._fight_mode_command(x, t, Ts)
        return self._compact_mission_command(x, t, Ts)

    # -- compact mission: climb, straight leg, orbit -------------------------

    def _compact_mission_command(self, x: np.ndarray, t: float, Ts: float) -> np.ndarray:
        config = self.active_config()
        altitude = -float(x[2])
        if altitude < config.target_altitude_m - 5.0 and self.straight_start_n is None:
            return self._climb_command(x, t, Ts, config.target_altitude_m)

        if self.straight_start_n is None:
            self.straight_start_n = float(x[0])
            self.straight_start_e = float(x[1])
            self.straight_start_time_s = t
            self.straight_unit_n = cos(float(x[8]))
            self.straight_unit_e = sin(float(x[8]))
        start_n = self.straight_start_n
        start_e = self.straight_start_e
        if start_n is None or start_e is None:  # pragma: no cover - defensive narrowing
            start_n = float(x[0])
            start_e = float(x[1])

        dn = float(x[0]) - start_n
        de = float(x[1]) - start_e
        progress = max(dn * self.straight_unit_n + de * self.straight_unit_e, 0.0)
        length_m = max(float(self.straight_length_m), 1.0)
        elapsed_s = t - (self.straight_start_time_s if self.straight_start_time_s is not None else t)
        on_straight_leg = progress < length_m or elapsed_s < 8.0
        if self.circle_started or not on_straight_leg:
            return self._orbit_command(x, t, Ts, config)

        reference_progress = min(progress, length_m)
        self.reference_n = start_n + reference_progress * self.straight_unit_n
        self.reference_e = start_e + reference_progress * self.straight_unit_e
        lookahead_progress = min(progress + self.waypoint_lookahead_m, length_m)
        self.guidance = straight_path_guidance(
            pn=float(x[0]),
            pe=float(x[1]),
            start_n=start_n,
            start_e=start_e,
            unit_n=self.straight_unit_n,
            unit_e=self.straight_unit_e,
            lookahead_m=max(lookahead_progress - progress, 1.0),
            ground_speed_mps=max(float(x[3]), 1.0),
        )
        Va_c = self._rate_limited_airspeed(COMPACT_STRAIGHT_AIRSPEED_MPS, t, Ts)
        return np.array([Va_c, config.target_altitude_m, self.guidance.heading_deg], dtype=float)

    def _climb_command(self, x: np.ndarray, t: float, Ts: float, target_altitude_m: float) -> np.ndarray:
        """Takeoff and climb: the reference point is the aircraft's own position."""
        self.reference_n = float(x[0])
        self.reference_e = float(x[1])
        Va_c = self._rate_limited_airspeed(takeoff_speed_command(t), t, Ts)
        return np.array([Va_c, target_altitude_m, 0.0], dtype=float)

    def _orbit_command(self, x: np.ndarray, t: float, Ts: float, config: MissionConfig) -> np.ndarray:
        radius_m = max(config.circle_diameter_m / 2.0, 1.0)
        if not self.circle_started:
            self.circle_started = True
            self.circle_elapsed_s = 0.0
            heading_rad = float(x[8])
            turn_dir = 1.0 if config.circle_direction >= 0 else -1.0
            # Center the orbit on the commanded turn side of the aircraft.
            self.circle_center_n = float(x[0]) - turn_dir * radius_m * sin(heading_rad)
            self.circle_center_e = float(x[1]) + turn_dir * radius_m * cos(heading_rad)
        if self.circle_center_n is None or self.circle_center_e is None:  # pragma: no cover - defensive recovery
            self.circle_center_n = float(x[0])
            self.circle_center_e = float(x[1]) + radius_m
        self.guidance = orbit_guidance(
            pn=float(x[0]),
            pe=float(x[1]),
            center_n=self.circle_center_n,
            center_e=self.circle_center_e,
            radius_m=radius_m,
            direction=config.circle_direction,
            ground_speed_mps=max(float(x[3]), 1.0),
        )
        self.reference_n = self.guidance.reference_n
        self.reference_e = self.guidance.reference_e
        Va_c = self._rate_limited_airspeed(config.circle_airspeed_mps, t, Ts)
        return np.array([Va_c, config.target_altitude_m, self.guidance.heading_deg], dtype=float)

    # -- Fight Mode ----------------------------------------------------------

    def _fight_mode_command(self, x: np.ndarray, t: float, Ts: float) -> np.ndarray:
        """High-energy cinematic reference for the Fight Mode profile."""
        altitude = -float(x[2])
        if altitude < FIGHT_MODE_TARGET_ALTITUDE_M - 12.0 and self.fight_mode_start_time_s is None:
            return self._climb_command(x, t, Ts, FIGHT_MODE_TARGET_ALTITUDE_M)

        if self.fight_mode_start_time_s is None:
            self.fight_mode_start_time_s = t
            self.fight_mode_anchor_n = float(x[0])
            self.fight_mode_anchor_e = float(x[1])
            self.fight_mode_heading_rad = float(x[8])
            self.circle_started = True
            self.circle_elapsed_s = 0.0
            self.circle_center_n = self.fight_mode_anchor_n
            self.circle_center_e = self.fight_mode_anchor_e

        c = cos(self.fight_mode_heading_rad)
        s = sin(self.fight_mode_heading_rad)
        progress = max(
            (float(x[0]) - self.fight_mode_anchor_n) * c + (float(x[1]) - self.fight_mode_anchor_e) * s,
            0.0,
        )
        ref_n, ref_e, ref_h = self._fight_reference_point(progress + FIGHT_MODE_REFERENCE_LEAD_M)
        lookahead_n, lookahead_e, _ = self._fight_reference_point(progress + FIGHT_MODE_LOOKAHEAD_LEAD_M)
        self.reference_n = ref_n
        self.reference_e = ref_e
        raw_heading_c = _line_of_sight_heading_deg(x, lookahead_n, lookahead_e)
        heading_c = self._rate_limited_heading(raw_heading_c, t, Ts, max_rate_deg_s=58.0)
        path_t = (progress + FIGHT_MODE_REFERENCE_LEAD_M) / max(FIGHT_MODE_BASE_AIRSPEED_MPS, 1.0)
        speed_target = FIGHT_MODE_BASE_AIRSPEED_MPS + 16.0 * (0.5 + 0.5 * sin(0.18 * path_t))
        Va_c = self._rate_limited_airspeed(speed_target, t, Ts)
        h_c = self._rate_limited_altitude(ref_h, t, Ts, FIGHT_MODE_ALTITUDE_RATE_LIMIT_MPS)
        return np.array([Va_c, h_c, heading_c], dtype=float)

    def _fight_reference_point(self, progress_m: float) -> tuple[float, float, float]:
        """Cinematic dogfight reference point in inertial N/E/altitude.

        The shape is a bounded Lissajous/S-turn corridor ahead of the runway:
        it creates aggressive-looking reference curvature and altitude changes
        while keeping the fixed-gain autopilot inside a finite smoke envelope.
        """
        forward_m = max(float(progress_m), 0.0)
        t = forward_m / max(FIGHT_MODE_BASE_AIRSPEED_MPS, 1.0)
        lateral_m = 150.0 * sin(0.34 * t) + 38.0 * sin(0.78 * t)
        altitude_m = FIGHT_MODE_TARGET_ALTITUDE_M + 82.0 * sin(0.22 * t) + 34.0 * sin(0.49 * t)
        c = cos(self.fight_mode_heading_rad)
        s = sin(self.fight_mode_heading_rad)
        n = self.fight_mode_anchor_n + forward_m * c - lateral_m * s
        e = self.fight_mode_anchor_e + forward_m * s + lateral_m * c
        return n, e, float(np.clip(altitude_m, 120.0, 390.0))

    # -- command rate limits -------------------------------------------------

    def _rate_limited_airspeed(self, target_mps: float, t: float, Ts: float) -> float:
        """Slew outer-loop airspeed commands to avoid mission-phase steps."""
        if t <= 0.0:
            self.speed_command_mps = float(target_mps)
            return float(target_mps)
        max_delta = GUIDANCE_SPEED_RATE_LIMIT_MPS2 * Ts
        delta = float(np.clip(target_mps - self.speed_command_mps, -max_delta, max_delta))
        self.speed_command_mps += delta
        return self.speed_command_mps

    def _rate_limited_heading(self, target_deg: float, t: float, Ts: float, max_rate_deg_s: float) -> float:
        """Slew a heading command through the shortest angular path."""
        target = ((float(target_deg) + 180.0) % 360.0) - 180.0
        if self.heading_command_deg is None or t <= 0.0:
            self.heading_command_deg = target
            return target
        current = self.heading_command_deg
        error = ((target - current + 180.0) % 360.0) - 180.0
        max_delta = max_rate_deg_s * Ts
        current = ((current + float(np.clip(error, -max_delta, max_delta)) + 180.0) % 360.0) - 180.0
        self.heading_command_deg = current
        return current

    def _rate_limited_altitude(self, target_m: float, t: float, Ts: float, max_rate_mps: float) -> float:
        """Slew altitude commands so dogfight dives/climbs do not cause energy snaps."""
        target = float(target_m)
        if self.altitude_command_m is None or t <= 0.0:
            self.altitude_command_m = target
            return target
        max_delta = max_rate_mps * Ts
        delta = float(np.clip(target - self.altitude_command_m, -max_delta, max_delta))
        self.altitude_command_m += delta
        return self.altitude_command_m


Lookahead = Literal["shrinking", "constant"]


@dataclass(frozen=True)
class FixedPath:
    """Horizontal path fixed in advance: a segment due north from the origin, then its tangent circle.

    Attributes
    ----------
    radius_m, turn
        Circle radius and side: +1 turns right (east), -1 turns left.
    airspeed_mps, altitude_m
        Constant commands along the whole path.
    """

    radius_m: float
    turn: int
    airspeed_mps: float
    altitude_m: float = 200.0
    segment_m: float = 300.0

    @property
    def center(self) -> tuple[float, float]:
        """North and east position of the circle centre."""
        return self.segment_m, self.turn * self.radius_m

    def error_m(self, n: float, e: float, *, on_circle: bool) -> float:
        """Distance to the segment's line, or to the circle once ``on_circle``."""
        if not on_circle:
            return abs(e)
        center_n, center_e = self.center
        return abs(hypot(n - center_n, e - center_e) - self.radius_m)


class FixedPathMission(MissionGuidance):
    """Mission along a :class:`FixedPath` that never moves with the aircraft.

    It uses the guidance laws of the compact mission, but has no climb, no
    anchoring at the aircraft and no speed ramp. ``circle_started`` records the
    one-way switch to the circle.

    Parameters
    ----------
    path
        The route.
    lookahead
        ``shrinking`` is the published rule: the lookahead point never passes
        the segment's end. ``constant`` keeps its distance.
    """

    def __init__(self, path: FixedPath, lookahead: Lookahead = "shrinking") -> None:
        if lookahead not in get_args(Lookahead):
            raise ValueError(f"lookahead must be one of {get_args(Lookahead)}, not {lookahead!r}")
        self.path = path
        self.lookahead: Lookahead = lookahead
        super().__init__("fixed_path")

    def reset(self) -> None:
        """Return to the start of the segment."""
        super().reset()
        self.straight_length_m = self.path.segment_m

    def active_config(self) -> MissionConfig:
        """Return the path's envelope in the form the telemetry uses."""
        path = self.path
        return MissionConfig(path.altitude_m, 2.0 * path.radius_m, path.airspeed_mps, path.turn)

    def nominal_command(self, x: np.ndarray, t: float, Ts: float) -> np.ndarray:
        """Return ``[Va_c (m/s), h_c (m), course_c (deg)]``; speed and altitude are constant."""
        path = self.path
        pn, pe, ground_speed = float(x[0]), float(x[1]), max(float(x[3]), 1.0)
        self.circle_started = self.circle_started or pn >= path.segment_m
        if self.circle_started:
            center_n, center_e = path.center
            self.guidance = orbit_guidance(
                pn=pn,
                pe=pe,
                center_n=center_n,
                center_e=center_e,
                radius_m=path.radius_m,
                direction=path.turn,
                ground_speed_mps=ground_speed,
            )
        else:
            lookahead_m = self.waypoint_lookahead_m
            if self.lookahead == "shrinking":
                lookahead_m = max(min(lookahead_m, path.segment_m - max(pn, 0.0)), 1.0)
            self.guidance = straight_path_guidance(
                pn=pn,
                pe=pe,
                start_n=0.0,
                start_e=0.0,
                unit_n=1.0,
                unit_e=0.0,
                lookahead_m=lookahead_m,
                ground_speed_mps=ground_speed,
            )
        self.reference_n = self.guidance.reference_n
        self.reference_e = self.guidance.reference_e
        return np.array([path.airspeed_mps, path.altitude_m, self.guidance.heading_deg], dtype=float)


class RouteMission(MissionGuidance):
    """Take off, climb to the start height of a :class:`~uavsim.routes.Route` and follow it lap after lap.

    The climb is that of the other missions. At its end a lead-in is laid from
    the aircraft to the start of the route: a straight to slow down on, then
    turns no tighter than those of the route.

    Attributes
    ----------
    route
        The route; fixed on the ground.
    progress_m
        Distance flown along lead-in and route; it never decreases.
    reference_h
        Height of the path at the reference point.
    """

    def __init__(self, route: Route) -> None:
        self.route = route
        super().__init__(route.profile)

    def reset(self) -> None:
        """Return to the runway; the route stays."""
        super().reset()
        self._path: Curve | None = None
        self._lead_in_m = 0.0
        self.progress_m = 0.0

    @property
    def joined(self) -> bool:
        """Whether the lead-in is behind the aircraft."""
        return self._path is not None and self.route_progress_m >= 0.0

    @property
    def route_progress_m(self) -> float:
        """Distance flown along the route itself, counted over all laps; negative before it."""
        return self.progress_m - self._lead_in_m

    def active_config(self) -> MissionConfig:
        """Return start height, speed and tightest turn in the form the telemetry uses."""
        return MissionConfig(float(self.route.curve.height[0]), 2.0 * TURN_RADIUS_M, ROUTE_AIRSPEED_MPS, 1)

    def nominal_command(self, x: np.ndarray, t: float, Ts: float) -> np.ndarray:
        """Return ``[Va_c (m/s), h_c (m), course_c (deg)]`` towards the point ahead on the path."""
        if self._path is None:
            start_height = float(self.route.curve.height[0])
            if -float(x[2]) < start_height - 5.0:
                self.reference_h = start_height
                return self._climb_command(x, t, Ts, start_height)
            self._path = self._with_lead_in(x)
        path = self._path
        pn, pe = float(x[0]), float(x[1])
        vn, ve = _ground_velocity(x)
        ground_speed = hypot(vn, ve)
        self.progress_m = path.foot(pn, pe, self.progress_m)
        self.reference_n, self.reference_e, self.reference_h = path.position(self.progress_m)
        course = path.course_at(self.progress_m)
        offset_m = _right_of(pn - self.reference_n, pe - self.reference_e, course)
        offset_soon_m = offset_m + ROUTE_OFFSET_PREVIEW_S * _right_of(vn, ve, course)
        correction = ROUTE_MAX_INTERCEPT_RAD * tanh(ROUTE_OFFSET_GAIN * offset_soon_m / ROUTE_MAX_INTERCEPT_RAD)
        # The path direction ahead, because the turn takes a moment to build up.
        lookahead_m = ROUTE_LOOKAHEAD_S * ground_speed
        aim = self.progress_m + lookahead_m
        command = path.course_at(aim) - correction
        lateral_accel = ground_speed**2 * path.curvature_at(aim)
        self.guidance = GuidanceCommand(
            heading_deg=wrap_deg(degrees(command)),
            reference_n=self.reference_n,
            reference_e=self.reference_e,
            cross_track_error_m=offset_m,
            lookahead_m=lookahead_m,
            bearing_error_rad=radians(wrap_deg(degrees(command - course))),
            lateral_accel_mps2=lateral_accel,
            roll_command_rad=atan2(lateral_accel, GRAVITY_MPS2),
        )
        Va_c = self._rate_limited_airspeed(ROUTE_AIRSPEED_MPS, t, Ts)
        return np.array([Va_c, self.reference_h, self.guidance.heading_deg], dtype=float)

    def _with_lead_in(self, x: np.ndarray) -> Curve:
        """Return the route behind a path that leads from the aircraft to its start."""
        curve = self.route.curve
        vn, ve = _ground_velocity(x)
        course = atan2(ve, vn)
        pn, pe = float(x[0]), float(x[1])
        straight = (ROUTE_SLOWDOWN_M, 0.0)
        turn_start = pn + ROUTE_SLOWDOWN_M * cos(course), pe + ROUTE_SLOWDOWN_M * sin(course), course
        turns = shortest_turns(turn_start, (float(curve.north[0]), float(curve.east[0]), float(curve.course[0])))
        lead_in = trace(pn, pe, course, [straight, *turns], height=float(curve.height[0]))
        self._lead_in_m = lead_in.length_m
        return join(lead_in, curve)


def _ground_velocity(x: np.ndarray) -> tuple[float, float]:
    """North and east speed over the ground."""
    velocity = R_b_to_v(x[6], x[7], x[8]) @ x[3:6]
    return float(velocity[0]), float(velocity[1])


def _right_of(north: float, east: float, course: float) -> float:
    """Part of a horizontal vector that points to the right of a direction."""
    return east * cos(course) - north * sin(course)


def _line_of_sight_heading_deg(x: np.ndarray, target_n: float, target_e: float) -> float:
    """Return waypoint line-of-sight heading from current position."""
    dn = target_n - float(x[0])
    de = target_e - float(x[1])
    if abs(dn) < 1e-9 and abs(de) < 1e-9:
        return degrees(float(x[8]))
    return degrees(atan2(de, dn))
