#!/usr/bin/env python3
"""Write the chart and the diagram of the README, each for a light and a dark page.

The chart reads ``experiments/fair-comparison/runs.csv``. Both pictures are SVG
files under ``assets/``, written with the standard library only, so the same
input always gives the same bytes.
"""
from __future__ import annotations

import csv
from collections import defaultdict
from pathlib import Path
from statistics import fmean, median

ROOT = Path(__file__).resolve().parents[1]
RUNS = ROOT / "experiments" / "fair-comparison" / "runs.csv"
ASSETS = ROOT / "assets"

THEMES = {
    "light": {
        "surface": "#ffffff", "ink": "#191919", "muted": "#666666", "line": "#dcdcdc", "box": "#f5f5f5",
        "dot": "#9c9c9c", "accent": "#257de0", "wash": "#e9f2fd",
    },
    "dark": {
        "surface": "#0d1117", "ink": "#efefef", "muted": "#a6a6a6", "line": "#3a3f47", "box": "#191e26",
        "dot": "#7d7d7d", "accent": "#338ced", "wash": "#12263d",
    },
}  # fmt: skip
Theme = dict[str, str]
FONT = "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"

# Arm of the comparison, its label, the line below the label.
ROWS = (
    ("none", "Autopilot alone", "steers the nose, drifts in wind"),
    ("q", "+ Q-learning", "tabular, learns in flight"),
    ("hjb", "+ HJB supervisor", "the method of the paper"),
    ("course", "+ crab-angle correction", "textbook remedy, no learning"),
)


def text(x: float, y: float, words: str, fill: str, *, size: int = 15, weight: int = 400, anchor: str = "start") -> str:
    """Return one line of text."""
    return (
        f'<text x="{x:g}" y="{y:g}" fill="{fill}" font-size="{size}" font-weight="{weight}" '
        f'text-anchor="{anchor}">{words}</text>'
    )


def document(width: int, height: int, title: str, theme: Theme, parts: list[str]) -> str:
    """Return a complete SVG file."""
    return "\n".join([
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}" '
        f'role="img" font-family="{FONT}">',
        f"<title>{title}</title>",
        f'<rect width="{width}" height="{height}" rx="8" fill="{theme["surface"]}"/>',
        *parts,
        "</svg>\n",
    ])


def route_errors() -> dict[str, list[float]]:
    """Return the path error of every route per arm: the mean over the ten seeds, as in the stored analysis."""
    seeds: dict[tuple[str, str], list[float]] = defaultdict(list)
    with RUNS.open(newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            seeds[row["arm"], row["scenario"]].append(float(row["path_rms_m"]))
    errors: dict[str, list[float]] = defaultdict(list)
    for (arm, _), values in seeds.items():
        errors[arm].append(fmean(values))
    return errors


def swarm(values: list[float], radius: float) -> list[tuple[float, float]]:
    """Place dots at their value and move a dot up or down only as far as it would cover another."""
    placed: list[tuple[float, float]] = []
    offsets = [(step + 1) // 2 * radius * (1 if step % 2 else -1) for step in range(2 * len(values))]
    def covers(x: float, y: float) -> bool:
        return any((x - a) ** 2 + (y - b) ** 2 < (2 * radius) ** 2 for a, b in placed)

    for x in sorted(values):
        placed.append((x, next(y for y in offsets if not covers(x, y))))
    return placed


def path_error_chart(theme: Theme) -> str:
    """Return the dots of all 24 routes with the median per controller."""
    left, right, top, row_height, longest = 250, 850, 112, 74, 20
    errors = route_errors()
    bottom = top + row_height * len(ROWS)
    scale = (right - left) / longest
    parts = [
        text(32, 42, "Distance to the path on 24 routes in wind", theme["ink"], size=20, weight=600),
        text(32, 66, "One dot is one route: RMS error, mean of 10 flights. The bar marks the median.", theme["muted"]),
        text(928, top - 14, "Median", theme["muted"], size=13, anchor="end"),
    ]
    for metres in range(0, longest + 1, 5):
        x = left + metres * scale
        parts.append(f'<line x1="{x:g}" y1="{top}" x2="{x:g}" y2="{bottom}" stroke="{theme["line"]}"/>')
        parts.append(text(x, bottom + 22, f"{metres} m" if metres else "0", theme["muted"], size=13, anchor="middle"))
    for index, (arm, label, note) in enumerate(ROWS):
        y = top + row_height * (index + 0.5)
        fill = theme["accent" if arm == "course" else "dot"]
        middle = median(errors[arm])
        x = left + middle * scale
        parts += [text(32, y, label, theme["ink"], weight=600), text(32, y + 19, note, theme["muted"], size=13)]
        for dot_x, offset in swarm([left + value * scale for value in errors[arm]], radius=6):
            parts.append(
                f'<circle cx="{dot_x:.1f}" cy="{y + offset:.1f}" r="5.5" fill="{fill}" '
                f'stroke="{theme["surface"]}" stroke-width="1.5"/>'
            )
        parts.append(
            f'<rect x="{x - 2:.1f}" y="{y - 26:g}" width="4" height="52" rx="2" fill="{theme["ink"]}" '
            f'stroke="{theme["surface"]}" stroke-width="1.5"/>'
        )
        parts.append(text(928, y + 6, f"{middle:.1f} m", theme["ink"], size=18, weight=600, anchor="end"))
    return document(960, bottom + 44, "Path error of four controllers on 24 routes", theme, parts)


def arrow(points: str, theme: Theme, *, color: str = "muted") -> str:
    """Return a line with an arrow head at its end."""
    return f'<polyline points="{points}" fill="none" stroke="{theme[color]}" stroke-width="2" marker-end="url(#{color})"/>'


def architecture(theme: Theme) -> str:
    """Return the control loop: the supervisor only shifts what the autopilot is asked to do."""
    boxes = (
        (32, 110, 170, "Route", ("airspeed, altitude,", "heading wanted"), False),
        (262, 110, 190, "Supervisor", ("yours, Q-learning,", "HJB or none"), True),
        (512, 110, 170, "Autopilot", ("gain-scheduled", "control loops"), False),
        (742, 110, 186, "Aircraft", ("12 states,", "actuator limits"), False),
        (742, 20, 186, "Wind and gusts", (), False),
        (742, 290, 186, "Live 3D view, CSV", (), False),
    )
    parts = ["<defs>"]
    for color in ("muted", "accent"):
        parts.append(
            f'<marker id="{color}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" '
            f'markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 8 4 0 8z" fill="{theme[color]}"/></marker>'
        )
    parts.append("</defs>")
    for x, y, width, name, lines, accent in boxes:
        height = 96 if lines else 44
        fill, stroke = (theme["wash"], theme["accent"]) if accent else (theme["box"], theme["line"])
        parts.append(
            f'<rect x="{x}" y="{y}" width="{width}" height="{height}" rx="8" fill="{fill}" stroke="{stroke}" '
            f'stroke-width="{2 if accent else 1}"/>'
        )
        middle = x + width / 2
        parts.append(text(middle, y + (32 if lines else 28), name, theme["ink"], size=17, weight=600, anchor="middle"))
        for number, line in enumerate(lines):
            parts.append(text(middle, y + 56 + 20 * number, line, theme["muted"], size=14, anchor="middle"))
    parts += [
        arrow("204,158 260,158", theme),
        arrow("454,158 510,158", theme, color="accent"),
        arrow("684,158 740,158", theme),
        arrow("835,66 835,108", theme),
        arrow("835,208 835,288", theme),
        # Measured state back to everything that decides.
        f'<line x1="835" y1="246" x2="117" y2="246" stroke="{theme["muted"]}" stroke-width="2"/>',
        arrow("117,247 117,208", theme),
        arrow("357,246 357,208", theme),
        arrow("597,246 597,208", theme),
        text(476, 270, "measured state", theme["muted"], size=14, anchor="middle"),
        text(357, 60, "Shifts the three commands by at most", theme["muted"], size=14, anchor="middle"),
        text(357, 80, "2 m/s, 10 m and 3 degrees", theme["muted"], size=14, anchor="middle"),
    ]
    return document(960, 354, "Route, supervisor, autopilot and aircraft in one loop", theme, parts)


def main() -> None:
    """Write all four files."""
    ASSETS.mkdir(exist_ok=True)
    for name, theme in THEMES.items():
        for stem, draw in (("path-error", path_error_chart), ("architecture", architecture)):
            (ASSETS / f"{stem}-{name}.svg").write_text(draw(theme), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
