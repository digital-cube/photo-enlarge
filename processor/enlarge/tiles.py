"""Geometrija pločica i Lanczos preuzorkovanje, odvojeno po osama.

Sve se računa u koordinatama cele slike, pa pločica daje iste piksele kao obrada u jednom komadu.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

# Slika se na ivicama dopunjava ogledalom, da model ne vidi crn rub.
BORDER = 8
LANCZOS_LOBES = 3


@dataclass(frozen=True)
class Tile:
    start: int  # prvi piksel ulaza (negativan u dopuni)
    out_start: int  # opseg izlaza na koji pločica utiče
    out_stop: int
    centers: np.ndarray  # položaji izlaznih piksela u koordinatama ulaza
    weights: np.ndarray  # udeo pločice; zbir svih pločica je 1 za svaki piksel


def plan(size: int, out_size: int, tile: int, overlap: int) -> list[Tile]:
    """Raspored pločica duž jedne ose.

    Krajnja četvrtina preklopa se odbacuje, jer model tamo nema kontekst; u sredini preklopa
    pločice se postepeno smenjuju. Korak je umnožak 8, zbog prozora transformer modela.
    """
    step = tile - overlap
    starts = [-BORDER]
    while starts[-1] + tile < size + BORDER:
        starts.append(starts[-1] + step)

    centers = (np.arange(out_size) + 0.5) * (size / out_size) - 0.5
    margin = overlap / 4

    def ramp(distance: np.ndarray) -> np.ndarray:
        t = np.clip((distance - margin) / (overlap - 2 * margin), 0, 1)
        return t * t * (3 - 2 * t)

    tiles = []
    for index, start in enumerate(starts):
        weights = np.ones(out_size)
        if index > 0:
            weights *= ramp(centers + 0.5 - start)
        if index < len(starts) - 1:
            weights *= ramp(start + tile - (centers + 0.5))
        used = np.flatnonzero(weights)
        if used.size == 0:
            continue
        low, high = int(used[0]), int(used[-1]) + 1
        tiles.append(
            Tile(start, low, high, centers[low:high], weights[low:high].astype(np.float32))
        )
    return tiles


def lanczos_matrix(centers: np.ndarray, start: int, count: int, density: int, ratio: float):
    """Matrica koja uzorke pločice preslikava u izlazne piksele, ili None ako su isti.

    Pločica ima `count` uzoraka, po `density` na piksel ulaza. `ratio` je broj uzoraka na jedan
    izlazni piksel; kada je veći od 1, filter se širi da smanjivanje ne pravi moare.
    """
    positions = (centers + 0.5 - start) * density - 0.5
    if ratio == 1:
        first = round(float(positions[0]))
        if np.allclose(positions, first + np.arange(positions.size)):
            return slice(first, first + positions.size)
    stretch = max(1.0, ratio)
    x = (positions[:, None] - np.arange(count)[None, :]) / stretch
    weights = np.where(np.abs(x) < LANCZOS_LOBES, np.sinc(x) * np.sinc(x / LANCZOS_LOBES), 0)
    return (weights / weights.sum(axis=1, keepdims=True)).astype(np.float32)


def resample(image: np.ndarray, rows, columns) -> np.ndarray:
    """Primeni matrice (ili isečke) iz `lanczos_matrix` na sliku visina × širina × kanali."""
    image = image[rows] if isinstance(rows, slice) else np.tensordot(rows, image, axes=(1, 0))
    if isinstance(columns, slice):
        return image[:, columns]
    return np.tensordot(image, columns, axes=(1, 1)).transpose(0, 2, 1)
