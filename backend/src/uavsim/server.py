"""FastAPI WebSocket bridge exposing the converted UAV Simulink autopilot.

The bridge wraps :mod:`uavsim` (a direct Python port of the MATLAB/Simulink
``mavsim_auto`` autopilot) and streams telemetry frames to the React/Three.js
frontend that visualises the SAAB Gripen model.

This module holds the transport only. The simulation lives in
:mod:`uavsim.runtime`, the missions in :mod:`uavsim.missions`, the wind settings
in :mod:`uavsim.disturbance`, the controller modes in :mod:`uavsim.modes` and the
frame contract in :mod:`uavsim.frames`; the names below are re-exported so that
``from uavsim.server import ...`` keeps working.
"""
from __future__ import annotations

import asyncio
import logging
import time
from json import JSONDecodeError
from typing import Any

import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

from uavsim.disturbance import WindConfig, apply_effects
from uavsim.frames import SIMULATION_FRAME_SCHEMA_VERSION, build_simulation_frame, wrap_angle_rad
from uavsim.missions import (
    CIRCLE_PROFILE_CONFIG,
    CRUISE_AIRSPEED_MPS,
    FIGHT_MODE_PROFILE,
    TAKEOFF_PROFILES,
    TRAJECTORY_PROFILES,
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
# asyncio.TimeoutError is an alias for the built-in TimeoutError on Python 3.11+
# but they are distinct on 3.10 (our declared floor). Catch both.
_WAIT_FOR_TIMEOUT_ERRORS: tuple[type[BaseException], ...] = (
    asyncio.TimeoutError,
    TimeoutError,
)

app = FastAPI(title="UAV Simulink Autopilot Backend", version="0.0.0")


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
        if not isinstance(profile, str) or profile not in TRAJECTORY_PROFILES:
            raise ValueError(f"Unsupported trajectory profile: {profile}")
        next_profile = profile
    profile_changed = next_profile != rt.profile
    scenario_requested = command.get("scenario")
    if scenario_requested is not None and scenario_requested != next_profile:
        raise ValueError(f"Scenario must match active profile: {scenario_requested} != {next_profile}")
    scenario = next_profile

    effects = command.get("effects")

    # All schema/provenance checks above must pass before mutating runtime
    # state. This keeps rejected WebSocket commands from partially changing
    # profile or wind settings.
    rt.profile = next_profile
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


@app.websocket("/ws/uav-digital-twin")
async def uav_digital_twin_socket(websocket: WebSocket) -> None:
    """Run one simulation per connection: poll commands, step, stream frames at 10 Hz."""
    await websocket.accept()
    rt = Runtime.create()
    episode = 1
    scenario = rt.profile
    controller = FIXED_CONTROLLER_MODE
    running = True
    last_frame_time = -float("inf")
    next_pass = time.monotonic()
    try:
        while True:
            try:
                command = await asyncio.wait_for(websocket.receive_json(), timeout=0.001)
                running, episode, scenario, controller = _handle_command(rt, command, running)
            except _WAIT_FOR_TIMEOUT_ERRORS:
                pass
            except JSONDecodeError:
                logger.warning("Received non-JSON websocket payload; ignoring frame.")
            except (TypeError, ValueError) as exc:
                logger.warning("Rejected websocket command (%s); continuing stream.", exc)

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
    except WebSocketDisconnect:
        return


def main() -> None:
    """Serve the app on port 8000 of every interface."""
    uvicorn.run("uavsim.server:app", host="0.0.0.0", port=8000, reload=False)


if __name__ == "__main__":  # pragma: no cover
    main()
