"""The ``uavsim`` command."""
from __future__ import annotations

import csv
import re
from pathlib import Path

import pytest

from uavsim import cli, server


def fly(capsys: pytest.CaptureFixture[str], *options: str) -> str:
    assert cli.main(["fly", *options]) == 0
    return capsys.readouterr().out


def path_rms_m(summary: str) -> float:
    found = re.search(r"path error +([\d.]+) m RMS", summary)
    assert found is not None, summary
    return float(found[1])


def test_server_is_reachable_from_this_computer_only_unless_told_otherwise(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = []
    monkeypatch.setattr(server.uvicorn, "run", lambda app, **options: calls.append((options["host"], options["port"])))
    server.main()
    assert cli.main(["serve"]) == 0
    assert cli.main(["serve", "--host", "0.0.0.0", "--port", "9000"]) == 0
    assert calls == [("127.0.0.1", 8000), ("127.0.0.1", 8000), ("0.0.0.0", 9000)]


def test_fly_prints_a_summary_and_writes_every_step(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    table = tmp_path / "new" / "flight.csv"
    summary = fly(capsys, "--controller", "sharq_hjb", "--wind-e", "5", "--duration", "25", "--csv", str(table))
    assert "sharq_hjb" in summary
    assert "north 0, east 5, turbulence 0 m/s" in summary
    with table.open(newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    assert len(rows) == 2500
    assert float(rows[-1]["t_s"]) == 25.0
    errors = [float(row["path_error_m"]) for row in rows if row["path_error_m"]]
    assert 0 < len(errors) < len(rows)  # no path error during the climb
    assert path_rms_m(summary) == pytest.approx((sum(e * e for e in errors) / len(errors)) ** 0.5, abs=0.0501)


def test_fly_claims_no_path_error_where_there_is_no_path(capsys: pytest.CaptureFixture[str]) -> None:
    assert "none yet" in fly(capsys, "--duration", "2")
    assert "not defined" in fly(capsys, "--duration", "2", "--profile", "fight_mode")


@pytest.mark.parametrize(
    "options",
    [["--wind-e", "11"], ["--wind-n", "nan"], ["--turbulence", "-1"], ["--controller", "pid"], ["--profile", "x"]],
)
def test_fly_refuses_what_it_cannot_fly(options: list[str], capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit, match="2"):
        cli.main(["fly", *options])
    assert options[0] in capsys.readouterr().err


def test_benchmark_and_fair_comparison_take_their_own_arguments(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    benchmark = ["--output-dir", str(tmp_path), "--max-scenarios", "1", "--duration", "0.1"]
    assert cli.main(["benchmark", "run", *benchmark]) == 0
    assert '"episodes": 3' in capsys.readouterr().out
    assert cli.main(["fair-comparison", "--dir", str(tmp_path), "scenarios"]) == 0
    assert "24 scenarios" in capsys.readouterr().out
    with pytest.raises(SystemExit, match="0"):
        cli.main(["benchmark", "--help"])
    assert "usage: uavsim benchmark" in capsys.readouterr().out
