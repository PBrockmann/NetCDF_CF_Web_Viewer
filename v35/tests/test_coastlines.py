import sys
from pathlib import Path
import unittest
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'python'))
from grid import split_coastline

class CoastlineTest(unittest.TestCase):
    def test_eastward(self):
        a, b = split_coastline([179, -177], [10, 18])
        self.assertEqual(a[-1], [180, 12, 0])
        self.assertEqual(b[0], [-180, 12, 0])
    def test_westward(self):
        a, b = split_coastline([-179, 177], [10, 18])
        self.assertEqual(a[-1], [-180, 12, 0])
        self.assertEqual(b[0], [180, 12, 0])
    def test_exact_seam_and_multiple_crossings(self):
        paths = split_coastline([179, 180, 179, 181, 182], [0, 1, 2, 3, 4])
        for a, b in zip(paths, paths[1:]):
            self.assertEqual(abs(a[-1][0] - b[0][0]), 360)
            self.assertEqual(a[-1][1], b[0][1])
        for path in paths:
            self.assertTrue(np.all(np.abs(np.diff(np.asarray(path)[:, 0])) <= 180))
    def test_no_crossing(self):
        self.assertEqual(split_coastline([10, 20], [3, 4]), [[[10, 3, 0], [20, 4, 0]]])
        self.assertEqual(split_coastline([10], [3]), [])
