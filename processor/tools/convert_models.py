"""Preuzimanje zvaničnih .pth težina i konverzija u ONNX (`make models`).

Izvor se proverava sha256 zbirom PRE učitavanja, jer je .pth pickle. Posle konverzije se
izlaz ONNX Runtime-a poredi sa PyTorch-om na dve veličine ulaza.
"""

from __future__ import annotations

import argparse
import hashlib
import os
import sys
import urllib.request
from dataclasses import dataclass
from pathlib import Path

from enlarge.models import models_dir

GITHUB = "https://github.com"
REAL_ESRGAN = f"{GITHUB}/xinntao/Real-ESRGAN/releases/download"
SWINIR = f"{GITHUB}/JingyunLiang/SwinIR/releases/download/v0.0"


@dataclass(frozen=True)
class Source:
    file: str  # ime ONNX fajla koje čita enlarge/models.py
    url: str
    sha256: str


SOURCES = [
    Source(
        "realesrgan-x4plus.onnx",
        f"{REAL_ESRGAN}/v0.1.0/RealESRGAN_x4plus.pth",
        "4fa0d38905f75ac06eb49a7951b426670021be3018265fd191d2125df9d682f1",
    ),
    Source(
        "realesr-general-x4v3.onnx",
        f"{REAL_ESRGAN}/v0.2.5.0/realesr-general-x4v3.pth",
        "8dc7edb9ac80ccdc30c3a5dca6616509367f05fbc184ad95b731f05bece96292",
    ),
    Source(
        "realesr-general-wdn-x4v3.onnx",
        f"{REAL_ESRGAN}/v0.2.5.0/realesr-general-wdn-x4v3.pth",
        "1641f8c4464b9f097c9fdda5589273713f67cf59f3d909e0bd688f0cee269dca",
    ),
    Source(
        "swinir-m-realsr-x4.onnx",
        f"{SWINIR}/003_realSR_BSRGAN_DFO_s64w8_SwinIR-M_x4_GAN.pth",
        "b9afb61e65e04eb7f8aba5095d070bbe9af28df76acd0c9405aeb33b814bcfc6",
    ),
]


def digest(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def fetch(source: Source, folder: Path) -> Path:
    target = folder / source.url.rsplit("/", 1)[1]
    if not target.exists():
        print(f"preuzimam {source.url}", flush=True)
        partial = target.with_suffix(".part")
        with urllib.request.urlopen(source.url, timeout=60) as response, partial.open("wb") as out:
            while chunk := response.read(1 << 20):
                out.write(chunk)
        partial.rename(target)
    actual = digest(target)
    if actual != source.sha256:
        target.unlink()
        raise SystemExit(f"{target.name}: sha256 je {actual}, očekivan {source.sha256}")
    return target


def make_swinir_exportable(net) -> None:
    """SwinIR u izvornom obliku pravi masku pažnje petljom, za jednu fiksnu veličinu ulaza.

    Ovde se ista maska računa tenzorskim operacijama, pa ONNX prima svaki ulaz čije su
    stranice deljive sa 8 (dopunu slike radi procesor). Podela na prozore je bez dimenzije
    za broj slika (uvek je jedna), jer CoreML podržava najviše pet dimenzija. Upiti, ključevi i
    vrednosti se dele sa `chunk`: indeksiranje daje Gather, koji CoreML ne podržava, pa bi se
    mreža iscepkala na desetine delova.
    """
    import torch
    from spandrel.architectures.SwinIR.__arch import SwinIR as arch

    def region(size, window, shift):
        index = torch.arange(size)
        return (index >= size - window).long() + (index >= size - shift).long()

    def window_partition(x, window):
        _, height, width, channels = x.shape
        x = x.view(height // window, window, width // window, window, channels)
        return x.permute(0, 2, 1, 3, 4).contiguous().view(-1, window, window, channels)

    def window_reverse(windows, window, height, width):
        x = windows.view(height // window, width // window, window, window, -1)
        return x.permute(0, 2, 1, 3, 4).contiguous().view(1, height, width, -1)

    def attention(self, x, mask=None):
        windows, count, channels = x.shape
        heads = self.num_heads
        q, k, v = (
            part.reshape(windows, count, heads, channels // heads).permute(0, 2, 1, 3)
            for part in self.qkv(x).chunk(3, dim=-1)
        )
        weights = (q * self.scale) @ k.transpose(-2, -1)
        bias = self.relative_position_bias_table[self.relative_position_index.view(-1)]
        weights = weights + bias.view(count, count, heads).permute(2, 0, 1).unsqueeze(0)
        if mask is not None:
            weights = weights + mask[:, None]
        x = (self.softmax(weights) @ v).transpose(1, 2).reshape(windows, count, channels)
        return self.proj(x)

    arch.window_partition, arch.window_reverse = window_partition, window_reverse
    arch.WindowAttention.forward = attention

    def calculate_mask(self, x_size):
        rows = region(x_size[0], self.window_size, self.shift_size)
        columns = region(x_size[1], self.window_size, self.shift_size)
        labels = (rows[:, None] * 3 + columns[None, :])[None, :, :, None]
        windows = arch.window_partition(labels, self.window_size)
        windows = windows.view(-1, self.window_size * self.window_size)
        return (windows.unsqueeze(1) != windows.unsqueeze(2)).float() * -100.0

    net.check_image_size = lambda x: x
    for module in net.modules():
        if isinstance(module, arch.SwinTransformerBlock):
            module.input_resolution = None  # uvek računaj masku iz stvarne veličine
            module.calculate_mask = calculate_mask.__get__(module)


def convert(source: Path, target: Path) -> None:
    os.environ["ORT_DISABLE_TELEMETRY"] = "1"
    import numpy as np
    import onnxruntime as ort
    import torch
    from spandrel import ModelLoader

    # Sa svim jezgrima je na velikoj mašini višestruko sporije.
    threads = min(8, os.cpu_count() or 1)
    torch.set_num_threads(threads)
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads

    descriptor = ModelLoader(device="cpu").load_from_file(source)
    net = descriptor.model.eval()
    # Referenca se računa PRE izmena, da poređenje proveri i njih.
    generator = torch.Generator().manual_seed(0)
    samples = [torch.rand(1, 3, h, w, generator=generator) for h, w in ((64, 64), (72, 96))]
    with torch.inference_mode():
        expected = [net(sample).numpy() for sample in samples]
    if descriptor.architecture.id == "SwinIR":
        make_swinir_exportable(net)

    partial = target.with_suffix(".part")
    axes = {2: "height", 3: "width"}
    with torch.inference_mode():
        torch.onnx.export(
            net,
            (torch.rand(1, 3, 80, 88),),
            str(partial),
            input_names=["input"],
            output_names=["output"],
            dynamic_axes={"input": axes, "output": {2: "out_height", 3: "out_width"}},
            opset_version=17,
            dynamo=False,
        )
    session = ort.InferenceSession(str(partial), options, providers=["CPUExecutionProvider"])
    error = 0.0
    for sample, reference in zip(samples, expected, strict=True):
        output = session.run(None, {"input": sample.numpy()})[0]
        error = max(error, float(np.abs(output - reference).max()))
    if error > 1e-3:
        raise SystemExit(f"{target.name}: ONNX odstupa od PyTorch-a za {error:.2g}")
    partial.rename(target)
    print(f"{target.name}: najveće odstupanje od PyTorch-a {error:.1e}", flush=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models-dir", type=Path, default=models_dir())
    parser.add_argument("--force", action="store_true", help="konvertuj i ono što već postoji")
    parser.add_argument("--only", help="samo ovaj ONNX fajl")
    args = parser.parse_args()

    weights = args.models_dir / "pth"
    weights.mkdir(parents=True, exist_ok=True)
    for source in SOURCES:
        target = args.models_dir / source.file
        if args.only and args.only != source.file:
            continue
        if target.exists() and not args.force:
            print(f"{target.name}: već postoji")
            continue
        convert(fetch(source, weights), target)
    return 0


if __name__ == "__main__":
    sys.exit(main())
