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

    def test_summary_excludes_coordinates(self):
        from cf_diagnostics import rejection_summary
        lon = V(np.zeros((2, 3)), ('y', 'x'), standard_name='longitude')
        lat = V(np.zeros((2, 3)), ('y', 'x'), standard_name='latitude')
        data = V(np.zeros((2, 3)), ('y', 'x'), coordinates='nav_lon nav_lat time_centered')
        axis = V([0, 1], ('t',), units='days since 1900-01-01')
        nc = SimpleNamespace(variables=dict(nav_lon=lon, nav_lat=lat, thetao=data, time_centered=axis))
        reason = 'CF polygon bounds required; nav_lon: referenced CF bounds variable not found: bounds_nav_lon; nav_lat: referenced CF bounds variable not found: bounds_nav_lat'
        desc = "Grid type: Curvilinear\nLongitude: nav_lon ('y', 'x'); bounds: missing\nLatitude: nav_lat ('y', 'x'); bounds: missing\nHorizontal dimensions: ('y', 'x')"
        diagnostics = [dict(name=n, grid=desc, reason=reason) for n in ('thetao', 'nav_lon', 'nav_lat')]
        diagnostics.append(dict(name='time_centered', reason='No geographic longitude'))
        summary = rejection_summary(nc, diagnostics)
        self.assertTrue(summary.startswith('No displayable variable found.\n\n'))
        self.assertIn('Variables:\n  thetao\n', summary)
        self.assertIn('  bounds_nav_lon\n  bounds_nav_lat', summary)
        self.assertNotIn('time_centered', summary)
        self.assertNotIn('[1]', summary)
        self.assertNotIn('[2]', summary)
        self.assertIn('\n\nMissing cell bounds\n', summary)
        diagnostics.append(dict(name='other', reason='No geographic longitude'))
        multiple = rejection_summary(nc, diagnostics)
        self.assertIn('[1] Missing cell bounds', multiple)
        self.assertIn('[2] Missing geographic coordinates', multiple)
        self.assertIn('Horizontal dimensions: (y, x)', summary)
