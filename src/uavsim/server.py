"""FastAPI WebSocket bridge exposing the converted UAV Simulink autopilot.

The bridge wraps :mod:`uavsim` (a direct Python port of the MATLAB/Simulink
``mavsim_auto`` autopilot) and streams telemetry frames to the React/Three.js
frontend in ``web/``.

This module holds the transport only. The simulation lives in
:mod:`uavsim.runtime`, the missions in :mod:`uavsim.missions`, the wind settings
in :mod:`uavsim.disturbance`, the controller modes in :mod:`uavsim.modes` and the
frame contract in :mod:`uavsim.frames`; the names below are re-exported so that
``from uavsim.server import ...`` keeps working.
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from collections.abc import AsyncIterator
from typing import Any

import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

from uavsim.disturbance import WindConfig, apply_effects
from uavsim.frames import SIMULATION_FRAME_SCHEMA_VERSION, build_simulation_frame, wrap_angle_rad
from uavsim.missions import (
    CIRCLE_PROFILE_CONFIG,
    CRUISE_AIRSPEED_MPS,
    FIGHT_MODE_PROFILE,
    RUNWAY_START_PROFILES,
    TAKEOFF_PROFILES,
    TRAJECTORY_PROFILES,
    RouteMission,
    circle_heading_command,
    mission_circle_commands,
    reference_commands,
    takeoff_altitude_command,
    takeoff_speed_command,
)
from uavsim.modes import (
    FIXED_CONTROLLER_MODE,
    Q_LEARNING_CONTROLLER_MODE,
    RESIDUAL_CONTROLLER_MODES,
    SHARQ_HJB_CONTROLLER_MODE,
    resolve_websocket_controller,
)
from uavsim.routes import CUSTOM_ROUTE, Waypoint, parse_waypoints
from uavsim.runtime import Runtime

__all__ = [
    "CIRCLE_PROFILE_CONFIG",
    "CRUISE_AIRSPEED_MPS",
    "FIGHT_MODE_PROFILE",
    "FIXED_CONTROLLER_MODE",
    "Q_LEARNING_CONTROLLER_MODE",
    "RESIDUAL_CONTROLLER_MODES",
    "SHARQ_HJB_CONTROLLER_MODE",
    "SIMULATION_FRAME_SCHEMA_VERSION",
    "TAKEOFF_PROFILES",
    "TRAJECTORY_PROFILES",
    "WEBSOCKET_FRAME_INTERVAL_S",
    "Runtime",
    "WindConfig",
    "_handle_command",
    "app",
    "apply_effects",
    "build_simulation_frame",
    "circle_heading_command",
    "health",
    "main",
    "mission_circle_commands",
    "reference_commands",
    "takeoff_altitude_command",
    "takeoff_speed_command",
    "uav_digital_twin_socket",
    "wrap_angle_rad",
]

logger = logging.getLogger(__name__)

WEBSOCKET_FRAME_INTERVAL_S = 0.10
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8000


def warm_up() -> None:
    """Compute what a flight needs once per process.

    All streams share one thread: done during a flight, this would freeze every
    one of them for seconds.
    """
    Runtime.create().sharq_hjb_learner.value_table()


@contextlib.asynccontextmanager
async def _lifespan(_app: FastAPI) -> AsyncIterator[None]:
    warm_up()
    yield


app = FastAPI(title="UAV Simulink Autopilot Backend", version="0.1.0", lifespan=_lifespan)


@app.get("/health")
def health() -> dict[str, str]:
    # A docstring here would become the public OpenAPI description.
    return {"status": "ok"}


def _handle_command(rt: Runtime, command: Any, running: bool = True) -> tuple[bool, int, str, str]:
    """Mutate the runtime according to a frontend command. Returns updated flags.

    Non-object JSON payloads are valid WebSocket messages but invalid commands;
    reject them explicitly so one malformed client frame cannot tear down the
    stream. ``configure`` preserves the current run/pause state, and a command
    without ``controller`` preserves the current controller.

    Parameters
    ----------
    rt
        Runtime of this connection; left untouched when the command is rejected.
    command
        Decoded JSON payload.
    running
        Whether the stream is running now.

    Returns
    -------
    tuple
        ``(running, episode, scenario, controller)`` for the next frames.

    Raises
    ------
    ValueError
        If the payload is not an object or names something unsupported.
    """
    if not isinstance(command, dict):
        # ValueError (not TypeError) is this function's documented rejection contract.
        raise ValueError("WebSocket command must be a JSON object")

    episode = int(command.get("episode", 1))
    controller = resolve_websocket_controller(str(command.get("controller", rt.controller_mode)))

    command_name = str(command.get("command", "start"))
    if command_name not in {"configure", "pause", "reset", "start", "stop"}:
        raise ValueError(f"Unsupported WebSocket command: {command_name}")

    profile = command.get("profile")
    next_profile = rt.profile
    if profile is not None:
        if not isinstance(profile, str) or profile not in RUNWAY_START_PROFILES:
            raise ValueError(f"Unsupported trajectory profile: {profile}")
        next_profile = profile
    waypoints, closed = _custom_route(rt, command, next_profile)
    profile_changed = next_profile != rt.profile or waypoints is not None
    scenario_requested = command.get("scenario")
    if scenario_requested is not None and scenario_requested != next_profile:
        raise ValueError(f"Scenario must match active profile: {scenario_requested} != {next_profile}")
    scenario = next_profile

    effects = command.get("effects")

    # All schema/provenance checks above must pass before mutating runtime
    # state. This keeps rejected WebSocket commands from partially changing
    # profile or wind settings.
    if profile_changed:
        rt.select_profile(next_profile, waypoints, closed=closed)
    rt.controller_mode = controller
    if isinstance(effects, dict):
        apply_effects(rt.wind, effects)

    if command_name == "reset" or profile_changed:
        # A trajectory profile also defines the initial condition envelope.
        # Switching into a runway-takeoff mission from a live cruise state must
        # not reuse the old 200 m/s trim state, otherwise the first takeoff
        # frame starts airborne/high-speed instead of at rest on the runway.
        rt.reset()
    if command_name in {"reset", "start"}:
        running = True
    elif command_name in {"pause", "stop"}:
        running = False
    return running, episode, scenario, controller


def _custom_route(rt: Runtime, command: dict[str, Any], profile: str) -> tuple[list[Waypoint] | None, bool]:
    """Return the waypoints of a command and whether they close a loop; ``None`` when they bring nothing new."""
    if profile != CUSTOM_ROUTE:
        return None, True
    current = rt.mission.route if isinstance(rt.mission, RouteMission) and rt.profile == CUSTOM_ROUTE else None
    raw = command.get("waypoints")
    if raw is None:
        if current is None:
            raise ValueError(f"{CUSTOM_ROUTE} needs waypoints")
        return None, True
    closed = command.get("closed", True)
    if not isinstance(closed, bool):
        raise ValueError("closed must be true or false")
    waypoints = parse_waypoints(raw, closed=closed)
    if current is not None and (current.waypoints, current.closed) == (tuple(waypoints), closed):
        return None, True
    return waypoints, closed


async def _read_commands(websocket: WebSocket, commands: asyncio.Queue[str]) -> None:
    """Queue the client's messages until it leaves.

    A reader of its own: a receive that is cancelled by a timeout can lose the
    message that just arrived.
    """
    while True:
        try:
            commands.put_nowait(await websocket.receive_text())
        except KeyError:
            logger.warning("Received a binary websocket payload; ignoring it.")


@app.websocket("/ws/uav-digital-twin")
async def uav_digital_twin_socket(websocket: WebSocket) -> None:
    """Run one simulation per connection: poll commands, step, stream frames at 10 Hz.

    The start of a flight along a ground-fixed route is announced by one
    ``route`` message, sent before the first frame of that flight.
    """
    await websocket.accept()
    rt = Runtime.create()
    episode = 1
    scenario = rt.profile
    controller = FIXED_CONTROLLER_MODE
    running = True
    last_frame_time = -float("inf")
    announced_reset = rt.resets
    next_pass = time.monotonic()
    commands: asyncio.Queue[str] = asyncio.Queue()
    reader = asyncio.create_task(_read_commands(websocket, commands))
    try:
        while not reader.done():
            while not commands.empty():
                try:
                    command = json.loads(commands.get_nowait())
                    running, episode, scenario, controller = _handle_command(rt, command, running)
                except json.JSONDecodeError:
                    logger.warning("Received non-JSON websocket payload; ignoring frame.")
                except (TypeError, ValueError) as exc:
                    logger.warning("Rejected websocket command (%s); continuing stream.", exc)

            if rt.resets != announced_reset:
                announced_reset = rt.resets
                if isinstance(rt.mission, RouteMission):
                    await websocket.send_json(rt.mission.route.message())
            if rt.t < last_frame_time:  # a reset restarted the simulation time
                last_frame_time = -float("inf")
            if running:
                try:
                    info = rt.step()
                    if rt.t - last_frame_time >= WEBSOCKET_FRAME_INTERVAL_S:
                        frame = build_simulation_frame(
                            rt=rt,
                            info=info,
                            episode=episode,
                            scenario=scenario,
                            controller=controller,
                        )
                        await websocket.send_json(frame)
                        last_frame_time = rt.t
                except (WebSocketDisconnect, ConnectionError):
                    raise
                except Exception:
                    logger.exception("Simulation step failed; pausing stream.")
                    running = False
            # Pace against the clock; a pass that took too long is not caught up later.
            now = time.monotonic()
            next_pass = max(next_pass + rt.P.Ts, now)
            await asyncio.sleep(next_pass - now)
    except (WebSocketDisconnect, ConnectionError):
        pass
    finally:
        reader.cancel()
        with contextlib.suppress(asyncio.CancelledError, WebSocketDisconnect, RuntimeError):
            await reader


def main(host: str = DEFAULT_HOST, port: int = DEFAULT_PORT) -> None:
    """Serve the app; by default only this computer can reach it."""
    uvicorn.run("uavsim.server:app", host=host, port=port, reload=False)


if __name__ == "__main__":  # pragma: no cover
    main()
