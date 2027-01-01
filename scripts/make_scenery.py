"""Download the CC0 sky and close-up materials from Poly Haven and convert them to small WebP files.

Needs numpy, opencv-python and Pillow; the web interface itself only needs the files. Usage::

    python scripts/make_scenery.py --out <web root>/public/scenery --cache /tmp/scenery
"""
from __future__ import annotations

import argparse
import json
import urllib.request
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

POLY_HAVEN = "https://api.polyhaven.com/files/"
SKY = "kloofendal_48d_partly_cloudy_puresky"
MATERIALS = {  # file name: (asset, size in pixels)
    "cliff": ("cliff_side", 1024),
    "ground": ("rocky_trail", 1024),
    "asphalt": ("aerial_asphalt_01", 1024),
}


def save_webp(image: np.ndarray, path: Path, quality: int, size: int | None = None) -> None:
    """Save an image with values from 0 to 1."""
    picture = Image.fromarray((np.clip(image, 0.0, 1.0) * 255.0).round().astype(np.uint8))
    if size is not None:
        picture = picture.resize((size, size), Image.Resampling.LANCZOS)
    picture.save(path, quality=quality, method=6)


def download(url: str, target: Path) -> Path:
    if not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        request = urllib.request.Request(url, headers={"User-Agent": "scenery-build/1.0"})
        with urllib.request.urlopen(request) as response:
            target.write_bytes(response.read())
    return target


def files_of(asset: str) -> dict:
    with urllib.request.urlopen(urllib.request.Request(POLY_HAVEN + asset, headers={"User-Agent": "scenery-build/1.0"})) as response:
        return json.load(response)


def make_sky(out: Path, cache: Path, asset: str = SKY) -> None:
    """Store the upper half of the sky with its bright parts: x / (1 + x), then a square root."""
    source = download(files_of(asset)["hdri"]["8k"]["hdr"]["url"], cache / f"{asset}_8k.hdr")
    full = cv2.imread(str(source), cv2.IMREAD_UNCHANGED)[:, :, ::-1]
    rows, columns = full.shape[:2]
    brightest = np.unravel_index(np.argmax(cv2.GaussianBlur(full.sum(axis=2), (0, 0), 6)), (rows, columns))
    print(f"{asset}: sun at column {brightest[1] / columns:.4f} of the width, elevation {90 - brightest[0] / rows * 180:.2f} deg")
    # Six degrees below the horizon stay, for reflections and for the haze at the edge of the land.
    upper = full[: int(rows * 96 / 180)]
    for name, width, quality in (("sky.webp", 8192, 93), ("sky-small.webp", 3072, 90)):
        part = cv2.resize(upper, (width, round(width * upper.shape[0] / columns)), interpolation=cv2.INTER_AREA)
        save_webp(np.sqrt(part / (1.0 + part)), out / name, quality)


def make_materials(out: Path, cache: Path) -> None:
    make_sky(out, cache)
    for name, (asset, size) in MATERIALS.items():
        files = files_of(asset)
        color = Image.open(download(files["Diffuse"]["1k"]["jpg"]["url"], cache / f"{asset}_color.jpg")).convert("RGB")
        color.resize((size, size), Image.Resampling.LANCZOS).save(out / f"{name}-color.webp", quality=80, method=6)
        if name == "asphalt":
            normal = Image.open(download(files["nor_gl"]["1k"]["jpg"]["url"], cache / f"{asset}_normal.jpg")).convert("RGB")
            normal.resize((size, size), Image.Resampling.LANCZOS).save(out / f"{name}-normal.webp", quality=82, method=6)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--cache", type=Path, default=Path("/tmp/scenery"), help="where downloads are kept")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    make_materials(args.out, args.cache)


if __name__ == "__main__":
    main()
