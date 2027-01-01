"""Follow a straight line and then a circle in wind, by correcting the commands of an autopilot."""
from __future__ import annotations

from math import isclose
from typing import Any

import gymnasium
import numpy as np
from gymnasium import spaces
from numpy.typing import ArrayLike

from ..fair_comparison.design import ARMS, DURATION_S, Scenario, draw_scenario
from ..fair_comparison.flight import MIN_ALTITUDE_M, PATH_ERROR_CAP_M, prepare
from ..modes import FIXED_CONTROLLER_MODE
from ..policy import DISCRETE_ACTIONS, OBSERVATION_NAMES, SAMPLES_PER_DECISION, as_action, attach_policy
from ..runtime import Runtime, is_divergence

PATH_ERROR_SCALE_M = 5.0  # path error that halves the reward
ACTION_COST = 0.05  # cost of an action at its limits

BASES = tuple(name for name, arm in ARMS.items() if arm.controller_mode == FIXED_CONTROLLER_MODE)


def reward(path_error_m: float, action: np.ndarray) -> float:
    """Return ``1 / (1 + path_error / 5 m) - 0.05 * mean(action ** 2)``.

    1 is perfect. Without an action it is always positive, so ending an
    episode early never pays.
    """
    return 1.0 / (1.0 + path_error_m / PATH_ERROR_SCALE_M) - ACTION_COST * float(np.mean(np.square(action)))


class PathFollowEnv(gymnasium.Env[np.ndarray, Any]):
    """One flight along a fixed path: 300 m straight north, then around a circle.

    Action and observation are those of :mod:`uavsim.policy`, so a trained
    policy also flies in the runtime and in the fair comparison. One step is
    0.1 s.

    An episode terminates when the aircraft is below 50 m, more than 500 m off
    the path, or its state diverges: ``info["failure"]`` is then
    ``low_altitude``, ``off_path`` or ``non_finite``. It is truncated after
    ``duration_s``.

    The gusts to come, the integrators of the autopilot and the lag of the
    actuators are not part of the observation.

    Parameters
    ----------
    scenario
        Route and wind of every episode. By default each reset draws a new one
        from the distribution of the fair comparison.
    base
        The unassisted aircraft: ``course`` steers the ground track, ``none``
        steers the nose and drifts in crosswind, ``none+tecs`` is ``none`` with
        the energy helper.
    continuous
        ``True``: three numbers in [-1, 1]. ``False``: one of the seven
        published residuals, :data:`uavsim.policy.DISCRETE_ACTIONS`.
    duration_s
        Length of an episode, a multiple of 0.1 s.

    Attributes
    ----------
    rt
        The simulated flight of the running episode.
    """

    metadata: dict[str, Any] = {"render_modes": []}  # noqa: RUF012 - declared like this by Gymnasium
    rt: Runtime

    def __init__(
        self,
        scenario: Scenario | None = None,
        *,
        base: str = "course",
        continuous: bool = True,
        duration_s: float = DURATION_S,
    ) -> None:
        if base not in BASES:
            raise ValueError(f"base must be one of {BASES}, not {base!r}")
        self._max_steps = round(duration_s * 10.0)
        if self._max_steps < 1 or not isclose(self._max_steps / 10.0, duration_s):
            raise ValueError(f"duration_s must be a positive multiple of 0.1, not {duration_s!r}")
        self.scenario = scenario
        self.base = base
        self.continuous = continuous
        self.observation_space = spaces.Box(-1.0, 1.0, (len(OBSERVATION_NAMES),), np.float32)
        self.action_space = (
            spaces.Box(-1.0, 1.0, (3,), np.float32) if continuous else spaces.Discrete(len(DISCRETE_ACTIONS))
        )

    def reset(
        self, *, seed: int | None = None, options: dict[str, Any] | None = None
    ) -> tuple[np.ndarray, dict[str, Any]]:
        """Start a flight; ``info`` names its route, wind and turbulence seed. ``options`` is not used."""
        super().reset(seed=seed)
        scenario = self.scenario or draw_scenario(self.np_random, "random")
        turbulence_seed = int(self.np_random.integers(2**31))
        self.rt = prepare(scenario, ARMS[self.base], turbulence_seed)
        self._path = scenario.path()
        self._action = np.zeros(3)
        self._supervisor = attach_policy(self.rt, lambda _observation: self._action)
        self._steps = 0
        self._observation = self._supervisor.observe(self.rt.nominal_command())
        return self._observation, {"scenario": scenario, "turbulence_seed": turbulence_seed}

    def step(self, action: ArrayLike) -> tuple[np.ndarray, float, bool, bool, dict[str, Any]]:
        """Hold one action for 0.1 s."""
        self._action = as_action(action if self.continuous else self._discrete(action))
        path_error, failure = 0.0, ""
        for _ in range(SAMPLES_PER_DECISION):
            path_error, failure = self._sample()
            if failure:
                break
        if failure != "non_finite":
            # A fixed path may be asked twice: its command depends on the state only.
            self._observation = self._supervisor.observe(self.rt.nominal_command())
        self._steps += 1
        info = {
            "path_error_m": path_error,
            "altitude_error_m": -float(self.rt.x[2]) - self._path.altitude_m,
            "airspeed_error_mps": self._supervisor.airspeed_mps - self._path.airspeed_mps,
            "residual": self._supervisor.residual.copy(),
            "time_s": self.rt.t,
            "failure": failure,
        }
        truncated = not failure and self._steps >= self._max_steps
        return self._observation, reward(path_error, self._action), bool(failure), truncated, info

    def _sample(self) -> tuple[float, str]:
        """Advance one autopilot sample; return the path error and the failure, if any."""
        rt = self.rt
        try:
            rt.step()
        except (FloatingPointError, OverflowError, ValueError) as error:
            if not is_divergence(error):
                raise
            return PATH_ERROR_CAP_M, "non_finite"
        north, east, altitude = float(rt.x[0]), float(rt.x[1]), -float(rt.x[2])
        on_circle = rt.mission.circle_started or north >= self._path.segment_m
        path_error = self._path.error_m(north, east, on_circle=on_circle)
        if altitude < MIN_ALTITUDE_M:
            return path_error, "low_altitude"
        return path_error, "off_path" if path_error > PATH_ERROR_CAP_M else ""

    @staticmethod
    def _discrete(index: Any) -> np.ndarray:
        if index not in range(len(DISCRETE_ACTIONS)):
            raise ValueError(f"a discrete action is a number from 0 to {len(DISCRETE_ACTIONS) - 1}, not {index!r}")
        return DISCRETE_ACTIONS[index]
