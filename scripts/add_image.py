#!/usr/bin/env python3
"""Optimize an image for the site and save it under img/.

Usage: python3 scripts/add_image.py SOURCE FOLDER/NAME [--max 1000]
  e.g. python3 scripts/add_image.py /tmp/x/1.jpg characters/nemesis

- Fixes phone-photo rotation (EXIF), keeps transparency, shrinks to --max px on the long side,
  saves as WebP. Prints the path to store in the database (relative, e.g. img/characters/nemesis.webp).
"""
import argparse, re, sys
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
FOLDERS = {"characters", "places", "chapters", "gallery"}

ap = argparse.ArgumentParser()
ap.add_argument("source")
ap.add_argument("dest", help="folder/name without extension, e.g. characters/nemesis")
ap.add_argument("--max", type=int, default=1000, help="max pixels on the long side (default 1000)")
a = ap.parse_args()

m = re.fullmatch(r"([a-z]+)/([a-z0-9][a-z0-9_-]*)", a.dest)
if not m or m.group(1) not in FOLDERS:
    sys.exit(f"dest must look like <{'|'.join(sorted(FOLDERS))}>/<lowercase-name>, got {a.dest!r}")

im = ImageOps.exif_transpose(Image.open(a.source))
im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") and "transparency" in im.info or im.mode in ("RGBA", "LA") else "RGB")
im.thumbnail((a.max, a.max), Image.LANCZOS)
out = ROOT / "img" / f"{a.dest}.webp"
out.parent.mkdir(parents=True, exist_ok=True)
im.save(out, "WEBP", quality=86, method=6)
print(f"img/{a.dest}.webp  ({im.width}x{im.height}, {out.stat().st_size // 1024} KB)")
