"""The ``uavsim`` command: live server, one flight, and the two experiments."""
from __future__ import annotations

import argparse
import sys
from collections.abc import Callable
from math import degrees
from pathlib import Path

from . import server
from .benchmark import cli as benchmark_cli
from .benchmark.episode import prepare_runtime
from .benchmark.records import EpisodeRecorder
from .benchmark.reporting import write_dicts_csv
from .disturbance import EFFECT_LIMITS
from .fair_comparison import cli as fair_comparison_cli
from .missions import FIGHT_MODE_PROFILE, RUNWAY_START_PROFILES, RouteMission
from .modes import (
    CLI_CONTROLLER_ALIASES,
    CONTROLLER_MODES,
    FIXED_CONTROLLER_MODE,
    resolve_cli_controller,
)
from .routes import CUSTOM_ROUTE, ROUTES, Waypoint, parse_waypoints
from .runtime import Runtime, RuntimeOptions, is_divergence

FLIGHT_SEED = 23341
SETTLED_S = 20.0


def _limited(effect: str) -> Callable[[str], float]:
    """Return an argument type that refuses what the simulator would silently clip."""
    low, high, _ = EFFECT_LIMITS[effect]

    def parse(text: str) -> float:
        value = float(text)
        if not low <= value <= high:
            raise argparse.ArgumentTypeError(f"{text} is outside {low:g} to {high:g} m/s")
        return value

    return parse


def _controller(text: str) -> str:
    if text not in CLI_CONTROLLER_ALIASES:
        raise argparse.ArgumentTypeError(f"unknown controller {text} (choose from {', '.join(CONTROLLER_MODES)})")
    return text


def _waypoints(text: str) -> list[list[float]]:
    """Split ``"north,east[,height] ..."``; the limits are checked with the other options."""
    try:
        return [[float(number) for number in point.split(",")] for point in text.split()]
    except ValueError:
        raise argparse.ArgumentTypeError("waypoints look like 1500,0 2200,0,260 2500,500") from None


def _path_error_m(rt: Runtime) -> float | None:
    """Return the distance to the path; ``None`` while there is no path to be off from."""
    mission = rt.mission
    if isinstance(mission, RouteMission):
        return abs(mission.guidance.cross_track_error_m) if mission.joined else None
    if mission.profile == FIGHT_MODE_PROFILE or mission.straight_start_time_s is None:
        return None  # Fight Mode chases a point flying ahead; the other profiles climb first
    guidance = mission.guidance
    return abs(guidance.radial_error_m if mission.circle_started else guidance.cross_track_error_m)


def _sample_row(
    rt: Runtime, commands: list[float], delta: list[float], airspeed: float, path_error: float | None
) -> dict[str, object]:
    roll, pitch, heading = (degrees(float(angle)) for angle in rt.x[6:9])
    return {
        "t_s": round(rt.t, 6),
        "north_m": float(rt.x[0]),
        "east_m": float(rt.x[1]),
        "altitude_m": -float(rt.x[2]),
        "airspeed_mps": airspeed,
        "roll_deg": roll,
        "pitch_deg": pitch,
        "heading_deg": heading,
        "airspeed_command_mps": commands[0],
        "altitude_command_m": commands[1],
        "heading_command_deg": commands[2],
        "elevator_rad": delta[0],
        "aileron_rad": delta[1],
        "rudder_rad": delta[2],
        "throttle": delta[3],
        "path_error_m": path_error,
    }


def _checked_waypoints(args: argparse.Namespace) -> list[Waypoint] | None:
    """Return the waypoints of ``route_custom``; end the program when they do not fit the other options."""
    try:
        if args.profile == CUSTOM_ROUTE:
            return parse_waypoints(args.waypoints, closed=not args.open)
        if args.waypoints is not None or args.open:
            raise ValueError(f"waypoints need --profile {CUSTOM_ROUTE}")
    except ValueError as error:
        args.fail(str(error))
    return None


def _fly(args: argparse.Namespace) -> int:
    """Fly once with the corrected default behaviour and print a short summary."""
    mode = resolve_cli_controller(args.controller)
    waypoints = _checked_waypoints(args)
    rt = prepare_runtime(
        profile="loiter_orbit" if args.profile in ROUTES else args.profile,
        controller_mode=mode,
        seed=FLIGHT_SEED,
        checkpoint_in=None,
        training_enabled=mode != FIXED_CONTROLLER_MODE,
        effects={"steady_wind_n": args.wind_n, "steady_wind_e": args.wind_e, "turbulence_std": args.turbulence},
        options=RuntimeOptions(),
    )
    if args.profile in ROUTES:
        rt.select_profile(args.profile, waypoints, closed=not args.open)
    flight = EpisodeRecorder(controller_mode=mode, seed=FLIGHT_SEED, scenario_name="fly", step_log_stride=0)
    path_errors: list[float] = []
    path_start_s = None
    rows: list[dict[str, object]] = []
    diverged = False
    for _ in range(max(1, round(args.duration / rt.P.Ts))):
        try:
            info = rt.step()
        except (FloatingPointError, OverflowError, ValueError) as error:
            if not is_divergence(error):
                raise
            diverged = True
            break
        flight.observe(rt, info)
        path_error = _path_error_m(rt)
        if path_error is not None:
            path_start_s = rt.t if path_start_s is None else path_start_s
            path_errors.append(path_error)
        if args.csv is not None:
            commands, delta = info["commands"].tolist(), info["delta"].tolist()
            rows.append(_sample_row(rt, commands, delta, float(info["Va"]), path_error))

    result = flight.summary(rt, duration_s=args.duration, scenario_description="", finite=not diverged)
    print(f"controller      {mode}")
    print(f"profile         {args.profile}")
    print(f"wind            north {args.wind_n:g}, east {args.wind_e:g}, turbulence {args.turbulence:g} m/s")
    print(f"flown           {rt.t:.1f} s{' (diverged)' if diverged else ''}")
    if args.profile == FIGHT_MODE_PROFILE:
        print("path error      not defined: this profile chases a point that flies ahead")
    elif path_start_s is None:
        print("path error      none yet: the climb to the start of the path is not over")
    else:
        rms = (sum(error * error for error in path_errors) / len(path_errors)) ** 0.5
        print(f"path error      {rms:.1f} m RMS, {max(path_errors):.1f} m max, from {path_start_s:.1f} s on")
        settled = path_errors[-round(SETTLED_S / rt.P.Ts) :]
        if rt.t - path_start_s > 1.5 * SETTLED_S:  # the turn into the circle is over
            print(f"                {sum(settled) / len(settled):.1f} m mean over the last {SETTLED_S:g} s")
    print(f"altitude error  {result.rms_altitude_error_m:.1f} m RMS, climb included")
    print(f"airspeed error  {result.rms_airspeed_error_mps:.1f} m/s RMS")
    print(f"load factor     {result.max_abs_load_factor_nz:.1f} g max")
    if args.csv is not None:
        write_dicts_csv(args.csv, rows)
        print(f"time series     {args.csv}")
    return 1 if diverged else 0


class _FlyHelp(argparse.ArgumentDefaultsHelpFormatter, argparse.RawDescriptionHelpFormatter):
    """Show defaults and keep the lines of the route list."""


def _serve(args: argparse.Namespace) -> int:
    server.main(host=args.host, port=args.port)
    return 0


def build_parser() -> argparse.ArgumentParser:
    """Return the parser of ``uavsim``."""
    parser = argparse.ArgumentParser(prog="uavsim", description="Fixed-wing UAV simulator.")
    commands = parser.add_subparsers(dest="command", required=True, metavar="command")

    serve = commands.add_parser("serve", help="run the simulator behind the web interface")
    serve.add_argument("--host", default=server.DEFAULT_HOST, help="address to listen on (default: this computer only)")
    serve.add_argument("--port", type=int, default=server.DEFAULT_PORT, help="default: %(default)s")
    serve.set_defaults(run=_serve)

    fly = commands.add_parser(
        "fly",
        help="fly once and print a short summary",
        formatter_class=_FlyHelp,
        epilog="routes fixed on the ground:\n"
        + "\n".join(f"  {name:<19} {info.title}: {info.description}" for name, info in ROUTES.items()),
    )
    fly.add_argument(
        "--controller", type=_controller, default=FIXED_CONTROLLER_MODE, help=f"one of {', '.join(CONTROLLER_MODES)}"
    )
    fly.add_argument("--profile", choices=sorted(RUNWAY_START_PROFILES), default="loiter_orbit", help="route to fly")
    fly.add_argument(
        "--waypoints",
        type=_waypoints,
        metavar='"N,E[,H] ..."',
        help=f"3 to 24 points of {CUSTOM_ROUTE} in metres from the runway start, in quotes",
    )
    fly.add_argument("--open", action="store_true", help="do not fly from the last waypoint back to the first")
    fly.add_argument("--wind-n", type=_limited("steady_wind_n"), default=0.0, help="wind towards north, m/s")
    fly.add_argument("--wind-e", type=_limited("steady_wind_e"), default=0.0, help="wind towards east, m/s")
    fly.add_argument("--turbulence", type=_limited("turbulence_std"), default=0.0, help="gust strength, m/s")
    fly.add_argument("--duration", type=float, default=60.0, help="simulated seconds")
    fly.add_argument("--csv", type=Path, help="write every step to this file")
    fly.set_defaults(run=_fly, fail=fly.error)

    # These two have their own parsers; main() hands them over before this parser sees their arguments.
    commands.add_parser("benchmark", help="benchmark of the paper: run, compare, train, eval, batch")
    commands.add_parser("fair-comparison", help="comparison on equal terms: scenarios, check, run, analyse")
    return parser


def main(argv: list[str] | None = None) -> int:
    """Run one command and return its exit code."""
    arguments = sys.argv[1:] if argv is None else argv
    if arguments[:1] == ["benchmark"]:
        benchmark_cli.main(arguments[1:], prog="uavsim benchmark")
        return 0
    if arguments[:1] == ["fair-comparison"]:
        return fair_comparison_cli.main(arguments[1:], prog="uavsim fair-comparison")
    args = build_parser().parse_args(arguments)
    return args.run(args)


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
