"""Routes that are fixed on the ground: their shapes, their titles and the waypoints of the user.

A route is made of straights and circular arcs, sampled by arc length. Positions
are north, east and height in metres from the start of the runway, which points
north. No turn is tighter than :data:`TURN_RADIUS_M`.
"""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from math import asin, atan2, ceil, cos, hypot, pi, sin, sqrt
from typing import Any, NamedTuple

import numpy as np

ROUTE_AIRSPEED_MPS = 28.0
# 28 m/s and a 10 m/s tailwind, the strongest the server accepts, need 44 degrees of bank here; the limit is 45.
TURN_RADIUS_M = 150.0
ROUTE_START_NORTH_M = 1500.0
ROUTE_HEIGHT_M = 200.0
SAMPLE_M = 2.0
MAX_CLIMB_GRADIENT = 0.1
MAX_MESSAGE_POINTS = 400

MIN_WAYPOINTS, MAX_WAYPOINTS = 3, 24
MIN_WAYPOINT_SPACING_M = 1.0
WAYPOINT_LIMITS_M = {"north": (-500.0, 4000.0), "east": (-2000.0, 2000.0), "height": (80.0, 400.0)}

CUSTOM_ROUTE = "route_custom"


class RouteInfo(NamedTuple):
    """What a user reads about a route."""

    title: str
    description: str


ROUTES: dict[str, RouteInfo] = {
    "route_circle": RouteInfo("Circle", "circle of 300 m diameter at 200 m"),
    "route_figure_eight": RouteInfo("Figure eight", "two loops with opposite turns that cross in the middle"),
    "route_racetrack": RouteInfo("Racetrack", "two 500 m straights joined by half circles"),
    "route_square": RouteInfo("Square", "600 m square with rounded corners"),
    "route_survey": RouteInfo("Survey", "four parallel lines 300 m apart, then back to the first"),
    "route_spiral": RouteInfo("Spiral", "two turns up from 150 to 300 m and two turns down"),
    CUSTOM_ROUTE: RouteInfo("Your waypoints", "3 to 24 points of your own, flown with rounded corners"),
}

Waypoint = tuple[float, float, float]
Piece = tuple[float, float]
"""Length in metres and curvature in 1/m, positive to the right."""


@dataclass(frozen=True, eq=False)
class Curve:
    """Sampled curve that runs once to its end and then repeats from ``loop_start_m``.

    Attributes
    ----------
    s, north, east, height
        Arc length on the ground and position of every sample, in metres.
    course, curvature
        Direction in radians, not wrapped, and its change per metre.
    """

    s: np.ndarray
    north: np.ndarray
    east: np.ndarray
    height: np.ndarray
    course: np.ndarray
    curvature: np.ndarray
    loop_start_m: float = 0.0

    @property
    def length_m(self) -> float:
        """Arc length from the first sample to the last."""
        return float(self.s[-1])

    def wrap(self, s: float) -> float:
        """Return the place on the samples for a distance flown along the curve."""
        if s <= self.length_m:
            return s
        return self.loop_start_m + (s - self.loop_start_m) % (self.length_m - self.loop_start_m)

    def position(self, s: float) -> Waypoint:
        """North, east and height after ``s`` metres."""
        s = self.wrap(s)
        north, east, height = (float(np.interp(s, self.s, axis)) for axis in (self.north, self.east, self.height))
        return north, east, height

    def course_at(self, s: float) -> float:
        """Direction after ``s`` metres, in radians."""
        return float(np.interp(self.wrap(s), self.s, self.course))

    def curvature_at(self, s: float) -> float:
        """Curvature after ``s`` metres; positive turns right."""
        return float(self.curvature[np.searchsorted(self.s, self.wrap(s), side="right") - 1])

    def foot(self, north: float, east: float, s: float, max_step_m: float = 10.0) -> float:
        """Move from ``s`` forward to the nearest point of the curve, never backward and never far.

        The short step keeps the progress on its own branch where the curve
        crosses itself or lies above itself.
        """
        foot = s
        for _ in range(4):
            n, e, _ = self.position(foot)
            course = self.course_at(foot)
            foot += (north - n) * cos(course) + (east - e) * sin(course)
            foot = min(max(foot, s), s + max_step_m)
        return foot


@dataclass(frozen=True, eq=False)
class Route:
    """A curve under the name of its profile; an open one ends in a holding circle that repeats."""

    profile: str
    closed: bool
    curve: Curve
    waypoints: tuple[Waypoint, ...] | None = None

    def message(self) -> dict[str, Any]:
        """Return the WebSocket message that lets a page draw the route."""
        curve = self.curve
        places = np.linspace(0.0, curve.length_m, min(MAX_MESSAGE_POINTS, curve.s.size))
        axes = [np.interp(places, curve.s, axis) for axis in (curve.north, curve.east, curve.height)]
        return {
            "type": "route",
            "schema_version": 1,
            "profile": self.profile,
            "closed": self.closed,
            "points": np.round(np.column_stack(axes), 2).tolist(),
        }


def trace(north: float, east: float, course: float, pieces: Sequence[Piece], height: float = ROUTE_HEIGHT_M) -> Curve:
    """Sample straights and arcs laid end to end from a start position and direction."""
    columns = [np.array([[0.0], [north], [east], [course], [pieces[0][1]]])]
    start = 0.0
    for length, curvature in pieces:
        step = np.linspace(0.0, length, ceil(length / SAMPLE_M) + 1)[1:]
        turned = course + curvature * step
        if curvature:
            n = north + (np.sin(turned) - sin(course)) / curvature
            e = east - (np.cos(turned) - cos(course)) / curvature
        else:
            n, e = north + step * cos(course), east + step * sin(course)
        if step.size:
            columns[-1][4, -1] = curvature  # a joint belongs to the piece that starts there
            columns.append(np.array([start + step, n, e, turned, np.full_like(step, curvature)]))
            start, north, east, course = start + length, float(n[-1]), float(e[-1]), float(turned[-1])
    s, norths, easts, courses, curvatures = np.hstack(columns)
    return Curve(s, norths, easts, np.full_like(s, height), courses, curvatures)


def shortest_turns(start: Waypoint, end: Waypoint, radius: float = TURN_RADIUS_M) -> list[Piece]:
    """Return the shortest arc, straight and arc between two poses ``(north, east, course)``.

    Two arcs to the same side always fit, so every pair of poses has an answer.
    """
    best: list[Piece] = []
    best_length = float("inf")
    for first in (1.0, -1.0):
        for last in (1.0, -1.0):
            # From the centre of the first circle to that of the last one.
            dn = end[0] - last * radius * sin(end[2]) - start[0] + first * radius * sin(start[2])
            de = end[1] + last * radius * cos(end[2]) - start[1] - first * radius * cos(start[2])
            distance, side = hypot(dn, de), (last - first) * radius
            if distance < abs(side):
                continue  # the circles overlap: no straight changes the side of the turn
            course = atan2(de, dn) - (asin(side / distance) if side else 0.0)
            turns = (_turn(first * (course - start[2])), _turn(last * (end[2] - course)))
            straight = sqrt(max(distance**2 - side**2, 0.0))
            length = straight + radius * sum(turns)
            if length < best_length:
                best_length = length
                best = [(radius * turns[0], first / radius), (straight, 0.0), (radius * turns[1], last / radius)]
    return best


def _turn(angle: float) -> float:
    """Wrap to one turn; rounding just below zero means no turn, not a full circle."""
    angle %= 2.0 * pi
    return 0.0 if angle > 2.0 * pi - 1e-6 else angle


def join(first: Curve, second: Curve) -> Curve:
    """Append a curve that starts where the first one ends; the result repeats as the second one does."""
    offset = first.length_m
    turns = 2.0 * pi * round((float(first.course[-1]) - float(second.course[0])) / (2.0 * pi))
    return Curve(
        s=np.concatenate([first.s[:-1], second.s + offset]),
        north=np.concatenate([first.north[:-1], second.north]),
        east=np.concatenate([first.east[:-1], second.east]),
        height=np.concatenate([first.height[:-1], second.height]),
        course=np.concatenate([first.course[:-1], second.course + turns]),
        curvature=np.concatenate([first.curvature[:-1], second.curvature]),
        loop_start_m=offset + second.loop_start_m,
    )


def build_route(profile: str, waypoints: Sequence[Waypoint] | None = None, *, closed: bool = True) -> Route:
    """Build a route by the name of its profile.

    Parameters
    ----------
    profile
        A key of :data:`ROUTES`.
    waypoints, closed
        Used by ``route_custom`` only: the points as returned by
        :func:`parse_waypoints`, and whether the last leads back to the first.

    Raises
    ------
    ValueError
        If the name is unknown or ``route_custom`` has no waypoints.
    """
    if profile == CUSTOM_ROUTE:
        if waypoints is None:
            raise ValueError(f"{CUSTOM_ROUTE} needs waypoints")
        return Route(profile, closed, _through(waypoints, closed), tuple(waypoints))
    if profile not in _PIECES:
        raise ValueError(f"Unknown route: {profile}")
    # Every shape passes the same point on the extended runway, heading north: the climb leads straight into it.
    curve = trace(ROUTE_START_NORTH_M, 0.0, 0.0, _PIECES[profile])
    if profile == "route_spiral":
        height = 225.0 - 75.0 * np.cos(2.0 * pi * curve.s / curve.length_m)
        curve = Curve(curve.s, curve.north, curve.east, height, curve.course, curve.curvature)
    return Route(profile, True, curve)


def _right(degrees: float) -> Piece:
    return TURN_RADIUS_M * degrees * pi / 180.0, 1.0 / TURN_RADIUS_M


def _left(degrees: float) -> Piece:
    return TURN_RADIUS_M * degrees * pi / 180.0, -1.0 / TURN_RADIUS_M


_PIECES: dict[str, list[Piece]] = {
    "route_circle": [_right(360)],
    "route_figure_eight": [
        _right(45), (2.0 * TURN_RADIUS_M, 0.0), _left(270), (2.0 * TURN_RADIUS_M, 0.0), _right(225),
    ],
    "route_racetrack": [(500.0, 0.0), _right(180)] * 2,
    "route_square": [(300.0, 0.0), _right(90)] * 4,
    "route_survey": [
        (500.0, 0.0), _right(180), (500.0, 0.0), _left(180), (500.0, 0.0), _right(180), (500.0, 0.0),
        _right(90), (600.0, 0.0), _right(90),
    ],
    "route_spiral": [_right(360)] * 4,
}


def parse_waypoints(raw: object, *, closed: bool = True) -> list[Waypoint]:
    """Check waypoints from outside and add the default height where none is given.

    Raises
    ------
    ValueError
        If the list, a point or a number is not within the documented limits.
    """
    if not isinstance(raw, (list, tuple)) or not MIN_WAYPOINTS <= len(raw) <= MAX_WAYPOINTS:
        raise ValueError(f"waypoints must be a list of {MIN_WAYPOINTS} to {MAX_WAYPOINTS} points")
    points: list[Waypoint] = []
    for number, point in enumerate(raw, start=1):
        if not isinstance(point, (list, tuple)) or len(point) not in (2, 3):
            raise ValueError(f"waypoint {number} must be [north, east] or [north, east, height]")
        values = [*point, ROUTE_HEIGHT_M][:3]
        for (axis, (low, high)), value in zip(WAYPOINT_LIMITS_M.items(), values, strict=True):
            # Written so that NaN fails too; a bool is an int for Python.
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
                raise ValueError(f"waypoint {number}: {axis} must be a number from {low:g} to {high:g} m")
        points.append((float(values[0]), float(values[1]), float(values[2])))
    following_points = points[1:] + points[:1] if closed else points[1:]
    for number, (point, following) in enumerate(zip(points, following_points, strict=False), start=1):
        if hypot(following[0] - point[0], following[1] - point[1]) < MIN_WAYPOINT_SPACING_M:
            raise ValueError(f"waypoint {number} and the one after it are at the same place")
    return points


def _through(waypoints: Sequence[Waypoint], closed: bool) -> Curve:
    """Lead a curve through every waypoint, in order, with turns the aircraft can fly."""
    legs = [
        atan2(after[1] - before[1], after[0] - before[0])
        for before, after in zip(waypoints, [*waypoints[1:], waypoints[0]], strict=True)
    ]
    incoming = [legs[-1], *legs[:-1]]
    if not closed:
        legs[-1], incoming[0] = incoming[-1], legs[0]
    # Each point is passed in the direction halfway between its two legs.
    courses = [before + _half_turn(after - before) / 2.0 for before, after in zip(incoming, legs, strict=True)]
    poses = [(point[0], point[1], course) for point, course in zip(waypoints, courses, strict=True)]
    targets = poses[1:] + poses[:1] if closed else poses[1:]
    pieces: list[Piece] = []
    places = [0.0]
    for start, end in zip(poses, targets, strict=False):
        leg = shortest_turns(start, end)
        pieces += leg
        places.append(places[-1] + sum(length for length, _ in leg))
    heights = [point[2] for point in waypoints] + ([waypoints[0][2]] if closed else [])
    hold_start = places[-1]
    if not closed:
        pieces.append(_right(360))
    curve = trace(*poses[0], pieces)
    height = _flyable_height(curve.s, np.interp(curve.s, places, heights), closed)
    if not closed:
        height[curve.s > hold_start] = np.interp(hold_start, curve.s, height)
    return Curve(
        curve.s, curve.north, curve.east, height, curve.course, curve.curvature, 0.0 if closed else hold_start
    )


def _half_turn(angle: float) -> float:
    return (angle + pi) % (2.0 * pi) - pi


def _flyable_height(s: np.ndarray, height: np.ndarray, closed: bool) -> np.ndarray:
    """Return the lowest profile above ``height`` that is nowhere steeper than the climb limit."""
    if closed:  # three laps, of which the middle one sees both neighbours
        lap = s[:-1]
        places = np.concatenate([lap - s[-1], lap, lap + s[-1]])
        repeated = np.tile(height[:-1], 3)
        middle = _flyable_height(places, repeated, False)[lap.size : 2 * lap.size]
        return np.append(middle, middle[0])
    slope = MAX_CLIMB_GRADIENT * s
    from_behind = np.maximum.accumulate(height + slope) - slope
    from_ahead = np.maximum.accumulate((height - slope)[::-1])[::-1] + slope
    return np.maximum(from_behind, from_ahead)
