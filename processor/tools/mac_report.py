"""Poređenje Mac-a sa serverom (`make mac-fetch`): iste slike i brzina, u docs/benchmarks.md.

Čita var/bench* (server, `make bench`) i var/mac/bench-* (Mac, `make mac-bench`). Izlazni kod
je 1 ako se slika sa Mac GPU-a razlikuje od slike sa servera više od MAX_DIFFERENCE.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from bench import MAC_GPU_CASES, MODELS, REPORT, ROOT, SAMPLES, tile_count, write_report
from PIL import Image

BEGIN, END = "<!-- mac:početak -->", "<!-- mac:kraj -->"
MACHINES = {
    "server": ROOT / "var" / "bench",
    "cpu": ROOT / "var" / "mac" / "bench-cpu",
    "coreml": ROOT / "var" / "mac" / "bench-coreml",
}
# Zbir istih float32 operacija drugim redom daje razliku oko 0,01 nivoa. Ona se vidi samo kad
# vrednost padne tik uz granicu zaokruživanja, pa piksel ode na susedni nivo: dozvoljen je
# jedan nivo od 255 i još jedan za izoštravanje posle toga. Pogrešan format (float16) daje 39.
MAX_DIFFERENCE = 2


def load(folder: Path) -> dict:
    path = folder.with_suffix(".json")
    if not path.exists():
        raise SystemExit(f"Nema {path.relative_to(ROOT)}: prvo `make bench` i `make mac-bench`.")
    return json.loads(path.read_text())


def difference(first: Path, second: Path) -> tuple[int, float]:
    """Najveća razlika (0–255) i udeo vrednosti koje se uopšte razlikuju."""
    with Image.open(first) as one, Image.open(second) as two:
        gap = np.abs(np.asarray(one, np.int16) - np.asarray(two, np.int16))
    return int(gap.max()), float((gap > 0).mean())


def number(value: float, digits: int) -> str:
    return f"{value:.{digits}f}".replace(".", ",")


def main() -> int:
    states = {name: load(folder) for name, folder in MACHINES.items()}
    full = {name: state["full"] for name, state in states.items()}
    dates = sorted({row["date"] for name in ("cpu", "coreml") for row in full[name].values()})
    loads = [row["load"] for name in ("cpu", "coreml") for row in full[name].values()]
    server_loads = [row["load"] for row in full["server"].values()]
    lines = [
        f"{', '.join(dates)}, MacBook Pro M3 Max (14 jezgara, GPU 30 jezgara, 36 GB). "
        f"Opterećenje Mac-a pre pojedinih merenja: {min(loads):.0f}–{max(loads):.0f} na 14 "
        f"jezgara; servera: {min(server_loads):.0f}–{max(server_loads):.0f} na 64.",
        "",
        "### Cele fotografije: vreme (s)",
        "",
        "| Model | Fotografija | Server | Mac CPU | Mac GPU | GPU prema serveru | "
        "GPU prema Mac CPU-u |",
        "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    memory = [
        "",
        "### Cele fotografije: najveća memorija (MB)",
        "",
        "| Model | Fotografija | Server | Mac CPU | Mac GPU |",
        "| --- | --- | ---: | ---: | ---: |",
    ]
    check = [
        "",
        "### Da li Mac daje istu sliku kao server",
        "",
        "| Model | Fotografija | Mac GPU: najveća razlika | različitih vrednosti | "
        "Mac CPU: najveća razlika |",
        "| --- | --- | ---: | ---: | ---: |",
    ]
    failed = False
    for model in MODELS:
        for sample in SAMPLES:
            key = f"{model}|{sample.name}"
            rows = {name: full[name][key] for name in MACHINES}
            if rows["coreml"]["provider"] != "coreml":
                raise SystemExit(f"{key}: merenje nije išlo kroz CoreML")
            seconds = {name: row["seconds"] for name, row in rows.items()}
            times = " | ".join(number(seconds[name], 1) for name in MACHINES)
            faster = [number(seconds[name] / seconds["coreml"], 1) for name in ("server", "cpu")]
            label = f"| {model} | {sample.stem} |"
            lines.append(f"{label} {times} | {faster[0]}× | {faster[1]}× |")
            peaks = " | ".join(f"{rows[name]['memory'] / 2**20:.0f}" for name in MACHINES)
            memory.append(f"{label} {peaks} |")

            image = f"{sample.stem}-{model}-4x.png"
            biggest, share = difference(MACHINES["server"] / image, MACHINES["coreml"] / image)
            other, _ = difference(MACHINES["server"] / image, MACHINES["cpu"] / image)
            failed |= biggest > MAX_DIFFERENCE
            check.append(f"{label} {biggest} | {number(100 * share, 3)}% | {other} |")

    layouts = [
        "",
        "### Mac GPU: jedan ili dva procesa istovremeno (fotografija 1016×1206)",
        "",
        "| Model | Procesa | Fotografija na sat | Memorija po procesu (MB) |",
        "| --- | ---: | ---: | ---: |",
    ]
    for model, (processes, threads), tile in MAC_GPU_CASES:
        row = states["coreml"]["layouts"][f"{model}|{processes}x{threads}|{tile}"]
        if "skipped" in row:
            layouts.append(f"| {model} | {processes} | preskočeno: {row['skipped']} | |")
            continue
        hourly = 3600 * row["rate"] / tile_count(tile)
        layouts.append(f"| {model} | {processes} | {hourly:.0f} | {row['memory'] / 2**20:.0f} |")

    text = "\n".join(lines + memory + layouts + check)
    write_report(text, BEGIN, END)
    print(text)
    print(f"\nUpisano u {REPORT.relative_to(ROOT)}")
    if failed:
        print(f"Razlika je veća od dozvoljene ({MAX_DIFFERENCE} od 255).", file=sys.stderr)
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
