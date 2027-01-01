"""Decision rule and tables of the fair comparison: pure functions of the campaign table."""
from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from itertools import product
from math import fsum
from typing import Any

import numpy as np

from .design import LOOKAHEAD, MAIN, SCENARIO_COUNT, SEEDS, Campaign
from .flight import RunResult

MIN_MEDIAN_REDUCTION = 0.10
MAX_P = 0.05
MIN_BETTER_SCENARIOS = 16
MAX_COST_RATIO = 1.10
PERMUTATIONS = 100_000
PERMUTATION_SEED = 20270102

# (arm, other arm); a ratio below 1 favours the first.
PRIMARY = {"P1": ("hjb+tecs", "none+tecs"), "P2": ("hjb+tecs", "q+tecs")}
# The protocol does not say which HJB arm meets `course`, so both are shown.
SECONDARY = {
    "P1 without TECS": ("hjb", "none"),
    "P2 without TECS": ("hjb", "q"),
    "TECS alone": ("none+tecs", "none"),
    "HJB against course": ("hjb", "course"),
    "HJB with TECS against course": ("hjb+tecs", "course"),
}
ARM_MEASURES = (
    "path_rms_m",
    "max_path_error_m",
    "final_path_error_m",
    "altitude_rms_m",
    "airspeed_rms_mps",
    "activity",
    "saturation_fraction",
    "tecs_active_fraction",
    "residual_active_fraction",
)


@dataclass(frozen=True)
class Condition:
    """One success condition with its measured number."""

    name: str
    value: float
    required: str
    holds: bool


@dataclass(frozen=True)
class Verdict:
    """Outcome of P1 or P2 in one campaign. It is not a verdict on its own, see :class:`CombinedVerdict`."""

    name: str
    conditions: tuple[Condition, ...]

    @property
    def holds(self) -> bool:
        """True if all conditions hold."""
        return all(condition.holds for condition in self.conditions)


@dataclass(frozen=True)
class CombinedVerdict:
    """Final verdict on P1 or P2 by section 11 of the protocol: it must hold in both campaigns."""

    name: str
    main: Verdict
    lookahead: Verdict

    @property
    def supported(self) -> bool:
        """True if the conditions hold in both campaigns."""
        return self.main.holds and self.lookahead.holds

    @property
    def outcome(self) -> str:
        """Return the verdict in the words of the protocol."""
        if self.supported:
            return "SUPPORTED"
        if self.main.holds or self.lookahead.holds:
            return "NOT SUPPORTED, sensitive to the lookahead"
        return "NOT SUPPORTED"


@dataclass(frozen=True)
class Contrast:
    """Ratios ``arm / other`` of the scenario values, in the order of ``scenarios``."""

    scenarios: tuple[str, ...]
    path: np.ndarray
    altitude: np.ndarray
    airspeed: np.ndarray
    failures: int
    other_failures: int


def require_complete(runs: Sequence[RunResult], campaign: Campaign) -> None:
    """Raise ``ValueError`` unless every run of the campaign is there once, on equal setups."""
    keys = Counter((run.scenario, run.arm, run.seed) for run in runs)
    repeated = [key for key, count in keys.items() if count > 1]
    if repeated:
        raise ValueError(f"runs stored twice: {repeated[:3]}")
    names = {run.scenario for run in runs}
    if len(names) != SCENARIO_COUNT or set(keys) != set(product(names, (arm.name for arm in campaign.arms), SEEDS)):
        raise ValueError(f"the {campaign.name} campaign is incomplete: {len(runs)} runs of {len(names)} scenarios")
    flown = {(run.arm, run.lookahead) for run in runs}
    if flown != {(arm.name, arm.lookahead) for arm in campaign.arms}:
        raise ValueError(f"the {campaign.name} campaign holds runs with another lookahead")
    _require_shared_setups(runs)


def _require_shared_setups(runs: Sequence[RunResult]) -> None:
    setups = defaultdict(set)
    for run in runs:
        setups[run.scenario, run.seed].add(run.setup_sha256)
    different = [key for key, hashes in setups.items() if len(hashes) > 1]
    if different:
        raise ValueError(f"arms did not share the setup in {different[:3]}")


def scenario_values(runs: Sequence[RunResult], arm: str, measure: str) -> dict[str, float]:
    """Mean of ``measure`` over the seeds, per scenario in name order."""
    values = defaultdict(list)
    for run in runs:
        if run.arm == arm:
            values[run.scenario].append(float(getattr(run, measure)))
    return {name: fsum(values[name]) / len(values[name]) for name in sorted(values)}


def contrast(runs: Sequence[RunResult], arm: str, other: str) -> Contrast:
    """Compare two arms scenario by scenario."""

    def ratio(measure: str) -> np.ndarray:
        return np.array(list(scenario_values(runs, arm, measure).values())) / np.array(
            list(scenario_values(runs, other, measure).values())
        )

    return Contrast(
        scenarios=tuple(scenario_values(runs, arm, "path_rms_m")),
        path=ratio("path_rms_m"),
        altitude=ratio("altitude_rms_m"),
        airspeed=ratio("airspeed_rms_mps"),
        failures=sum(run.failed for run in runs if run.arm == arm),
        other_failures=sum(run.failed for run in runs if run.arm == other),
    )


def sign_flip_p(log_ratios: np.ndarray) -> float:
    """Two-sided sign-flip permutation p-value of the mean log ratio."""
    signs = np.random.default_rng(PERMUTATION_SEED).choice([-1.0, 1.0], size=(PERMUTATIONS, len(log_ratios)))
    observed = abs(float(np.mean(log_ratios)))
    permuted = np.abs(signs @ log_ratios) / len(log_ratios)
    # The tolerance keeps exact ties as ties: the two sums round differently.
    return (1 + int(np.sum(permuted >= observed * (1.0 - 1e-12)))) / (1 + PERMUTATIONS)


def holm(p_values: Sequence[float]) -> list[float]:
    """Holm-adjusted p-values, in the given order."""
    adjusted = [0.0] * len(p_values)
    floor = 0.0
    for rank, index in enumerate(sorted(range(len(p_values)), key=lambda i: p_values[i])):
        floor = max(floor, min(1.0, (len(p_values) - rank) * p_values[index]))
        adjusted[index] = floor
    return adjusted


def decide(runs: Sequence[RunResult], campaign: Campaign = MAIN) -> list[Verdict]:
    """Apply section 6 of the protocol to the complete table of one campaign."""
    require_complete(runs, campaign)
    contrasts = {name: contrast(runs, *arms) for name, arms in PRIMARY.items()}
    p_values = holm([sign_flip_p(np.log(c.path)) for c in contrasts.values()])
    verdicts = []
    for (name, c), p in zip(contrasts.items(), p_values, strict=True):
        reduction = float(np.median(1.0 - c.path))
        better = int(np.sum(c.path < 1.0))
        extra_failures = c.failures - c.other_failures
        altitude, airspeed = float(np.median(c.altitude)), float(np.median(c.airspeed))
        conditions = (
            Condition("1 median path reduction", reduction, ">= 0.10", reduction >= MIN_MEDIAN_REDUCTION),
            Condition("2 sign-flip p, Holm", p, "< 0.05", p < MAX_P),
            Condition("3 scenarios with HJB better", better, ">= 16", better >= MIN_BETTER_SCENARIOS),
            Condition("4a extra failures of HJB", extra_failures, "<= 0", extra_failures <= 0),
            Condition("4b median altitude RMS ratio", altitude, "<= 1.10", altitude <= MAX_COST_RATIO),
            Condition("4c median airspeed RMS ratio", airspeed, "<= 1.10", airspeed <= MAX_COST_RATIO),
        )
        verdicts.append(Verdict(name, conditions))
    return verdicts


def combine(main: Sequence[RunResult], lookahead: Sequence[RunResult]) -> list[CombinedVerdict]:
    """Apply section 11 of the protocol; raise ``ValueError`` while either table is incomplete."""
    pairs = zip(decide(main, MAIN), decide(lookahead, LOOKAHEAD), strict=True)
    _require_shared_setups([*main, *lookahead])
    return [CombinedVerdict(first.name, first, second) for first, second in pairs]


def _contrast_summary(c: Contrast) -> dict[str, Any]:
    worst = int(np.argmax(c.path))
    return {
        "median_path_ratio": float(np.median(c.path)),
        "worst_path_ratio": float(c.path[worst]),
        "worst_scenario": c.scenarios[worst],
        "better_scenarios": int(np.sum(c.path < 1.0)),
        "median_altitude_ratio": float(np.median(c.altitude)),
        "worst_altitude_ratio": float(np.max(c.altitude)),
        "median_airspeed_ratio": float(np.median(c.airspeed)),
        "worst_airspeed_ratio": float(np.max(c.airspeed)),
        "failures": c.failures,
        "other_failures": c.other_failures,
        "path_ratio_by_scenario": dict(zip(c.scenarios, c.path.tolist(), strict=True)),
    }


def _campaign_tables(runs: Sequence[RunResult], campaign: Campaign) -> dict[str, Any]:
    names = [arm.name for arm in campaign.arms]
    arms = {}
    for arm in names:
        table: dict[str, Any] = {"failures": sum(run.failed for run in runs if run.arm == arm)}
        for measure in ARM_MEASURES:
            values = list(scenario_values(runs, arm, measure).values())
            table[measure] = {"median": float(np.median(values)), "worst": max(values)}
        arms[arm] = table
    return {
        "contrasts": {
            f"{name}: {arm} / {other}": _contrast_summary(contrast(runs, arm, other))
            for name, (arm, other) in (PRIMARY | SECONDARY).items()
            if arm in names and other in names
        },
        "arms": arms,
    }


def analyse(main: Sequence[RunResult], lookahead: Sequence[RunResult]) -> dict[str, Any]:
    """Return the combined verdicts and the tables of both campaigns.

    Every summary shows the worst scenario beside the median. Raises
    ``ValueError`` while either table is incomplete.
    """
    return {
        "verdicts": [{**asdict(v), "supported": v.supported, "outcome": v.outcome} for v in combine(main, lookahead)],
        MAIN.name: _campaign_tables(main, MAIN),
        LOOKAHEAD.name: _campaign_tables(lookahead, LOOKAHEAD),
    }


def to_markdown(analysis: dict[str, Any]) -> str:
    """Render :func:`analyse` as tables."""
    lines = ["# Fair comparison: results", "", "## Verdicts", ""]
    lines += ["A claim is supported only if every condition holds in both campaigns.", ""]
    for verdict in analysis["verdicts"]:
        lines += [f"**{verdict['name']}: {verdict['outcome']}**", ""]
        lines += ["| Condition | Required | Main | Holds | Lookahead | Holds |", "|---|---|---|---|---|---|"]
        for first, second in zip(
            verdict[MAIN.name]["conditions"], verdict[LOOKAHEAD.name]["conditions"], strict=True
        ):
            cells = [f"{c['value']:.5g} | {'yes' if c['holds'] else 'no'}" for c in (first, second)]
            lines.append(f"| {first['name']} | {first['required']} | " + " | ".join(cells) + " |")
        lines.append("")
    for campaign in (MAIN, LOOKAHEAD):
        lines += _campaign_markdown(campaign.name, analysis[campaign.name])
    return "\n".join(lines).rstrip("\n") + "\n"


def _campaign_markdown(title: str, tables: dict[str, Any]) -> list[str]:
    contrasts, arms = tables["contrasts"], tables["arms"]
    lines = [f"## Campaign `{title}`", "", "### Contrasts (ratio first / second; below 1 favours the first)", ""]
    lines.append(
        "| Contrast | Path median | Path worst | Better | Altitude median / worst | Airspeed median / worst | Failed |"
    )
    lines.append("|---|---|---|---|---|---|---|")
    for name, c in contrasts.items():
        lines.append(
            f"| {name} | {c['median_path_ratio']:.3f} | {c['worst_path_ratio']:.3f} ({c['worst_scenario']}) "
            f"| {c['better_scenarios']} of {SCENARIO_COUNT} "
            f"| {c['median_altitude_ratio']:.3f} / {c['worst_altitude_ratio']:.3f} "
            f"| {c['median_airspeed_ratio']:.3f} / {c['worst_airspeed_ratio']:.3f} "
            f"| {c['failures']} / {c['other_failures']} |"
        )
    lines += ["", "### Arms (median / worst over scenarios)", ""]
    lines += ["| Arm | Failures | " + " | ".join(ARM_MEASURES) + " |", "|---" * (len(ARM_MEASURES) + 2) + "|"]
    for arm, table in arms.items():
        cells = [f"{table[m]['median']:.3g} / {table[m]['worst']:.3g}" for m in ARM_MEASURES]
        lines.append(f"| {arm} | {table['failures']} | " + " | ".join(cells) + " |")
    lines += ["", "### Path ratio per scenario", "", "| Scenario | " + " | ".join(contrasts) + " |"]
    lines.append("|---" * (len(contrasts) + 1) + "|")
    for scenario in next(iter(contrasts.values()))["path_ratio_by_scenario"]:
        cells = [f"{c['path_ratio_by_scenario'][scenario]:.3f}" for c in contrasts.values()]
        lines.append(f"| {scenario} | " + " | ".join(cells) + " |")
    return [*lines, ""]
