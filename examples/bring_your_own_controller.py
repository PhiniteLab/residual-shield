"""Add your own controller to the autopilot and score it by the rules of the fair comparison.

The controller here turns the nose into the wind by the crab angle it sees, by
at most three degrees. It is an example, not a tuned method.
"""
from __future__ import annotations

import numpy as np

from uavsim.fair_comparison.design import ARMS, draw_scenario
from uavsim.fair_comparison.flight import fly
from uavsim.policy import OBSERVATION_NAMES, OBSERVATION_SCALES, RESIDUAL_LIMITS, fly_policy

CRAB = OBSERVATION_NAMES.index("crab_angle")


def controller(observation: np.ndarray) -> list[float]:
    """Return the shift of airspeed, altitude and heading, each in [-1, 1]."""
    crab_deg = observation[CRAB] * OBSERVATION_SCALES["crab_angle"]
    return [0.0, 0.0, crab_deg / RESIDUAL_LIMITS[2]]


rng = np.random.default_rng(1)  # routes of our own; the 24 routes of the comparison stay untouched
for index in range(3):
    route = draw_scenario(rng, f"route {index + 1}")
    alone = fly(route, ARMS["none"], seed=index, duration_s=30.0)
    helped = fly_policy(route, controller, seed=index, base="none", duration_s=30.0)
    print(f"{route.name}: path error {alone.path_rms_m:.2f} m RMS alone, {helped.path_rms_m:.2f} m with the controller")
