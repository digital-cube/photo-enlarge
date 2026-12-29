from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from enlarge.models import MODELS

SAMPLES = Path(__file__).parents[2] / "samples"
THREADS = min(2, os.cpu_count() or 1)


def needs(model: str):
    """Preskoči test ako model nije preuzet; na serveru `make test` prvo zove `make models`."""
    installed = all(path.is_file() for path in MODELS[model].files)
    return pytest.mark.skipif(not installed, reason=f"nedostaje model {model}: make models")


@pytest.fixture
def photo(tmp_path) -> Path:
    """Isečak prave fotografije, dovoljno mali da i teški modeli budu brzi."""
    path = tmp_path / "photo.png"
    with Image.open(SAMPLES / "graffiti-painter-1016x1206.webp") as image:
        image.convert("RGB").crop((480, 120, 576, 200)).save(path)
    return path


@pytest.fixture
def command():
    """Pokreće pravu komandu; vraća izlazni kod, JSON redove i stderr."""

    def run(*args, stdin: str | None = None):
        done = subprocess.run(
            [sys.executable, "-m", "enlarge.cli", *map(str, args)],
            input=stdin,
            capture_output=True,
            text=True,
            timeout=120,
        )
        rows = [json.loads(line) for line in done.stdout.splitlines()]
        return done.returncode, rows, done.stderr

    return run


@pytest.fixture
def enlarge():
    """Poziv jezgra u istom procesu; vraća rezultat."""
    from enlarge.engine import enlarge as run
    from enlarge.params import validate

    def call(source: Path, target: Path, **params) -> dict:
        return run(source, target, validate(params), THREADS, "cpu")

    return call


def pixels(path: Path) -> np.ndarray:
    with Image.open(path) as image:
        return np.asarray(image).astype(np.int16)
