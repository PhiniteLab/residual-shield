"""Multi-episode runs: paired comparisons, batches and the reference benchmark."""
from __future__ import annotations

import json
import logging
from collections.abc import Sequence
from pathlib import Path

from ..modes import (
    CONTROLLER_MODES,
    FIXED_CONTROLLER_MODE,
    Q_LEARNING_CONTROLLER_MODE,
    ControllerMode,
)
from .episode import run_episode_records, run_episode_summary
from .records import EpisodeSummary, StepRecord
from .reporting import (
    METHOD_FOLDER,
    aggregate_summaries,
    write_dicts_csv,
    write_method_readme,
    write_step_jsonl,
    write_summary_csv,
)
from .scenarios import REFERENCE_BENCHMARK_SCENARIOS, BenchmarkScenario

logger = logging.getLogger(__name__)


def _run_paired(
    controller_modes: Sequence[ControllerMode], *, profile: str, duration_s: float, seed: int
) -> list[EpisodeSummary]:
    return [
        run_episode_summary(profile=profile, controller_mode=mode, duration_s=duration_s, seed=seed)
        for mode in controller_modes
    ]


def compare_fixed_vs_q_learning(
    *, profile: str = "loiter_orbit", duration_s: float = 60.0, seed: int = 23341
) -> list[EpisodeSummary]:
    """Run paired fixed/Q-learning summaries on the same runtime profile and seed."""
    modes = (FIXED_CONTROLLER_MODE, Q_LEARNING_CONTROLLER_MODE)
    return _run_paired(modes, profile=profile, duration_s=duration_s, seed=seed)


def compare_all_methods(
    *, profile: str = "loiter_orbit", duration_s: float = 60.0, seed: int = 23341
) -> list[EpisodeSummary]:
    """Run baseline, baseline+Q, and baseline+SHARQ-HJB on one profile."""
    return _run_paired(CONTROLLER_MODES, profile=profile, duration_s=duration_s, seed=seed)


def run_batch(
    *,
    profiles: list[str],
    seeds: list[int],
    duration_s: float,
    controller_modes: list[ControllerMode],
    checkpoint_in: str | Path | None = None,
    training_enabled: bool = False,
) -> list[EpisodeSummary]:
    """Run every profile x seed x mode; checkpoint and training reach the residual modes only."""
    summaries: list[EpisodeSummary] = []
    for profile in profiles:
        for seed in seeds:
            for mode in controller_modes:
                summaries.append(
                    run_episode_summary(
                        profile=profile,
                        controller_mode=mode,
                        duration_s=duration_s,
                        seed=seed,
                        checkpoint_in=checkpoint_in if mode != FIXED_CONTROLLER_MODE else None,
                        training_enabled=training_enabled if mode != FIXED_CONTROLLER_MODE else False,
                    )
                )
    return summaries


def run_reference_benchmark(
    *,
    output_dir: str | Path = Path("experiments/paper-benchmark/raw/full-duration"),
    scenarios: Sequence[BenchmarkScenario] = REFERENCE_BENCHMARK_SCENARIOS,
    controller_modes: Sequence[ControllerMode] = CONTROLLER_MODES,
    seeds: Sequence[int] | None = None,
    duration_override_s: float | None = None,
    step_log_stride: int = 10,
    substeps: int | None = None,
    sample_time_s: float | None = None,
) -> list[EpisodeSummary]:
    """Run the reference benchmark and write experiment outputs.

    Parameters
    ----------
    output_dir
        Root of the result folders; created when missing.
    scenarios, controller_modes
        What to fly. Every combination is one episode per seed.
    seeds
        Seeds for every scenario; ``None`` uses each scenario's own seed.
    duration_override_s
        Replaces every scenario duration.
    step_log_stride
        Keep every n-th step in ``steps.jsonl``; 0 writes scalar results only.
    substeps, sample_time_s
        Integration settings, see :func:`uavsim.benchmark.episode.prepare_runtime`.
    """
    root = Path(output_dir)
    root.mkdir(parents=True, exist_ok=True)
    scenario_catalog = json.dumps([scenario.to_dict() for scenario in scenarios], indent=2, sort_keys=True)
    (root / "scenario_catalog.json").write_text(scenario_catalog, encoding="utf-8")

    summaries: list[EpisodeSummary] = []
    rows_by_mode: dict[ControllerMode, list[StepRecord]] = {mode: [] for mode in controller_modes}
    summaries_by_mode: dict[ControllerMode, list[EpisodeSummary]] = {mode: [] for mode in controller_modes}

    for scenario in scenarios:
        run_seeds = list(seeds) if seeds is not None else [scenario.seed]
        duration_s = float(duration_override_s) if duration_override_s is not None else float(scenario.duration_s)
        for seed in run_seeds:
            for mode in controller_modes:
                logger.info("benchmark episode: scenario=%s seed=%d mode=%s", scenario.name, seed, mode)
                summary, rows = run_episode_records(
                    profile=scenario.profile,
                    controller_mode=mode,
                    duration_s=duration_s,
                    seed=int(seed),
                    training_enabled=mode != FIXED_CONTROLLER_MODE,
                    scenario_name=scenario.name,
                    scenario_description=scenario.description,
                    effects=scenario.effects,
                    mission_config=scenario.mission_config,
                    straight_length_m=scenario.straight_length_m,
                    lookahead_m=scenario.lookahead_m,
                    step_log_stride=step_log_stride,
                    substeps=substeps,
                    sample_time_s=sample_time_s,
                )
                summaries.append(summary)
                summaries_by_mode[mode].append(summary)
                rows_by_mode[mode].extend(rows)

    write_summary_csv(root / "comparative" / "all_episode_summary.csv", summaries)
    write_dicts_csv(root / "comparative" / "aggregate_by_method.csv", aggregate_summaries(summaries))
    (root / "comparative" / "scenario_catalog.json").write_text(scenario_catalog, encoding="utf-8")

    for mode in controller_modes:
        method_dir = root / METHOD_FOLDER[mode]
        method_dir.mkdir(parents=True, exist_ok=True)
        write_summary_csv(method_dir / "episode_summary.csv", summaries_by_mode[mode])
        write_step_jsonl(method_dir / "steps.jsonl", rows_by_mode[mode])
        write_dicts_csv(method_dir / "aggregate_metrics.csv", aggregate_summaries(summaries_by_mode[mode]))
        (method_dir / "scenario_catalog.json").write_text(scenario_catalog, encoding="utf-8")
        write_method_readme(method_dir / "README.md", mode, summaries_by_mode[mode])

    return summaries
