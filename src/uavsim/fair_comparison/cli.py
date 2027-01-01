"""Command line of the fair comparison."""
from __future__ import annotations

import argparse
import json
import logging
import sys
from dataclasses import asdict
from pathlib import Path

from .analysis import analyse, to_markdown
from .campaign import (
    CHECK_FILE,
    GateError,
    current_commit,
    library_versions,
    read_runs,
    require_passed_check,
    run_campaign,
    source_sha256,
    table_sources,
)
from .checks import run_checks
from .design import (
    CAMPAIGNS,
    DEFAULT_DIR,
    LOOKAHEAD,
    MAIN,
    SCENARIO_FILE,
    all_jobs,
    draw_scenarios,
    load_scenarios,
    save_scenarios,
)


def _scenarios(args: argparse.Namespace) -> int:
    path = args.dir / SCENARIO_FILE
    scenarios = draw_scenarios()
    if path.exists() and load_scenarios(path) != scenarios:
        raise GateError(f"{path} differs from the seeded draw; it is not overwritten")
    save_scenarios(path, scenarios)
    print(f"{len(scenarios)} scenarios in {path}")
    return 0


def _check(args: argparse.Namespace) -> int:
    path = args.dir / CHECK_FILE
    result = {
        "passed": False,
        "commit": current_commit(),
        "source_sha256": source_sha256(args.dir),
        "versions": library_versions(),
        "items": [],
    }
    path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")  # an interrupted check is not a pass
    items = run_checks(args.dir / SCENARIO_FILE, args.workers)
    result["items"] = [asdict(item) for item in items]
    result["passed"] = all(item.passed for item in items) and source_sha256(args.dir) == result["source_sha256"]
    path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    for item in items:
        print(f"{'PASS' if item.passed else 'FAIL'}  {item.name}: {item.evidence}")
    print("5 independent review: not automatic")
    return 0 if result["passed"] else 1


def _run(args: argparse.Namespace) -> int:
    source = source_sha256(args.dir)
    require_passed_check(args.dir / CHECK_FILE, commit=current_commit(), source_sha256=source)
    campaign = CAMPAIGNS[args.campaign]
    jobs = all_jobs(load_scenarios(args.dir / SCENARIO_FILE), campaign)
    run_campaign(jobs, args.dir / campaign.runs_file, source, args.workers)
    return 0


def _analyse(args: argparse.Namespace) -> int:
    tables = [args.dir / campaign.runs_file for campaign in (MAIN, LOOKAHEAD)]
    missing = [path.name for path in tables if not path.exists()]
    if missing:
        raise GateError(f"no verdict before both campaigns are complete; missing: {', '.join(missing)}")
    if len(set().union(*(table_sources(path) for path in tables))) != 1:
        raise GateError("no verdict: the two tables were not flown with one and the same source code")
    try:
        result = analyse(*(read_runs(path) for path in tables))
    except ValueError as error:
        raise GateError(f"no verdict: {error}") from error
    text = to_markdown(result)
    (args.dir / "analysis.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    (args.dir / "RESULTS.md").write_text(text, encoding="utf-8")
    print(text)
    return 0


def main(argv: list[str] | None = None, prog: str | None = None) -> int:
    """Run one command; a closed gate prints its reason and returns 2."""
    parser = argparse.ArgumentParser(
        prog=prog, description="Fair comparison of the command supervisors, see PROTOCOL.md."
    )
    parser.add_argument("--dir", type=Path, default=DEFAULT_DIR, help="folder of scenarios, check result and runs")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("scenarios", help="draw and store the scenarios").set_defaults(run=_scenarios)
    check = commands.add_parser("check", help="run the checks that must pass before the decisive run")
    check.set_defaults(run=_check)
    run = commands.add_parser("run", help="fly a decisive campaign; continues where it stopped")
    run.add_argument("--campaign", choices=list(CAMPAIGNS), default=MAIN.name, help="see PROTOCOL.md, section 11")
    run.set_defaults(run=_run)
    for command in (check, run):
        command.add_argument("--workers", type=int, default=10, help="parallel processes")
    commands.add_parser("analyse", help="apply the decision rule to both finished campaigns").set_defaults(run=_analyse)
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    try:
        return args.run(args)
    except GateError as error:
        print(f"refused: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
