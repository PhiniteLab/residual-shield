"""Fly your own policy: what it sees, what it may change, and how to attach it to a flight.

A policy is any callable that takes one observation and returns one action.

Observation: 16 numbers in [-1, 1], in the order of :data:`OBSERVATION_NAMES`.
Each is a measured value divided by its scale in :data:`OBSERVATION_SCALES` and
clipped. Errors are "measured minus wanted"; right and up are positive.

Action: three numbers in [-1, 1] that shift the commanded airspeed, altitude and
heading by up to :data:`RESIDUAL_LIMITS`. The autopilot keeps flying the
aircraft; all zeros leave its commands untouched, bit for bit.

The policy decides ten times per second; its action holds in between.
"""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import replace
from math import atan2, cos, degrees, radians, sin
from typing import Any

import numpy as np
from numpy.typing import ArrayLike

from .fair_comparison.design import ARMS, DURATION_S, Scenario
from .fair_comparison.flight import RunResult, prepare, score
from .forces_moments import air_data
from .guidance import wrap_deg
from .modes import Q_LEARNING_CONTROLLER_MODE
from .q_learning import ACTIONS, QLearningMetrics, TabularQLearningSupervisor
from .rotations import R_b_to_v
from .runtime import Runtime

Policy = Callable[[np.ndarray], ArrayLike]

SAMPLES_PER_DECISION = 10  # autopilot samples of 0.01 s
RESIDUAL_LIMITS = np.array([2.0, 10.0, 3.0])  # airspeed m/s, altitude m, heading deg
DISCRETE_ACTIONS = np.array(ACTIONS) / RESIDUAL_LIMITS
"""The seven residuals of the published supervisors, as actions; the first is zero."""

OBSERVATION_SCALES: dict[str, float] = {
    "path_error": 25.0,  # m, to the right of the path
    "track_angle_sin": 1.0,  # ground track against the path direction
    "track_angle_cos": 1.0,
    "crab_angle": 45.0,  # deg, nose against the ground track
    "tailwind": 20.0,  # m/s, ground speed minus airspeed
    "airspeed_error": 15.0,  # m/s
    "altitude_error": 20.0,  # m
    "climb_rate": 10.0,  # m/s
    "roll": 90.0,  # deg
    "pitch": 45.0,  # deg
    "roll_rate": 4.0,  # rad/s
    "pitch_rate": 1.0,  # rad/s
    "yaw_rate": 2.0,  # rad/s
    "turn_curvature": 0.01,  # 1/m, one over the radius of the circle; right turns are positive
    "straight_left": 300.0,  # m until the circle starts; 0 on the circle
    "actuator_use": 1.0,  # largest deflection as a fraction of its limit
}
OBSERVATION_NAMES = tuple(OBSERVATION_SCALES)
_SCALES = np.array(list(OBSERVATION_SCALES.values()))

# The published supervisors keep the supervised command in the same range.
_LOWEST_COMMAND = np.array([20.0, 0.0])
_HIGHEST_COMMAND = np.array([140.0, 450.0])


def as_action(action: ArrayLike) -> np.ndarray:
    """Return a valid action, clipped to [-1, 1]; raise ``ValueError`` for anything but three numbers."""
    values = np.asarray(action, dtype=float)
    if values.shape != (3,) or not np.isfinite(values).all():
        raise ValueError(f"an action is three numbers (airspeed, altitude, heading), not {action!r}")
    return np.clip(values, -1.0, 1.0)


class PolicySupervisor(TabularQLearningSupervisor):
    """Lets a policy take the place of the Q-learning supervisor of one runtime.

    Only the runtime calls it; use :func:`attach_policy`. ``residual`` is the
    shift in force, in m/s, m and degrees.
    """

    def __init__(self, rt: Runtime, policy: Policy) -> None:
        super().__init__()
        self.rt = rt
        self.policy = policy
        self.reset()

    def reset(self) -> None:
        """Forget the running flight. The memory of the policy itself, if it has one, is yours to reset."""
        super().reset()
        self.residual = np.zeros(3)
        self._samples = 0
        self._commanded_airspeed = 0.0
        self._measured_airspeed: float | None = None

    @property
    def airspeed_mps(self) -> float:
        """Airspeed after the last sample; before the first one it contains the steady wind only."""
        if self._measured_airspeed is None:
            wind = self.rt.wind
            steady = np.array([wind.steady_n, wind.steady_e, wind.steady_d, 0.0, 0.0, 0.0])
            return float(air_data(self.rt.x, steady, self.rt.P, exact_source=True)[0])
        return self._measured_airspeed

    def observe(self, nominal: np.ndarray) -> np.ndarray:
        """Return the observation for the current state and the autopilot's own command ``nominal``."""
        x = self.rt.x
        mission = self.rt.mission
        guidance = mission.guidance
        config = mission.active_config()
        north, east, down = R_b_to_v(x[6], x[7], x[8]) @ x[3:6]
        track_deg = degrees(atan2(east, north))
        path_deg = guidance.heading_deg - degrees(guidance.bearing_error_rad)
        track_angle = radians(track_deg - path_deg)
        if mission.circle_started:
            straight_left = 0.0
        else:
            straight_left = (
                mission.straight_length_m
                - (x[0] - (mission.straight_start_n or 0.0)) * mission.straight_unit_n
                - (x[1] - (mission.straight_start_e or 0.0)) * mission.straight_unit_e
            )
        airspeed = self.airspeed_mps
        values = np.array(
            [
                # One of the two is always zero; outside a right turn means left of the path.
                guidance.cross_track_error_m - config.circle_direction * guidance.radial_error_m,
                sin(track_angle),
                cos(track_angle),
                wrap_deg(degrees(x[8]) - track_deg),
                np.hypot(north, east) - airspeed,
                airspeed - nominal[0],
                -x[2] - nominal[1],
                -down,
                wrap_deg(degrees(x[6])),
                degrees(x[7]),
                x[9],
                x[10],
                x[11],
                config.circle_direction * 2.0 / config.circle_diameter_m,
                straight_left,
                self.rt.actuators.saturation_ratio(),
            ]
        )
        return np.clip(values / _SCALES, -1.0, 1.0).astype(np.float32)

    def begin_step(self, commands: np.ndarray, **_inputs: Any) -> tuple[np.ndarray, QLearningMetrics]:
        """Shift the autopilot's command; ask the policy when its last action has expired."""
        if self._samples % SAMPLES_PER_DECISION == 0:
            try:
                self.residual = as_action(self.policy(self.observe(commands))) * RESIDUAL_LIMITS
            except (ArithmeticError, ValueError) as error:
                # Left alone, these would be scored as a diverged flight.
                raise RuntimeError("the policy failed or returned a wrong action") from error
        self._samples += 1
        active = bool(self.residual.any())
        if active:
            commands = commands + self.residual
            commands[:2] = np.clip(commands[:2], _LOWEST_COMMAND, _HIGHEST_COMMAND)
            commands[2] = wrap_deg(commands[2])
        self._commanded_airspeed = float(commands[0])
        self.metrics = QLearningMetrics(method="policy", enabled=True, residual_active=active)
        return commands, self.metrics

    def end_step(self, *, airspeed_error: float, **_inputs: Any) -> QLearningMetrics:
        """Keep the airspeed measured after the sample; a policy does not learn here."""
        self._measured_airspeed = self._commanded_airspeed - airspeed_error
        return self.metrics


def attach_policy(rt: Runtime, policy: Policy) -> PolicySupervisor:
    """Let ``policy`` supervise ``rt`` from its next step on.

    Works with every runtime. The path entries of the observation mean
    something once the mission follows a line or a circle; in a climb and in
    Fight Mode they do not.
    """
    supervisor = PolicySupervisor(rt, policy)
    rt.q_learner = supervisor
    rt.controller_mode = Q_LEARNING_CONTROLLER_MODE  # the slot of the runtime that holds the policy
    return supervisor


def fly_policy(
    scenario: Scenario, policy: Policy, seed: int, *, base: str = "course", duration_s: float = DURATION_S
) -> RunResult:
    """Fly and score a policy by the rules of the fair comparison.

    Compare the result with ``fly(scenario, ARMS[base], seed)``: same route,
    same wind, same aircraft, without the policy.

    Parameters
    ----------
    scenario, seed
        Route and wind; the turbulence of one seed is the same for every policy.
    base
        Arm the policy is added to: ``course``, ``none`` or ``none+tecs``.
    """
    arm = ARMS[base]
    rt = prepare(scenario, arm, seed)
    attach_policy(rt, policy)
    return score(rt, scenario, replace(arm, name="policy"), seed, duration_s)
