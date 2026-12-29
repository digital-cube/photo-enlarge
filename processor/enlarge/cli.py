"""Komanda `enlarge`. Ugovor (šema, redovi napretka, greške) je opisan u README.md."""

from __future__ import annotations

import argparse
import json
import os
import signal
import subprocess
import sys
from pathlib import Path

from .errors import EnlargeError
from .models import MODELS
from .params import PARAMS, validate

SCHEMA_VERSION = 1
# Preko 16 niti jedna slika se obrađuje sporije (docs/benchmarks.md).
AUTO_THREADS = 16
DEVICES = ("auto", "cpu", "coreml")
FORMATS = {".png": "png", ".webp": "webp", ".jpg": "jpeg", ".jpeg": "jpeg"}


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="enlarge", description="Uvećanje fotografija.")
    commands = parser.add_subparsers(dest="command", required=True)

    commands.add_parser("describe", help="ispiši modele i šemu parametara kao JSON")

    run = commands.add_parser("run", help="uvećaj jednu fotografiju")
    run.add_argument("input", type=Path)
    run.add_argument("output", type=Path)
    run.add_argument("--params-json", metavar="FAJL|-", help="parametri kao JSON objekat")
    run.add_argument("--progress-json", action="store_true", help="napredak kao JSON redovi")
    run.add_argument("--device", choices=DEVICES, default="auto")
    kinds = {"integer": int, "number": float, "enum": str}
    for param in PARAMS:
        limits = (
            "|".join(value for value, _ in param.options)
            if param.type == "enum"
            else f"{param.minimum}–{param.maximum}"
        )
        run.add_argument(
            f"--{param.name}",
            type=kinds[param.type],
            metavar=param.name.upper(),
            help=f"{param.description} [{limits}, podrazumevano {param.default}]",
        )
    return parser


def describe() -> dict:
    return {
        "schemaVersion": SCHEMA_VERSION,
        "models": [model.describe() for model in MODELS.values()],
        "params": [param.schema() for param in PARAMS],
    }


def read_params(args: argparse.Namespace) -> dict:
    given: dict = {}
    if args.params_json:
        try:
            stdin = args.params_json == "-"
            text = sys.stdin.read() if stdin else Path(args.params_json).read_text("utf-8")
            given = json.loads(text)
        except (OSError, ValueError) as error:
            raise EnlargeError("invalid_params", f"Parametri nisu čitljivi: {error}") from error
        if not isinstance(given, dict):
            raise EnlargeError("invalid_params", "Parametri moraju biti JSON objekat.")
    # Pojedinačna opcija ima prednost nad vrednošću iz fajla.
    given |= {p.name: v for p in PARAMS if (v := getattr(args, p.name)) is not None}
    if "format" not in given and (known := FORMATS.get(args.output.suffix.lower())):
        given["format"] = known
    return validate(given)


def available_cores() -> int:
    if hasattr(os, "sched_getaffinity"):
        return len(os.sched_getaffinity(0))
    if sys.platform == "darwin":
        # Sa štedljivim jezgrima M3 Max je sporiji: 14 niti gubi od 10 (docs/benchmarks.md).
        name = "hw.perflevel0.physicalcpu"
        output = subprocess.run(["sysctl", "-n", name], capture_output=True, text=True).stdout
        if output.strip().isdigit():
            return int(output)
    return os.cpu_count() or 1


def emit(event: dict) -> None:
    print(json.dumps(event, ensure_ascii=False), flush=True)


def report_json(phase: str, done: int, total: int, percent: float) -> None:
    emit(
        {
            "type": "progress",
            "phase": phase,
            "tilesDone": done,
            "tilesTotal": total,
            "percent": round(percent, 1),
        }
    )


def report_text(phase: str, done: int, total: int, percent: float) -> None:
    if sys.stderr.isatty():
        print(f"\r{phase:8} {done}/{total} {percent:5.1f}%", end="", file=sys.stderr, flush=True)


def run(args: argparse.Namespace) -> dict:
    params = read_params(args)
    threads = params["threads"] or min(AUTO_THREADS, available_cores())
    # Mora pre prvog uvoza numpy-ja i libvips-a: tada se prave njihove niti.
    for name in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "VIPS_CONCURRENCY"):
        os.environ[name] = str(threads)
    from .engine import enlarge

    progress = report_json if args.progress_json else report_text
    result = enlarge(args.input, args.output, params, threads, args.device, progress)
    return {"type": "result", **result, "params": params}


def fail(args: argparse.Namespace, code: str, message: str) -> int:
    if args.progress_json:
        emit({"type": "error", "code": code, "message": message})
    else:
        print(f"Greška: {message}", file=sys.stderr)
    return 1


def main() -> int:
    args = build_parser().parse_args()
    if args.command == "describe":
        print(json.dumps(describe(), ensure_ascii=False, indent=2))
        return 0

    # Prekid iz servisa (SIGTERM) prolazi kroz `finally`, pa se privremeni fajlovi brišu.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    try:
        result = run(args)
    except EnlargeError as error:
        return fail(args, error.code, str(error))
    except Exception as error:  # noqa: BLE001 - servis mora da dobije JSON red za svaku grešku
        return fail(args, "internal", f"{type(error).__name__}: {error}")
    if args.progress_json:
        emit(result)
    else:
        memory = result["peakMemoryBytes"] / 2**20
        print(
            f"{result['output']}: {result['width']}×{result['height']}, "
            f"{result['durationSeconds']} s, {memory:.0f} MB",
            file=sys.stderr,
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
