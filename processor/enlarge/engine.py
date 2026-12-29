"""Uvećanje jedne fotografije, red po red pločica."""

from __future__ import annotations

import os
import sys
import tempfile
import time
from collections.abc import Callable
from contextlib import closing
from pathlib import Path

import numpy as np

from .errors import EnlargeError
from .image import Canvas, Source, check_size, open_source, save
from .models import MODELS, Model
from .tiles import lanczos_matrix, plan, resample

Progress = Callable[[str, int, int, float], None]
Network = Callable[[np.ndarray], np.ndarray]

# Udeo obrade pločica u ukupnom napretku; ostatak je upis izlaza.
TILES_PERCENT = 95.0


def enlarge(
    source_path: Path,
    target: Path,
    params: dict,
    threads: int,
    device: str,
    progress: Progress = lambda *_: None,
) -> dict:
    """Uvećaj sliku i vrati podatke o rezultatu. `params` mora proći kroz `params.validate`."""
    started = time.monotonic()
    if not target.parent.is_dir():
        raise EnlargeError("output", f"Folder za izlaz ne postoji: {target.parent}")
    with tempfile.TemporaryDirectory(prefix="enlarge-") as name:
        folder = Path(name)
        progress("load", 0, 0, 0.0)
        source = open_source(source_path, folder, params["tile"])
        width = max(1, round(source.width * params["scale"]))
        height = max(1, round(source.height * params["scale"]))
        check_size(width, height, params["format"])

        model = MODELS[params["model"]]
        network, provider = None, None
        if model.file and params["blend"] > 0:
            network, provider = load_network(model, params, threads, device)
        with closing(Canvas(folder, width, height, source)) as canvas:
            for rows in upscale(source, width, height, params, model, network, progress):
                canvas.write(rows)
            progress("encode", 0, 0, TILES_PERCENT)
            save(canvas, target, source, width / source.width, params)
    return {
        "output": str(target),
        "width": width,
        "height": height,
        "inputWidth": source.width,
        "inputHeight": source.height,
        "bytes": target.stat().st_size,
        "durationSeconds": round(time.monotonic() - started, 3),
        "peakMemoryBytes": peak_memory(),
        "threads": threads,
        "provider": provider,
    }


def upscale(
    source: Source,
    width: int,
    height: int,
    params: dict,
    model: Model,
    network: Network | None,
    progress: Progress,
):
    """Redom vraća gotove redove izlaza (uint8). U memoriji je samo jedan red pločica."""
    size, blend, density = params["tile"], params["blend"], model.native_scale
    columns = plan(source.width, width, size, params["overlap"])
    lines = plan(source.height, height, size, params["overlap"])
    ratio_x, ratio_y = source.width / width, source.height / height
    colours = source.channels - source.alpha

    def matrix(tile, ratio, samples_per_pixel):
        count = size * samples_per_pixel
        ratio = 1 if params["scale"] == samples_per_pixel else ratio * samples_per_pixel
        return lanczos_matrix(tile.centers, tile.start, count, samples_per_pixel, ratio)

    classic_x = [matrix(tile, ratio_x, 1) for tile in columns]
    model_x = [matrix(tile, ratio_x, density) for tile in columns] if network else []

    deepest = max(line.out_stop - line.out_start for line in lines)
    band = np.zeros((deepest, width, source.channels), np.float32)
    done, total = 0, len(lines) * len(columns)
    progress("upscale", done, total, 0.0)
    for index, line in enumerate(lines):
        classic_y = matrix(line, ratio_y, 1)
        model_y = matrix(line, ratio_y, density) if network else None
        for number, column in enumerate(columns):
            pixels = source.tile(column.start, line.start, size)
            if network is None or blend < 1:
                result = clip(resample(pixels, classic_y, classic_x[number]))
            else:
                result = np.empty(
                    (line.out_stop - line.out_start, column.out_stop - column.out_start, 0),
                    np.float32,
                )
            if network:
                rgb = pixels[..., :colours]
                if source.gray:
                    rgb = np.repeat(rgb, 3, axis=2)
                detail = clip(resample(network(rgb), model_y, model_x[number]))
                if source.gray:
                    detail = detail.mean(axis=2, keepdims=True)
                if blend < 1:
                    result[..., :colours] *= 1 - blend
                    result[..., :colours] += blend * detail
                elif source.alpha:
                    # Providnost uvek ide klasično: model je učen samo na boji.
                    alpha = clip(resample(pixels[..., -1:], classic_y, classic_x[number]))
                    result = np.concatenate([detail, alpha], axis=2)
                else:
                    result = detail
            weights = line.weights[:, None, None] * column.weights[None, :, None]
            rows = slice(0, line.out_stop - line.out_start)
            band[rows, column.out_start : column.out_stop] += result * weights
            done += 1
            progress("upscale", done, total, TILES_PERCENT * done / total)

        last = index == len(lines) - 1
        ready = (line.out_stop if last else lines[index + 1].out_start) - line.out_start
        yield from quantize(band[:ready])
        rest = deepest - ready
        band[:rest] = band[ready:].copy()
        band[rest:] = 0


def clip(image: np.ndarray) -> np.ndarray:
    """Odseci prebačaj filtera i modela pre mešanja, inače bi se preneo u rezultat."""
    return np.clip(image, 0, 1, out=image)


def quantize(band: np.ndarray, rows: int = 32):
    """Pretvara red pločica u uint8 u malim komadima.

    Odjednom bi tražio privremene nizove od preko 100 MB, što je bilo sporije od same obrade.
    """
    for top in range(0, len(band), rows):
        part = band[top : top + rows] * 255
        part += 0.5
        yield np.clip(part, 0, 255, out=part).astype(np.uint8)


def load_network(model: Model, params: dict, threads: int, device: str) -> tuple[Network, str]:
    # ONNX Runtime inače šalje telemetriju Microsoft-u, i na Mac-u; čita se pri uvozu.
    os.environ["ORT_DISABLE_TELEMETRY"] = "1"
    import onnxruntime as ort

    missing = [path.name for path in model.files if not path.is_file()]
    if missing:
        raise EnlargeError(
            "model_missing", f"Nedostaje model: {', '.join(missing)}. Pokrenuti `make models`."
        )
    providers = select_providers(device, ort.get_available_providers())
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    options.log_severity_level = 3
    if providers[0] != "CPUExecutionProvider":
        # CoreML traži poznate dimenzije; pločica je uvek ista, i na ivici slike.
        for side in ("height", "width"):
            options.add_free_dimension_override_by_name(side, params["tile"])
    data = model_bytes(model, params["denoise"])
    session = ort.InferenceSession(data, options, providers=providers)
    name = session.get_inputs()[0].name

    def run(pixels: np.ndarray) -> np.ndarray:
        batch = np.ascontiguousarray(pixels.transpose(2, 0, 1)[None])
        return session.run(None, {name: batch})[0][0].transpose(1, 2, 0)

    return run, session.get_providers()[0].removesuffix("ExecutionProvider").lower()


# Podrazumevani format (NeuralNetwork) računa u float16 i menja sliku: `x4plus` do 39 od 255
# nivoa. MLProgram daje isto što i procesor (docs/mac.md).
COREML_OPTIONS = {"ModelFormat": "MLProgram", "MLComputeUnits": "CPUAndGPU"}


def select_providers(device: str, available: list[str]) -> list:
    coreml, cpu = "CoreMLExecutionProvider", "CPUExecutionProvider"
    if device == "coreml" and coreml not in available:
        raise EnlargeError("device", "CoreML nije dostupan na ovoj mašini.")
    if device != "cpu" and coreml in available:
        return [(coreml, COREML_OPTIONS), cpu]
    return [cpu]


def model_bytes(model: Model, denoise: float) -> bytes:
    """Sadržaj ONNX fajla; za podesiv model težine se mešaju između dve obučene krajnosti."""
    strong = model.files[0]
    if not model.weak_denoise_file or denoise == 1:
        return strong.read_bytes()
    weak = model.files[1]
    if denoise == 0:
        return weak.read_bytes()

    import onnx
    from onnx import numpy_helper

    mixed = onnx.load(strong)
    other = {item.name: item for item in onnx.load(weak).graph.initializer}
    for item in mixed.graph.initializer:
        value = numpy_helper.to_array(item)
        if value.dtype == np.float32:
            value = denoise * value + (1 - denoise) * numpy_helper.to_array(other[item.name])
            item.CopyFrom(numpy_helper.from_array(value.astype(np.float32), item.name))
    return mixed.SerializeToString()


def peak_memory() -> int:
    """Najveća potrošnja ovog procesa u bajtovima.

    Na Linux-u `ru_maxrss` nasleđuje vrednost procesa koji ga je pokrenuo, pa se čita VmHWM.
    Na Mac-u `ru_maxrss` ne broji memoriju GPU-a, pa se čita `phys_footprint`.
    """
    if sys.platform == "darwin":
        return peak_footprint()
    try:
        for line in Path("/proc/self/status").read_text().splitlines():
            if line.startswith("VmHWM:"):
                return int(line.split()[1]) * 1024
    except OSError:
        pass
    import resource

    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024


# Položaj polja `ri_lifetime_max_phys_footprint` u rusage_info_v4 (uuid zauzima prva dva).
LIFETIME_MAX_FOOTPRINT = 30


def peak_footprint() -> int:
    import ctypes

    # struct rusage_info_v4 iz <sys/resource.h>: samo polja od 8 bajtova
    info = (ctypes.c_uint64 * 40)()
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.proc_pid_rusage(os.getpid(), 4, ctypes.byref(info)) != 0:
        raise OSError(ctypes.get_errno(), "proc_pid_rusage")
    return info[LIFETIME_MAX_FOOTPRINT]
