"""Switches, fixed path, flight scoring, campaign and decision rule of the fair comparison."""
from __future__ import annotations

import json
import sys
from dataclasses import asdict, replace
from math import atan2, degrees, pi, sqrt
from pathlib import Path

import numpy as np
import pytest

from uavsim.fair_comparison import campaign, cli, design, flight
from uavsim.fair_comparison.analysis import analyse, combine, decide, holm, sign_flip_p, to_markdown
from uavsim.fair_comparison.checks import CheckItem, NoOpHJBSupervisor, NoOpQSupervisor
from uavsim.fair_comparison.design import ARMS, CAMPAIGNS, SEEDS, Campaign, Scenario
from uavsim.missions import FixedPath, FixedPathMission
from uavsim.modes import SHARQ_HJB_CONTROLLER_MODE
from uavsim.runtime import PUBLISHED_OPTIONS, Runtime, RuntimeOptions

PATH = FixedPath(radius_m=200.0, turn=1, airspeed_mps=30.0)
SCENARIO = Scenario(
    name="invented",
    airspeed_mps=32.0,
    wind_speed_mps=5.0,
    wind_n_mps=3.0,
    wind_e_mps=4.0,
    wind_d_mps=0.5,
    turbulence_std_mps=1.0,
    turn=-1,
    bank_deg=25.0,
    radius_m=(32.0 + 5.0) ** 2 / (9.80665 * np.tan(np.radians(25.0))),
)


def has_commit() -> bool:
    """Tell whether the campaign can name its commit; it cannot in an unpacked archive."""
    try:
        campaign.current_commit()
    except campaign.GateError:
        return False
    return True


needs_commit = pytest.mark.skipif(not has_commit(), reason="the campaign gate needs a git commit")
needs_lock = pytest.mark.skipif(sys.platform == "win32", reason="a campaign locks its table, which needs Linux, macOS or WSL")
needs_proc = pytest.mark.skipif(not Path("/proc/self/fd").is_dir(), reason="the open files of a worker are read from /proc")


def airborne(**switches: str) -> Runtime:
    return Runtime.create_airborne(PATH, RuntimeOptions(**switches))  # type: ignore[arg-type]


# -- switches -------------------------------------------------------------------


def test_default_options_are_corrected_and_the_published_ones_have_a_name() -> None:
    assert RuntimeOptions() == RuntimeOptions("air", "off", "white_noise", "course", "specific_force")
    assert RuntimeOptions("ground", "residual_modes", "legacy", "heading", "acceleration") == PUBLISHED_OPTIONS
    assert Runtime.create().options == RuntimeOptions()


def test_arms_keep_the_published_load_factor() -> None:
    assert {arm.options().load_factor for arm in ARMS.values()} == {"acceleration"}


def test_unknown_switch_value_is_rejected() -> None:
    with pytest.raises(ValueError, match="slip_feedback"):
        RuntimeOptions(slip_feedback="wind")  # type: ignore[arg-type]


def test_air_slip_feedback_regulates_the_air_relative_lateral_velocity() -> None:
    rudder = {}
    kp = ki = 0.0
    for slip in ("ground", "air"):
        rt = airborne(slip_feedback=slip)
        rt.wind.steady_e = 2.0  # nose north, no ground drift: the air moves past at v = -2 m/s
        rudder[slip] = float(rt.step()["delta_cmd"][2])
        kp, ki = rt.P.sideslip_kp, rt.P.sideslip_ki
    assert rudder["ground"] == pytest.approx(0.0, abs=1e-12)
    assert rudder["air"] == pytest.approx(kp * 2.0 + ki * 0.005 * 2.0)
    assert abs(rudder["air"]) > 1e-3


def test_default_options_hold_a_circle_in_wind_where_the_published_ones_drift_off() -> None:
    def worst_error(options: RuntimeOptions) -> float:
        rt = Runtime.create_airborne(FixedPath(radius_m=400.0, turn=1, airspeed_mps=35.0), options)
        rt.wind.steady_n = rt.wind.steady_e = 6.0
        errors = []
        for _ in range(5000):
            rt.step()
            if rt.t > 25.0:
                errors.append(abs(rt.mission.guidance.radial_error_m))
        return max(errors)

    assert worst_error(RuntimeOptions()) < 5.0
    assert worst_error(PUBLISHED_OPTIONS) > 50.0


@pytest.mark.parametrize(
    ("policy", "hjb", "wind", "active"),
    [
        ("residual_modes", False, 5.0, False),
        ("residual_modes", True, 5.0, True),
        ("off", True, 5.0, False),
        ("disturbance", False, 5.0, True),
        ("disturbance", True, 5.0, True),
        ("disturbance", False, 3.9, False),
    ],
)
def test_tecs_policy(policy: str, hjb: bool, wind: float, active: bool) -> None:
    rt = airborne(tecs_policy=policy)
    rt.wind.steady_n = wind
    if hjb:
        rt.controller_mode = SHARQ_HJB_CONTROLLER_MODE
    assert flight.tecs_active(rt, rt.step()) is active


def test_disturbance_policy_ignores_the_residual() -> None:
    """A residual alone starts TECS in the published policy but not in the disturbance policy."""
    seen = {}
    for policy in ("residual_modes", "disturbance"):
        rt = airborne(tecs_policy=policy)
        rt.controller_mode = SHARQ_HJB_CONTROLLER_MODE
        rt.x[2] = -260.0  # 60 m too high: the supervisor acts in calm air
        info = rt.step()
        assert info["q_learning"].residual_active
        seen[policy] = flight.tecs_active(rt, info)
    assert seen == {"residual_modes": True, "disturbance": False}


def test_white_noise_scaling_multiplies_the_gust_by_ten_and_keeps_the_label() -> None:
    gusts = {}
    for scaling in ("legacy", "white_noise"):
        rt = airborne(turbulence_scaling=scaling)
        rt.wind.turbulence_std = 1.5
        gusts[scaling] = np.array([rt.step()["wind"][3:] for _ in range(50)])
        assert rt.wind.turbulence_std == 1.5
    assert np.any(gusts["legacy"])
    np.testing.assert_allclose(gusts["white_noise"], 10.0 * gusts["legacy"], rtol=1e-12)


def test_course_reference_adds_the_crab_angle_and_wraps() -> None:
    rt = airborne(heading_reference="course")
    rt.x[3:9] = [30.0, 3.0, 0.0, 0.0, 0.0, 0.0]  # nose north, drifting east
    command = rt.step()["x_command"][8]
    assert command == pytest.approx(-atan2(3.0, 30.0))

    rt = airborne(heading_reference="course")
    rt.x[3:9] = [30.0, -3.0, 0.0, 0.0, 0.0, pi - 0.01]
    rt.mission.nominal_command = lambda x, t, Ts: np.array([30.0, 200.0, 179.0])  # type: ignore[method-assign]
    info = rt.step()
    assert info["x_command"][8] == pytest.approx(np.radians(179.0) + atan2(3.0, 30.0) - 2.0 * pi)
    assert info["commands"][2] == 179.0  # the guidance course itself stays visible


# -- path and air start ---------------------------------------------------------


@pytest.mark.parametrize(
    ("turn", "n", "e", "on_circle", "expected"),
    [
        (1, 100.0, -7.0, False, 7.0),
        (1, 299.0, 4.0, False, 4.0),
        (1, 300.0, 0.0, True, 0.0),
        (-1, 300.0, 0.0, True, 0.0),
        (1, 500.0, 200.0, True, 0.0),  # east-most quarter of a right turn, centre (300, 200)
        (-1, 500.0, -200.0, True, 0.0),
        (1, 550.0, 200.0, True, 50.0),
        (1, 300.0, 200.0, True, 200.0),
        (1, 330.0, 240.0, True, 150.0),  # 3-4-5 triangle: 50 m from the centre
        (-1, 330.0, 240.0, True, sqrt(30.0**2 + 440.0**2) - 200.0),
    ],
)
def test_path_error_by_hand(turn: int, n: float, e: float, on_circle: bool, expected: float) -> None:
    assert replace(PATH, turn=turn).error_m(n, e, on_circle=on_circle) == pytest.approx(expected, abs=1e-9)


def test_switch_to_the_circle_is_one_way_and_the_path_never_moves() -> None:
    mission = FixedPathMission(PATH)
    x = np.zeros(12)
    x[3] = 30.0

    def at(n: float, e: float) -> np.ndarray:
        x[:2] = n, e
        return mission.nominal_command(x, 1.0, 0.01)

    np.testing.assert_allclose(at(100.0, 0.0), [30.0, 200.0, 0.0], atol=1e-12)
    assert at(100.0, 10.0)[2] < 0.0  # right of the line: steer left
    assert (mission.reference_n, mission.reference_e) == (100.0, 0.0)
    assert mission.guidance.cross_track_error_m == 10.0
    at(299.9, 0.0)
    assert not mission.circle_started
    at(300.0, 0.0)
    assert mission.circle_started
    at(250.0, 0.0)
    assert mission.circle_started
    at(550.0, 200.0)
    assert mission.guidance.radial_error_m == pytest.approx(50.0)
    assert (mission.reference_n, mission.reference_e) == pytest.approx((500.0, 200.0))
    mission.reset()
    assert not mission.circle_started


@pytest.mark.parametrize(
    ("lookahead", "n", "expected"),
    [("shrinking", 100.0, 80.0), ("shrinking", 260.0, 40.0), ("shrinking", 299.9, 1.0),
     ("constant", 100.0, 80.0), ("constant", 299.9, 80.0)],
)
def test_lookahead_at_the_end_of_the_segment(lookahead: str, n: float, expected: float) -> None:
    mission = FixedPathMission(PATH, lookahead)  # type: ignore[arg-type]
    x = np.zeros(12)
    x[:2] = n, 10.0
    heading = mission.nominal_command(x, 1.0, 0.01)[2]
    assert mission.guidance.lookahead_m == pytest.approx(expected)
    correction = 45.0 * (2.0 / pi) * atan2(0.015 * 10.0, 1.0)
    assert heading == pytest.approx(degrees(atan2(-10.0, expected)) - correction)


def test_lookahead_defaults_to_the_published_rule_and_rejects_other_names() -> None:
    assert FixedPathMission(PATH).lookahead == "shrinking"
    with pytest.raises(ValueError, match="lookahead"):
        FixedPathMission(PATH, "long")  # type: ignore[arg-type]


def test_air_start_is_the_wings_level_trim_on_the_path_and_survives_reset() -> None:
    rt = airborne()
    start, actuators = rt.x.copy(), rt.actuators.actual.copy()
    assert list(start[:3]) == [0.0, 0.0, -200.0]
    assert np.linalg.norm(start[3:6]) == pytest.approx(35.0, abs=1e-6)
    assert start[6] == pytest.approx(0.0, abs=1e-9)
    assert start[8] == 0.0
    assert actuators[3] > 0.0
    for _ in range(5):
        rt.step()
    rt.reset()
    assert rt.x.tobytes() == start.tobytes()
    assert rt.actuators.actual.tobytes() == actuators.tobytes()


# -- design ---------------------------------------------------------------------


def test_stored_scenarios_are_the_seeded_draw_and_obey_the_protocol() -> None:
    scenarios = design.draw_scenarios()
    stored = design.load_scenarios(design.DEFAULT_DIR / design.SCENARIO_FILE)
    for drawn, kept in zip(scenarios, stored, strict=True):
        # The math libraries of macOS and Windows round the last digit in another way.
        assert (drawn.name, drawn.turn) == (kept.name, kept.turn)
        assert list(asdict(drawn).values())[1:] == pytest.approx(list(asdict(kept).values())[1:], rel=1e-13)
    assert len({s.name for s in scenarios}) == len(scenarios) == 24
    for s in scenarios:
        assert 25.0 <= s.airspeed_mps <= 38.0
        assert 4.0 <= s.wind_speed_mps <= 10.0
        assert np.hypot(s.wind_n_mps, s.wind_e_mps) == pytest.approx(s.wind_speed_mps)
        assert -1.0 <= s.wind_d_mps <= 1.0
        assert 0.5 <= s.turbulence_std_mps <= 2.0
        assert s.turn in (-1, 1)
        needed = degrees(atan2((s.airspeed_mps + s.wind_speed_mps) ** 2, 9.80665 * s.radius_m))
        assert needed == pytest.approx(s.bank_deg)
        assert 20.0 <= needed <= 35.0


def test_arms_are_the_factorial_plus_course() -> None:
    assert len(ARMS) == 7
    assert {(a.controller_mode, a.tecs) for a in ARMS.values() if a.heading_reference == "heading"} == {
        (mode, tecs)
        for mode in ("fixed_matlab_autopilot", "online_q_learning", "sharq_hjb")
        for tecs in (False, True)
    }
    course = ARMS["course"]
    assert (course.controller_mode, course.tecs, course.heading_reference) == ("fixed_matlab_autopilot", False, "course")
    for arm in ARMS.values():
        assert (arm.options().slip_feedback, arm.options().turbulence_scaling) == ("air", "white_noise")


def test_the_two_campaigns() -> None:
    main, lookahead = CAMPAIGNS["main"], CAMPAIGNS["lookahead"]
    assert main.arms == tuple(ARMS.values())
    assert [arm.name for arm in lookahead.arms] == ["none+tecs", "q+tecs", "hjb+tecs"]
    assert main.runs_file != lookahead.runs_file
    scenarios = design.draw_scenarios()
    for campaign_, lookahead_name, count in ((main, "shrinking", 1680), (lookahead, "constant", 720)):
        jobs = design.all_jobs(scenarios, campaign_)
        assert len(jobs) == count
        assert {arm.lookahead for _, arm, _ in jobs} == {lookahead_name}
        assert {seed for _, _, seed in jobs} == set(SEEDS)
    for arm in lookahead.arms:
        assert replace(arm, lookahead="shrinking") == ARMS[arm.name]
        mission = flight.prepare(SCENARIO, arm, seed=1).mission
        assert isinstance(mission, FixedPathMission)
        assert mission.lookahead == "constant"


# -- one flight -----------------------------------------------------------------


def test_cap_rule_by_hand() -> None:
    assert flight.capped_rms([3.0, 4.0], 2) == pytest.approx(sqrt(12.5))
    assert flight.capped_rms([3.0, 4.0], 4) == pytest.approx(sqrt((9.0 + 16.0 + 2 * 500.0**2) / 4.0))
    assert flight.capped_rms([900.0], 1) == 500.0
    assert flight.capped_rms([], 3) == 500.0


def test_all_arms_share_the_setup_and_finish_a_short_flight() -> None:
    arms = [arm for campaign_ in CAMPAIGNS.values() for arm in campaign_.arms]
    results = [flight.fly(SCENARIO, arm, seed=1, duration_s=0.5) for arm in arms]
    assert [r.lookahead for r in results] == ["shrinking"] * 7 + ["constant"] * 3
    assert len({r.setup_sha256 for r in results}) == 1
    assert not any(r.failed for r in results)
    other_seed = flight.fly(SCENARIO, ARMS["none"], seed=2, duration_s=0.5)
    assert other_seed.setup_sha256 != results[0].setup_sha256


@pytest.mark.parametrize(
    ("position", "reason", "max_error"),
    [((0.0, 0.0, -40.0), "low_altitude", None), ((0.0, 600.0, -200.0), "off_path", 500.0)],
)
def test_failure_stops_the_run_and_keeps_the_cap(position: tuple, reason: str, max_error: float | None) -> None:
    rt = flight.prepare(SCENARIO, ARMS["none"], seed=1)
    rt.x[:3] = position
    result = flight.score(rt, SCENARIO, ARMS["none"], seed=1, duration_s=1.0)
    assert (result.failed, result.failure_reason) == (True, reason)
    assert result.failure_time_s == pytest.approx(0.01)
    assert result.final_path_error_m == 500.0
    assert result.path_rms_m > 490.0
    if max_error is not None:
        assert result.max_path_error_m == max_error


def test_scoring_stays_on_the_circle_after_the_switch() -> None:
    """At the far side of the circle the aircraft flies back south of the segment's end."""
    rt = flight.prepare(SCENARIO, ARMS["none"], seed=1)
    rt.x[:2] = 300.5, 2.0 * SCENARIO.turn * SCENARIO.radius_m
    rt.x[8] = pi
    result = flight.score(rt, SCENARIO, ARMS["none"], seed=1, duration_s=0.2)
    assert rt.x[0] < 300.0
    assert result.max_path_error_m < 5.0  # the segment's line is two radii away


def test_turbulence_and_learner_use_separate_seeded_streams() -> None:
    for arm in ("q", "hjb"):
        rt = flight.prepare(SCENARIO, ARMS[arm], seed=5)
        assert rt.active_supervisor is not None
        assert rt.wind.dryden is not None
        assert rt.wind.dryden.rng.random() == np.random.default_rng(5).random()
        assert rt.active_supervisor.rng.random() == np.random.default_rng(1_000_005).random()


def test_non_finite_state_is_a_failure_with_the_same_setup_hash(monkeypatch: pytest.MonkeyPatch) -> None:
    complete = flight.fly(SCENARIO, ARMS["none"], seed=1, duration_s=0.5)
    integrate = Runtime._integrate

    def diverge(self: Runtime, delta: np.ndarray, wind: np.ndarray) -> np.ndarray:
        if self.t > 0.2:
            raise FloatingPointError("Non-finite state")
        return integrate(self, delta, wind)

    monkeypatch.setattr(Runtime, "_integrate", diverge)
    failed = flight.fly(SCENARIO, ARMS["none"], seed=1, duration_s=0.5)
    assert (failed.failed, failed.failure_reason) == (True, "non_finite")
    assert failed.failure_time_s == pytest.approx(0.22, abs=0.011)
    assert failed.setup_sha256 == complete.setup_sha256
    assert failed.altitude_rms_m < 50.0  # flown time only


def test_real_divergence_is_a_failure_and_a_programming_error_is_not(monkeypatch: pytest.MonkeyPatch) -> None:
    rt = flight.prepare(SCENARIO, ARMS["none"], seed=1)
    rt.x[9] = 1e200  # the roll angle overflows inside an RK4 stage, where cos(inf) raises a plain ValueError
    failed = flight.score(rt, SCENARIO, ARMS["none"], seed=1, duration_s=0.5)
    assert (failed.failed, failed.failure_reason, failed.path_rms_m) == (True, "non_finite", 500.0)

    def broken(self: Runtime) -> dict:
        raise ValueError("wrong argument")

    monkeypatch.setattr(Runtime, "step", broken)
    with pytest.raises(ValueError, match="wrong argument"):
        flight.fly(SCENARIO, ARMS["none"], seed=1, duration_s=0.5)


@pytest.mark.parametrize(("arm", "noop"), [("q", NoOpQSupervisor), ("hjb", NoOpHJBSupervisor)])
def test_forced_noop_equals_the_arm_without_a_residual(arm: str, noop: type) -> None:
    plain = flight.prepare(SCENARIO, ARMS["none"], seed=1)
    forced = flight.prepare(SCENARIO, ARMS[arm], seed=1, supervisor=noop())
    acting = flight.prepare(SCENARIO, ARMS[arm], seed=1)
    for _ in range(300):
        plain.step()
        forced.step()
        acting.step()
        assert plain.x.tobytes() == forced.x.tobytes()
    assert acting.x.tobytes() != plain.x.tobytes()


# -- campaign -------------------------------------------------------------------


def fake_result(
    scenario: str, arm: str, seed: int, lookahead: str = "shrinking", **values: float
) -> flight.RunResult:
    base = {"path_rms_m": 10.0, "altitude_rms_m": 2.0, "airspeed_rms_mps": 1.0} | values
    failed = bool(base.pop("failed", 0.0))
    return flight.RunResult(
        scenario=scenario, arm=arm, lookahead=lookahead, seed=seed, **base, max_path_error_m=1.0, final_path_error_m=1.0,
        activity=0.1, saturation_fraction=0.0, failed=failed, failure_reason="off_path" if failed else "",
        failure_time_s=None, tecs_active_fraction=0.0, residual_active_fraction=0.0, learner_updates=0,
        setup_sha256=f"{scenario}-{seed}", wall_time_s=1.0,
    )


@needs_lock
def test_campaign_resumes_and_drops_a_torn_last_line(tmp_path) -> None:
    jobs = [(SCENARIO, ARMS["none"], seed) for seed in range(4)]
    flown: list[int] = []

    def fly(scenario: Scenario, arm: design.Arm, seed: int) -> flight.RunResult:
        flown.append(seed)
        return fake_result(scenario.name, arm.name, seed)

    out = tmp_path / "runs.csv"
    campaign.run_campaign(jobs[:2], out, "hash", workers=0, fly=fly)
    with out.open("a") as handle:
        handle.write("invented,none,2,10.0")  # killed in the middle of a write
    campaign.run_campaign(jobs, out, "hash", workers=0, fly=fly)
    assert flown == [0, 1, 2, 3]
    assert campaign.read_runs(out) == [fake_result("invented", "none", s) for s in range(4)]
    with pytest.raises(campaign.GateError, match="other source"):
        campaign.run_campaign(jobs, out, "changed", workers=0, fly=fly)


def test_run_refuses_without_a_matching_passed_check(tmp_path) -> None:
    gate = tmp_path / "check.json"
    good = {"passed": True, "commit": "c", "source_sha256": "s"}
    with pytest.raises(campaign.GateError):
        campaign.require_passed_check(gate, commit="c", source_sha256="s")
    for bad in ({"passed": False}, {"commit": "x"}, {"source_sha256": "x"}):
        gate.write_text(json.dumps(good | bad))
        with pytest.raises(campaign.GateError):
            campaign.require_passed_check(gate, commit="c", source_sha256="s")
    gate.write_text(json.dumps(good))
    campaign.require_passed_check(gate, commit="c", source_sha256="s")


def fly_fake(scenario: Scenario, arm: design.Arm, seed: int) -> flight.RunResult:
    return fake_result(scenario.name, arm.name, seed)


def fly_without_the_table(scenario: Scenario, arm: design.Arm, seed: int) -> flight.RunResult:
    """Fail if this worker inherited the table: after a kill it would keep the lock."""
    opened = [p.resolve().name for p in Path("/proc/self/fd").iterdir()]
    assert "runs.csv" not in opened
    return fly_fake(scenario, arm, seed)


@needs_proc
def test_workers_do_not_hold_the_lock_of_the_table(tmp_path) -> None:
    jobs = [(SCENARIO, ARMS["none"], 1)]
    campaign.run_campaign(jobs, tmp_path / "runs.csv", "hash", workers=1, fly=fly_without_the_table)
    assert len(campaign.read_runs(tmp_path / "runs.csv")) == 1


@needs_lock
def test_parallel_campaign_writes_every_run_once(tmp_path) -> None:
    jobs = [(SCENARIO, arm, seed) for arm in ARMS.values() for seed in range(5)]
    out = tmp_path / "runs.csv"
    campaign.run_campaign(jobs, out, "hash", workers=3, fly=fly_fake)
    assert sorted((r.arm, r.seed) for r in campaign.read_runs(out)) == sorted((a.name, seed) for _, a, seed in jobs)


@needs_lock
def test_second_writer_is_refused(tmp_path) -> None:
    out = tmp_path / "runs.csv"

    def fly(scenario: Scenario, arm: design.Arm, seed: int) -> flight.RunResult:
        with pytest.raises(campaign.GateError, match="another campaign"):
            campaign.run_campaign([(scenario, arm, seed)], out, "hash", workers=0, fly=fly_fake)
        return fake_result(scenario.name, arm.name, seed)

    campaign.run_campaign([(SCENARIO, ARMS["none"], 1)], out, "hash", workers=0, fly=fly)
    assert len(campaign.read_runs(out)) == 1


@needs_commit
def test_command_line_refuses_to_run_after_a_failed_check(tmp_path, monkeypatch: pytest.MonkeyPatch) -> None:
    def command(name: str) -> int:
        return cli.main(["--dir", str(tmp_path), name])

    flown = []
    monkeypatch.setattr(cli, "run_campaign", lambda *args: flown.append(args))
    assert command("scenarios") == 0
    assert command("run") == 2
    for passed, check_code, run_code in ((False, 1, 2), (True, 0, 0)):
        items = [CheckItem("one", True, ""), CheckItem("two", passed, "")]
        monkeypatch.setattr(cli, "run_checks", lambda path, workers, items=items: items)
        assert command("check") == check_code
        assert command("run") == run_code
    assert len(flown) == 1
    (tmp_path / design.SCENARIO_FILE).write_text("[]")
    assert command("run") == 2  # the scenarios are part of the source hash
    assert command("scenarios") == 2


# -- decision rule --------------------------------------------------------------

NAMES = [f"s{i:02d}" for i in range(1, 25)]


def table(hjb_path, campaign_: Campaign = CAMPAIGNS["main"], **hjb_values) -> list[flight.RunResult]:
    """Full design: every other arm has path 10, altitude 2, airspeed 1; HJB+TECS as given per scenario."""
    rows = []
    for i, name in enumerate(NAMES):
        for arm in campaign_.arms:
            for seed in SEEDS:
                values = {}
                if arm.name == "hjb+tecs":
                    values = {"path_rms_m": hjb_path[i]} | {k: v[i] for k, v in hjb_values.items()}
                rows.append(fake_result(name, arm.name, seed, arm.lookahead, **values))
    return rows


MAIN_WIN, MAIN_TIE = table([8.0] * 24), table([10.0] * 24)
LOOKAHEAD_WIN = table([8.0] * 24, CAMPAIGNS["lookahead"])
LOOKAHEAD_TIE = table([10.0] * 24, CAMPAIGNS["lookahead"])


def conditions(rows) -> dict[str, tuple[bool, ...]]:
    return {v.name: tuple(c.holds for c in v.conditions) for v in decide(rows)}


def test_clear_win_is_supported_by_hand() -> None:
    verdicts = decide(table([8.0] * 24))
    assert [v.name for v in verdicts] == ["P1", "P2"]
    for v in verdicts:
        assert v.holds
        assert v.conditions[0].value == pytest.approx(0.20)  # 1 - 8/10
        # Only the two all-equal sign patterns reach |T|: p is 1 / 100 001 unless one is drawn; Holm doubles it.
        assert v.conditions[1].value == pytest.approx(2.0 / 100_001.0)
        assert v.conditions[2].value == 24


def test_scenario_value_is_the_mean_over_seeds() -> None:
    rows = table([8.0] * 24)
    rows = [
        replace(r, path_rms_m=17.0) if (r.scenario, r.arm, r.seed) == ("s01", "hjb+tecs", SEEDS[0]) else r for r in rows
    ]
    contrast = analyse(rows, LOOKAHEAD_WIN)["main"]["contrasts"]["P1: hjb+tecs / none+tecs"]
    assert contrast["path_ratio_by_scenario"]["s01"] == pytest.approx(0.89)  # (17 + 9 * 8) / 10 / 10
    assert contrast["worst_path_ratio"] == pytest.approx(0.89)


# Each case breaks exactly one condition: (1) 10 % margin, (2) p < 0.05, (3) 16 of 24, (4a-c) cost.
SINGLE_FAILURES = {
    "margin": (table([9.5] * 24), 0),
    # 16 wins of 11 % against 8 losses of 40 %: mean log ratio = (16 ln 0.89 + 8 ln 1.4) / 24 = +0.034
    "permutation": (table([8.9] * 16 + [14.0] * 8), 1),
    # 15 wins of 40 %, 9 losses of 1 %
    "count": (table([6.0] * 15 + [10.1] * 9), 2),
    "failures": (table([8.0] * 24, failed=[1.0] + [0.0] * 23), 3),
    "altitude": (table([8.0] * 24, altitude_rms_m=[2.3] * 24), 4),
    "airspeed": (table([8.0] * 24, airspeed_rms_mps=[1.2] * 24), 5),
}


@pytest.mark.parametrize("case", SINGLE_FAILURES)
def test_each_condition_alone_decides(case: str) -> None:
    rows, broken = SINGLE_FAILURES[case]
    expected = tuple(i != broken for i in range(6))
    assert conditions(rows) == {"P1": expected, "P2": expected}
    assert not any(v.holds for v in decide(rows))


def test_boundaries_are_inclusive_where_the_protocol_says_at_least_or_at_most() -> None:
    rows = table([5.0] * 16 + [10.0] * 8, altitude_rms_m=[2.2] * 24)
    assert conditions(rows)["P1"] == (True,) * 6


def test_p1_and_p2_are_judged_separately() -> None:
    rows = [replace(r, path_rms_m=7.0) if r.arm == "q+tecs" else r for r in table([8.0] * 24)]
    assert [v.holds for v in decide(rows)] == [True, False]


def test_sign_flip_and_holm_by_hand() -> None:
    # Two scenarios, equal effect: |T*| >= |T| for 2 of the 4 sign patterns.
    assert sign_flip_p(np.array([0.3, 0.3])) == pytest.approx(0.5, abs=0.01)
    assert sign_flip_p(np.array([0.1, 0.2, 0.3])) == pytest.approx(0.25, abs=0.01)
    assert holm([0.01, 0.04]) == [0.02, 0.04]
    assert holm([0.04, 0.03]) == [0.06, 0.06]


def test_incomplete_or_mismatched_tables_are_refused() -> None:
    rows = table([8.0] * 24)
    with pytest.raises(ValueError, match="incomplete"):
        decide(rows[:-1])
    with pytest.raises(ValueError, match="twice"):
        decide([*rows, rows[0]])
    with pytest.raises(ValueError, match="setup"):
        decide([replace(rows[0], setup_sha256="other"), *rows[1:]])


@pytest.mark.parametrize(
    ("main", "lookahead", "outcome"),
    [
        (MAIN_WIN, LOOKAHEAD_WIN, "SUPPORTED"),
        (MAIN_WIN, LOOKAHEAD_TIE, "NOT SUPPORTED, sensitive to the lookahead"),
        (MAIN_TIE, LOOKAHEAD_WIN, "NOT SUPPORTED, sensitive to the lookahead"),
        (MAIN_TIE, LOOKAHEAD_TIE, "NOT SUPPORTED"),
    ],
)
def test_combined_verdict_needs_both_campaigns(main: list, lookahead: list, outcome: str) -> None:
    combined = combine(main, lookahead)
    assert [(c.name, c.outcome) for c in combined] == [("P1", outcome), ("P2", outcome)]
    assert [c.supported for c in combined] == [outcome == "SUPPORTED"] * 2
    assert to_markdown(analyse(main, lookahead)).count(f": {outcome}**") == 2


def test_combined_verdict_keeps_p1_and_p2_apart() -> None:
    lookahead = [replace(r, path_rms_m=7.0) if r.arm == "q+tecs" else r for r in LOOKAHEAD_WIN]
    assert [c.outcome for c in combine(MAIN_WIN, lookahead)] == [
        "SUPPORTED", "NOT SUPPORTED, sensitive to the lookahead"
    ]


def test_no_combined_verdict_from_incomplete_swapped_or_unequal_tables() -> None:
    for main, lookahead in ((MAIN_WIN[:-1], LOOKAHEAD_WIN), (MAIN_WIN, LOOKAHEAD_WIN[:-1]), (MAIN_WIN, [])):
        with pytest.raises(ValueError, match="incomplete"):
            combine(main, lookahead)
    with pytest.raises(ValueError, match="lookahead"):
        combine(MAIN_WIN, [replace(r, lookahead="shrinking") for r in LOOKAHEAD_WIN])
    with pytest.raises(ValueError, match="setup"):
        combine(MAIN_WIN, [replace(r, setup_sha256="x" + r.setup_sha256) for r in LOOKAHEAD_WIN])


@needs_lock
@needs_commit
def test_command_line_flies_each_campaign_into_its_own_table_and_analyses_both(
    tmp_path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def command(*words: str) -> int:
        return cli.main(["--dir", str(tmp_path), *words])

    def write(jobs: list, path: Path, source: str, workers: int) -> None:
        campaign.run_campaign(jobs, path, source, workers=0, fly=lambda s, a, seed: fake_result(
            s.name, a.name, seed, a.lookahead, path_rms_m=8.0 if a.name == "hjb+tecs" else 10.0))

    monkeypatch.setattr(cli, "run_campaign", write)
    monkeypatch.setattr(campaign.os, "fsync", lambda fd: None)
    monkeypatch.setattr(cli, "run_checks", lambda path, workers: [CheckItem("one", True, "")])
    assert command("scenarios") == 0
    assert command("check") == 0
    assert command("run") == 0
    capsys.readouterr()
    assert command("analyse") == 2
    printed = capsys.readouterr()
    assert printed.out == ""  # a single table must not show a verdict
    assert "refused" in printed.err
    assert not (tmp_path / "RESULTS.md").exists()
    assert command("run", "--campaign", "lookahead") == 0
    assert command("analyse") == 0
    table_path = tmp_path / "runs-lookahead.csv"
    original = table_path.read_text(encoding="utf-8")
    source = campaign.source_sha256(tmp_path)
    assert capsys.readouterr().out.count(": SUPPORTED**") == 2
    table_path.write_text(original.replace(source, "0" * 64), encoding="utf-8")
    assert command("analyse") == 2
    assert "same source code" in capsys.readouterr().err
