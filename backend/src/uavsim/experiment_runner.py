"""Entry point of the offline experiments: ``python -m uavsim.experiment_runner``.

The code lives in :mod:`uavsim.benchmark`. It flies the same
:class:`uavsim.runtime.Runtime` as the live WebSocket backend, so CSV/JSONL
experiments exercise the same plant, wind, actuator, TECS, guidance, Q-table and
SHARQ-HJB code path. The names below are re-exported so that
``from uavsim.experiment_runner import ...`` keeps working.
"""
from __future__ import annotations

from .benchmark.cli import main
from .benchmark.episode import prepare_runtime as _prepare_runtime
from .benchmark.episode import run_episode_records, run_episode_summary
from .benchmark.records import EpisodeSummary, StepRecord
from .benchmark.reporting import (
    METHOD_FOLDER,
    METHOD_LABEL,
    write_dicts_csv,
    write_step_jsonl,
    write_summary_csv,
)
from .benchmark.scenarios import REFERENCE_BENCHMARK_SCENARIOS, BenchmarkScenario
from .benchmark.suites import (
    compare_all_methods,
    compare_fixed_vs_q_learning,
    run_batch,
    run_reference_benchmark,
)
from .modes import CONTROLLER_MODES, ControllerMode

__all__ = [
    "CONTROLLER_MODES",
    "METHOD_FOLDER",
    "METHOD_LABEL",
    "REFERENCE_BENCHMARK_SCENARIOS",
    "BenchmarkScenario",
    "ControllerMode",
    "EpisodeSummary",
    "StepRecord",
    "_prepare_runtime",
    "compare_all_methods",
    "compare_fixed_vs_q_learning",
    "main",
    "run_batch",
    "run_episode_records",
    "run_episode_summary",
    "run_reference_benchmark",
    "write_dicts_csv",
    "write_step_jsonl",
    "write_summary_csv",
]

if __name__ == "__main__":  # pragma: no cover
    main()
