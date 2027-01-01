"""A user's own policy: observation and action, the runtime hook, and the Gymnasium environment."""
from __future__ import annotations

import warnings
from dataclasses import replace
from math import cos, pi, sin

import gymnasium as gym
import numpy as np
import pytest
from gymnasium.utils.env_checker import check_env
from numpy.typing import ArrayLike

import uavsim.envs
from uavsim.envs.path_follow import PathFollowEnv, reward
from uavsim.fair_comparison import flight
from uavsim.fair_comparison.design import ARMS, Scenario, draw_scenario, draw_scenarios
from uavsim.policy import (
    DISCRETE_ACTIONS,
    OBSERVATION_NAMES,
    RESIDUAL_LIMITS,
    SAMPLES_PER_DECISION,
    attach_policy,
    fly_policy,
)
from uavsim.q_learning import ACTIONS
from uavsim.runtime import Runtime

WINDY = Scenario(
    name="windy",
    airspeed_mps=32.0,
    wind_speed_mps=7.5,
    wind_n_mps=-4.5,
    wind_e_mps=6.0,
    wind_d_mps=0.5,
    turbulence_std_mps=1.2,
    turn=-1,
    bank_deg=29.9,
    radius_m=277.0,
)
CALM = replace(
    WINDY, name="calm", wind_speed_mps=0.0, wind_n_mps=0.0, wind_e_mps=0.0, wind_d_mps=0.0, turbulence_std_mps=0.0
)
STORM = replace(WINDY, name="storm", wind_speed_mps=30.0, wind_n_mps=0.0, wind_e_mps=30.0, turbulence_std_mps=6.0)
ZERO = np.zeros(3, dtype=np.float32)


def zero_policy(_observation: np.ndarray) -> ArrayLike:
    return ZERO


def steering_policy(observation: np.ndarray) -> ArrayLike:
    """Steer towards the path; any policy whose action depends on the observation would do."""
    named = dict(zip(OBSERVATION_NAMES, observation, strict=True))
    return np.array([0.3, -0.2, -2.0 * named["path_error"] - named["track_angle_sin"]])


def observe(n: float, e: float, heading_rad: float, *, scenario: Scenario = CALM, altitude: float = 210.0) -> dict:
    """Observation of an aircraft that flies level at 30 m/s over ground at the given place."""
    rt = flight.prepare(scenario, ARMS["course"], seed=1)
    supervisor = attach_policy(rt, zero_policy)
    rt.x[:] = [n, e, -altitude, 30.0, 0.0, 0.0, 0.0, 0.0, heading_rad, 0.0, 0.0, 0.0]
    return dict(zip(OBSERVATION_NAMES, supervisor.observe(rt.nominal_command()), strict=True))


# -- observation and action ------------------------------------------------------


def test_observation_on_the_segment_by_hand() -> None:
    seen = observe(100.0, 10.0, pi / 2.0)
    expected = {
        "path_error": 10.0 / 25.0,
        "track_angle_sin": 1.0,
        "track_angle_cos": 0.0,
        "crab_angle": 0.0,
        "tailwind": 0.0,
        "airspeed_error": (30.0 - 32.0) / 15.0,
        "altitude_error": 10.0 / 20.0,
        "climb_rate": 0.0,
        "roll": 0.0,
        "pitch": 0.0,
        "roll_rate": 0.0,
        "pitch_rate": 0.0,
        "yaw_rate": 0.0,
        "turn_curvature": -100.0 / 277.0,
        "straight_left": 200.0 / 300.0,
    }
    assert set(OBSERVATION_NAMES) == {*expected, "actuator_use"}
    for name, value in expected.items():
        assert seen[name] == pytest.approx(value, abs=1e-6), name


@pytest.mark.parametrize("turn", [-1, 1])
def test_outside_of_the_circle_is_right_in_a_left_turn_and_left_in_a_right_turn(turn: int) -> None:
    scenario = replace(CALM, turn=turn)
    seen = observe(300.0 + 277.0 + 5.0, turn * 277.0, turn * pi / 2.0, scenario=scenario)
    assert seen["path_error"] == pytest.approx(-turn * 5.0 / 25.0, abs=1e-6)
    assert seen["track_angle_sin"] == pytest.approx(0.0, abs=1e-6)
    assert seen["track_angle_cos"] == pytest.approx(1.0, abs=1e-6)
    assert seen["turn_curvature"] == pytest.approx(turn * 100.0 / 277.0)
    assert seen["straight_left"] == 0.0


def test_wind_appears_as_tailwind_and_airspeed() -> None:
    tail = replace(CALM, wind_n_mps=6.0)
    seen = observe(100.0, 0.0, 0.0, scenario=tail)
    assert seen["tailwind"] == pytest.approx(6.0 / 20.0, abs=1e-6)
    assert seen["airspeed_error"] == pytest.approx((24.0 - 32.0) / 15.0, abs=1e-6)


def test_discrete_actions_are_the_published_ones() -> None:
    assert (DISCRETE_ACTIONS * RESIDUAL_LIMITS).tolist() == [list(action) for action in ACTIONS]
    assert np.abs(DISCRETE_ACTIONS).max() == 1.0


# -- a policy in the runtime and in the fair comparison ----------------------------


@pytest.mark.parametrize("base", ["course", "none", "none+tecs"])
def test_zero_policy_scores_exactly_like_the_unassisted_arm(base: str) -> None:
    expected = flight.fly(WINDY, ARMS[base], seed=3, duration_s=3.0)
    result = fly_policy(WINDY, zero_policy, seed=3, base=base, duration_s=3.0)
    assert replace(result, arm=base, wall_time_s=expected.wall_time_s) == expected
    assert result.arm == "policy"


def test_zero_action_hands_on_the_very_command_of_the_autopilot() -> None:
    supervisor = attach_policy(flight.prepare(CALM, ARMS["course"], seed=1), zero_policy)
    nominal = np.array([32.1, 200.0, 0.1])
    commands, metrics = supervisor.begin_step(nominal)
    assert commands is nominal
    assert not metrics.residual_active


def test_residual_is_clipped_scaled_held_and_wrapped() -> None:
    calls = []

    def policy(observation: np.ndarray) -> ArrayLike:
        calls.append(observation)
        return [5.0, -0.5, 1.0]

    rt = flight.prepare(CALM, ARMS["course"], seed=1)
    supervisor = attach_policy(rt, policy)
    nominal = np.array([32.0, 200.0, 179.0])
    for _ in range(2 * SAMPLES_PER_DECISION + 1):
        commands, metrics = supervisor.begin_step(nominal)
        assert commands.tolist() == [34.0, 195.0, -178.0]
        assert metrics.residual_active
    assert nominal.tolist() == [32.0, 200.0, 179.0]
    assert len(calls) == 3


def test_shifted_command_stays_in_the_range_of_the_published_supervisors() -> None:
    supervisor = attach_policy(flight.prepare(CALM, ARMS["course"], seed=1), lambda _observation: [-1.0, -1.0, 0.0])
    commands, _ = supervisor.begin_step(np.array([21.0, 4.0, 0.0]))
    assert commands.tolist() == [20.0, 0.0, 0.0]


def test_policy_flies_in_a_live_mission_and_restarts_with_it() -> None:
    rt = Runtime.create("loiter_orbit")
    attach_policy(rt, lambda _observation: [0.0, -1.0, 0.0])
    assert rt.step()["commands"][1] == rt.mission.active_config().target_altitude_m - 10.0
    for _ in range(300):
        rt.step()
    first = rt.x.tobytes()
    rt.reset()
    for _ in range(301):
        rt.step()
    assert rt.x.tobytes() == first


@pytest.mark.parametrize("action", [[0.0, float("nan"), 0.0], [0.0, float("inf"), 0.0], [0.0, 0.0], "left"])
def test_wrong_action_is_an_error_and_never_a_failed_flight(action: ArrayLike) -> None:
    with pytest.raises(RuntimeError, match="policy"):
        fly_policy(CALM, lambda _observation: action, seed=1, duration_s=0.1)


def test_error_inside_a_policy_is_not_scored_as_divergence() -> None:
    def policy(_observation: np.ndarray) -> ArrayLike:
        raise ValueError("math domain error")

    with pytest.raises(RuntimeError, match="policy"):
        fly_policy(CALM, policy, seed=1, duration_s=0.1)


# -- environment -----------------------------------------------------------------


@pytest.mark.parametrize("continuous", [True, False])
def test_gymnasium_checker_passes_without_a_warning(continuous: bool) -> None:
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        env = gym.make(uavsim.envs.ENV_ID, continuous=continuous)
        check_env(env.unwrapped)
    assert env.spec is not None
    assert env.spec.id == "uavsim/PathFollow-v0"


@pytest.mark.parametrize(("base", "duration_s"), [("course", 15.0), ("none", 2.0), ("none+tecs", 2.0)])
def test_zero_action_is_the_unassisted_flight_bit_for_bit(base: str, duration_s: float) -> None:
    env = PathFollowEnv(WINDY, base=base, duration_s=duration_s)
    _, info = env.reset(seed=4)
    unassisted = flight.prepare(WINDY, ARMS[base], info["turbulence_seed"])
    truncated = False
    while not truncated:
        _, _, terminated, truncated, _ = env.step(ZERO)
        assert not terminated
        for _ in range(SAMPLES_PER_DECISION):
            unassisted.step()
        assert env.rt.x.tobytes() == unassisted.x.tobytes()
        assert env.rt.actuators.actual.tobytes() == unassisted.actuators.actual.tobytes()
    assert base != "course" or env.rt.mission.circle_started


def test_policy_flies_the_same_in_the_environment_and_in_the_runtime() -> None:
    env = PathFollowEnv(duration_s=16.0)
    observation, info = env.reset(seed=8)
    rt = flight.prepare(info["scenario"], ARMS["course"], info["turbulence_seed"])
    attach_policy(rt, steering_policy)
    truncated = False
    while not truncated:
        observation, _, _, truncated, info = env.step(steering_policy(observation))
        assert info["residual"].any()
        for _ in range(SAMPLES_PER_DECISION):
            rt.step()
        assert env.rt.x.tobytes() == rt.x.tobytes()
    assert rt.mission.circle_started


def test_seed_decides_route_wind_and_flight() -> None:
    def rollout(env: PathFollowEnv, seed: int | None) -> tuple[Scenario, list[float]]:
        observation, info = env.reset(seed=seed)
        for _ in range(20):
            observation = env.step(np.array([1.0, -1.0, 0.5]))[0]
        return info["scenario"], observation.tolist()

    env = PathFollowEnv()
    first, second = rollout(env, 5), rollout(env, None)
    assert first != second
    assert rollout(env, 5) == first  # a used environment and a new one agree
    assert rollout(PathFollowEnv(), 5) == first
    assert rollout(PathFollowEnv(), 6)[0] != first[0]


def test_random_routes_come_from_the_distribution_of_the_fair_comparison() -> None:
    rng = np.random.default_rng(20270101)
    assert [draw_scenario(rng, f"s{index:02d}") for index in range(1, 25)] == draw_scenarios()


def test_discrete_action_equals_its_continuous_twin() -> None:
    discrete, box = PathFollowEnv(WINDY, continuous=False), PathFollowEnv(WINDY)
    discrete.reset(seed=1)
    box.reset(seed=1)
    for index in range(len(ACTIONS)):
        a, b = discrete.step(index), box.step(DISCRETE_ACTIONS[index])
        assert a[0].tobytes() == b[0].tobytes()
        assert a[1:4] == b[1:4]
        assert a[4]["residual"].tolist() == list(ACTIONS[index])


def test_reward_by_hand() -> None:
    assert reward(0.0, np.zeros(3)) == 1.0
    assert reward(5.0, np.zeros(3)) == 0.5
    assert reward(0.0, np.ones(3)) == pytest.approx(0.95)
    assert reward(15.0, np.array([1.0, -1.0, 0.0])) == pytest.approx(0.25 - 0.05 * 2.0 / 3.0)


def test_step_rewards_the_error_it_reports() -> None:
    env = PathFollowEnv(CALM)
    env.reset(seed=1)
    env.rt.x[1] = 20.0
    _, value, _, _, info = env.step(np.array([1.0, 0.0, -9.0]))
    assert info["path_error_m"] == pytest.approx(20.0, abs=0.5)
    assert info["path_error_m"] == abs(env.rt.x[1])
    assert value == pytest.approx(1.0 / (1.0 + info["path_error_m"] / 5.0) - 0.05 * 2.0 / 3.0)
    assert info["residual"].tolist() == [2.0, 0.0, -3.0]
    assert info["airspeed_error_mps"] == pytest.approx(np.linalg.norm(env.rt.x[3:6]) - CALM.airspeed_mps)
    assert info["altitude_error_m"] == pytest.approx(-env.rt.x[2] - 200.0)


def test_path_error_stays_on_the_circle_when_it_leads_back_south() -> None:
    env = PathFollowEnv(CALM)
    env.reset(seed=1)
    env.rt.x[:2] = 300.5, 2.0 * CALM.turn * CALM.radius_m
    env.rt.x[8] = pi
    for _ in range(3):
        info = env.step(ZERO)[4]
        assert info["path_error_m"] < 5.0  # the segment's line is two radii away
    assert env.rt.x[0] < 300.0


def test_time_limit_truncates_and_does_not_terminate() -> None:
    env = PathFollowEnv(CALM, duration_s=0.5)
    env.reset(seed=1)
    ends = [env.step(ZERO)[2:4] for _ in range(5)]
    assert ends == [(False, False)] * 4 + [(False, True)]
    assert env.rt.t == pytest.approx(0.5)


@pytest.mark.parametrize(("index", "value", "failure"), [(2, -40.0, "low_altitude"), (1, 600.0, "off_path")])
def test_failure_rules_of_the_fair_comparison_terminate(index: int, value: float, failure: str) -> None:
    env = PathFollowEnv(CALM, duration_s=0.1)  # the time is up in the same step: a failure is not a time limit
    env.reset(seed=1)
    env.rt.x[index] = value
    observation, _, terminated, truncated, info = env.step(ZERO)
    assert (terminated, truncated, info["failure"]) == (True, False, failure)
    assert info["time_s"] == pytest.approx(0.01)  # the sample that failed, not the end of the decision
    assert observation in env.observation_space


def test_divergence_terminates_and_a_programming_error_does_not(monkeypatch: pytest.MonkeyPatch) -> None:
    env = PathFollowEnv(CALM)
    before, _ = env.reset(seed=1)

    def diverge(*_: object) -> np.ndarray:
        raise FloatingPointError("Non-finite state")

    monkeypatch.setattr(Runtime, "_integrate", diverge)
    observation, value, terminated, _, info = env.step(ZERO)
    assert (terminated, info["failure"], info["path_error_m"]) == (True, "non_finite", 500.0)
    assert observation.tobytes() == before.tobytes()
    assert value == pytest.approx(1.0 / 101.0)

    def broken(*_: object) -> np.ndarray:
        raise ValueError("operands could not be broadcast together")

    monkeypatch.setattr(Runtime, "_integrate", broken)
    env.reset(seed=1)
    with pytest.raises(ValueError, match="broadcast"):
        env.step(ZERO)


def test_observation_stays_in_its_space_in_a_storm_and_in_wild_states() -> None:
    env = PathFollowEnv(STORM, duration_s=20.0)
    observation, _ = env.reset(seed=2)
    env.action_space.seed(2)
    done = False
    while not done:
        assert observation in env.observation_space
        observation, _, terminated, truncated, _ = env.step(env.action_space.sample())
        done = terminated or truncated
    assert observation in env.observation_space
    for angle in np.linspace(-20.0, 20.0, 9):
        env.reset(seed=2)
        env.rt.x[:] = [350.0, 400.0, -900.0, 90.0 * cos(angle), 90.0 * sin(angle), 40.0, angle, 1.5, angle, 9.0, 9.0, 9.0]
        assert env.step(env.action_space.sample())[0] in env.observation_space


def test_wrong_arguments_are_refused() -> None:
    for base in ("hjb", "nope"):
        with pytest.raises(ValueError, match="base"):
            PathFollowEnv(base=base)
    with pytest.raises(ValueError, match="duration_s"):
        PathFollowEnv(duration_s=0.0)
    env = PathFollowEnv(CALM)
    env.reset(seed=1)
    with pytest.raises(ValueError, match="three numbers"):
        env.step(np.array([0.0, np.nan, 0.0]))
    discrete = PathFollowEnv(CALM, continuous=False)
    discrete.reset(seed=1)
    with pytest.raises(ValueError, match="0 to 6"):
        discrete.step(7)
