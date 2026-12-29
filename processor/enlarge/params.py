"""Parametri obrade: jedan spisak iz kog nastaju šema za `describe`, opcije komande i provera.

Modul namerno ne uvozi numpy ni ONNX Runtime, pa su `describe` i odbijanje lošeg ulaza trenutni.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

from .errors import EnlargeError
from .models import MODELS


@dataclass(frozen=True)
class Param:
    name: str
    type: str  # "enum" | "number" | "integer"
    default: Any
    title: str
    description: str
    minimum: float | None = None
    maximum: float | None = None
    step: float | None = None
    options: tuple[tuple[str, str], ...] = ()
    # Parametar ima dejstvo samo kada drugi parametar ima jednu od navedenih vrednosti.
    applies_to: tuple[str, tuple[str, ...]] | None = None
    advanced: bool = False

    def schema(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "name": self.name,
            "type": self.type,
            "title": self.title,
            "description": self.description,
            "default": self.default,
            "advanced": self.advanced,
        }
        if self.type == "enum":
            out["options"] = [{"value": value, "title": title} for value, title in self.options]
        else:
            out |= {"minimum": self.minimum, "maximum": self.maximum, "step": self.step}
        if self.applies_to:
            out["appliesTo"] = {"param": self.applies_to[0], "values": list(self.applies_to[1])}
        return out

    def check(self, value: Any) -> Any:
        if self.type == "enum":
            allowed = [option for option, _ in self.options]
            if value not in allowed:
                raise self._error(f"mora biti jedno od: {', '.join(allowed)}")
            return value
        if (
            isinstance(value, bool)
            or not isinstance(value, int | float)
            or not math.isfinite(value)
        ):
            raise self._error("mora biti broj")
        if self.type == "integer":
            if value != int(value):
                raise self._error("mora biti ceo broj")
            value = int(value)
        if not self.minimum <= value <= self.maximum:
            raise self._error(f"mora biti između {self.minimum} i {self.maximum}")
        if self.type == "integer" and value % self.step:
            raise self._error(f"mora biti deljivo sa {self.step}")
        return value

    def _error(self, reason: str) -> EnlargeError:
        return EnlargeError("invalid_params", f"Parametar „{self.name}” {reason}.")


PARAMS: tuple[Param, ...] = (
    Param(
        "model",
        "enum",
        "general",
        "Model",
        "Način uvećanja.",
        options=tuple((model.id, model.title) for model in MODELS.values()),
    ),
    Param(
        "scale",
        "number",
        4,
        "Uvećanje",
        "Koliko puta se povećavaju širina i visina.",
        minimum=1,
        maximum=8,
        step=0.01,
    ),
    Param(
        "denoise",
        "number",
        0.5,
        "Uklanjanje šuma",
        "Koliko jako model uklanja šum i tragove kompresije. Manje čuva zrno i sitnu teksturu.",
        minimum=0,
        maximum=1,
        step=0.05,
        applies_to=("model", tuple(m.id for m in MODELS.values() if m.weak_denoise_file)),
    ),
    Param(
        "sharpen",
        "number",
        0,
        "Izoštravanje",
        "Dodatno isticanje ivica posle uvećanja; 0 je isključeno.",
        minimum=0,
        maximum=2,
        step=0.05,
    ),
    Param(
        "blend",
        "number",
        1,
        "Udeo modela",
        "0 je samo klasično uvećanje, 1 samo model. Manja vrednost ublažava izmišljene detalje.",
        minimum=0,
        maximum=1,
        step=0.05,
        applies_to=("model", tuple(m.id for m in MODELS.values() if m.file)),
    ),
    Param(
        "format",
        "enum",
        "png",
        "Format",
        "Format izlazne slike. WebP ide najviše do 16383, a JPEG do 65535 piksela po strani.",
        options=(("png", "PNG"), ("webp", "WebP"), ("jpeg", "JPEG")),
        advanced=True,
    ),
    Param(
        "quality",
        "integer",
        92,
        "Kvalitet",
        "Kvalitet kompresije.",
        minimum=1,
        maximum=100,
        step=1,
        applies_to=("format", ("webp", "jpeg")),
        advanced=True,
    ),
    Param(
        "tile",
        "integer",
        256,
        "Veličina pločice",
        "Deo slike koji se obrađuje odjednom, u pikselima ulaza. Veća pločica traži više memorije.",
        minimum=64,
        maximum=1024,
        step=8,
        advanced=True,
    ),
    Param(
        "overlap",
        "integer",
        32,
        "Preklop pločica",
        "Zajednički deo susednih pločica, u pikselima ulaza. Najviše polovina pločice.",
        minimum=16,
        maximum=128,
        step=8,
        advanced=True,
    ),
    Param(
        "threads",
        "integer",
        0,
        "Broj niti",
        "Broj niti procesora; 0 bira sam, najviše 16, jer više od toga usporava.",
        minimum=0,
        maximum=256,
        step=1,
        advanced=True,
    ),
)


def validate(given: dict[str, Any]) -> dict[str, Any]:
    """Proverene vrednosti svih parametara, sa podrazumevanim tamo gde vrednost nije zadata."""
    if not isinstance(given, dict):
        raise EnlargeError("invalid_params", "Parametri moraju biti JSON objekat.")
    unknown = sorted(set(given) - {param.name for param in PARAMS})
    if unknown:
        raise EnlargeError("invalid_params", f"Nepoznat parametar: {', '.join(unknown)}.")
    values = {param.name: param.check(given.get(param.name, param.default)) for param in PARAMS}
    if values["overlap"] * 2 > values["tile"]:
        raise EnlargeError("invalid_params", "Parametar „overlap” sme biti najviše pola pločice.")
    return values
