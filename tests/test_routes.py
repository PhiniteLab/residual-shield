"""Routes fixed on the ground: shapes, flights along them, waypoints, WebSocket and command line.

The flights take most of the time. By default every route is flown in a
crosswind and the three shortest also in calm air, and the controllers take
turns. ``UAVSIM_ALL_FLIGHTS=1`` flies every route with every controller in both.
"""
from __future__ import annotations

import asyncio
import json
import os
from collections.abc import Iterator, Mapping, Sequence
from concurrent.futures import Future, ProcessPoolExecutor
from dataclasses import dataclass
from functools import partial
from math import atan, degrees, hypot, pi, radians
from multiprocessing import get_context
from typing import Any, cast

import numpy as np
import pytest
from fastapi import WebSocketDisconnect
from fastapi.testclient import TestClient

from uavsim import cli, server
from uavsim.missions import RouteMission
from uavsim.modes import CONTROLLER_MODES, FIXED_CONTROLLER_MODE, ControllerMode
from uavsim.routes import (
    CUSTOM_ROUTE,
    MAX_CLIMB_GRADIENT,
    ROUTE_AIRSPEED_MPS,
    ROUTES,
    TURN_RADIUS_M,
    Curve,
    Route,
    build_route,
    parse_waypoints,
    shortest_turns,
    trace,
)
from uavsim.runtime import Runtime
from uavsim.server import _handle_command, app

WAYPOINTS = [[1500, 0], [2200, 0, 260], [2500, 500, 260], [1900, 700, 150], [1400, 500, 150]]
SHAPES = [name for name in ROUTES if name != CUSTOM_ROUTE]
CROSSWIND_MPS = 4.0
# Mean distance to the path over a lap. Measured with every controller: 0.8 to 1.2 m calm, 0.8 to 1.3 m in the
# crosswind, never more than 5.0 m at one moment. The limits leave room of about a factor of two.
MEAN_ERROR_LIMIT_M = 2.5
MAX_ERROR_LIMIT_M = 8.0


def route_of(name: str) -> Route:
    return build_route(name, parse_waypoints(WAYPOINTS) if name == CUSTOM_ROUTE else None)


# -- shapes ------------------------------------------------------------------


@pytest.mark.parametrize("name", ROUTES)
def test_route_is_a_closed_curve_the_aircraft_can_turn_and_climb(name: str) -> None:
    curve = route_of(name).curve
    ends = np.array([curve.position(0.0), curve.position(curve.length_m)])
    np.testing.assert_allclose(ends[0], ends[1], atol=1e-6)
    turn = float(curve.course[-1] - curve.course[0]) / (2.0 * pi)
    assert turn == pytest.approx(round(turn), abs=1e-9)
    # Measured on the points themselves: same step everywhere, direction along the step, no turn below the radius.
    steps = np.diff(np.column_stack([curve.north, curve.east]), axis=0)
    np.testing.assert_allclose(np.hypot(*steps.T), np.diff(curve.s), rtol=1e-4)
    headings = np.unwrap(np.arctan2(steps[:, 1], steps[:, 0]))
    between = (curve.course[1:] + curve.course[:-1]) / 2.0
    np.testing.assert_allclose(np.cos(headings - between), 1.0, atol=1e-9)
    assert np.max(np.abs(np.diff(curve.course) / np.diff(curve.s))) <= 1.0 / TURN_RADIUS_M + 1e-9
    assert np.max(np.abs(np.diff(curve.height) / np.diff(curve.s))) <= 0.13


@pytest.mark.parametrize("name", SHAPES)
def test_shape_starts_ahead_of_the_climb_and_stays_in_view(name: str) -> None:
    curve = route_of(name).curve
    assert curve.position(0.0)[:2] == (1500.0, 0.0)
    assert curve.course_at(0.0) == 0.0
    assert curve.north.min() >= 600 and curve.north.max() <= 3000
    assert np.abs(curve.east).max() <= 1000
    assert curve.height.min() >= 120 and curve.height.max() <= 320


def test_shapes_are_what_their_names_say() -> None:
    circle = route_of("route_circle").curve
    np.testing.assert_allclose(np.hypot(circle.north - 1500, circle.east - 150), 150.0, atol=1e-6)
    eight = route_of("route_figure_eight").curve
    assert eight.course[-1] == pytest.approx(0.0, abs=1e-9)  # as much left as right
    assert route_of("route_racetrack").curve.length_m == pytest.approx(1000 + 300 * pi)
    assert np.ptp(route_of("route_square").curve.north) == pytest.approx(600)
    assert np.ptp(route_of("route_square").curve.east) == pytest.approx(600)
    survey = route_of("route_survey").curve
    lines = survey.east[(np.diff(survey.north, append=survey.north[-1]) != 0) & (survey.curvature == 0)]
    assert set(np.unique(np.round(lines, 6))) >= {0.0, 300.0, 600.0, 900.0}
    spiral = route_of("route_spiral").curve
    assert (spiral.height[0], spiral.height.max(), spiral.height[-1]) == pytest.approx((150, 300, 150))


def test_turn_radius_fits_the_strongest_wind_the_server_accepts() -> None:
    assert degrees(atan((ROUTE_AIRSPEED_MPS + 10.0) ** 2 / TURN_RADIUS_M / 9.80665)) < 45.0


def test_shortest_turns_on_known_answers() -> None:
    def length(start: tuple[float, float, float], end: tuple[float, float, float]) -> float:
        pieces = shortest_turns(start, end, 100.0)
        reached = trace(*start, pieces)
        assert reached.position(reached.length_m)[:2] == pytest.approx(end[:2], abs=1e-6)
        assert np.cos(reached.course[-1] - end[2]) == pytest.approx(1.0)
        return reached.length_m

    assert length((0, 0, 0), (500, 0, 0)) == pytest.approx(500)
    assert length((0, 0, 0), (0, 200, pi)) == pytest.approx(100 * pi)
    assert length((0, 0, 0), (0, -200, pi)) == pytest.approx(100 * pi)
    assert length((0, 0, 0), (-100, 0, 0)) == pytest.approx(200 * pi + 100, rel=0.3)  # must go around
    rng = np.random.default_rng(1)
    for _ in range(50):
        start, end = rng.uniform(-400, 400, (2, 3))
        length((start[0], start[1], start[2]), (end[0], end[1], end[2]))


# -- waypoints of the user ---------------------------------------------------


@pytest.mark.parametrize(
    "raw",
    [
        None,
        "1500,0",
        {"0": [1, 2]},
        WAYPOINTS[:2],
        WAYPOINTS * 5,
        [*WAYPOINTS, [1500]],
        [*WAYPOINTS, [1500, 300, 200, 1]],
        [*WAYPOINTS, 7],
        [*WAYPOINTS, [float("nan"), 0]],
        [*WAYPOINTS, [1500, float("inf")]],
        [*WAYPOINTS, [1500, 300, None]],
        [*WAYPOINTS, ["1500", 300]],
        [*WAYPOINTS, [True, 300]],
        [*WAYPOINTS, [4001, 0]],
        [*WAYPOINTS, [-501, 0]],
        [*WAYPOINTS, [1500, 2001]],
        [*WAYPOINTS, [1500, 300, 79.9]],
        [*WAYPOINTS, [1500, 300, 401]],
        [*WAYPOINTS, [10**400, 0]],
        [*WAYPOINTS, WAYPOINTS[-1]],
        [*WAYPOINTS, WAYPOINTS[0]],
    ],
)
def test_bad_waypoints_are_refused(raw: object) -> None:
    with pytest.raises(ValueError, match="waypoint"):
        parse_waypoints(raw)


def test_waypoints_at_the_limits_are_accepted_and_get_the_default_height() -> None:
    points = parse_waypoints([[-500, -2000], [4000, 2000, 400], [4000, -2000, 80]])
    assert points == [(-500.0, -2000.0, 200.0), (4000.0, 2000.0, 400.0), (4000.0, -2000.0, 80.0)]
    assert len(parse_waypoints([[100 * i, 0] for i in range(24)])) == 24
    assert len(parse_waypoints([*WAYPOINTS, WAYPOINTS[0]], closed=False)) == 6


@pytest.mark.parametrize("closed", [True, False])
@pytest.mark.parametrize(
    "raw",
    [
        WAYPOINTS,
        [[1500, 0], [2500, 0, 300], [1500, 5]],  # hairpins
        [[1500, 0], [2500, 0], [1500, 0.5], [2500, 300]],
        [[1500, 0], [1501.5, 0, 400], [1501, 2, 80]],  # much closer than a turn
        [[0, 0], [500, 0], [1000, 0]],  # one line, there and back
    ],
)
def test_sharp_corners_are_rounded_and_every_waypoint_is_passed(raw: list[list[float]], closed: bool) -> None:
    points = parse_waypoints(raw)
    curve = build_route(CUSTOM_ROUTE, points, closed=closed).curve
    for north, east, height in points:
        distances = np.hypot(curve.north - north, curve.east - east)
        assert distances.min() < 1.5
        if closed and raw is WAYPOINTS:
            assert curve.height[distances.argmin()] >= height - 0.5
    assert np.max(np.abs(np.diff(curve.course) / np.diff(curve.s))) <= 1.0 / TURN_RADIUS_M + 1e-9
    assert np.max(np.abs(np.diff(curve.height) / np.diff(curve.s))) <= MAX_CLIMB_GRADIENT + 1e-9
    assert curve.height.min() >= min(point[2] for point in points) - 1e-9
    assert curve.height.max() <= max(point[2] for point in points) + 1e-9
    np.testing.assert_allclose(curve.position(curve.length_m), curve.position(curve.loop_start_m), atol=1e-6)


def test_open_route_ends_in_a_circle() -> None:
    curve = build_route(CUSTOM_ROUTE, parse_waypoints(WAYPOINTS), closed=False).curve
    assert curve.length_m - curve.loop_start_m == pytest.approx(300 * pi)
    assert curve.position(curve.loop_start_m)[:2] == pytest.approx((1400, 500))
    beyond = curve.length_m + 7.0
    assert curve.position(beyond) == pytest.approx(curve.position(curve.loop_start_m + 7.0))


# -- flights -----------------------------------------------------------------


@dataclass
class Lap:
    """One lap after joining, one row per autopilot step."""

    progress_m: np.ndarray  # from the start of the route
    position: np.ndarray  # north, east, height
    reference: np.ndarray
    offset_m: np.ndarray
    lead_in_offset_m: float
    roll_deg: float


def fly_lap(name: str, mode: ControllerMode, wind_e: float) -> Lap:
    """Fly from the runway through the first lap, with one integration step per sample to save time."""
    rt = Runtime.create("loiter_orbit")
    rt.select_profile(name, parse_waypoints(WAYPOINTS) if name == CUSTOM_ROUTE else None)
    rt.reset()
    rt.controller_mode = mode
    rt.wind.steady_e = wind_e
    rt.substeps = 1
    mission = cast(RouteMission, rt.mission)
    rows: list[list[float]] = []
    lead_in_offset = roll = 0.0
    while mission.route_progress_m < mission.route.curve.length_m:
        assert rt.t < 300.0, f"no lap after {rt.t} s"
        north, east, height = float(rt.x[0]), float(rt.x[1]), -float(rt.x[2])
        rt.step()
        offset = mission.guidance.cross_track_error_m
        if mission.joined:
            reference = mission.reference_n, mission.reference_e, cast(float, mission.reference_h)
            rows.append([mission.route_progress_m, north, east, height, *reference, offset])
            roll = max(roll, abs(degrees(rt.x[6])))
        else:
            lead_in_offset = max(lead_in_offset, abs(offset))
    table = np.array(rows)
    return Lap(table[:, 0], table[:, 1:4], table[:, 4:7], table[:, 7], lead_in_offset, roll)


Flight = tuple[str, ControllerMode, float]


def _flights() -> list[Flight]:
    winds = (0.0, CROSSWIND_MPS)
    if os.environ.get("UAVSIM_ALL_FLIGHTS"):
        return [(name, mode, wind) for name in ROUTES for mode in CONTROLLER_MODES for wind in winds]
    turns = list(zip(ROUTES, sorted(CONTROLLER_MODES) * 3, strict=False))
    shortest = sorted(turns, key=lambda turn: route_of(turn[0]).curve.length_m)[:3]
    return [(*turn, 0.0) for turn in shortest] + [(*turn, CROSSWIND_MPS) for turn in turns]


FLIGHTS = _flights()


@pytest.fixture(scope="module")
def laps() -> Iterator[dict[Flight, Future[Lap]]]:
    with ProcessPoolExecutor(min(8, os.cpu_count() or 1), mp_context=get_context("spawn")) as pool:
        longest_first = sorted(FLIGHTS, key=lambda flight: -route_of(flight[0]).curve.length_m)
        yield {flight: pool.submit(fly_lap, *flight) for flight in longest_first}


@pytest.mark.parametrize("flight", FLIGHTS, ids=lambda flight: "-".join(map(str, flight)))
def test_lap_stays_on_the_path(
    flight: Flight, laps: dict[Flight, Future[Lap]], record_property: Any
) -> None:
    lap = laps[flight].result()
    distance = np.linalg.norm(lap.position - lap.reference, axis=1)
    record_property("mean_error_m", float(distance.mean()))
    record_property("max_error_m", float(distance.max()))
    assert distance.mean() < MEAN_ERROR_LIMIT_M
    assert distance.max() < MAX_ERROR_LIMIT_M
    assert abs(lap.offset_m.mean()) < 1.5  # no constant offset, in wind neither
    assert lap.lead_in_offset_m < 5.0
    assert distance[0] < 2.0  # joined without a jump
    assert lap.roll_deg < 50.0

    # Progress moves with the aircraft: no step back and no jump to another branch.
    steps = np.diff(lap.progress_m)
    assert steps.min() >= 0.0
    assert steps.max() < 1.0
    # The reference is the nearest point of its branch, and the offset is the distance to it.
    curve = route_of(flight[0]).curve
    offsets = np.hypot(*(lap.position - lap.reference)[:, :2].T)
    np.testing.assert_allclose(np.abs(lap.offset_m), offsets, atol=0.02)
    for k in range(0, len(lap.progress_m), 97):
        near = np.clip(lap.progress_m[k] + np.linspace(-60.0, 60.0, 2401), 0.0, curve.length_m)
        north, east = lap.position[k, :2]
        distances = np.hypot(np.interp(near, curve.s, curve.north) - north, np.interp(near, curve.s, curve.east) - east)
        assert offsets[k] == pytest.approx(distances.min(), abs=0.01)


def test_progress_keeps_its_branch_at_the_crossing_of_the_eight() -> None:
    curve = route_of("route_figure_eight").curve
    first = TURN_RADIUS_M * pi / 4 + TURN_RADIUS_M
    north, east, _ = curve.position(first)
    other = first + 2 * TURN_RADIUS_M + TURN_RADIUS_M * 1.5 * pi
    assert curve.position(other)[:2] == pytest.approx((north, east), abs=0.01)
    # A little off to the side, where the other branch is the nearer one.
    along_other = curve.course_at(other)
    place = north + 4 * np.cos(along_other), east + 4 * np.sin(along_other)
    assert curve.foot(*place, first - 2.0) == pytest.approx(first, abs=0.1)
    assert curve.foot(*place, first + 5.0) == first + 5.0  # never back


def test_foot_moves_forward_only_and_not_far() -> None:
    curve: Curve = trace(0.0, 0.0, 0.0, [(1000.0, 0.0)])
    assert curve.foot(3.0, 7.0, 1.0) == pytest.approx(3.0)
    assert curve.foot(3.0, 7.0, 5.0) == 5.0
    assert curve.foot(500.0, 0.0, 5.0) == 15.0


def test_lead_in_reaches_a_start_behind_the_climb_without_a_jump() -> None:
    rt = Runtime.create("loiter_orbit")
    rt.select_profile(CUSTOM_ROUTE, parse_waypoints([[200, -600], [200, 600], [-400, 0]]))
    rt.reset()
    rt.x[:] = [900.0, 0.0, -200.0, 45.0, 0.0, 0.0, 0.0, 0.0, radians(3.0), 0.0, 0.0, 0.0]
    rt.nominal_command()
    mission = cast(RouteMission, rt.mission)
    assert not mission.joined
    assert mission.reference_error_m(rt.x) == pytest.approx(0.0, abs=1e-6)
    assert mission.guidance.heading_deg == pytest.approx(3.0, abs=0.5)


def test_restart_and_change_of_profile_leave_nothing_behind() -> None:
    rt = Runtime.create("route_circle")
    first = [rt.step()["commands"].tolist() for _ in range(5)]
    mission = cast(RouteMission, rt.mission)
    mission.progress_m = 123.0
    rt.reset()
    assert [rt.step()["commands"].tolist() for _ in range(5)] == first
    rt.profile = "racetrack"
    assert not isinstance(rt.mission, RouteMission)
    assert (rt.profile, rt.mission.reference_h) == ("racetrack", None)
    with pytest.raises(ValueError, match="needs waypoints"):
        Runtime.create(CUSTOM_ROUTE)


# -- WebSocket ---------------------------------------------------------------


def custom(**extra: object) -> dict[str, object]:
    return {"command": "start", "profile": CUSTOM_ROUTE, "waypoints": WAYPOINTS, **extra}


def test_bad_custom_command_changes_nothing() -> None:
    rt = Runtime.create("racetrack")
    rt.t = 5.0
    for command in (
        {"command": "start", "profile": CUSTOM_ROUTE, "controller": "sharq_hjb"},
        custom(waypoints=[[float("nan"), 0]] * 4, effects={"steady_wind_e": 4}),
        custom(closed="yes"),
        custom(scenario="racetrack"),
    ):
        with pytest.raises(ValueError):
            _handle_command(rt, command)
    assert (rt.profile, rt.controller_mode, rt.wind.steady_e, rt.t) == ("racetrack", FIXED_CONTROLLER_MODE, 0.0, 5.0)


def test_only_a_new_route_restarts_the_flight() -> None:
    rt = Runtime.create()
    _handle_command(rt, custom())
    for command, restarts in [
        (custom(), False),
        ({"command": "pause", "profile": CUSTOM_ROUTE}, False),
        (custom(waypoints=WAYPOINTS[:4]), True),
        (custom(waypoints=WAYPOINTS[:4], closed=False), True),
        ({"command": "reset"}, True),
        ({"command": "configure", "profile": "route_circle"}, True),
        ({"command": "configure", "profile": "route_circle", "waypoints": "ignored"}, False),
    ]:
        rt.t = 5.0
        _handle_command(rt, command)
        assert (rt.t == 0.0) is restarts, command
        if command.get("closed") is False:
            assert not cast(RouteMission, rt.mission).route.closed


class _Recorder:
    """Stand-in for a WebSocket: gives commands at chosen loop passes and keeps what is sent."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch, script: Mapping[int, Sequence[Mapping[str, object]]]) -> None:
        self.script = script
        self.sent: list[str] = []
        self.messages: list[dict[str, Any]] = []
        passes = 0
        sleep = asyncio.sleep

        async def next_pass(_delay: float) -> None:
            nonlocal passes
            passes += 1
            for command in self.script.get(passes, []):
                self.inbox.put_nowait(json.dumps(command))
            if passes > max(self.script):
                self.inbox.put_nowait(None)
            await sleep(0)
            await sleep(0)

        monkeypatch.setattr(asyncio, "sleep", next_pass)

    async def accept(self) -> None:
        self.inbox: asyncio.Queue[str | None] = asyncio.Queue()

    async def receive_text(self) -> str:
        text = await self.inbox.get()
        if text is None:
            raise WebSocketDisconnect
        return text

    async def send_json(self, message: dict[str, Any]) -> None:
        json.dumps(message, allow_nan=False)
        self.messages.append(message)
        self.sent.append(message["type"] if message["type"] == "route" else message["profile"])


def test_route_message_comes_once_before_the_next_frame(monkeypatch: pytest.MonkeyPatch) -> None:
    circle, eight = ({"command": "start", "profile": name} for name in ("route_circle", "route_figure_eight"))
    socket = _Recorder(
        monkeypatch,
        {
            3: [circle],
            6: [circle, {"command": "configure", "effects": {"steady_wind_e": 2}}],  # no news
            9: [{"command": "reset"}],
            12: [circle, eight],  # the last one counts
            15: [custom(waypoints=[[0, 0]])],  # rejected
            18: [{"command": "pause", "profile": "route_circle"}],  # a halted page can draw it too
            21: [{"command": "start", "profile": "racetrack"}, {"command": "reset"}],
            24: [],
        },
    )
    asyncio.run(server.uav_digital_twin_socket(cast(Any, socket)))
    assert socket.sent == [
        "loiter_orbit", "route", "route_circle", "route", "route_circle", "route", "route_figure_eight",
        "route", "racetrack",
    ]
    routes = [message for message in socket.messages if message["type"] == "route"]
    assert [message["profile"] for message in routes] == [
        "route_circle", "route_circle", "route_figure_eight", "route_circle",
    ]


def test_stream_of_a_custom_route() -> None:
    with TestClient(app).websocket_connect("/ws/uav-digital-twin") as ws:
        assert ws.receive_json()["type"] == "simulation_frame"
        ws.send_text(json.dumps(custom(waypoints=[[float("nan"), 0]] * 4)))
        ws.send_json(custom())
        while (message := ws.receive_json())["type"] != "route":
            assert message["profile"] == "loiter_orbit"
        frame = ws.receive_json()
    assert set(message) == {"type", "schema_version", "profile", "closed", "points"}
    assert (message["schema_version"], message["profile"], message["closed"]) == (1, CUSTOM_ROUTE, True)
    points = np.array(message["points"])
    assert points.shape[1] == 3 and 100 < len(points) <= 400
    np.testing.assert_allclose(points[0], points[-1])
    for north, east, *_ in WAYPOINTS:
        assert np.hypot(points[:, 0] - north, points[:, 1] - east).min() < 5.0
    assert (frame["type"], frame["profile"], frame["timestamp"]) == ("simulation_frame", CUSTOM_ROUTE, 0.01)


def test_frame_carries_the_nearest_point_and_the_distance_to_it() -> None:
    rt = Runtime.create("route_spiral")
    mission = cast(RouteMission, rt.mission)
    rt.x[:] = [1100.0, 0.0, -150.0, 30.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]
    rt.nominal_command()
    mission.progress_m = mission.progress_m + 400.0 + 75 * pi  # a quarter of the first turn
    north, east, height = mission.route.curve.position(75 * pi)
    rt.x[:3] = north + 6.0, east, -(height + 8.0)  # heading east there: 6 m to the left
    rt.x[8] = pi / 2
    info = rt.step()
    frame = server.build_simulation_frame(rt=rt, info=info, episode=1, scenario=rt.profile, controller="baseline")
    json.dumps(frame, allow_nan=False)
    reference = frame["reference_state"]
    assert reference["reference_position_n"] == pytest.approx(north, abs=0.1)
    assert reference["reference_position_e"] == pytest.approx(east, abs=0.1)
    assert reference["reference_altitude"] == pytest.approx(height, abs=0.1)
    assert frame["guidance_state"]["cross_track_error_m"] == pytest.approx(-6.0, abs=0.01)
    assert reference["distance_to_reference"] == pytest.approx(hypot(6.0, 8.0), abs=0.3)


# -- command line ------------------------------------------------------------


def test_fly_knows_the_routes(monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    monkeypatch.setattr(cli, "prepare_runtime", partial(cli.prepare_runtime, substeps=1))  # saves time
    with pytest.raises(SystemExit, match="0"):
        cli.main(["fly", "--help"])
    help_text = capsys.readouterr().out
    for name, info in ROUTES.items():
        assert name in help_text and info.description in help_text
    assert cli.main(["fly", "--profile", "route_circle", "--wind-n", "10", "--duration", "33"]) == 0
    summary = capsys.readouterr().out
    assert "profile         route_circle" in summary
    assert "m RMS" in summary.split("path error")[1].splitlines()[0]


def test_fly_takes_waypoints(capsys: pytest.CaptureFixture[str]) -> None:
    fly = ["fly", "--profile", CUSTOM_ROUTE, "--duration", "1"]
    assert cli.main([*fly, "--waypoints", "-100,0 2200,0,260 2500,500"]) == 0
    assert "none yet" in capsys.readouterr().out
    assert cli.main([*fly, "--waypoints", "1500,0 2200,0 2500,500 1500,0", "--open"]) == 0
    capsys.readouterr()
    for options in (fly, [*fly, "--waypoints", "1,2 3"], [*fly, "--waypoints", "1,2 3,x 4,5"],
                    ["fly", "--profile", "route_circle", "--waypoints", "1500,0 2200,0 2500,500"]):
        with pytest.raises(SystemExit, match="2"):
            cli.main(options)
        assert "waypoint" in capsys.readouterr().err
