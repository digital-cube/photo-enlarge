"""Čitanje i upis slike preko libvips-a, uz privremene fajlove umesto cele slike u memoriji."""

from __future__ import annotations

import struct
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pyvips

from .errors import EnlargeError
from .tiles import BORDER

ICC = "icc-profile-data"
MAX_SIDE = {"webp": 16383, "jpeg": 65535, "png": 2**31 - 1}
LOADERS = ("jpegload", "pngload", "webpload")


@dataclass
class Source:
    width: int
    height: int
    gray: bool
    alpha: bool
    icc: bytes | None
    _region: pyvips.Region
    _pad: int

    @property
    def channels(self) -> int:
        """Broj kanala izlaza: siva slika ostaje siva, a providna providna."""
        return (1 if self.gray else 3) + self.alpha

    def tile(self, left: int, top: int, size: int) -> np.ndarray:
        """Kvadrat ulaza kao float32 0–1; izvan slike je dopunjen ogledalom."""
        data = self._region.fetch(left + self._pad, top + self._pad, size, size)
        pixels = np.frombuffer(data, np.uint8).reshape(size, size, -1)
        return pixels.astype(np.float32) / 255


def open_source(path: Path, folder: Path, tile: int) -> Source:
    if not path.is_file():
        raise EnlargeError("input", f"Ulazna slika ne postoji: {path}")
    try:
        image = pyvips.Image.new_from_file(str(path), fail_on="truncated")
        loader = image.get("vips-loader")
        if not loader.startswith(LOADERS):
            raise EnlargeError("input", "Ulaz mora biti JPEG, PNG ili WebP.")
        image = image.autorot()
        icc = image.get(ICC) if image.get_typeof(ICC) else None
        if image.interpretation == "cmyk":
            image = image.icc_transform("srgb", embedded=True, input_profile="cmyk")
            icc = None
        gray = image.bands < 3
        if image.format != "uchar":
            image = image.colourspace("b-w" if gray else "srgb").cast("uchar")
        alpha = image.hasalpha()
        if alpha:
            image = fill_transparent(image)
        stored = folder / "source.v"
        image.copy(interpretation="multiband").write_to_file(str(stored))
        image = pyvips.Image.new_from_file(str(stored))
    except pyvips.Error as error:
        raise EnlargeError("input", f"Slika ne može da se pročita: {reason(error)}") from error

    pad = tile + BORDER
    width, height = image.width, image.height
    padded = image.embed(pad, pad, width + 2 * pad, height + 2 * pad, extend="mirror")
    return Source(width, height, gray, alpha, icc, pyvips.Region.new(padded), pad)


def fill_transparent(image: pyvips.Image) -> pyvips.Image:
    """Potpuno providnim pikselima daj boju suseda, da se njihova boja ne prelije na ivicu."""
    alpha = image[image.bands - 1]
    colour = image.extract_band(0, n=image.bands - 1)
    share = alpha / 255
    spread = share.gaussblur(4)
    neighbours = (colour * share).gaussblur(4) / (spread + 1e-6)
    return (alpha == 0).ifthenelse(neighbours, colour).cast("uchar").bandjoin(alpha)


def check_size(width: int, height: int, image_format: str) -> None:
    if max(width, height) > MAX_SIDE[image_format]:
        raise EnlargeError(
            "output_too_large",
            f"{width}×{height} je previše za {image_format.upper()} "
            f"(najviše {MAX_SIDE[image_format]} piksela po strani). Izabrati PNG.",
        )


class Canvas:
    """Gotovi redovi izlaza na disku, kao nekompresovan TIFF.

    TIFF zato što ga libvips čita kao tok. Sirov fajl bi ceo mapirao u memoriju, pa bi
    potrošnja rasla sa veličinom slike.
    """

    def __init__(self, folder: Path, width: int, height: int, source: Source):
        self._path = folder / "output.tif"
        self._file = self._path.open("wb")
        self._file.write(tiff_header(width, height, source.channels, source.alpha))

    def write(self, rows: np.ndarray) -> None:
        self._file.write(rows)

    def image(self) -> pyvips.Image:
        self._file.close()
        return pyvips.Image.tiffload(str(self._path), access="sequential")

    def close(self) -> None:
        self._file.close()


def tiff_header(width: int, height: int, channels: int, alpha: bool) -> bytes:
    """Zaglavlje BigTIFF-a (radi i preko 4 GB); pikseli idu odmah iza njega, red po red."""
    strip = 16
    count = -(-height // strip)
    short, long, long8 = 3, 4, 16
    tags = [
        (256, long, 1, width),
        (257, long, 1, height),
        (258, short, channels, int.from_bytes(struct.pack("<H", 8) * channels, "little")),
        (259, short, 1, 1),  # bez kompresije
        (262, short, 1, 2 if channels >= 3 else 1),  # RGB ili sivo
        (273, long8, count, None),  # položaji traka
        (277, short, 1, channels),
        (278, long, 1, strip),
        (279, long8, count, None),  # veličine traka
    ]
    if alpha:
        tags.append((338, short, 1, 2))
    tables = 16 + 8 + 20 * len(tags) + 8  # zaglavlje, broj oznaka, oznake, kraj spiska
    start = tables + 16 * count
    row = width * channels
    sizes = [min(strip, height - index * strip) * row for index in range(count)]
    offsets = [start + index * strip * row for index in range(count)]
    # Jedna vrednost staje u samu oznaku, a duža tabela ide iza spiska.
    places = {273: tables, 279: tables + 8 * count}
    values = {273: offsets, 279: sizes}
    out = struct.pack("<2sHHHQQ", b"II", 43, 8, 0, 16, len(tags))
    for tag, kind, length, value in tags:
        if value is None:
            value = values[tag][0] if length == 1 else places[tag]
        out += struct.pack("<HHQQ", tag, kind, length, value)
    out += struct.pack("<Q", 0)
    return out + struct.pack(f"<{count}Q", *offsets) + struct.pack(f"<{count}Q", *sizes)


def save(canvas: Canvas, target: Path, source: Source, scale: float, params: dict) -> None:
    """Od gotovih redova napravi izlazni fajl: izoštravanje, ICC profil i kompresija."""
    image = canvas.image().copy(interpretation="b-w" if source.gray else "srgb")
    if params["sharpen"]:
        image = sharpen(image, params["sharpen"], scale, source.alpha)
    if params["format"] == "jpeg" and source.alpha:
        image = image.flatten(background=255)
    if source.icc:
        image = image.copy()
        image.set_type(pyvips.GValue.blob_type, ICC, source.icc)

    partial = target.with_name(f".{target.name}.part")
    try:
        if params["format"] == "png":
            image.pngsave(str(partial), compression=6, keep="icc")
        elif params["format"] == "webp":
            image.webpsave(str(partial), Q=params["quality"], keep="icc")
        else:
            image.jpegsave(str(partial), Q=params["quality"], keep="icc")
        partial.replace(target)
    except (pyvips.Error, OSError) as error:
        detail = reason(error) if isinstance(error, pyvips.Error) else str(error)
        raise EnlargeError("output", f"Izlaz ne može da se upiše: {detail}") from error
    finally:
        partial.unlink(missing_ok=True)


def sharpen(image: pyvips.Image, amount: float, scale: float, alpha: bool) -> pyvips.Image:
    """Isticanje ivica samo po osvetljenosti, da se ne pojave obojeni rubovi."""
    colour = image.extract_band(0, n=image.bands - 1) if alpha else image
    light = colour.bandmean() if colour.bands == 1 else colour.recomb([[0.299, 0.587, 0.114]])
    detail = light.cast("float") - light.cast("float").gaussblur(max(0.6, 0.45 * scale))
    result = (colour + detail * amount).rint().cast("uchar")
    if alpha:
        result = result.bandjoin(image[image.bands - 1])
    return result.copy(interpretation=image.interpretation)


def reason(error: pyvips.Error) -> str:
    lines = (error.detail or str(error)).strip().splitlines()
    return lines[-1] if lines else "nepoznata greška"
