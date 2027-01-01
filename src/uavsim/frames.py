"""Telemetry frames streamed to the frontend, one function per frame block.

The block and key names are the WebSocket contract described in
``docs/api-websocket.md``; keep both in step.
"""
from __future__ import annotations

from math import atan2, cos, degrees, pi, sin, sqrt
from typing import Any

import numpy as np

from .atmosphere import AtmosphereSample, sample_atmosphere
from .missions import MISSION_AREA_SIZE_M
from .q_learning import QLearningMetrics
from .runtime import Runtime
from .tecs import TECSState

SIMULATION_FRAME_SCHEMA_VERSION = 1


def wrap_angle_rad(angle_rad: float) -> float:
    """Wrap an angle to [-π, π] for telemetry/display stability."""
    return atan2(sin(angle_rad), cos(angle_rad))


def _flight_phase(altitude_m: float, altitude_state: int) -> str:
    if altitude_state == 1 or altitude_m <= 1.5:
        return "ground_roll"
    return "airborne"


def _flight_mode_label(altitude_state: int) -> str:
    return {
        1: "takeoff",
        2: "climb",
        3: "descend",
        4: "altitude_hold",
    }.get(altitude_state, "airborne")


def build_simulation_frame(
    *,
    rt: Runtime,
    info: dict[str, Any],
    episode: int,
    scenario: str,
    controller: str,
) -> dict[str, Any]:
    """Build one ``simulation_frame`` message from the latest control step.

    Parameters
    ----------
    rt
        Runtime after the step.
    info
        Dictionary returned by :meth:`uavsim.runtime.Runtime.step`.
    episode, scenario, controller
        Labels of the run, copied into the frame.

    Returns
    -------
    dict
        JSON-serialisable frame.
    """
    altitude = -float(rt.x[2])
    atmosphere = info.get("atmosphere", sample_atmosphere(rt.P.rho, altitude, info["Va"]))
    return {
        "type": "simulation_frame",
        "schema_version": SIMULATION_FRAME_SCHEMA_VERSION,
        "timestamp": rt.t,
        "episode": episode,
        "controller": controller,
        "scenario": scenario,
        "profile": rt.profile,
        "uav_state": _uav_state(rt, info, atmosphere),
        "reference_state": _reference_state(rt, info, controller),
        "wing_state": _wing_state(),
        "aero_state": _aero_state(rt, info, atmosphere),
        "control_state": _control_state(info, altitude),
        "rl_metrics": _rl_metrics(info.get("q_learning", QLearningMetrics(enabled=False))),
        "guidance_state": _guidance_state(info),
    }


def _uav_state(rt: Runtime, info: dict[str, Any], atmosphere: AtmosphereSample) -> dict[str, Any]:
    x = rt.x
    return {
        "position": [float(x[0]), float(x[1]), -float(x[2])],
        "attitude": [degrees(float(x[6])), degrees(float(x[7])), degrees(wrap_angle_rad(float(x[8])))],
        "pitch_rate_deg_s": degrees(float(x[10])),
        "airspeed": info["Va"],
        "mach": atmosphere.mach,
        "flight_mode": _flight_mode_label(info["altitude_state"]),
    }


def _reference_state(rt: Runtime, info: dict[str, Any], controller: str) -> dict[str, Any]:
    pn, pe, altitude = float(rt.x[0]), float(rt.x[1]), -float(rt.x[2])
    Va = info["Va"]
    x_command = info["x_command"]
    target_altitude = float(-x_command[2])
    target_airspeed = float(x_command[3])
    reference_position = np.asarray(
        info.get("reference_position", np.array([pn, pe, target_altitude])),
        dtype=float,
    )
    reference_n = float(reference_position[0])
    reference_e = float(reference_position[1])
    reference_altitude = float(reference_position[2])
    horizontal_reference_error = sqrt((pn - reference_n) ** 2 + (pe - reference_e) ** 2)
    distance_to_reference = sqrt(horizontal_reference_error ** 2 + (altitude - reference_altitude) ** 2)
    mission = rt.mission
    config = mission.active_config()
    return {
        "autopilot": controller,
        "target_altitude": target_altitude,
        "altitude_error": target_altitude - altitude,
        "target_airspeed": target_airspeed,
        "airspeed_error": target_airspeed - Va,
        "target_pitch_deg": degrees(float(x_command[7])),
        "target_roll_deg": degrees(float(x_command[6])),
        "target_heading_deg": degrees(float(x_command[8])),
        "target_lateral_offset": 0.0,
        "target_throttle": float(info["delta"][3]),
        "reference_position_n": reference_n,
        "reference_position_e": reference_e,
        "reference_altitude": reference_altitude,
        "horizontal_reference_error": horizontal_reference_error,
        "distance_to_reference": distance_to_reference,
        "distance_error": distance_to_reference,
        "mission_area_size_m": MISSION_AREA_SIZE_M,
        "circle_diameter_m": config.circle_diameter_m,
        "circle_radius_m": config.circle_diameter_m / 2.0,
        "circle_airspeed_mps": config.circle_airspeed_mps,
        "circle_direction": config.circle_direction,
        "circle_start_time_s": max(0.0, rt.t - mission.circle_elapsed_s) if mission.circle_started else 0.0,
        "trajectory_profile": rt.profile,
    }


def _wing_state() -> dict[str, Any]:
    """Rigid-body model: no flexible-wing data. Frontend tolerates zeros."""
    return {
        "tip_deflection": 0.0,
        "max_deflection": 0.0,
        "average_strain": 0.0,
        "twist_angle": 0.0,
        "node_displacements": [0.0, 0.0, 0.0, 0.0, 0.0],
    }


def _flight_path_angle_deg(x: np.ndarray) -> float:
    """Flight-path angle from body velocity + Euler (inertial up positive)."""
    phi, theta, psi = float(x[6]), float(x[7]), float(x[8])
    u, v, w = float(x[3]), float(x[4]), float(x[5])
    cphi, sphi = cos(phi), sin(phi)
    ctheta, stheta = cos(theta), sin(theta)
    cpsi, spsi = cos(psi), sin(psi)
    vn = ctheta * cpsi * u + (sphi * stheta * cpsi - cphi * spsi) * v + (cphi * stheta * cpsi + sphi * spsi) * w
    ve = ctheta * spsi * u + (sphi * stheta * spsi + cphi * cpsi) * v + (cphi * stheta * spsi - sphi * cpsi) * w
    vd = -stheta * u + sphi * ctheta * v + cphi * ctheta * w
    horizontal_speed = max(sqrt(vn * vn + ve * ve), 1e-6)
    return degrees(atan2(-vd, horizontal_speed))


def _aero_state(rt: Runtime, info: dict[str, Any], atmosphere: AtmosphereSample) -> dict[str, Any]:
    wind_body = info["wind_body"]
    wind_body_vec = [float(wind_body[0]), float(wind_body[1]), float(wind_body[2])]
    wind_speed = sqrt(sum(c * c for c in wind_body_vec))
    wind_direction = [c / wind_speed for c in wind_body_vec] if wind_speed > 1e-6 else [0.0, 0.0, 0.0]
    return {
        "wind_speed": wind_speed,
        "wind_direction": wind_direction,
        "wind_body": wind_body_vec,
        "turbulence_intensity": float(min(1.0, rt.wind.turbulence_std)),
        "gust_level": float(
            sqrt(
                rt.wind.gust_body_u ** 2
                + rt.wind.gust_body_v ** 2
                + rt.wind.gust_body_w ** 2
            )
        ),
        "angle_of_attack_deg": degrees(float(info["alpha"])),
        "sideslip_deg": degrees(float(info["beta"])),
        "flight_path_angle_deg": _flight_path_angle_deg(rt.x),
        "load_factor_nz": float(info.get("load_factor_nz", 1.0)),
        "density_kg_m3": atmosphere.density_kg_m3,
        "dynamic_pressure_pa": atmosphere.dynamic_pressure_pa,
        "speed_of_sound_mps": atmosphere.speed_of_sound_mps,
    }


def _actuator_channels(surfaces: np.ndarray) -> list[float]:
    """Map ``[elevator, aileron, rudder, throttle]`` to the visual model's five channels."""
    delta_e, delta_a, delta_r, delta_t = (float(value) for value in surfaces[:4])
    return [
        degrees(delta_a),
        -degrees(delta_a),
        degrees(delta_e),
        degrees(delta_r),
        delta_t * 100.0,
    ]


def _control_state(info: dict[str, Any], altitude: float) -> dict[str, Any]:
    delta = info["delta"]
    delta_e, delta_a, delta_r, delta_t = (float(delta[0]), float(delta[1]), float(delta[2]), float(delta[3]))
    target_roll_rad = float(info["x_command"][6])
    tecs_state = info.get("tecs", TECSState())
    saturation_ratio = min(
        1.0,
        max(
            abs(delta_e) / (45.0 * pi / 180.0),
            abs(delta_a) / (45.0 * pi / 180.0),
            abs(delta_r) / (30.0 * pi / 180.0),
            abs(delta_t),
        ),
    )
    roll_command_saturation_ratio = min(1.0, abs(target_roll_rad) / (45.0 * pi / 180.0))
    return {
        "control_energy": delta_e * delta_e + delta_a * delta_a + delta_r * delta_r + delta_t * 0.1,
        "actuator_commands": _actuator_channels(delta),
        "actuator_commanded": _actuator_channels(info.get("delta_cmd", delta)),
        "saturation_ratio": saturation_ratio,
        "roll_command_saturation_ratio": roll_command_saturation_ratio,
        "guidance_saturation_ratio": max(saturation_ratio, roll_command_saturation_ratio),
        "aileron_deflection": {"left": degrees(delta_a), "right": -degrees(delta_a)},
        "elevator_deflection": degrees(delta_e),
        "rudder_deflection": degrees(delta_r),
        "flap_deflection": {"left": 0.0, "right": 0.0},
        "spoiler_deployment": {"left": 0.0, "right": 0.0},
        "throttle": delta_t,
        "flight_phase": _flight_phase(altitude, info["altitude_state"]),
        "tecs_total_energy_error": float(tecs_state.total_energy_error),
        "tecs_balance_energy_error": float(tecs_state.balance_energy_error),
        "tecs_throttle_command": float(tecs_state.throttle_command),
        "tecs_pitch_command_rad": float(tecs_state.pitch_command_rad),
        "tecs_elevator_bias_rad": float(tecs_state.elevator_bias_rad),
    }


def _rl_metrics(metrics: QLearningMetrics) -> dict[str, Any]:
    """Supervisor diagnostics; the fixed autopilot reports zeros."""
    return {
        "method": str(metrics.method),
        "reward": float(metrics.reward),
        "episode_return": float(metrics.episode_return),
        "td_error": float(metrics.td_error),
        "policy_entropy": float(metrics.policy_entropy),
        "safety_violations": int(metrics.safety_violations),
        "action_index": int(metrics.action_index),
        "enabled": bool(metrics.enabled),
        "epsilon": float(metrics.epsilon),
        "explored": bool(metrics.explored),
        "q_state": list(metrics.q_state) if metrics.q_state is not None else None,
        "q_value": float(metrics.q_value),
        "max_next_q": float(metrics.max_next_q),
        "updates": int(metrics.updates),
        "residual_active": bool(metrics.residual_active),
        "hard_condition_score": float(metrics.hard_condition_score),
        "hjb_value": float(metrics.hjb_value),
        "hjb_advantage": float(metrics.hjb_advantage),
        "hjb_stage_cost": float(metrics.hjb_stage_cost),
        "shield_active": bool(metrics.shield_active),
        "candidate_count": int(metrics.candidate_count),
        "load_factor_nz": float(metrics.load_factor_nz),
        "safety_risk_score": float(metrics.safety_risk_score),
    }


def _guidance_state(info: dict[str, Any]) -> dict[str, Any]:
    return {
        "cross_track_error_m": float(info.get("guidance_cross_track_error_m", 0.0)),
        "radial_error_m": float(info.get("guidance_radial_error_m", 0.0)),
        "lookahead_m": float(info.get("guidance_lookahead_m", 0.0)),
        "bearing_error_rad": float(info.get("guidance_bearing_error_rad", 0.0)),
        "lateral_accel_mps2": float(info.get("guidance_lateral_accel_mps2", 0.0)),
        "roll_command_rad": float(info.get("guidance_roll_command_rad", 0.0)),
    }
