import os
import subprocess
import sys

import numpy as np
import pytest
from conftest import SAMPLES, needs, pixels
from PIL import Image, ImageCms, ImageFilter

ALL_MODELS = [
    pytest.param(name, marks=needs(name)) for name in ("lanczos", "general", "x4plus", "swinir")
]


@pytest.mark.parametrize("model", ALL_MODELS)
@pytest.mark.parametrize("scale", [2, 4])
def test_output_size(photo, tmp_path, enlarge, model, scale):
    result = enlarge(photo, tmp_path / "out.png", model=model, scale=scale, tile=128)
    assert (result["width"], result["height"]) == (96 * scale, 80 * scale)
    assert pixels(tmp_path / "out.png").shape == (80 * scale, 96 * scale, 3)


@pytest.mark.parametrize("scale", [1, 1.5, 2.37, 3, 6])
def test_any_scale(photo, tmp_path, enlarge, scale):
    enlarge(photo, tmp_path / "out.png", model="lanczos", scale=scale)
    expected = (round(80 * scale), round(96 * scale), 3)
    assert pixels(tmp_path / "out.png").shape == expected


@pytest.mark.parametrize("model", ALL_MODELS)
def test_result_stays_aligned_with_the_input(photo, tmp_path, enlarge, model):
    """Smanjen rezultat mora da liči na ulaz: hvata pomeraj, zamenjene kanale i pogrešan opseg."""
    enlarge(photo, tmp_path / "out.png", model=model, tile=128)
    with Image.open(tmp_path / "out.png") as image:
        result = np.asarray(image.resize((24, 20), Image.Resampling.BOX)).astype(int)
    with Image.open(photo) as image:
        original = np.asarray(image.resize((24, 20), Image.Resampling.BOX)).astype(int)
    assert np.abs(result - original).mean() < 9


def test_lanczos_matches_pillow(photo, tmp_path, enlarge):
    enlarge(photo, tmp_path / "out.png", model="lanczos", scale=3)
    with Image.open(photo) as image:
        reference = np.asarray(image.resize((288, 240), Image.Resampling.LANCZOS)).astype(int)
    difference = np.abs(pixels(tmp_path / "out.png") - reference)[12:-12, 12:-12]
    # Pillow zaokružuje na 8 bita i između dva prolaza, pa poneki piksel odstupa više.
    assert difference.max() <= 4 and difference.mean() < 0.3


@pytest.mark.parametrize("model", ALL_MODELS)
def test_no_seams(tmp_path, enlarge, model):
    """Obrada po pločicama naspram obrade u jednom komadu."""
    source = tmp_path / "in.png"
    with Image.open(SAMPLES / "graffiti-painter-1016x1206.webp") as image:
        image.convert("RGB").crop((480, 120, 600, 192)).save(source)
    enlarge(source, tmp_path / "whole.png", model=model, scale=2.5, tile=136, overlap=32)
    enlarge(source, tmp_path / "tiled.png", model=model, scale=2.5, tile=96, overlap=32)
    whole, tiled = pixels(tmp_path / "whole.png"), pixels(tmp_path / "tiled.png")
    # Jaki modeli zavise od šireg okruženja, pa ista cigla u drugoj pločici dobije malo
    # drugačiju teksturu. To je razlika u detalju, a ne šav; zato imaju labaviji prag.
    limit = {"lanczos": 0.05, "general": 0.5, "x4plus": 5, "swinir": 3}[model]
    assert np.abs(tiled - whole).mean() < limit
    # Šav bi bio kolona na kojoj susedni pikseli skaču mnogo više nego u jednom komadu.
    steps = [np.abs(np.diff(image, axis=1)).mean(axis=(0, 2)) for image in (tiled, whole)]
    assert (steps[0] - steps[1]).max() < 0.7 * steps[1].mean()


@pytest.mark.parametrize("model", ALL_MODELS)
def test_same_input_same_output(photo, tmp_path, enlarge, model):
    for name in ("a.png", "b.png"):
        enlarge(photo, tmp_path / name, model=model, tile=128)
    assert (tmp_path / "a.png").read_bytes() == (tmp_path / "b.png").read_bytes()


@needs("general")
def test_blend_moves_from_classic_to_model(photo, tmp_path, enlarge):
    for name, params in {
        "classic": {"model": "lanczos"},
        "zero": {"model": "general", "blend": 0},
        "half": {"model": "general", "blend": 0.5},
        "full": {"model": "general"},
    }.items():
        enlarge(photo, tmp_path / f"{name}.png", tile=128, **params)
    out = {name: pixels(tmp_path / f"{name}.png") for name in ("classic", "zero", "half", "full")}
    assert (out["zero"] == out["classic"]).all()
    assert np.abs(out["half"] - (out["classic"] + out["full"]) / 2).max() <= 1.5


@needs("general")
def test_denoise_removes_noise(tmp_path, enlarge):
    noise = np.random.default_rng(0).normal(128, 12, (96, 96, 1)).repeat(3, axis=2)
    Image.fromarray(noise.clip(0, 255).astype(np.uint8)).save(tmp_path / "in.png")
    spread = []
    for denoise in (0, 0.5, 1):
        enlarge(tmp_path / "in.png", tmp_path / "out.png", model="general", denoise=denoise)
        spread.append(pixels(tmp_path / "out.png").std())
    assert spread[0] > spread[1] > spread[2]


def test_sharpen_strengthens_edges(photo, tmp_path, enlarge):
    for amount in (0, 1):
        enlarge(photo, tmp_path / f"{amount}.png", model="lanczos", sharpen=amount)
    edges = [np.abs(np.diff(pixels(tmp_path / f"{a}.png"), axis=1)).mean() for a in (0, 1)]
    assert edges[1] > edges[0] * 1.1


@pytest.mark.parametrize("source", ["PNG", "JPEG", "WEBP"])
@pytest.mark.parametrize("target", ["png", "jpeg", "webp"])
def test_formats(photo, tmp_path, enlarge, source, target):
    with Image.open(photo) as image:
        image.save(tmp_path / "in", format=source, quality=95)
    enlarge(tmp_path / "in", tmp_path / "out", model="lanczos", scale=2, format=target)
    with Image.open(tmp_path / "out") as image:
        assert image.format == target.upper()
        assert image.size == (192, 160)
    enlarge(photo, tmp_path / "exact.png", model="lanczos", scale=2)
    assert np.abs(pixels(tmp_path / "out") - pixels(tmp_path / "exact.png")).mean() < 5


def test_quality_changes_file_size(photo, tmp_path, enlarge):
    sizes = [
        enlarge(photo, tmp_path / "o.jpg", model="lanczos", format="jpeg", quality=q)["bytes"]
        for q in (40, 95)
    ]
    assert sizes[0] < sizes[1]


@pytest.mark.parametrize("orientation", range(1, 9))
def test_exif_orientation(photo, tmp_path, enlarge, orientation):
    from PIL import ImageOps

    with Image.open(photo) as image:
        exif = Image.Exif()
        exif[0x0112] = orientation
        image.save(tmp_path / "in.png", exif=exif)
    with Image.open(tmp_path / "in.png") as image:
        upright = ImageOps.exif_transpose(image)
        upright.save(tmp_path / "upright.png", exif=Image.Exif())
    enlarge(tmp_path / "in.png", tmp_path / "out.png", model="lanczos", scale=2)
    enlarge(tmp_path / "upright.png", tmp_path / "expected.png", model="lanczos", scale=2)
    assert (pixels(tmp_path / "out.png") == pixels(tmp_path / "expected.png")).all()
    with Image.open(tmp_path / "out.png") as image:
        assert image.getexif().get(0x0112, 1) == 1


@pytest.mark.parametrize("target", ["png", "jpeg", "webp"])
def test_icc_profile_is_kept(photo, tmp_path, enlarge, target):
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    with Image.open(photo) as image:
        image.save(tmp_path / "in.png", icc_profile=profile)
    enlarge(tmp_path / "in.png", tmp_path / "out", model="lanczos", scale=2, format=target)
    with Image.open(tmp_path / "out") as image:
        assert image.info["icc_profile"] == profile


def transparent(path, background):
    """Beo krug na providnoj pozadini čija je skrivena boja `background`."""
    y, x = np.mgrid[:96, :96]
    inside = (x - 48) ** 2 + (y - 48) ** 2 < 30**2
    rgba = np.zeros((96, 96, 4), np.uint8)
    rgba[..., :3] = np.where(inside[..., None], 255, background)
    rgba[..., 3] = inside * 255
    Image.fromarray(rgba).save(path)


@pytest.mark.parametrize("model", [ALL_MODELS[0], ALL_MODELS[1]])
@pytest.mark.parametrize("target", ["png", "webp"])
def test_alpha_is_kept_without_colour_bleeding(tmp_path, enlarge, model, target):
    transparent(tmp_path / "in.png", background=(255, 0, 0))
    out = tmp_path / "out"
    enlarge(tmp_path / "in.png", out, model=model, scale=2, format=target, quality=100)
    result = pixels(out)
    assert result.shape == (192, 192, 4)
    assert result[96, 96, 3] == 255 and result[2, 2, 3] == 0
    visible = result[result[..., 3] > 128][:, :3]
    assert visible.min() > 215, "skrivena crvena se prelila na ivicu"


def test_alpha_becomes_white_in_jpeg(tmp_path, enlarge):
    transparent(tmp_path / "in.png", background=(255, 0, 0))
    enlarge(tmp_path / "in.png", tmp_path / "out.jpg", model="lanczos", format="jpeg")
    assert pixels(tmp_path / "out.jpg").min() > 235


@pytest.mark.parametrize("model", [ALL_MODELS[0], ALL_MODELS[1]])
@pytest.mark.parametrize("mode", ["L", "LA", "P"])
def test_gray_and_palette(photo, tmp_path, enlarge, model, mode):
    with Image.open(photo) as image:
        image.convert("L").convert(mode).save(tmp_path / "in.png")
    enlarge(tmp_path / "in.png", tmp_path / "out.png", model=model, scale=2)
    with Image.open(tmp_path / "out.png") as image:
        assert image.size == (192, 160)
        assert image.mode == {"P": "RGB"}.get(mode, mode)


def test_tiny_image(tmp_path, enlarge):
    Image.new("RGB", (1, 3), (10, 200, 30)).save(tmp_path / "in.png")
    enlarge(tmp_path / "in.png", tmp_path / "out.png", model="lanczos")
    assert pixels(tmp_path / "out.png").shape == (12, 4, 3)
    assert np.abs(pixels(tmp_path / "out.png") - (10, 200, 30)).max() <= 1


def test_memory_does_not_grow_with_the_image(tmp_path):
    """Devet puta veća slika (iste širine pločica) sme da doda samo malo memorije."""
    peaks = []
    for height in (1000, 9000):
        ramp = np.linspace(0, 255, height, dtype=np.uint8)[:, None, None]
        Image.fromarray(np.broadcast_to(ramp, (height, 1000, 3)).copy()).save(tmp_path / "in.png")
        script = (
            "import sys, pathlib; from enlarge.engine import enlarge;"
            "from enlarge.params import validate;"
            "a, b = map(pathlib.Path, sys.argv[1:]);"
            "print(enlarge(a, b, validate({'model': 'lanczos'}), 2, 'cpu')['peakMemoryBytes'])"
        )
        env = os.environ | {"OPENBLAS_NUM_THREADS": "2", "VIPS_CONCURRENCY": "2"}
        done = subprocess.run(
            [sys.executable, "-c", script, tmp_path / "in.png", tmp_path / "out.png"],
            capture_output=True,
            text=True,
            check=True,
            env=env,
        )
        peaks.append(int(done.stdout))
    # Izlaz veće slike je 432 MB sirovih piksela; ništa blizu toga ne sme biti u memoriji.
    assert peaks[1] - peaks[0] < 80 * 2**20


def test_blurred_input_is_not_shifted(tmp_path, enlarge):
    """Simetrična slika mora ostati simetrična: hvata pomeraj od pola piksela."""
    dot = np.zeros((65, 65), np.uint8)
    dot[32, 32] = 255
    Image.fromarray(dot).filter(ImageFilter.GaussianBlur(4)).save(tmp_path / "in.png")
    enlarge(tmp_path / "in.png", tmp_path / "out.png", model="lanczos", scale=4)
    result = pixels(tmp_path / "out.png")
    assert np.abs(result - result[::-1, ::-1]).max() <= 1
