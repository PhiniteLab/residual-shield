"""Result rows of an offline episode and the recorder that fills them."""
from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

import numpy as np

from ..modes import ControllerMode
from ..runtime import Runtime


@dataclass(frozen=True)
class EpisodeSummary:
    """Scalar metrics of one episode; one CSV row."""

    profile: str
    controller_mode: ControllerMode
    seed: int
    duration_s: float
    steps: int
    rms_altitude_error_m: float
    rms_airspeed_error_mps: float
    rms_reference_error_m: float
    mean_reference_error_m: float
    max_reference_error_m: float
    control_energy_integral: float
    saturation_time_fraction: float
    min_airspeed_after_10s_mps: float
    max_abs_roll_rad: float
    max_abs_pitch_rad: float
    max_abs_load_factor_nz: float
    mean_abs_load_factor_nz: float
    safety_time_fraction: float
    safety_violations: int
    q_episode_return: float
    q_table_size: int
    q_updates: int
    finite: bool
    scenario_name: str = "default"
    scenario_description: str = ""
    target_altitude_m: float = 0.0
    circle_diameter_m: float = 0.0
    circle_airspeed_mps: float = 0.0
    circle_direction: int = 1
    steady_wind_n: float = 0.0
    steady_wind_e: float = 0.0
    steady_wind_d: float = 0.0
    gust_body_u: float = 0.0
    gust_body_v: float = 0.0
    gust_body_w: float = 0.0
    turbulence_std: float = 0.0
    residual_active_fraction: float = 0.0
    mean_hard_condition_score: float = 0.0
    mean_hjb_value: float = 0.0
    mean_hjb_advantage: float = 0.0
    mean_hjb_stage_cost: float = 0.0
    shield_active_fraction: float = 0.0
    mean_candidate_count: float = 0.0

    def to_dict(self) -> dict[str, float | int | str | bool]:
        return asdict(self)


@dataclass(frozen=True)
class StepRecord:
    """Sampled values of one control step; one JSONL row."""

    profile: str
    controller_mode: ControllerMode
    seed: int
    t_s: float
    altitude_error_m: float
    airspeed_error_mps: float
    reference_error_m: float
    control_energy: float
    saturation_ratio: float
    roll_rad: float
    pitch_rad: float
    reward: float
    episode_return: float
    td_error: float
    action_index: int
    epsilon: float
    explored: bool
    q_state: str
    q_value: float
    max_next_q: float
    safety_violation: int
    scenario_name: str = "default"
    method: str = ""
    residual_active: bool = False
    hard_condition_score: float = 0.0
    hjb_value: float = 0.0
    hjb_advantage: float = 0.0
    hjb_stage_cost: float = 0.0
    shield_active: bool = False
    candidate_count: int = 0
    load_factor_nz: float = 1.0
    safety_risk_score: float = 0.0

    def to_dict(self) -> dict[str, float | int | str | bool]:
        return asdict(self)


def _rms(values: list[float]) -> float:
    if not values:
        return float("nan")
    arr = np.asarray(values, dtype=float)
    return float(np.sqrt(np.mean(arr * arr)))


def _mean(values: list[float]) -> float:
    if not values:
        return 0.0
    return float(np.mean(np.asarray(values, dtype=float)))


class EpisodeRecorder:
    """Accumulate the metrics of one episode, step by step.

    Call :meth:`observe` after every finite :meth:`Runtime.step`, then
    :meth:`summary` once.

    Parameters
    ----------
    controller_mode, seed, scenario_name
        Labels written into every row.
    step_log_stride
        Keep every n-th step in :attr:`rows`; 0 keeps none.
    """

    def __init__(
        self,
        *,
        controller_mode: ControllerMode,
        seed: int,
        scenario_name: str,
        step_log_stride: int,
    ) -> None:
        self.controller_mode: ControllerMode = controller_mode
        self.seed = int(seed)
        self.scenario_name = scenario_name
        self.step_log_stride = step_log_stride
        self.rows: list[StepRecord] = []
        self._altitude_errors: list[float] = []
        self._airspeed_errors: list[float] = []
        self._reference_errors: list[float] = []
        self._control_energy = 0.0
        self._saturation_steps = 0
        self._safety_violations = 0
        self._min_airspeed_after_10s = float("inf")
        self._max_abs_roll = 0.0
        self._max_abs_pitch = 0.0
        self._max_abs_load = 0.0
        self._abs_loads: list[float] = []
        self._residual_active_steps = 0
        self._shield_active_steps = 0
        self._hard_condition_scores: list[float] = []
        self._hjb_values: list[float] = []
        self._hjb_advantages: list[float] = []
        self._hjb_stage_costs: list[float] = []
        self._candidate_counts: list[float] = []

    def observe(self, rt: Runtime, info: dict[str, Any]) -> None:
        """Add one step; ``info`` is what :meth:`Runtime.step` just returned."""
        index = len(self._reference_errors)
        commands = np.asarray(info["commands"], dtype=float)
        delta = np.asarray(info["delta"], dtype=float)
        metrics = info["q_learning"]
        altitude_m = -float(rt.x[2])
        va = float(info["Va"])
        roll, pitch = float(rt.x[6]), float(rt.x[7])

        altitude_error = float(commands[1]) - altitude_m
        airspeed_error = float(commands[0]) - va
        reference_error = rt.mission.reference_error_m(rt.x)
        self._altitude_errors.append(altitude_error)
        self._airspeed_errors.append(airspeed_error)
        self._reference_errors.append(reference_error)

        control_energy = float(np.dot(delta, delta))
        self._control_energy += control_energy * rt.P.Ts
        saturation_ratio = rt.actuators.saturation_ratio()
        self._saturation_steps += int(saturation_ratio > 0.98)

        load_factor_nz = float(info.get("load_factor_nz", 1.0))
        abs_load = abs(load_factor_nz)
        self._max_abs_load = max(self._max_abs_load, abs_load)
        self._abs_loads.append(abs_load)
        airborne_envelope = float(rt.t) > 2.0 and altitude_m > 5.0
        safety_violation = int(airborne_envelope and (abs_load > 6.0 or saturation_ratio > 0.98))
        self._safety_violations += safety_violation

        self._residual_active_steps += int(metrics.residual_active)
        self._shield_active_steps += int(metrics.shield_active)
        self._hard_condition_scores.append(float(metrics.hard_condition_score))
        self._hjb_values.append(float(metrics.hjb_value))
        self._hjb_advantages.append(float(metrics.hjb_advantage))
        self._hjb_stage_costs.append(float(metrics.hjb_stage_cost))
        self._candidate_counts.append(float(metrics.candidate_count))

        if index * rt.P.Ts > 10.0:
            self._min_airspeed_after_10s = min(self._min_airspeed_after_10s, va)
        self._max_abs_roll = max(self._max_abs_roll, abs(roll))
        self._max_abs_pitch = max(self._max_abs_pitch, abs(pitch))

        if self.step_log_stride > 0 and index % self.step_log_stride == 0:
            self.rows.append(
                StepRecord(
                    profile=rt.profile,
                    controller_mode=self.controller_mode,
                    seed=self.seed,
                    t_s=float(rt.t),
                    altitude_error_m=altitude_error,
                    airspeed_error_mps=airspeed_error,
                    reference_error_m=reference_error,
                    control_energy=control_energy,
                    saturation_ratio=float(saturation_ratio),
                    roll_rad=roll,
                    pitch_rad=pitch,
                    reward=float(metrics.reward),
                    episode_return=float(metrics.episode_return),
                    td_error=float(metrics.td_error),
                    action_index=int(metrics.action_index),
                    epsilon=float(metrics.epsilon),
                    explored=bool(metrics.explored),
                    q_state=",".join(map(str, metrics.q_state)) if metrics.q_state is not None else "",
                    q_value=float(metrics.q_value),
                    max_next_q=float(metrics.max_next_q),
                    safety_violation=safety_violation,
                    scenario_name=self.scenario_name,
                    method=str(metrics.method),
                    residual_active=bool(metrics.residual_active),
                    hard_condition_score=float(metrics.hard_condition_score),
                    hjb_value=float(metrics.hjb_value),
                    hjb_advantage=float(metrics.hjb_advantage),
                    hjb_stage_cost=float(metrics.hjb_stage_cost),
                    shield_active=bool(metrics.shield_active),
                    candidate_count=int(metrics.candidate_count),
                    load_factor_nz=load_factor_nz,
                    safety_risk_score=float(metrics.safety_risk_score),
                )
            )

    def summary(self, rt: Runtime, *, duration_s: float, scenario_description: str, finite: bool) -> EpisodeSummary:
        """Reduce the observed steps to one row.

        Parameters
        ----------
        rt
            Runtime at the end of the episode.
        duration_s
            Requested duration; the row's ``steps`` counts what really ran.
        scenario_description
            Free text copied into the row.
        finite
            False when the episode stopped at a non-finite state.
        """
        steps = len(self._reference_errors)
        reference_errors = np.asarray(self._reference_errors or [float("nan")], dtype=float)
        min_airspeed = self._min_airspeed_after_10s
        if min_airspeed == float("inf"):
            min_airspeed = float("nan")
        config = rt.mission.active_config()
        supervisor = rt.active_supervisor
        return EpisodeSummary(
            profile=rt.profile,
            controller_mode=self.controller_mode,
            seed=self.seed,
            duration_s=float(duration_s),
            steps=steps,
            rms_altitude_error_m=_rms(self._altitude_errors),
            rms_airspeed_error_mps=_rms(self._airspeed_errors),
            rms_reference_error_m=_rms(self._reference_errors),
            mean_reference_error_m=float(np.mean(reference_errors)),
            max_reference_error_m=float(np.max(reference_errors)),
            control_energy_integral=float(self._control_energy),
            saturation_time_fraction=float(self._saturation_steps / max(steps, 1)),
            min_airspeed_after_10s_mps=float(min_airspeed),
            max_abs_roll_rad=float(self._max_abs_roll),
            max_abs_pitch_rad=float(self._max_abs_pitch),
            max_abs_load_factor_nz=float(self._max_abs_load),
            mean_abs_load_factor_nz=_mean(self._abs_loads),
            safety_time_fraction=float(self._safety_violations / max(steps, 1)),
            safety_violations=int(self._safety_violations),
            q_episode_return=float(supervisor.episode_return) if supervisor is not None else 0.0,
            q_table_size=len(supervisor.q) if supervisor is not None else 0,
            q_updates=int(supervisor.updates) if supervisor is not None else 0,
            finite=finite,
            scenario_name=self.scenario_name,
            scenario_description=scenario_description,
            target_altitude_m=float(config.target_altitude_m),
            circle_diameter_m=float(config.circle_diameter_m),
            circle_airspeed_mps=float(config.circle_airspeed_mps),
            circle_direction=int(config.circle_direction),
            steady_wind_n=float(rt.wind.steady_n),
            steady_wind_e=float(rt.wind.steady_e),
            steady_wind_d=float(rt.wind.steady_d),
            gust_body_u=float(rt.wind.gust_body_u),
            gust_body_v=float(rt.wind.gust_body_v),
            gust_body_w=float(rt.wind.gust_body_w),
            turbulence_std=float(rt.wind.turbulence_std),
            residual_active_fraction=float(self._residual_active_steps / max(steps, 1)),
            mean_hard_condition_score=_mean(self._hard_condition_scores),
            mean_hjb_value=_mean(self._hjb_values),
            mean_hjb_advantage=_mean(self._hjb_advantages),
            mean_hjb_stage_cost=_mean(self._hjb_stage_costs),
            shield_active_fraction=float(self._shield_active_steps / max(steps, 1)),
            mean_candidate_count=_mean(self._candidate_counts),
        )
