"""Fly the same route with four controllers; each gets the same wind and the same gusts."""
from __future__ import annotations

import numpy as np

from uavsim.fair_comparison.design import ARMS, draw_scenario
from uavsim.fair_comparison.flight import fly

CONTROLLERS = {
    "none": "autopilot alone",
    "q": "with Q-learning",
    "hjb": "with the HJB supervisor",
    "course": "with crab-angle correction",
}

route = draw_scenario(np.random.default_rng(4), "my route")  # a route of our own, not one of the 24
print(f"wind {route.wind_speed_mps:.1f}, turbulence {route.turbulence_std_mps:.1f} m/s, radius {route.radius_m:.0f} m")
for arm, label in CONTROLLERS.items():
    result = fly(route, ARMS[arm], seed=1, duration_s=30.0)
    print(f"{label:<27} path error {result.path_rms_m:5.2f} m RMS, altitude error {result.altitude_rms_m:4.2f} m RMS")
