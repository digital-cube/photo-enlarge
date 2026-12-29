"""Merenje na ovoj mašini (`make bench`); tabele upisuje u docs/benchmarks.md.

Na Mac-u (`make mac-bench`) samo meri, za svaki --device posebno; poređenje sa serverom
upisuje tools/mac_report.py na serveru.

Prvi deo: brzina po pločici za razne odnose procesa i niti. Svi procesi rade istovremeno, a
meri se tek kad su svi učitali model i obradili prvu pločicu. Drugi deo: obe fotografije iz
samples/ od početka do kraja, svakim modelom, jedna po jedna.

Svako merenje se odmah čuva u var/bench*.json, pa prekinuto merenje nastavlja gde je stalo.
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
from functools import partial
from pathlib import Path

ROOT = Path(__file__).parents[2]
SAMPLES = sorted((ROOT / "samples").glob("*.webp"))
MAC = sys.platform == "darwin"
REPORT = ROOT / "docs" / "benchmarks.md"
BEGIN, END = "<!-- bench:početak -->", "<!-- bench:kraj -->"

MODELS = ("general", "x4plus", "swinir")
LAYOUTS = ((1, 4), (1, 8), (1, 16), (1, 32), (1, 64), (2, 32), (4, 16), (8, 8), (16, 4))
# Teški modeli sa pločicom 256 traže preko 2 GB po procesu, pa se meri i manja pločica.
CASES = [(model, layout, 256) for model in MODELS for layout in LAYOUTS]
CASES += [(model, layout, 128) for model in MODELS[1:] for layout in ((1, 16), *LAYOUTS[6:])]
if MAC:
    CASES = [(model, layout, 256) for model in MODELS for layout in ((1, 10), (1, 14))]
MAC_GPU_CASES = [(model, layout, 256) for model in MODELS for layout in ((1, 4), (2, 4))]
# Trajanje jednog merenja; proces uvek završi bar dve pločice.
SECONDS = {"general": 8, "x4plus": 12, "swinir": 12}
# Memorija procesa (GB) i koliko mora ostati slobodno drugima na mašini.
MEMORY_GB = {("general", 256): 0.5, ("x4plus", 256): 2.2, ("swinir", 256): 2.2}
MEMORY_GB |= {("x4plus", 128): 0.8, ("swinir", 128): 0.8}
RESERVE_GB = 5


def worker(model: str, threads: int, tile: int, seconds: float, device: str) -> None:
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
    network, _ = engine.load_network(engine.MODELS[model], params, threads, device)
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
    if MAC:
        run = partial(subprocess.run, capture_output=True, text=True, check=True)
        total = int(run(["sysctl", "-n", "hw.memsize"]).stdout)
        free = run(["memory_pressure", "-Q"]).stdout.rsplit(":", 1)[1].strip(" %\n")
        return total * int(free) / 100 / 2**30
    for line in Path("/proc/meminfo").read_text().splitlines():
        if line.startswith("MemAvailable:"):
            return int(line.split()[1]) / 2**20
    raise SystemExit("Nepoznata slobodna memorija.")


def measure_layout(model: str, processes: int, threads: int, tile: int, device: str) -> dict:
    need = processes * MEMORY_GB[model, tile]
    free = available_gb()
    if need + RESERVE_GB > free:
        return {"skipped": f"traži {need:.0f} GB, slobodno {free:.0f} GB"}
    load = os.getloadavg()[0]
    command = [sys.executable, __file__, "--worker", model]
    command += [str(threads), str(tile), str(SECONDS[model]), device]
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


def measure_full(model: str, sample: Path, outputs: Path, device: str) -> dict:
    outputs.mkdir(parents=True, exist_ok=True)
    target = outputs / f"{sample.stem}-{model}-4x.png"
    command = [sys.executable, "-m", "enlarge.cli", "run", str(sample), str(target)]
    command += ["--model", model, "--device", device, "--progress-json"]
    load = os.getloadavg()[0]
    output = subprocess.run(command, stdout=subprocess.PIPE, text=True).stdout
    row = json.loads(output.splitlines()[-1])
    if row["type"] != "result":
        raise SystemExit(f"{model} {sample.name}: {row}")
    return {
        "seconds": row["durationSeconds"],
        "memory": row["peakMemoryBytes"],
        "provider": row["provider"],
        "threads": row["threads"],
        "load": load,
        "date": f"{date.today():%d.%m.%Y}",
    }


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


def sample_size() -> tuple[int, int]:
    from PIL import Image

    with Image.open(SAMPLES[0]) as image:
        return image.size


def tile_count(tile: int) -> int:
    from enlarge.tiles import plan

    width, height = sample_size()
    return len(plan(width, width, tile, 32)) * len(plan(height, height, tile, 32))


def tables(state: dict) -> str:
    width, height = sample_size()
    tiles = {tile: tile_count(tile) for tile in {case[2] for case in CASES}}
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
        "| Model | Fotografija | Vreme (s) | Najveća memorija (MB) | Opterećenje pre merenja |",
        "| --- | --- | ---: | ---: | ---: |",
    ]
    for key, row in state["full"].items():
        model, name = key.split("|")
        lines.append(
            f"| {model} | {name} | {row['seconds']:.1f} | {row['memory'] / 2**20:.0f} | "
            f"{row['load']:.0f} |"
        )
    return "\n".join(lines)


def write_report(text: str, begin: str = BEGIN, end: str = END) -> None:
    head, rest = REPORT.read_text("utf-8").split(begin, 1)
    REPORT.write_text(f"{head}{begin}\n\n{text}\n\n{end}{rest.split(end, 1)[1]}", "utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fresh", action="store_true", help="zaboravi ranija merenja")
    parser.add_argument("--device", choices=("cpu", "coreml"), default="cpu")
    parser.add_argument("--worker", nargs=5, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.worker:
        model, threads, tile, seconds, device = args.worker
        worker(model, int(threads), int(tile), float(seconds), device)
        return

    name = f"bench-{args.device}" if MAC else "bench"
    path = ROOT / "var" / f"{name}.json"
    state: dict = {"layouts": {}, "full": {}}
    if path.exists() and not args.fresh:
        state = json.loads(path.read_text())
    path.parent.mkdir(exist_ok=True)

    def remember(key: str, row: dict) -> None:
        path.write_text(json.dumps(state, indent=1))
        print(f"{args.device} {key} {row}", flush=True)

    for model, layout, tile in MAC_GPU_CASES if args.device == "coreml" else CASES:
        key = f"{model}|{layout[0]}x{layout[1]}|{tile}"
        if key not in state["layouts"]:
            row = state["layouts"][key] = measure_layout(model, *layout, tile, args.device)
            remember(key, row)
    for model in ("lanczos", *MODELS):
        for sample in SAMPLES:
            key = f"{model}|{sample.name}"
            if key not in state["full"]:
                row = measure_full(model, sample, ROOT / "var" / name, args.device)
                state["full"][key] = row
                remember(key, row)
    if not MAC:
        write_report(tables(state))
        print(f"Upisano u {REPORT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
