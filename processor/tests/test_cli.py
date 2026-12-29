import json
import signal
import subprocess
import sys

import pytest
from conftest import SAMPLES, needs, pixels


def test_describe_prints_one_json_document():
    done = subprocess.run(
        [sys.executable, "-m", "enlarge.cli", "describe"], capture_output=True, text=True
    )
    assert done.returncode == 0
    assert json.loads(done.stdout)["schemaVersion"] == 1


def test_progress_rows(photo, tmp_path, command):
    out = tmp_path / "out.webp"
    code, rows, _ = command(
        "run", photo, out, "--progress-json", "--model", "lanczos", "--tile", 64, "--threads", 2
    )
    assert code == 0
    *progress, result = rows
    assert {row["type"] for row in progress} == {"progress"}
    assert [row["phase"] for row in progress][0] == "load"
    assert [row["phase"] for row in progress][-1] == "encode"
    percents = [row["percent"] for row in progress]
    assert percents == sorted(percents) and percents[0] >= 0 and percents[-1] <= 100
    tiles = [row for row in progress if row["phase"] == "upscale"]
    assert tiles[-1]["tilesDone"] == tiles[-1]["tilesTotal"] > 1
    assert result["type"] == "result"
    assert (result["width"], result["height"]) == (384, 320)
    assert result["durationSeconds"] > 0
    assert result["peakMemoryBytes"] > 10 * 2**20
    assert result["params"]["format"] == "webp", "format sledi nastavak izlaznog fajla"
    assert result["params"]["threads"] == 2


@pytest.mark.parametrize("from_stdin", [True, False])
def test_params_json(photo, tmp_path, command, from_stdin):
    params = json.dumps({"model": "lanczos", "scale": 2, "format": "png"})
    (tmp_path / "p.json").write_text(params)
    out = tmp_path / "out.png"
    where = "-" if from_stdin else tmp_path / "p.json"
    code, _, error = command("run", photo, out, "--params-json", where, "--scale", 3, stdin=params)
    assert code == 0, error
    assert pixels(out).shape == (240, 288, 3), "pojedinačna opcija ima prednost"


@pytest.mark.parametrize(
    ("code", "options"),
    [
        ("invalid_params", ["--scale", "99"]),
        ("invalid_params", ["--params-json", "/nema/ga.json"]),
        ("output_too_large", ["--model", "lanczos", "--scale", "8", "--format", "webp"]),
        ("device", ["--device", "coreml"]),
    ],
)
def test_errors_are_json_rows(tmp_path, command, code, options):
    if code == "device" and sys.platform == "darwin":
        pytest.skip("na Mac-u CoreML postoji")
    source = SAMPLES / "graffiti-painter-1016x1206.webp"
    if code == "output_too_large":
        from PIL import Image

        source = tmp_path / "wide.png"
        Image.new("RGB", (2100, 10)).save(source)
    if code == "device":
        options = [*options, "--model", "general"]
    status, rows, _ = command("run", source, tmp_path / "out.png", "--progress-json", *options)
    assert status != 0
    assert rows[-1]["type"] == "error" and rows[-1]["message"]
    if code != "device" or rows[-1]["code"] != "model_missing":
        assert rows[-1]["code"] == code
    assert not (tmp_path / "out.png").exists()


@pytest.mark.parametrize("content", [b"", b"nije slika", None])
def test_broken_input(tmp_path, command, content):
    source = tmp_path / "bad.jpg"
    if content is not None:
        source.write_bytes(content)
    status, rows, _ = command("run", source, tmp_path / "out.png", "--progress-json")
    assert status != 0
    assert rows[-1]["type"] == "error" and rows[-1]["code"] == "input"


def test_truncated_input(tmp_path, command):
    data = (SAMPLES / "graffiti-painter-1016x1206.webp").read_bytes()
    (tmp_path / "cut.webp").write_bytes(data[: len(data) // 2])
    status, rows, _ = command(
        "run", tmp_path / "cut.webp", tmp_path / "out.png", "--progress-json", "--model", "lanczos"
    )
    assert status != 0
    assert rows[-1]["code"] == "input"


@needs("general")
def test_cancel_removes_temporary_files(tmp_path):
    """SIGTERM usred obrade: nema izlaza ni zaostalih privremenih fajlova.

    Prazan folder ujedno potvrđuje da je telemetrija ONNX Runtime-a isključena: ona u njemu
    pravi fajl `.ses`.
    """
    folder = tmp_path / "tmp"
    folder.mkdir()
    process = subprocess.Popen(
        [
            *(sys.executable, "-m", "enlarge.cli", "run"),
            *(SAMPLES / "graffiti-painter-1016x1206.webp", tmp_path / "out.png"),
            *("--progress-json", "--threads", "2"),
        ],
        stdout=subprocess.PIPE,
        text=True,
        env={"TMPDIR": str(folder), "PATH": "/usr/bin:/bin"},
    )
    for line in process.stdout:
        if json.loads(line).get("tilesDone"):
            break
    process.send_signal(signal.SIGTERM)
    process.communicate(timeout=60)
    assert process.returncode == 143
    assert list(folder.iterdir()) == []
    assert not (tmp_path / "out.png").exists()
