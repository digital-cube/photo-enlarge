import pytest

from enlarge.engine import peak_memory, select_providers
from enlarge.errors import EnlargeError

CPU, COREML = "CPUExecutionProvider", "CoreMLExecutionProvider"


@pytest.mark.parametrize("device", ["auto", "coreml"])
def test_coreml_never_uses_the_format_that_changes_the_image(device):
    (name, options), fallback = select_providers(device, [COREML, CPU])
    assert (name, fallback) == (COREML, CPU)
    assert options["ModelFormat"] == "MLProgram"


def test_processor_is_used_when_asked_for_or_when_there_is_no_gpu():
    assert select_providers("cpu", [COREML, CPU]) == [CPU]
    assert select_providers("auto", [CPU]) == [CPU]
    with pytest.raises(EnlargeError):
        select_providers("coreml", [CPU])


def test_peak_memory_is_in_bytes():
    assert 10 * 2**20 < peak_memory() < 100 * 2**30
