"""Isečci 1:1 istog detalja: Lanczos naspram svakog modela, jedan do drugog.

    python tools/compare.py var/bench izlaz.webp --sample graffiti-painter-1016x1206 \
        --at 505,130 --size 90 [--variants "general,x4plus,swinir"]

`--at` i `--size` su u pikselima ulaza; čita slike koje je napravio tools/bench.py.
"""

from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SCALE = 4


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--sample", required=True)
    parser.add_argument("--at", required=True, help="x,y gornjeg levog ugla")
    parser.add_argument("--size", type=int, default=128)
    parser.add_argument("--variants", default="lanczos,general,x4plus,swinir")
    args = parser.parse_args()

    x, y = (int(part) * SCALE for part in args.at.split(","))
    side, label = args.size * SCALE, 28
    names = args.variants.split(",")
    columns = 2 if len(names) == 4 else len(names)
    rows = -(-len(names) // columns)
    sheet = Image.new("RGB", (columns * (side + 8) - 8, rows * (side + label + 8) - 8), "white")
    draw, font = ImageDraw.Draw(sheet), ImageFont.load_default(18)
    for index, name in enumerate(names):
        left = index % columns * (side + 8)
        top = index // columns * (side + label + 8)
        with Image.open(args.folder / f"{args.sample}-{name}-{SCALE}x.png") as image:
            sheet.paste(image.crop((x, y, x + side, y + side)), (left, top + label))
        draw.text((left + 4, top + 3), name, fill="black", font=font)
    sheet.save(args.output, quality=95)


if __name__ == "__main__":
    main()
