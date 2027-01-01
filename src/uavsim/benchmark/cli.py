"""Command line of the offline runner."""
from __future__ import annotations

import argparse
import json
import logging
from pathlib import Path

from ..missions import TRAJECTORY_PROFILES
from ..modes import (
    CONTROLLER_MODES,
    FIXED_CONTROLLER_MODE,
    Q_LEARNING_CONTROLLER_MODE,
    ControllerMode,
    resolve_cli_controller,
)
from .episode import run_episode_summary
from .reporting import write_summary_csv
from .scenarios import REFERENCE_BENCHMARK_SCENARIOS
from .suites import compare_all_methods, compare_fixed_vs_q_learning, run_batch, run_reference_benchmark

MAX_SEQUENTIAL_SEEDS = 50


def _parse_csv_list(value: str) -> list[str]:
    return [part.strip() for part in value.split(",") if part.strip()]


def _parse_seed_list(value: str) -> list[int]:
    return [int(part) for part in _parse_csv_list(value)]


def _parse_controller_modes(value: str) -> list[ControllerMode]:
    return [resolve_cli_controller(part) for part in _parse_csv_list(value)]


def _parse_profile_list(value: str) -> list[str]:
    profiles = _parse_csv_list(value)
    unknown = sorted(set(profiles) - TRAJECTORY_PROFILES)
    if unknown:
        raise argparse.ArgumentTypeError(
            f"unknown profile {', '.join(unknown)} (choose from {', '.join(sorted(TRAJECTORY_PROFILES))})"
        )
    return profiles


def _add_episode_arguments(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--profile", default="loiter_orbit", choices=sorted(TRAJECTORY_PROFILES))
    parser.add_argument("--duration", type=float, default=60.0)
    parser.add_argument("--seed", type=int, default=23341)
    parser.add_argument("--summary-csv", type=Path, default=Path("experiments/tmp/uavsim/summary.csv"))


def build_parser(prog: str | None = None) -> argparse.ArgumentParser:
    """Return the parser with the ``compare``, ``train``, ``eval``, ``batch`` and ``benchmark`` commands."""
    parser = argparse.ArgumentParser(prog=prog, description="Run UAV baseline/Q/SHARQ-HJB experiments.")
    parser.add_argument(
        "--log-level",
        default="WARNING",
        choices=["DEBUG", "INFO", "WARNING", "ERROR"],
        help="Diagnostics on stderr; INFO names every benchmark episode.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    compare = sub.add_parser("compare", help="Run paired fixed/Q-learning summaries.")
    _add_episode_arguments(compare)
    compare.add_argument("--all-methods", action="store_true", help="Compare baseline, Q, and SHARQ-HJB.")
    compare.set_defaults(run=_run_compare)

    train = sub.add_parser("train", help="Train online Q-learning or SHARQ-HJB and write a checkpoint.")
    _add_episode_arguments(train)
    train.add_argument("--controller", default=Q_LEARNING_CONTROLLER_MODE)
    train.add_argument("--checkpoint-in", type=Path)
    train.add_argument("--checkpoint-out", type=Path, default=Path("experiments/tmp/uavsim/q_learning_policy.json"))
    train.add_argument("--step-jsonl", type=Path)
    train.add_argument("--step-log-stride", type=int, default=1)
    train.set_defaults(run=_run_train)

    evaluate = sub.add_parser("eval", help="Evaluate a frozen Q-learning/SHARQ-HJB checkpoint.")
    _add_episode_arguments(evaluate)
    evaluate.add_argument("--controller", default=Q_LEARNING_CONTROLLER_MODE)
    evaluate.add_argument("--checkpoint-in", type=Path, required=True)
    evaluate.add_argument("--step-jsonl", type=Path)
    evaluate.add_argument("--step-log-stride", type=int, default=1)
    evaluate.set_defaults(run=_run_eval)

    batch = sub.add_parser("batch", help="Run CSV batch over comma-separated profiles/seeds/modes.")
    batch.add_argument("--profiles", type=_parse_profile_list, default="loiter_orbit,racetrack,fight_mode")
    batch.add_argument("--seeds", default="23341,23342,23343")
    batch.add_argument("--duration", type=float, default=60.0)
    batch.add_argument("--controller-modes", default=",".join(CONTROLLER_MODES))
    batch.add_argument("--checkpoint-in", type=Path)
    batch.add_argument("--summary-csv", type=Path, default=Path("experiments/tmp/uavsim/batch_summary.csv"))
    batch.add_argument("--train", action="store_true", help="Allow Q/SHARQ-HJB updates during batch runs.")
    batch.set_defaults(run=_run_batch)

    benchmark = sub.add_parser("benchmark", aliases=["run"], help="Run the reference benchmark scenarios.")
    benchmark.add_argument("--output-dir", type=Path, default=Path("experiments/paper-benchmark/raw/full-duration"))
    benchmark.add_argument("--duration", type=float, help="Override every scenario duration.")
    benchmark.add_argument(
        "--seeds", default="", help="Comma-separated seed override. Empty uses each scenario seed."
    )
    benchmark.add_argument(
        "--seed-count", type=int, default=0, help="Use this many sequential seeds when --seeds is empty."
    )
    benchmark.add_argument("--seed-start", type=int, default=5001, help="First seed for --seed-count.")
    benchmark.add_argument(
        "--max-scenarios", type=int, default=0, help="Limit scenario count for smoke runs; 0 uses all scenarios."
    )
    benchmark.add_argument("--controller-modes", default=",".join(CONTROLLER_MODES))
    benchmark.add_argument(
        "--step-log-stride",
        type=int,
        default=10,
        help="Use 0 to skip time-series JSONL and write scalar summaries only.",
    )
    benchmark.add_argument("--substeps", type=int)
    benchmark.add_argument(
        "--sample-time", type=float, help="Optional coarse autopilot sample time for large statistical sweeps."
    )
    benchmark.set_defaults(run=_run_benchmark)
    return parser


def _run_compare(args: argparse.Namespace) -> None:
    compare = compare_all_methods if args.all_methods else compare_fixed_vs_q_learning
    summaries = compare(profile=args.profile, duration_s=args.duration, seed=args.seed)
    write_summary_csv(args.summary_csv, summaries)


def _run_train(args: argparse.Namespace) -> None:
    mode = resolve_cli_controller(args.controller)
    if mode == FIXED_CONTROLLER_MODE:
        raise ValueError("Training requires a residual controller mode")
    summary = run_episode_summary(
        profile=args.profile,
        controller_mode=mode,
        duration_s=args.duration,
        seed=args.seed,
        checkpoint_in=args.checkpoint_in,
        checkpoint_out=args.checkpoint_out,
        training_enabled=True,
        step_log_path=args.step_jsonl,
        step_log_stride=args.step_log_stride,
    )
    write_summary_csv(args.summary_csv, [summary])


def _run_eval(args: argparse.Namespace) -> None:
    summary = run_episode_summary(
        profile=args.profile,
        controller_mode=resolve_cli_controller(args.controller),
        duration_s=args.duration,
        seed=args.seed,
        checkpoint_in=args.checkpoint_in,
        training_enabled=False,
        step_log_path=args.step_jsonl,
        step_log_stride=args.step_log_stride,
    )
    write_summary_csv(args.summary_csv, [summary])


def _run_batch(args: argparse.Namespace) -> None:
    summaries = run_batch(
        profiles=args.profiles,
        seeds=_parse_seed_list(args.seeds),
        duration_s=args.duration,
        controller_modes=_parse_controller_modes(args.controller_modes),
        checkpoint_in=args.checkpoint_in,
        training_enabled=bool(args.train),
    )
    write_summary_csv(args.summary_csv, summaries)


def _run_benchmark(args: argparse.Namespace) -> None:
    if str(args.seeds).strip():
        seeds = _parse_seed_list(args.seeds)
    elif int(args.seed_count) > 0:
        first = int(args.seed_start)
        seeds = list(range(first, first + min(int(args.seed_count), MAX_SEQUENTIAL_SEEDS)))
    else:
        seeds = None
    scenarios = REFERENCE_BENCHMARK_SCENARIOS
    if int(args.max_scenarios) > 0:
        scenarios = scenarios[: int(args.max_scenarios)]
    summaries = run_reference_benchmark(
        output_dir=args.output_dir,
        scenarios=scenarios,
        controller_modes=_parse_controller_modes(args.controller_modes),
        seeds=seeds,
        duration_override_s=args.duration,
        step_log_stride=max(0, int(args.step_log_stride)),
        substeps=args.substeps,
        sample_time_s=args.sample_time,
    )
    print(json.dumps({"episodes": len(summaries), "output_dir": str(args.output_dir)}, sort_keys=True))


def main(argv: list[str] | None = None, prog: str | None = None) -> None:
    """Parse ``argv`` (default: the process arguments) and run the chosen command."""
    args = build_parser(prog).parse_args(argv)
    logging.basicConfig(level=args.log_level)
    args.run(args)
