# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow"]
# ///
"""Build the ground of the 3D view from open USGS data: Page Municipal Airport and Lake Powell, Arizona.

The result is in the frame of the simulator: metres north and east of the start
point on the runway, with the real runway turned onto the north axis. Heights
are relative to the start point. Imagery: NAIP; elevation: 3DEP. Both are in
the public domain.

    uv run scripts/build_world.py web/public/world --cache /tmp/world-cache
"""
from __future__ import annotations

import argparse
import hashlib
import json
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from math import atan2, ceil, degrees, hypot
from pathlib import Path

import numpy as np
from PIL import Image

IMAGERY = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage"
ELEVATION = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
UTM_12N = 26912
REQUEST_PX = 2000
ATTEMPTS = 7
LAKE_ELEVATION_M = 1092.4
HEIGHT_STEP_M = 0.05

# Centre of both runway thresholds, read from the photo (UTM zone 12N, metres).
SOUTH_THRESHOLD = (460267.1, 4085728.9)
NORTH_THRESHOLD = (459964.6, 4087512.7)
START_AFTER_THRESHOLD_M = 60.0
RUNWAY_WIDTH_M = 46.0

# The line 37 degrees north, as a parabola in the easting.
BORDER_NORTHING = 4094872.4
BORDER_CURVE = 5.903e-08
# The photos meet a little north of it: metres, as a polynomial in the east position in km, read from the photo.
SEAM_BEYOND_BORDER = (-0.268, -2.93, 184)

# name, north range, east range, metres per photo pixel, metres per height sample, tiles north and east
LEVELS = [
    ("far", (-12288, 20480), (-16384, 16384), 8.0, 32.0, 2, 2),
    ("mid", (-3584, 6656), (-5120, 5120), 2.5, 10.0, 2, 2),
    ("near", (-512, 3584), (-1536, 1536), 0.5, 4.0, 4, 3),
    ("runway", (-160, 1888), (-64, 64), 0.25, 4.0, 4, 1),
]


def unit_north() -> tuple[float, float]:
    """East and north part of the unit vector along the runway."""
    de, dn = NORTH_THRESHOLD[0] - SOUTH_THRESHOLD[0], NORTH_THRESHOLD[1] - SOUTH_THRESHOLD[1]
    length = hypot(de, dn)
    return de / length, dn / length


def to_utm(north: np.ndarray, east: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Map coordinates of points in the simulator's frame."""
    ue, un = unit_north()
    north = north + START_AFTER_THRESHOLD_M
    return SOUTH_THRESHOLD[0] + north * ue + east * un, SOUTH_THRESHOLD[1] + north * un - east * ue


def fetch(url: str, query: dict[str, str], cache: Path) -> Path:
    """Download one picture, or take it from the cache."""
    full = f"{url}?{urllib.parse.urlencode(query)}"
    path = cache / hashlib.sha256(full.encode()).hexdigest()[:24]
    if not path.exists():
        for attempt in range(ATTEMPTS):
            try:
                with urllib.request.urlopen(full, timeout=120) as reply:
                    if not reply.headers["Content-Type"].startswith("image/"):
                        raise OSError(f"not a picture: {reply.read(200)!r}")
                    data = reply.read()
                break
            except OSError:
                if attempt == ATTEMPTS - 1:
                    raise
                time.sleep(5 * 2**attempt)  # the public server is often busy
        part = path.with_suffix(".part")
        part.write_bytes(data)
        part.rename(path)
    return path


def read_region(
    bounds: tuple[float, float, float, float], metres_per_px: float, cache: Path, *, heights: bool
) -> tuple[np.ndarray, float, float]:
    """Picture of a map rectangle with four photo bands or one height band; also its west and north edge."""
    west, south, east, north = bounds
    step = REQUEST_PX * metres_per_px
    columns, rows = ceil((east - west) / step), ceil((north - south) / step)
    canvas = np.zeros((rows * REQUEST_PX, columns * REQUEST_PX, 1 if heights else 4), np.float32 if heights else np.uint8)

    def load(cell: tuple[int, int]) -> None:
        row, column = cell
        w, n = west + column * step, north - row * step
        query = {
            "bbox": f"{w:.3f},{n - step:.3f},{w + step:.3f},{n:.3f}", "bboxSR": str(UTM_12N), "imageSR": str(UTM_12N),
            "size": f"{REQUEST_PX},{REQUEST_PX}", "format": "tiff", "interpolation": "RSP_BilinearInterpolation",
            "pixelType": "F32" if heights else "U8", "f": "image",
        }
        if not heights:
            query["bandIds"] = "0,1,2,3"
        with Image.open(fetch(ELEVATION if heights else IMAGERY, query, cache)) as picture:
            part = np.asarray(picture)
        canvas[row * REQUEST_PX:(row + 1) * REQUEST_PX, column * REQUEST_PX:(column + 1) * REQUEST_PX] = (
            part.reshape(REQUEST_PX, REQUEST_PX, -1)[:, :, : canvas.shape[2]])

    with ThreadPoolExecutor(3) as pool:
        list(pool.map(load, [(r, c) for r in range(rows) for c in range(columns)]))
    return canvas, west, north


def sample(
    span_n: tuple[float, float], span_e: tuple[float, float], metres_per_px: float, cache: Path, *, heights: bool
) -> np.ndarray:
    """Resample a rectangle of the simulator's frame; the top row is north, the first column west."""
    rows, columns = round((span_n[1] - span_n[0]) / metres_per_px), round((span_e[1] - span_e[0]) / metres_per_px)
    if heights:  # samples on the edges, so that neighbouring levels share them
        north, east = np.linspace(span_n[1], span_n[0], rows + 1), np.linspace(span_e[0], span_e[1], columns + 1)
    else:
        north = span_n[1] - (np.arange(rows) + 0.5) * metres_per_px
        east = span_e[0] + (np.arange(columns) + 0.5) * metres_per_px
    corners = to_utm(np.array([span_n[0], span_n[0], span_n[1], span_n[1]]), np.array([*span_e, *span_e]))
    margin = 4 * metres_per_px
    source, west, top = read_region(
        (corners[0].min() - margin, corners[1].min() - margin, corners[0].max() + margin, corners[1].max() + margin),
        metres_per_px, cache, heights=heights)
    result = np.empty((len(north), len(east), source.shape[2]), np.float32)
    for first in range(0, len(north), 512):
        n, e = np.meshgrid(north[first:first + 512], east, indexing="ij")
        utm_e, utm_n = to_utm(n, e)
        x, y = (utm_e - west) / metres_per_px - 0.5, (top - utm_n) / metres_per_px - 0.5
        x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
        fx, fy = (x - x0)[..., None], (y - y0)[..., None]
        result[first:first + 512] = (
            (source[y0, x0] * (1 - fx) + source[y0, x0 + 1] * fx) * (1 - fy)
            + (source[y0 + 1, x0] * (1 - fx) + source[y0 + 1, x0 + 1] * fx) * fy)
    return result


def box_blur(values: np.ndarray, radius: int) -> np.ndarray:
    """Mean over a square window."""
    for axis in (0, 1):
        padded = np.pad(values, [(radius + 1, radius) if a == axis else (0, 0) for a in range(2)], mode="edge")
        total = np.cumsum(padded, axis=axis, dtype=np.float64)
        size = values.shape[axis]
        values = (np.take(total, np.arange(size) + 2 * radius + 1, axis) - np.take(total, np.arange(size), axis)) / (2 * radius + 1)
    return values


def water_mask(photo: np.ndarray, height: np.ndarray) -> np.ndarray:
    """Water: dark and not reddish in the photo, and level in the elevation data. One value per height cell."""
    rows, columns = height.shape[0] - 1, height.shape[1] - 1
    block = photo.shape[0] // rows
    colour = photo[: rows * block, : columns * block].reshape(rows, block, columns, block, -1).mean((1, 3))
    dark = (colour[..., 0] < 85) & (colour[..., 1] > colour[..., 0] - 4)
    corners = np.stack([height[:-1, :-1], height[1:, :-1], height[:-1, 1:], height[1:, 1:]])
    level = np.ptp(corners, axis=0) < 0.05
    wet = (box_blur((dark & level).astype(np.float32), 2) > 0.5) & dark
    # Some of the elevation data is not levelled on the lake.
    near_lake = np.abs(corners.mean(0) - LAKE_ELEVATION_M) < 12.0
    return wet | (dark & near_lake & (box_blur((dark & near_lake).astype(np.float32), 2) > 0.5))


def flatten_lake(height: np.ndarray, wet: np.ndarray) -> np.ndarray:
    """Give the lake its one height, except for the cells that touch the shore."""
    inside = np.zeros(height.shape, bool)
    inside[1:-1, 1:-1] = wet[:-1, :-1] & wet[1:, :-1] & wet[:-1, 1:] & wet[1:, 1:]
    return np.where(inside & (np.abs(height - LAKE_ELEVATION_M) < 12.0), LAKE_ELEVATION_M, height)


def level_runway(height: np.ndarray, span_n: tuple[float, float], span_e: tuple[float, float], cache: Path) -> np.ndarray:
    """Lift the ground around the runway to one height.

    The real runway falls by about 20 m to the north, the ground of the
    simulator is flat. The change fades out over some hundred metres and ends
    before the lake.
    """
    along = (-128.0, 1792.0)
    fall = sample(along, (-16, 16), 4.0, cache, heights=True)[:, 4, 0][::-1]
    fall = np.convolve(np.pad(fall, 12, mode="edge"), np.ones(25) / 25, mode="valid")
    knots = np.linspace(*along, len(fall))
    north = np.linspace(span_n[1], span_n[0], height.shape[0])
    east = np.linspace(span_e[0], span_e[1], height.shape[1])
    lift = np.interp(0.0, knots, fall) - np.interp(north, knots, fall)
    outside = np.maximum(along[0] - north, north - along[1])

    def fade(distance: np.ndarray, width: float) -> np.ndarray:
        t = np.clip(distance / width, 0, 1)
        return 1 - t * t * (3 - 2 * t)

    return height + (lift * fade(outside, 850.0))[:, None] * fade(np.abs(east) - 110.0, 800.0)[None, :]


def match_border(photo: np.ndarray, span_n: tuple[float, float], span_e: tuple[float, float]) -> np.ndarray:
    """Remove the colour step at 37 degrees north, where the photo surveys of two states meet.

    The northern side is scaled to the land colour just south of the line; the
    correction gets weaker with the distance and keeps the paler rock there.
    """
    rows, columns = photo.shape[:2]
    north = np.linspace(span_n[1], span_n[0], rows)[:, None]
    east = np.linspace(span_e[0], span_e[1], columns)[None, :]
    utm_e, utm_n = to_utm(north, east)
    beyond = utm_n - (BORDER_NORTHING + BORDER_CURVE * (utm_e - 500_000.0) ** 2)
    beyond = beyond - np.polyval(SEAM_BEYOND_BORDER, east / 1000.0)
    if beyond.max() <= 0:
        return photo
    land = photo[..., 0] > 110
    above, below = land & (beyond > 30) & (beyond < 900), land & (beyond < -30) & (beyond > -900)
    gain = np.median(photo[below], axis=0) / np.median(photo[above], axis=0)
    fade = 0.25 + 0.75 * np.exp(-np.maximum(beyond, 0) / 5000.0)
    weight = (fade * np.clip(beyond / 16.0 + 0.5, 0, 1))[..., None]
    print("gain at the border", np.round(gain, 2))
    return np.clip(photo * (1 + (gain - 1) * weight), 0, 255)


def main() -> None:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("out", type=Path)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--quality", type=int, default=80)
    parser.add_argument("--levels", nargs="*", default=[level[0] for level in LEVELS])
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    args.cache.mkdir(parents=True, exist_ok=True)

    start = sample((-16, 16), (-16, 16), 4.0, args.cache, heights=True)
    ground = float(start[4, 4, 0])
    ue, un = unit_north()
    runway_length = hypot(NORTH_THRESHOLD[0] - SOUTH_THRESHOLD[0], NORTH_THRESHOLD[1] - SOUTH_THRESHOLD[1])
    world: dict[str, object] = {
        "place": "Page Municipal Airport and Lake Powell, Arizona",
        "attribution": "Imagery and elevation: USGS",
        "rotation_deg": round(degrees(atan2(ue, un)), 3),
        "start_elevation_m": round(ground, 2),
        "runway": {"n0": -START_AFTER_THRESHOLD_M, "n1": round(runway_length - START_AFTER_THRESHOLD_M, 1), "width": RUNWAY_WIDTH_M},
    }
    levels = []
    for name, span_n, span_e, photo_step, height_step, tiles_n, tiles_e in LEVELS:
        if name not in args.levels:
            continue
        height = sample(span_n, span_e, height_step, args.cache, heights=True)[..., 0]
        photo = sample(span_n, span_e, photo_step, args.cache, heights=False)
        wet_cells = water_mask(photo, height)
        height = level_runway(flatten_lake(height, wet_cells), span_n, span_e, args.cache) - ground
        photo = match_border(photo, span_n, span_e)
        low = float(np.floor(height.min()))
        code = np.clip(np.round((height - low) / HEIGHT_STEP_M), 0, 65535).astype(np.uint16)
        packed = np.stack([code >> 8, code & 255, np.zeros_like(code)], -1).astype(np.uint8)
        Image.fromarray(packed).save(args.out / f"{name}-height.png", optimize=True)
        Image.fromarray((wet_cells * 255).astype(np.uint8)).save(args.out / f"{name}-water.png", optimize=True)
        tiles = []
        rows, columns = photo.shape[0] // tiles_n, photo.shape[1] // tiles_e
        for r in range(tiles_n):
            for c in range(tiles_e):
                file = f"{name}-{r}-{c}.webp"
                part = photo[r * rows:(r + 1) * rows, c * columns:(c + 1) * columns, :3]
                Image.fromarray(np.clip(part + 0.5, 0, 255).astype(np.uint8)).save(args.out / file, quality=args.quality, method=4)
                north = span_n[1] - r * rows * photo_step
                west = span_e[0] + c * columns * photo_step
                tiles.append({"file": file, "n0": north - rows * photo_step, "n1": north, "e0": west, "e1": west + columns * photo_step})
        levels.append({
            "name": name, "n0": span_n[0], "n1": span_n[1], "e0": span_e[0], "e1": span_e[1],
            "height": {"file": f"{name}-height.png", "w": height.shape[1], "h": height.shape[0],
                       "min": low, "max": round(low + 65535 * HEIGHT_STEP_M, 2)},
            "water": f"{name}-water.png", "tiles": tiles,
        })
        print(f"{name}: photo {photo.shape[1]}x{photo.shape[0]}, heights {height.min():.1f} to {height.max():.1f} m, "
              f"water {100 * float(wet_cells.mean()):.1f} %", flush=True)
        if name == "mid":  # one small picture for the route map
            north, east = (-512, 3584), (-2048, 2048)
            part = photo[round((span_n[1] - north[1]) / photo_step):round((span_n[1] - north[0]) / photo_step),
                         round((east[0] - span_e[0]) / photo_step):round((east[1] - span_e[0]) / photo_step), :3]
            Image.fromarray(np.clip(part, 0, 255).astype(np.uint8)).resize((1024, 1024), Image.Resampling.LANCZOS).save(
                args.out / "aerial.jpg", quality=78, optimize=True)
            (args.out / "aerial.json").write_text(json.dumps({"image": "aerial.jpg", "north": north, "east": east}) + "\n", encoding="utf-8")
    world["levels"] = levels
    (args.out / "world.json").write_text(json.dumps(world, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
