"""Fly the Gymnasium environment with a random and with a zero policy, and print both path errors.

Needs the extra ``rl``. Both policies get the same route, wind and gusts.
"""
from __future__ import annotations

import gymnasium
import numpy as np

import uavsim.envs
from uavsim.fair_comparison.flight import capped_rms

SEED = 1
DURATION_S = 30.0

env = gymnasium.make(uavsim.envs.ENV_ID, duration_s=DURATION_S)
env.action_space.seed(SEED)
policies = {
    "random": lambda observation: env.action_space.sample(),
    "zero": lambda observation: np.zeros(3, dtype=np.float32),
}
for name, policy in policies.items():
    observation, _ = env.reset(seed=SEED)
    path_errors, total_reward, done = [], 0.0, False
    while not done:
        observation, reward, terminated, truncated, info = env.step(policy(observation))
        path_errors.append(info["path_error_m"])
        total_reward += float(reward)
        done = terminated or truncated
    # A flight that ends early counts with 500 m for the time it misses.
    path_rms = capped_rms(path_errors, round(DURATION_S * 10.0))
    print(f"{name:>6}: path error {path_rms:.2f} m RMS, return {total_reward:.1f} of at most {DURATION_S * 10.0:.0f}")
