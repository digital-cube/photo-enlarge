import numpy as np
import pytest

from enlarge.tiles import lanczos_matrix, plan


@pytest.mark.parametrize("size", [1, 7, 64, 240, 241, 1016, 3001])
@pytest.mark.parametrize("scale", [1, 2, 2.37, 4, 8])
@pytest.mark.parametrize(("tile", "overlap"), [(256, 32), (64, 32), (256, 128)])
def test_tiles_cover_every_pixel_exactly_once(size, scale, tile, overlap):
    out_size = round(size * scale)
    total = np.zeros(out_size)
    for part in plan(size, out_size, tile, overlap):
        total[part.out_start : part.out_stop] += part.weights
        assert part.start % 8 == 0
    np.testing.assert_allclose(total, 1, atol=1e-6)


def test_lanczos_matrix_rows_sum_to_one():
    part = plan(100, 237, 128, 32)[0]
    matrix = lanczos_matrix(part.centers, part.start, 128, 1, 100 / 237)
    np.testing.assert_allclose(matrix.sum(axis=1), 1, atol=1e-6)
