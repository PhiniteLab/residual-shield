"""CSV, JSONL and README writers of the offline runner."""
from __future__ import annotations

import csv
import json
from collections.abc import Mapping, Sequence
from pathlib import Path

import numpy as np

from ..modes import (
    CONTROLLER_MODES,
    FIXED_CONTROLLER_MODE,
    Q_LEARNING_CONTROLLER_MODE,
    SHARQ_HJB_CONTROLLER_MODE,
    ControllerMode,
)
from .records import EpisodeSummary, StepRecord

METHOD_FOLDER: dict[ControllerMode, str] = {
    FIXED_CONTROLLER_MODE: "baseline",
    Q_LEARNING_CONTROLLER_MODE: "baseline-q",
    SHARQ_HJB_CONTROLLER_MODE: "sharq-hjb",
}
METHOD_LABEL: dict[ControllerMode, str] = {
    FIXED_CONTROLLER_MODE: "Baseline autopilot",
    Q_LEARNING_CONTROLLER_MODE: "Baseline + tabular Q residual",
    SHARQ_HJB_CONTROLLER_MODE: "Baseline + SHARQ-HJB residual",
}


def write_summary_csv(path: str | Path, summaries: Sequence[EpisodeSummary]) -> None:
    """Write one CSV row per episode; no episodes give an empty file."""
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    rows = [summary.to_dict() for summary in summaries]
    if not rows:
        out.write_text("", encoding="utf-8")
        return
    with out.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)


def write_step_jsonl(path: str | Path, rows: Sequence[StepRecord]) -> None:
    """Write one JSON object per sampled control step."""
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps(row.to_dict(), sort_keys=True) + "\n")


def aggregate_summaries(summaries: Sequence[EpisodeSummary]) -> list[dict[str, float | int | str]]:
    """Return mean, std and 95 % half-width of every metric, one row per controller mode.

    Non-finite values are left out of each metric.
    """
    metrics = [
        "rms_altitude_error_m",
        "rms_airspeed_error_mps",
        "rms_reference_error_m",
        "mean_reference_error_m",
        "max_reference_error_m",
        "control_energy_integral",
        "saturation_time_fraction",
        "min_airspeed_after_10s_mps",
        "max_abs_roll_rad",
        "max_abs_pitch_rad",
        "max_abs_load_factor_nz",
        "mean_abs_load_factor_nz",
        "safety_time_fraction",
        "safety_violations",
        "q_episode_return",
        "q_table_size",
        "q_updates",
        "residual_active_fraction",
        "mean_hard_condition_score",
        "mean_hjb_value",
        "mean_hjb_advantage",
        "mean_hjb_stage_cost",
        "shield_active_fraction",
        "mean_candidate_count",
    ]
    rows: list[dict[str, float | int | str]] = []
    for mode in CONTROLLER_MODES:
        selected = [summary for summary in summaries if summary.controller_mode == mode]
        if not selected:
            continue
        row: dict[str, float | int | str] = {
            "controller_mode": mode,
            "method_label": METHOD_LABEL[mode],
            "episodes": len(selected),
        }
        for metric in metrics:
            values = np.asarray([float(getattr(summary, metric)) for summary in selected], dtype=float)
            finite_values = values[np.isfinite(values)]
            row[f"mean_{metric}"] = float(np.mean(finite_values)) if finite_values.size else float("nan")
            row[f"std_{metric}"] = float(np.std(finite_values)) if finite_values.size else float("nan")
            row[f"ci95_{metric}"] = (
                float(1.96 * np.std(finite_values, ddof=1) / np.sqrt(finite_values.size))
                if finite_values.size > 1
                else 0.0
                if finite_values.size == 1
                else float("nan")
            )
        rows.append(row)
    return rows


def write_dicts_csv(path: str | Path, rows: Sequence[Mapping[str, object]]) -> None:
    """Write mappings as CSV; columns appear in first-seen order."""
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    if not rows:
        out.write_text("", encoding="utf-8")
        return
    fieldnames: list[str] = []
    for row in rows:
        for key in row:
            if key not in fieldnames:
                fieldnames.append(key)
    with out.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)


def write_method_readme(path: Path, mode: ControllerMode, summaries: Sequence[EpisodeSummary]) -> None:
    """Write the README that sits next to one method's result files."""
    aggregate = aggregate_summaries(summaries)
    aggregate_row = aggregate[0] if aggregate else {}
    path.write_text(
        "\n".join(
            [
                f"# {METHOD_LABEL[mode]} Results",
                "",
                "This directory contains method-specific scalar metrics and step-level time series.",
                "",
                "## Files",
                "",
                "- `episode_summary.csv`: scalar metrics per scenario/seed.",
                "- `steps.jsonl`: step-level time series when non-empty.",
                "- `aggregate_metrics.csv`: method-level mean/std summaries.",
                "- `scenario_catalog.json`: scenario definitions copied for local context.",
                "",
                "## Quick metrics",
                "",
                f"- Episodes: {len(summaries)}",
                f"- Mean RMS reference error [m]: {aggregate_row.get('mean_rms_reference_error_m', 'n/a')}",
                f"- Mean RMS altitude error [m]: {aggregate_row.get('mean_rms_altitude_error_m', 'n/a')}",
                f"- Mean RMS airspeed error [m/s]: {aggregate_row.get('mean_rms_airspeed_error_mps', 'n/a')}",
                f"- Mean actuator-command activity index: {aggregate_row.get('mean_control_energy_integral', 'n/a')}",
                "",
                "These are simulator result files, not certified flight evidence.",
            ]
        ),
        encoding="utf-8",
    )
