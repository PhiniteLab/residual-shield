"""Scenarios, arms and seeds of the fair comparison, as fixed in the protocol."""
from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import asdict, dataclass, replace
from itertools import product
from math import cos, pi, radians, sin, tan
from pathlib import Path
from typing import Literal

import numpy as np

from ..missions import FixedPath, Lookahead
from ..modes import (
    FIXED_CONTROLLER_MODE,
    Q_LEARNING_CONTROLLER_MODE,
    SHARQ_HJB_CONTROLLER_MODE,
    ControllerMode,
)
from ..runtime import RuntimeOptions

_CHECKOUT = Path(__file__).resolve().parents[3]
# An installed package has no checkout around it; its commands then work in the current folder.
DEFAULT_DIR = (_CHECKOUT if (_CHECKOUT / "pyproject.toml").exists() else Path()) / "experiments" / "fair-comparison"
SCENARIO_FILE = "scenarios.json"
SCENARIO_COUNT = 24
SCENARIO_SEED = 20270101
SEEDS: tuple[int, ...] = tuple(range(9001, 9011))
LEARNER_SEED_OFFSET = 1_000_000  # keeps the learner's random stream apart from the turbulence
DURATION_S = 90.0
GRAVITY_MPS2 = 9.80665


@dataclass(frozen=True)
class Scenario:
    """One route with its wind. Wind components point where the air moves to, in N/E/D."""

    name: str
    airspeed_mps: float
    wind_speed_mps: float
    wind_n_mps: float
    wind_e_mps: float
    wind_d_mps: float
    turbulence_std_mps: float
    turn: int
    bank_deg: float
    radius_m: float

    def path(self) -> FixedPath:
        """Return the route in the form the mission flies."""
        return FixedPath(radius_m=self.radius_m, turn=self.turn, airspeed_mps=self.airspeed_mps)


@dataclass(frozen=True)
class Arm:
    """One equipment variant under test."""

    name: str
    controller_mode: ControllerMode
    tecs: bool
    heading_reference: Literal["heading", "course"] = "heading"
    lookahead: Lookahead = "shrinking"

    def options(self) -> RuntimeOptions:
        """Return the switches; slip feedback, turbulence and load factor are the same in every arm."""
        return RuntimeOptions(
            slip_feedback="air",
            tecs_policy="disturbance" if self.tecs else "off",
            turbulence_scaling="white_noise",
            heading_reference=self.heading_reference,
            load_factor="acceleration",
        )


ARMS: dict[str, Arm] = {
    arm.name: arm
    for arm in (
        Arm("none", FIXED_CONTROLLER_MODE, tecs=False),
        Arm("q", Q_LEARNING_CONTROLLER_MODE, tecs=False),
        Arm("hjb", SHARQ_HJB_CONTROLLER_MODE, tecs=False),
        Arm("none+tecs", FIXED_CONTROLLER_MODE, tecs=True),
        Arm("q+tecs", Q_LEARNING_CONTROLLER_MODE, tecs=True),
        Arm("hjb+tecs", SHARQ_HJB_CONTROLLER_MODE, tecs=True),
        Arm("course", FIXED_CONTROLLER_MODE, tecs=False, heading_reference="course"),
    )
}


@dataclass(frozen=True)
class Campaign:
    """A set of arms flown over all scenarios and seeds into one table."""

    name: str
    arms: tuple[Arm, ...]
    runs_file: str


MAIN = Campaign("main", tuple(ARMS.values()), "runs.csv")
LOOKAHEAD = Campaign(
    "lookahead",
    tuple(replace(ARMS[name], lookahead="constant") for name in ("none+tecs", "q+tecs", "hjb+tecs")),
    "runs-lookahead.csv",
)
CAMPAIGNS: dict[str, Campaign] = {campaign.name: campaign for campaign in (MAIN, LOOKAHEAD)}


def draw_scenario(rng: np.random.Generator, name: str) -> Scenario:
    """Draw one scenario; it takes its seven numbers in the order the protocol names them."""
    airspeed = float(rng.uniform(25.0, 38.0))
    wind = float(rng.uniform(4.0, 10.0))
    direction = float(rng.uniform(0.0, 2.0 * pi))
    wind_d = float(rng.uniform(-1.0, 1.0))
    turbulence = float(rng.uniform(0.5, 2.0))
    turn = 1 if rng.integers(2) else -1
    bank_deg = float(rng.uniform(20.0, 35.0))
    return Scenario(
        name=name,
        airspeed_mps=airspeed,
        wind_speed_mps=wind,
        wind_n_mps=wind * cos(direction),
        wind_e_mps=wind * sin(direction),
        wind_d_mps=wind_d,
        turbulence_std_mps=turbulence,
        turn=turn,
        bank_deg=bank_deg,
        radius_m=(airspeed + wind) ** 2 / (GRAVITY_MPS2 * tan(radians(bank_deg))),
    )


def draw_scenarios() -> list[Scenario]:
    """Draw the 24 scenarios of the protocol."""
    rng = np.random.default_rng(SCENARIO_SEED)
    return [draw_scenario(rng, f"s{index:02d}") for index in range(1, SCENARIO_COUNT + 1)]


def save_scenarios(path: Path, scenarios: Sequence[Scenario]) -> None:
    """Store the scenarios as JSON; floats keep every digit."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps([asdict(s) for s in scenarios], indent=2) + "\n", encoding="utf-8")


def load_scenarios(path: Path) -> list[Scenario]:
    """Read stored scenarios."""
    return [Scenario(**entry) for entry in json.loads(path.read_text(encoding="utf-8"))]


def all_jobs(scenarios: Sequence[Scenario], campaign: Campaign) -> list[tuple[Scenario, Arm, int]]:
    """Return every run of a campaign."""
    return list(product(scenarios, campaign.arms, SEEDS))
