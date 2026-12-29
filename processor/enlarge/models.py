"""Spisak modela. Izvori i licence su u MODELS.md, preuzimanje u tools/convert_models.py."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Model:
    id: str
    title: str
    description: str
    license: str | None = None
    file: str | None = None  # None: klasično uvećanje, bez modela
    weak_denoise_file: str | None = None  # iste mreže, težine koje slabo uklanjaju šum
    native_scale: int = 1

    @property
    def files(self) -> list[Path]:
        return [models_dir() / name for name in (self.file, self.weak_denoise_file) if name]

    def describe(self) -> dict:
        return {
            "id": self.id,
            "title": self.title,
            "description": self.description,
            "license": self.license,
            "nativeScale": self.native_scale,
            "installed": all(path.is_file() for path in self.files),
        }


def models_dir() -> Path:
    override = os.environ.get("ENLARGE_MODELS_DIR")
    return Path(override) if override else Path(__file__).parents[1] / "models"


MODELS: dict[str, Model] = {
    model.id: model
    for model in (
        Model(
            "general",
            "Opšti, brz",
            "realesr-general-x4v3: mali model sa podesivim uklanjanjem šuma.",
            license="BSD-3-Clause",
            file="realesr-general-x4v3.onnx",
            weak_denoise_file="realesr-general-wdn-x4v3.onnx",
            native_scale=4,
        ),
        Model(
            "x4plus",
            "Opšti, jak",
            "Real-ESRGAN x4plus: oštar rezultat, ali snažno čisti i izmišlja teksturu.",
            license="BSD-3-Clause",
            file="realesrgan-x4plus.onnx",
            native_scale=4,
        ),
        Model(
            "swinir",
            "Transformer",
            "SwinIR-M za stvarne fotografije.",
            license="Apache-2.0",
            file="swinir-m-realsr-x4.onnx",
            native_scale=4,
        ),
        Model("lanczos", "Klasično (Lanczos)", "Bez modela: ništa ne dodaje i ne čisti."),
    )
}
