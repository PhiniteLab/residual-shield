"""Checks before the decisive run: items 1-4 of section 8 of the protocol.

No item prints or returns a path error of a supervised arm.
"""
from __future__ import annotations

import csv
import subprocess
import sys
from collections import defaultdict
from collections.abc import Callable
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from typing import Any

import numpy as np

from ..benchmark.episode import run_episode_summary
from ..benchmark.scenarios import REFERENCE_BENCHMARK_SCENARIOS
from ..modes import (
    FIXED_CONTROLLER_MODE,
    Q_LEARNING_CONTROLLER_MODE,
    RESIDUAL_CONTROLLER_MODES,
    SHARQ_HJB_CONTROLLER_MODE,
    ControllerMode,
)
from ..q_learning import QLearningMetrics, TabularQLearningSupervisor
from ..runtime import Runtime
from ..sharq_hjb import SHARQHJBResidualSupervisor
from .campaign import Job
from .design import ARMS, CAMPAIGNS, DEFAULT_DIR, DURATION_S, Scenario, all_jobs, load_scenarios
from .flight import planned_wind, prepare, setup_sha256

CHECKOUT = Path(__file__).resolve().parents[3]
PAPER_RUNS = DEFAULT_DIR.parent / "paper-benchmark" / "raw" / "full-duration"
STORED_RUNS = PAPER_RUNS / "comparative" / "all_episode_summary.csv"
STORED_EPISODES: tuple[tuple[int, ControllerMode], ...] = (
    (0, FIXED_CONTROLLER_MODE),
    (4, Q_LEARNING_CONTROLLER_MODE),
    (8, SHARQ_HJB_CONTROLLER_MODE),
    (9, FIXED_CONTROLLER_MODE),
    (14, Q_LEARNING_CONTROLLER_MODE),
    (19, SHARQ_HJB_CONTROLLER_MODE),
)
STORED_METRICS = (
    "rms_altitude_error_m",
    "rms_airspeed_error_mps",
    "rms_reference_error_m",
    "control_energy_integral",
)
STORED_TOLERANCE = 0.003
CALM_LIMIT_M = 2.0
CALM_STEADY_S = 40.0
TURBULENCE_TOLERANCE = 0.15
TURBULENCE_SEEDS = range(1, 101)
# Invented, and flown with seed 1 only: neither belongs to the decisive design.
CHECK_SEED = 1
CHECK_SCENARIO = Scenario(
    name="check",
    airspeed_mps=32.0,
    wind_speed_mps=7.5,
    wind_n_mps=-4.5,
    wind_e_mps=6.0,
    wind_d_mps=0.5,
    turbulence_std_mps=1.2,
    turn=-1,
    bank_deg=29.9,
    radius_m=277.0,
)
# The circle of section 7, where 1.8 m was measured.
CALM_SCENARIO = Scenario(
    name="calm",
    airspeed_mps=35.0,
    wind_speed_mps=0.0,
    wind_n_mps=0.0,
    wind_e_mps=0.0,
    wind_d_mps=0.0,
    turbulence_std_mps=0.0,
    turn=1,
    bank_deg=17.3,
    radius_m=400.0,
)


@dataclass(frozen=True)
class CheckItem:
    """Outcome of one check with the numbers behind it."""

    name: str
    passed: bool
    evidence: str


class NoOpQSupervisor(TabularQLearningSupervisor):
    """Q supervisor that decides and learns as usual, but whose command is discarded."""

    def begin_step(self, commands: np.ndarray, **inputs: Any) -> tuple[np.ndarray, QLearningMetrics]:
        """Return the nominal command object itself, so that a change in place would show."""
        _, metrics = super().begin_step(commands, **inputs)
        return commands, metrics


class NoOpHJBSupervisor(SHARQHJBResidualSupervisor):
    """HJB counterpart of :class:`NoOpQSupervisor`."""

    def begin_step(self, commands: np.ndarray, **inputs: Any) -> tuple[np.ndarray, QLearningMetrics]:
        """Return the nominal command object itself, so that a change in place would show."""
        _, metrics = super().begin_step(commands, **inputs)
        return commands, metrics


def check_tests() -> CheckItem:
    """Item 1a: the test suite passes."""
    run = subprocess.run(
        [sys.executable, "-m", "pytest", "tests"], cwd=CHECKOUT, capture_output=True, text=True, check=False
    )
    summary = [line for line in run.stdout.splitlines() if "passed" in line or "failed" in line]
    return CheckItem("1a test suite", run.returncode == 0, summary[-1] if summary else f"exit code {run.returncode}")


def _stored_episode_deviation(episode: tuple[int, ControllerMode]) -> float:
    """Largest relative deviation of a replayed episode from its stored row."""
    index, mode = episode
    scenario = REFERENCE_BENCHMARK_SCENARIOS[index]
    with STORED_RUNS.open(newline="", encoding="utf-8") as handle:
        stored = next(
            row
            for row in csv.DictReader(handle)
            if (row["scenario_name"], row["controller_mode"]) == (scenario.name, mode)
        )
    replay = run_episode_summary(
        profile=scenario.profile,
        controller_mode=mode,
        duration_s=scenario.duration_s,
        seed=scenario.seed,
        training_enabled=mode in RESIDUAL_CONTROLLER_MODES,
        scenario_name=scenario.name,
        effects=scenario.effects,
        mission_config=scenario.mission_config,
        straight_length_m=scenario.straight_length_m,
        lookahead_m=scenario.lookahead_m,
        step_log_stride=0,
    ).to_dict()
    return max(abs(float(replay[m]) / float(stored[m]) - 1.0) for m in STORED_METRICS)


def check_stored_episodes(pool: ProcessPoolExecutor) -> CheckItem:
    """Item 1b: six published episodes reproduce with the published switches."""
    deviations = list(pool.map(_stored_episode_deviation, STORED_EPISODES))
    text = ", ".join(f"{REFERENCE_BENCHMARK_SCENARIOS[i].name}/{m}: {d:.1e}"
                     for (i, m), d in zip(STORED_EPISODES, deviations, strict=True))
    passed = all(d <= STORED_TOLERANCE for d in deviations)  # false for NaN, unlike a test of max()
    return CheckItem("1b stored episodes", passed, f"largest relative deviation: {text}")


def check_calm_circle() -> CheckItem:
    """Item 2a: the unassisted autopilot holds the circle in calm air."""
    rt = prepare(CALM_SCENARIO, ARMS["none"], CHECK_SEED)
    path = CALM_SCENARIO.path()
    steady_start = DURATION_S - CALM_STEADY_S
    errors = []
    while rt.t < DURATION_S:
        rt.step()
        if rt.t > steady_start:
            errors.append(path.error_m(float(rt.x[0]), float(rt.x[1]), on_circle=True))
    worst = max(errors)
    return CheckItem("2a calm circle", worst <= CALM_LIMIT_M, f"max path error over the last 40 s: {worst:.3f} m")


def _turbulence_square_sum(seed: int) -> np.ndarray:
    rt = prepare(CALM_SCENARIO, ARMS["none"], seed)
    rt.wind.turbulence_std = 1.0
    gust = planned_wind(rt, round(DURATION_S / rt.P.Ts))[:, 3:]
    return np.mean(gust * gust, axis=0)


def check_turbulence(pool: ProcessPoolExecutor) -> CheckItem:
    """Item 2b: the turbulence of a run has the labelled strength in every axis."""
    std = np.sqrt(np.mean(list(pool.map(_turbulence_square_sum, TURBULENCE_SEEDS)), axis=0))
    text = ", ".join(f"{axis} {value:.3f}" for axis, value in zip("uvw", std, strict=True))
    passed = bool(np.all(np.abs(std - 1.0) <= TURBULENCE_TOLERANCE))
    return CheckItem("2b turbulence", passed, f"std for label 1 over {len(TURBULENCE_SEEDS)} runs: {text} m/s")


def _identical_states(first: Runtime, second: Runtime) -> bool:
    """Fly both for a whole run and compare every state bit by bit."""
    for _ in range(round(DURATION_S / first.P.Ts)):
        first.step()
        second.step()
        if first.x.tobytes() != second.x.tobytes():
            return False
    return True


def check_noop(arm: str, noop: Callable[[], TabularQLearningSupervisor]) -> CheckItem:
    """Item 3: a supervisor forced to no-op equals the arm without one; an acting one does not."""
    build = partial(prepare, CHECK_SCENARIO, seed=CHECK_SEED)
    forced = _identical_states(build(ARMS["none"]), build(ARMS[arm], supervisor=noop()))
    acting = _identical_states(build(ARMS["none"]), build(ARMS[arm]))
    return CheckItem(
        f"3 no-op {arm}",
        forced and not acting,
        f"forced to no-op: {'identical' if forced else 'DIFFERENT'} states over {DURATION_S:.0f} s; "
        f"control, free to act: {'IDENTICAL' if acting else 'different'} states",
    )


def _job_setup(job: Job) -> tuple[str, int, str]:
    scenario, arm, seed = job
    rt = prepare(scenario, arm, seed)
    return scenario.name, seed, setup_sha256(rt, scenario, planned_wind(rt, round(DURATION_S / rt.P.Ts)))


def check_setups(pool: ProcessPoolExecutor, scenarios: list[Scenario]) -> CheckItem:
    """Item 4: all arms of both campaigns share path, start state and wind sequence. Nothing is flown."""
    hashes = defaultdict(set)
    jobs = [job for campaign in CAMPAIGNS.values() for job in all_jobs(scenarios, campaign)]
    for name, seed, digest in pool.map(_job_setup, jobs, chunksize=8):
        hashes[name, seed].add(digest)
    distinct = len(set().union(*hashes.values()))
    passed = distinct == len(hashes) and all(len(group) == 1 for group in hashes.values())
    runs = f"{len(jobs)} runs of {len(CAMPAIGNS)} campaigns"
    return CheckItem(
        "4 shared setups", passed, f"{runs}, {len(hashes)} scenario-seed pairs, {distinct} distinct setups"
    )


def run_checks(scenario_path: Path, workers: int) -> list[CheckItem]:
    """Run items 1-4; item 5 is a human review."""
    scenarios = load_scenarios(scenario_path)
    with ProcessPoolExecutor(workers) as pool:
        return [
            check_tests(),
            check_stored_episodes(pool),
            check_calm_circle(),
            check_turbulence(pool),
            check_noop("q", NoOpQSupervisor),
            check_noop("hjb", NoOpHJBSupervisor),
            check_setups(pool, scenarios),
        ]
