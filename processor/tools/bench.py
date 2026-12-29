"""Merenje na ovoj mašini (`make bench`); tabele upisuje u docs/benchmarks.md.

Prvi deo: brzina po pločici za razne odnose procesa i niti. Svi procesi rade istovremeno, a
meri se tek kad su svi učitali model i obradili prvu pločicu. Drugi deo: obe fotografije iz
samples/ od početka do kraja, svakim modelom.

Svako merenje se odmah čuva u var/bench.json, pa prekinuto merenje nastavlja gde je stalo.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import subprocess
import sys
import time
from datetime import date
from pathlib import Path

ROOT = Path(__file__).parents[2]
SAMPLES = sorted((ROOT / "samples").glob("*.webp"))
STATE = ROOT / "var" / "bench.json"
REPORT = ROOT / "docs" / "benchmarks.md"
BEGIN, END = "<!-- bench:početak -->", "<!-- bench:kraj -->"

MODELS = ("general", "x4plus", "swinir")
LAYOUTS = ((1, 4), (1, 8), (1, 16), (1, 32), (1, 64), (2, 32), (4, 16), (8, 8), (16, 4))
# Teški modeli sa pločicom 256 traže preko 2 GB po procesu, pa se meri i manja pločica.
CASES = [(model, layout, 256) for model in MODELS for layout in LAYOUTS]
CASES += [(model, layout, 128) for model in MODELS[1:] for layout in ((1, 16), *LAYOUTS[6:])]
# Trajanje jednog merenja; proces uvek završi bar dve pločice.
SECONDS = {"general": 8, "x4plus": 12, "swinir": 12}
# Memorija procesa (GB) i koliko mora ostati slobodno drugima na mašini.
MEMORY_GB = {("general", 256): 0.5, ("x4plus", 256): 2.2, ("swinir", 256): 2.2}
MEMORY_GB |= {("x4plus", 128): 0.8, ("swinir", 128): 0.8}
RESERVE_GB = 5


def worker(model: str, threads: int, tile: int, seconds: float) -> None:
    os.environ["OPENBLAS_NUM_THREADS"] = os.environ["VIPS_CONCURRENCY"] = str(threads)
    import tempfile

    from enlarge import engine
    from enlarge.image import open_source
    from enlarge.params import validate

    class Done(Exception):
        pass

    stamps: list[float] = []

    def on_tile(_phase, done, _total, _percent):
        if done == 0:
            return
        if not stamps:
            print("spreman", flush=True)
            sys.stdin.readline()
        stamps.append(time.monotonic())
        if len(stamps) > 2 and stamps[-1] - stamps[0] > seconds:
            raise Done

    params = validate({"model": model, "tile": tile})
    network, _ = engine.load_network(engine.MODELS[model], params["denoise"], threads, "cpu")
    with tempfile.TemporaryDirectory() as folder:
        source = open_source(SAMPLES[0], Path(folder), params["tile"])
        size = (source.width * 4, source.height * 4)
        try:
            while True:
                spec = engine.MODELS[model]
                for _ in engine.upscale(source, *size, params, spec, network, on_tile):
                    pass
        except Done:
            pass
    rate = (len(stamps) - 1) / (stamps[-1] - stamps[0])
    print(json.dumps({"rate": rate, "memory": engine.peak_memory()}), flush=True)


def available_gb() -> float:
    for line in Path("/proc/meminfo").read_text().splitlines():
        if line.startswith("MemAvailable:"):
            return int(line.split()[1]) / 2**20
    raise SystemExit("Merenje radi samo na Linux-u.")


def measure_layout(model: str, processes: int, threads: int, tile: int) -> dict:
    need = processes * MEMORY_GB[model, tile]
    free = available_gb()
    if need + RESERVE_GB > free:
        return {"skipped": f"traži {need:.0f} GB, slobodno {free:.0f} GB"}
    load = os.getloadavg()[0]
    command = [sys.executable, __file__, "--worker", model]
    command += [str(threads), str(tile), str(SECONDS[model])]
    running = [
        subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        for _ in range(processes)
    ]
    try:
        for process in running:
            if process.stdout.readline().strip() != "spreman":
                raise SystemExit(f"{model} {processes}×{threads}: proces nije krenuo")
        for process in running:
            process.stdin.write("\n")
            process.stdin.flush()
        results = [json.loads(process.communicate()[0]) for process in running]
    finally:
        for process in running:
            process.kill()
    return {
        "rate": sum(result["rate"] for result in results),
        "memory": max(result["memory"] for result in results),
        "load": load,
    }


def measure_full(outputs: Path) -> dict:
    """Obe fotografije: laki modeli redom, a četiri teška posla zajedno, kao 4 × 16."""
    outputs.mkdir(parents=True, exist_ok=True)

    def start(model: str, sample: Path) -> tuple[str, subprocess.Popen]:
        target = outputs / f"{sample.stem}-{model}-4x.png"
        command = [sys.executable, "-m", "enlarge.cli", "run", str(sample), str(target)]
        command += ["--model", model, "--threads", "16", "--progress-json"]
        return f"{model}|{sample.name}", subprocess.Popen(
            command, stdout=subprocess.PIPE, text=True
        )

    def finish(job: tuple[str, subprocess.Popen]) -> tuple[str, dict]:
        row = json.loads(job[1].communicate()[0].splitlines()[-1])
        if row["type"] != "result":
            raise SystemExit(f"{job[0]}: {row}")
        return job[0], {"seconds": row["durationSeconds"], "memory": row["peakMemoryBytes"]}

    done = [finish(start(m, sample)) for m in ("lanczos", "general") for sample in SAMPLES]
    heavy = [start(model, sample) for model in ("x4plus", "swinir") for sample in SAMPLES]
    return dict(done + [finish(job) for job in heavy])


def machine() -> str:
    model = next(
        (
            line.split(":", 1)[1].strip()
            for line in Path("/proc/cpuinfo").read_text().splitlines()
            if line.startswith("model name")
        ),
        platform.processor(),
    )
    import onnxruntime

    return (
        f"{date.today():%d.%m.%Y}, {model}, {os.cpu_count()} vCPU, bez GPU-a, "
        f"ONNX Runtime {onnxruntime.__version__}. Preklop 32, uvećanje 4×."
    )


def tables(state: dict) -> str:
    from PIL import Image

    from enlarge.tiles import plan

    with Image.open(SAMPLES[0]) as image:
        width, height = image.size
    tiles = {
        tile: len(plan(width, width, tile, 32)) * len(plan(height, height, tile, 32))
        for tile in {case[2] for case in CASES}
    }
    lines = [
        machine(),
        "",
        f"### Procesi × niti (fotografija {width}×{height})",
        "",
        "| Model | Pločica | Procesi × niti | Fotografija na sat | "
        "Jedna fotografija (s) | Memorija po procesu (MB) | Opterećenje pre merenja |",
        "| --- | ---: | --- | ---: | ---: | ---: | ---: |",
    ]
    for model, (processes, threads), tile in CASES:
        row = state["layouts"].get(f"{model}|{processes}x{threads}|{tile}")
        if row is None:
            continue
        name = f"| {model} | {tile} | {processes} × {threads} |"
        if "skipped" in row:
            lines.append(f"{name} preskočeno: {row['skipped']} | | | |")
            continue
        rate = row["rate"] / tiles[tile]
        lines.append(
            f"{name} {3600 * rate:.0f} | {processes / rate:.0f} | "
            f"{row['memory'] / 2**20:.0f} | {row['load']:.0f} |"
        )
    lines += [
        "",
        "### Cele fotografije, od čitanja do upisa PNG-a (16 niti)",
        "",
        "`x4plus` i `swinir` su mereni sa četiri posla istovremeno (4 × 16), ostali pojedinačno.",
        "",
        "| Model | Fotografija | Vreme (s) | Najveća memorija (MB) |",
        "| --- | --- | ---: | ---: |",
    ]
    for key, row in state["full"].items():
        model, name = key.split("|")
        lines.append(f"| {model} | {name} | {row['seconds']:.1f} | {row['memory'] / 2**20:.0f} |")
    return "\n".join(lines)


def write_report(text: str) -> None:
    old = REPORT.read_text("utf-8") if REPORT.exists() else f"# Merenja\n\n{BEGIN}\n{END}\n"
    head, rest = old.split(BEGIN, 1)
    REPORT.write_text(f"{head}{BEGIN}\n\n{text}\n\n{END}{rest.split(END, 1)[1]}", "utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fresh", action="store_true", help="zaboravi ranija merenja")
    parser.add_argument("--outputs", type=Path, default=ROOT / "var" / "bench")
    parser.add_argument("--worker", nargs=4, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.worker:
        model, threads, tile, seconds = args.worker
        worker(model, int(threads), int(tile), float(seconds))
        return

    state: dict = {"layouts": {}, "full": {}}
    if STATE.exists() and not args.fresh:
        state = json.loads(STATE.read_text())
    STATE.parent.mkdir(exist_ok=True)

    def remember() -> None:
        STATE.write_text(json.dumps(state, indent=1))

    for index, (model, layout, tile) in enumerate(CASES):
        key = f"{model}|{layout[0]}x{layout[1]}|{tile}"
        if key not in state["layouts"]:
            row = state["layouts"][key] = measure_layout(model, *layout, tile)
            remember()
            print(f"[{index + 1}/{len(CASES)}] {key} {row}", flush=True)
    if not state["full"]:
        state["full"] = measure_full(args.outputs)
        remember()
        print(f"cele fotografije: {state['full']}", flush=True)
    write_report(tables(state))
    print(f"Upisano u {REPORT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
