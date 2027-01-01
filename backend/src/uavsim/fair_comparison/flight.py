"""One run of the fair comparison: prepare it, fly it, score it."""
from __future__ import annotations

import hashlib
import time
from collections.abc import Sequence
from dataclasses import dataclass
from math import sqrt
from typing import Any

import numpy as np

from ..q_learning import TabularQLearningSupervisor
from ..runtime import Runtime, is_divergence
from ..sharq_hjb import SHARQHJBResidualSupervisor
from .design import DURATION_S, LEARNER_SEED_OFFSET, Arm, Scenario

PATH_ERROR_CAP_M = 500.0
MIN_ALTITUDE_M = 50.0
SATURATION_LIMIT = 0.98


@dataclass(frozen=True)
class RunResult:
    """One row of the campaign table.

    ``path_rms_m`` covers the whole planned time: after a failure the rest
    counts with the cap. All other means cover the flown time only.
    ``activity`` is the mean of the squared actuator deflections, summed over
    the four actuators (rad, throttle 0-1).
    """

    scenario: str
    arm: str
    lookahead: str
    seed: int
    path_rms_m: float
    max_path_error_m: float
    final_path_error_m: float
    altitude_rms_m: float
    airspeed_rms_mps: float
    activity: float
    saturation_fraction: float
    failed: bool
    failure_reason: str
    failure_time_s: float | None
    tecs_active_fraction: float
    residual_active_fraction: float
    learner_updates: int
    setup_sha256: str
    wall_time_s: float


def capped_rms(errors: Sequence[float], planned_steps: int, cap: float = PATH_ERROR_CAP_M) -> float:
    """RMS over ``planned_steps`` with every error capped and every missing step at the cap."""
    flown = np.minimum(np.asarray(errors, dtype=float), cap)
    missing = planned_steps - len(flown)
    return sqrt((float(np.sum(flown * flown)) + missing * cap * cap) / planned_steps)


def prepare(
    scenario: Scenario, arm: Arm, seed: int, supervisor: TabularQLearningSupervisor | None = None
) -> Runtime:
    """Build the runtime of one run.

    ``seed`` drives the turbulence; the learner draws from its own stream.
    ``supervisor`` replaces the arm's own one; only the no-op check uses it.
    """
    rt = Runtime.create_airborne(scenario.path(), arm.options(), arm.lookahead)
    rt.controller_mode = arm.controller_mode
    wind = rt.wind
    wind.steady_n, wind.steady_e, wind.steady_d = scenario.wind_n_mps, scenario.wind_e_mps, scenario.wind_d_mps
    wind.turbulence_std = scenario.turbulence_std_mps
    if wind.dryden is not None:
        wind.dryden.seed = seed
        wind.dryden.reset()
    if isinstance(supervisor, SHARQHJBResidualSupervisor):
        rt.sharq_hjb_learner = supervisor
    elif supervisor is not None:
        rt.q_learner = supervisor
    learner = rt.active_supervisor
    if learner is not None:
        learner.seed = seed + LEARNER_SEED_OFFSET
        learner.rng = np.random.default_rng(learner.seed)
        learner.reset()
    return rt


def planned_wind(rt: Runtime, steps: int) -> np.ndarray:
    """Return the wind of every planned step, and rewind the generator to the start."""
    gain = rt.turbulence_gain
    wind = np.array([rt.wind.vector(gain) for _ in range(steps)])
    if rt.wind.dryden is not None:
        rt.wind.dryden.reset()
    return wind


def setup_sha256(rt: Runtime, scenario: Scenario, wind: np.ndarray) -> str:
    """Hash what all arms of a scenario and seed must share: path, start state and wind sequence."""
    digest = hashlib.sha256(repr(scenario.path()).encode())
    digest.update(rt.x.tobytes())
    digest.update(rt.actuators.actual.tobytes())
    digest.update(wind.tobytes())
    return digest.hexdigest()


def tecs_active(rt: Runtime, info: dict[str, Any]) -> bool:
    """Tell whether the TECS helper ran in the step that returned ``info``."""
    # A step without TECS reports a fresh all-zero state, never the controller's own.
    return info["tecs"] is rt.tecs.state


def fly(scenario: Scenario, arm: Arm, seed: int, duration_s: float = DURATION_S) -> RunResult:
    """Fly and score one run."""
    return score(prepare(scenario, arm, seed), scenario, arm, seed, duration_s)


def score(rt: Runtime, scenario: Scenario, arm: Arm, seed: int, duration_s: float = DURATION_S) -> RunResult:
    """Fly a prepared runtime until the planned time or the first failure, and measure it."""
    started = time.perf_counter()
    steps = round(duration_s / rt.P.Ts)
    wind = planned_wind(rt, steps)
    setup = setup_sha256(rt, scenario, wind)
    path = scenario.path()
    path_errors: list[float] = []
    altitude_errors: list[float] = []
    airspeed_errors: list[float] = []
    activity = 0.0
    saturated = tecs = residual = 0
    failure = ""
    failure_time: float | None = None
    on_circle = False
    for step in range(steps):
        try:
            info = rt.step()
        except (FloatingPointError, OverflowError, ValueError) as error:
            if not is_divergence(error):
                raise
            failure, failure_time = "non_finite", (step + 1) * rt.P.Ts
            break
        if not np.array_equal(info["wind"], wind[step]):
            raise RuntimeError(f"flown wind differs from the hashed wind at step {step}")
        n, e, altitude = float(rt.x[0]), float(rt.x[1]), -float(rt.x[2])
        on_circle = on_circle or n >= path.segment_m
        path_errors.append(path.error_m(n, e, on_circle=on_circle))
        altitude_errors.append(path.altitude_m - altitude)
        airspeed_errors.append(path.airspeed_mps - info["Va"])
        activity += float(np.dot(info["delta"], info["delta"]))
        saturated += rt.actuators.saturation_ratio() > SATURATION_LIMIT
        tecs += tecs_active(rt, info)
        residual += bool(info["q_learning"].residual_active)
        if altitude < MIN_ALTITUDE_M:
            failure = "low_altitude"
        elif path_errors[-1] > PATH_ERROR_CAP_M:
            failure = "off_path"
        if failure:
            failure_time = (step + 1) * rt.P.Ts
            break
    flown = len(altitude_errors)
    per_step = 1.0 / flown if flown else float("nan")
    learner = rt.active_supervisor
    return RunResult(
        scenario=scenario.name,
        arm=arm.name,
        lookahead=arm.lookahead,
        seed=seed,
        path_rms_m=capped_rms(path_errors, steps),
        max_path_error_m=PATH_ERROR_CAP_M if failure else max(path_errors),
        final_path_error_m=PATH_ERROR_CAP_M if failure else path_errors[-1],
        altitude_rms_m=_rms(altitude_errors),
        airspeed_rms_mps=_rms(airspeed_errors),
        activity=activity * per_step,
        saturation_fraction=saturated * per_step,
        failed=bool(failure),
        failure_reason=failure,
        failure_time_s=failure_time,
        tecs_active_fraction=tecs * per_step,
        residual_active_fraction=residual * per_step,
        learner_updates=learner.updates if learner is not None else 0,
        setup_sha256=setup,
        wall_time_s=time.perf_counter() - started,
    )


def _rms(errors: Sequence[float]) -> float:
    return float(np.sqrt(np.mean(np.square(errors)))) if errors else float("nan")
