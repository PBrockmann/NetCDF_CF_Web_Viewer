import sys
from pathlib import Path
import unittest
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'python'))
from grid import spherical_graticule


class GraticuleTest(unittest.TestCase):
    def test_meridians(self):
        paths = spherical_graticule()
        self.assertEqual(len(paths), 17)
        for lon, path in zip(range(-180, 180, 30), paths[:12]):
            points = np.asarray(path)
            self.assertEqual(points.shape, (181, 3))
            np.testing.assert_allclose(np.linalg.norm(points, axis=1), 1)
            np.testing.assert_allclose(points[90], [np.cos(np.deg2rad(lon)), np.sin(np.deg2rad(lon)), 0], atol=1e-14)
            np.testing.assert_allclose(points[[0, -1], 2], [-1, 1])

    def test_parallels(self):
        for lat, path in zip(range(-60, 61, 30), spherical_graticule()[12:]):
            points = np.asarray(path)
            self.assertEqual(points.shape, (361, 3))
            np.testing.assert_array_equal(points[0], points[-1])
            np.testing.assert_allclose(np.linalg.norm(points, axis=1), 1)
            np.testing.assert_allclose(points[:, 2], np.sin(np.deg2rad(lat)))
