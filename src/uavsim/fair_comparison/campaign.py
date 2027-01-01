"""All runs of the fair comparison: the gate before them, and a resumable parallel runner."""
from __future__ import annotations

import csv
import hashlib
import json
import logging
import os
import platform
import subprocess
from collections.abc import Callable, Iterator, Sequence
from concurrent.futures import ProcessPoolExecutor, as_completed
from dataclasses import asdict, fields
from multiprocessing import get_context
from pathlib import Path
from typing import TextIO

import numpy as np
import scipy

from ..aircraft_config import CONFIG_ROOT
from .design import SCENARIO_FILE, Arm, Scenario
from .flight import RunResult, fly

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
CHECK_FILE = "check.json"
COLUMNS = [f.name for f in fields(RunResult)] + ["source_sha256"]
logger = logging.getLogger(__name__)

Job = tuple[Scenario, Arm, int]


class GateError(RuntimeError):
    """The campaign must not start or continue."""


def current_commit() -> str:
    """Return the checked-out git commit."""
    command = ["git", "rev-parse", "HEAD"]
    try:
        return subprocess.run(command, cwd=PACKAGE_ROOT, check=True, capture_output=True, text=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError) as error:
        raise GateError("the campaign runs from a git clone installed with `pip install -e .`") from error


def library_versions() -> dict[str, str]:
    """Return the versions that decide the last digits of a run."""
    return {"python": platform.python_version(), "numpy": np.__version__, "scipy": scipy.__version__}


def source_sha256(directory: Path) -> str:
    """Hash everything a run depends on: package, aircraft files, stored scenarios and library versions."""
    digest = hashlib.sha256(json.dumps(library_versions(), sort_keys=True).encode())
    files = [
        *((p.relative_to(PACKAGE_ROOT), p) for p in sorted(PACKAGE_ROOT.rglob("*.py"))),
        *((p.relative_to(CONFIG_ROOT), p) for p in sorted(CONFIG_ROOT.rglob("*.yaml"))),
        (Path(SCENARIO_FILE), directory / SCENARIO_FILE),
    ]
    for name, path in files:
        content = path.read_bytes()
        digest.update(f"{name.as_posix()}\0{len(content)}\0".encode() + content)
    return digest.hexdigest()


def require_passed_check(path: Path, *, commit: str, source_sha256: str) -> None:
    """Raise :class:`GateError` unless ``path`` holds a passed check of exactly this code."""
    if not path.exists():
        raise GateError(f"no check result at {path}; run `uavsim fair-comparison check` first")
    result = json.loads(path.read_text(encoding="utf-8"))
    if result.get("passed") is not True:
        raise GateError(f"the check in {path} did not pass")
    for key, expected in (("commit", commit), ("source_sha256", source_sha256)):
        if result.get(key) != expected:
            raise GateError(f"the check in {path} belongs to another {key}; run the check again")


def _parse(row: dict[str, str]) -> RunResult:
    convert: dict[str, Callable[[str], object]] = {
        "str": str,
        "int": int,
        "float": float,
        "bool": lambda text: {"True": True, "False": False}[text],
        "float | None": lambda text: float(text) if text else None,
    }
    return RunResult(**{f.name: convert[str(f.type)](row[f.name]) for f in fields(RunResult)})  # type: ignore[arg-type]


def read_runs(path: Path) -> list[RunResult]:
    """Read the campaign table."""
    with path.open(newline="", encoding="utf-8") as handle:
        return [_parse(row) for row in csv.DictReader(handle)]


def table_sources(path: Path) -> set[str]:
    """Return the source hashes stored in a campaign table."""
    with path.open(newline="", encoding="utf-8") as handle:
        return {row["source_sha256"] for row in csv.DictReader(handle)}


def _open_table(path: Path, source: str) -> tuple[TextIO, set[tuple[str, str, int]]]:
    """Lock the table for this process, drop a torn last line, and return the finished runs."""
    try:
        import fcntl  # not on Windows, where everything but a campaign works
    except ModuleNotFoundError as error:
        raise GateError("a campaign needs the file locks of Linux or macOS; on Windows use WSL") from error
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = path.open("a+", newline="", encoding="utf-8")
    try:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError as error:
        handle.close()
        raise GateError(f"another campaign is writing {path}") from error
    content = path.read_bytes()
    complete = content[: content.rfind(b"\n") + 1]
    os.truncate(path, len(complete))
    rows = list(csv.DictReader(complete.decode("utf-8").splitlines()))
    if any(row["source_sha256"] != source for row in rows):
        handle.close()
        raise GateError(f"{path} holds runs of other source code; do not mix them")
    if not complete:
        csv.DictWriter(handle, COLUMNS).writeheader()
    return handle, {(row["scenario"], row["arm"], int(row["seed"])) for row in rows}


def _results(
    jobs: Sequence[Job], workers: int, fly: Callable[[Scenario, Arm, int], RunResult]
) -> Iterator[RunResult]:
    """Yield results as they finish; ``workers=0`` flies in this process."""
    if workers == 0:
        for job in jobs:
            yield fly(*job)
        return
    # Spawned workers do not inherit the table's lock, so a killed campaign can be resumed at once.
    with ProcessPoolExecutor(workers, mp_context=get_context("spawn")) as pool:
        futures = [pool.submit(fly, *job) for job in jobs]
        try:
            for future in as_completed(futures):
                yield future.result()
        finally:
            pool.shutdown(wait=False, cancel_futures=True)


def run_campaign(
    jobs: Sequence[Job],
    path: Path,
    source: str,
    workers: int,
    fly: Callable[[Scenario, Arm, int], RunResult] = fly,
) -> None:
    """Fly every job that is not in the table yet and append one row per finished run.

    Only the parent process writes, and each row reaches the disk before the
    next one. Progress goes to the log as a count, never as a result.
    """
    handle, finished = _open_table(path, source)
    with handle:
        writer = csv.DictWriter(handle, COLUMNS)
        open_jobs = [job for job in jobs if (job[0].name, job[1].name, job[2]) not in finished]
        logger.info("%d runs finished earlier, %d to fly", len(finished), len(open_jobs))
        for count, result in enumerate(_results(open_jobs, workers, fly), start=1):
            writer.writerow(asdict(result) | {"source_sha256": source})
            handle.flush()
            os.fsync(handle.fileno())
            if count % 20 == 0 or count == len(open_jobs):
                logger.info("%d of %d", count, len(open_jobs))
