import pytest

from enlarge.cli import describe
from enlarge.errors import EnlargeError
from enlarge.params import PARAMS, validate


def test_describe_is_a_usable_schema():
    schema = describe()
    names = [param["name"] for param in schema["params"]]
    assert schema["schemaVersion"] == 1
    assert len(names) == len(set(names))
    assert {"model", "scale", "denoise", "sharpen", "blend", "tile", "overlap"} <= set(names)
    assert {"threads", "format", "quality"} <= set(names)
    for param in schema["params"]:
        assert param["title"] and param["description"]
        if param["type"] == "enum":
            assert param["default"] in [option["value"] for option in param["options"]]
        else:
            assert param["minimum"] <= param["default"] <= param["maximum"]
            assert param["step"] > 0
        if "appliesTo" in param:
            other = next(p for p in schema["params"] if p["name"] == param["appliesTo"]["param"])
            assert set(param["appliesTo"]["values"]) <= {o["value"] for o in other["options"]}


def test_model_options_match_models():
    schema = describe()
    options = next(p for p in schema["params"] if p["name"] == "model")["options"]
    assert [o["value"] for o in options] == [m["id"] for m in schema["models"]]
    assert all(isinstance(model["installed"], bool) for model in schema["models"])


def test_defaults_are_valid():
    assert validate({}) == {param.name: param.default for param in PARAMS}


@pytest.mark.parametrize(
    "bad",
    [
        {"model": "nema"},
        {"scale": 0.5},
        {"scale": 9},
        {"scale": "4"},
        {"scale": True},
        {"scale": float("nan")},
        {"blend": -0.1},
        {"tile": 100},
        {"tile": 256.5},
        {"tile": 64, "overlap": 40},
        {"quality": 0},
        {"nepoznat": 1},
        [],
    ],
)
def test_bad_values_are_refused(bad):
    with pytest.raises(EnlargeError) as caught:
        validate(bad)
    assert caught.value.code == "invalid_params"
