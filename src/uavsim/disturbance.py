"""Operator-selectable wind, gust and turbulence settings of a runtime."""
from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from math import isfinite
from typing import Any

import numpy as np

from .wind import DrydenWind

# effect key: (lower limit, upper limit, WindConfig attribute)
EFFECT_LIMITS: dict[str, tuple[float, float, str]] = {
    "steady_wind_n": (-10.0, 10.0, "steady_n"),
    "steady_wind_e": (-10.0, 10.0, "steady_e"),
    "steady_wind_d": (-4.0, 4.0, "steady_d"),
    "gust_body_u": (-4.0, 4.0, "gust_body_u"),
    "gust_body_v": (-4.0, 4.0, "gust_body_v"),
    "gust_body_w": (-4.0, 4.0, "gust_body_w"),
    "turbulence_std": (0.0, 2.0, "turbulence_std"),
}


@dataclass
class WindConfig:
    """Mutable wind/turbulence configuration applied by the frontend."""

    steady_n: float = 0.0
    steady_e: float = 0.0
    steady_d: float = 0.0
    gust_body_u: float = 0.0
    gust_body_v: float = 0.0
    gust_body_w: float = 0.0
    turbulence_std: float = 0.0
    dryden: DrydenWind | None = field(default=None, repr=False)

    def vector(self, turbulence_gain: float = 1.0) -> np.ndarray:
        """Return steady NED wind followed by body-frame gust, both in m/s.

        ``turbulence_gain`` multiplies the turbulence only; ``turbulence_std``
        stays the labelled value.

        Each call advances the Dryden filters by one sample while turbulence
        is on, so call it exactly once per control step.
        """
        if self.dryden is not None and self.turbulence_std > 1e-6:
            gust = self.dryden.gust() * self.turbulence_std * turbulence_gain
        else:
            gust = np.zeros(3)
        gust = gust + np.array([self.gust_body_u, self.gust_body_v, self.gust_body_w], dtype=float)
        return np.array(
            [self.steady_n, self.steady_e, self.steady_d, gust[0], gust[1], gust[2]],
            dtype=float,
        )


def apply_effects(wind: WindConfig, effects: Mapping[str, Any]) -> None:
    """Clamp and copy operator-selectable wind/gust settings.

    Unknown keys and values that are not finite numbers are ignored.
    """
    for key, (lo, hi, attr) in EFFECT_LIMITS.items():
        if key in effects:
            try:
                value = float(effects[key])
            except (TypeError, ValueError):
                continue
            if not isfinite(value):
                continue
            setattr(wind, attr, float(np.clip(value, lo, hi)))
