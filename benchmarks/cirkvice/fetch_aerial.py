"""Restore the recorded ČÚZK RGB and colour-infrared WMS crops."""

from concurrent.futures import ThreadPoolExecutor
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path

from PIL import Image
import requests

SCRIPT_DIR = Path(__file__).resolve().parent
HERE = Path(os.environ.get("CIRKVICE_AERIAL_CACHE", SCRIPT_DIR / "data-cache" / "alternative-exploration"))


def restore(scene, grid):
    path = HERE / scene["local_path"]
    if path.exists():
        image = path.read_bytes()
    else:
        response = requests.get(scene["url"], timeout=60)
        response.raise_for_status()
        image = response.content
    if hashlib.sha256(image).hexdigest() != scene["sha256"]:
        raise ValueError(f"File differs from the recorded WMS snapshot: {path.name}")
    with Image.open(BytesIO(image)) as raster:
        if raster.size != (grid["width"], grid["height"]):
            raise ValueError(f"Unexpected WMS dimensions: {path.name}")
    if not path.exists():
        path.write_bytes(image)


def main():
    HERE.mkdir(exist_ok=True, parents=True)
    for name in ("aerial-scenes.json", "aerial-roof-scenes.json"):
        manifest = json.loads((SCRIPT_DIR / name).read_text(encoding="utf-8"))
        with ThreadPoolExecutor(max_workers=6) as pool:
            for _ in pool.map(lambda scene: restore(scene, manifest["grid"]), manifest["scenes"]):
                pass
        print(f"Verified {len(manifest['scenes'])} recorded crops from {name}.")


if __name__ == "__main__":
    main()
