import pathlib, sys, unittest
import numpy as np
from types import SimpleNamespace
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'python'))
from grid import grid
from test_calculated import V

class CFDiagnostics(unittest.TestCase):
    def test_missing_references(self):
        lon = V(np.zeros((2, 3)), ('y', 'x'), standard_name='longitude', bounds='bounds_nav_lon')
        lat = V(np.zeros((2, 3)), ('y', 'x'), standard_name='latitude', bounds='bounds_nav_lat')
        v = V(np.zeros((2, 3)), ('y', 'x'), coordinates='nav_lon nav_lat')
        nc = SimpleNamespace(variables=dict(nav_lon=lon, nav_lat=lat, thetao=v))
        with self.assertRaisesRegex(ValueError, 'bounds_nav_lon.*bounds_nav_lat'):
            grid(nc, v)
        del lat.bounds
        with self.assertRaisesRegex(ValueError, 'missing CF bounds attribute'):
            grid(nc, v)
