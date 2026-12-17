"""Exercise display cache decisions without a browser or native NetCDF runtime."""
import asyncio
import importlib.util
import json
import sys
import types
import unittest
from unittest.mock import patch, AsyncMock
from pathlib import Path
import numpy as np
from test_calculated import D, V, axes
from calculations import DatasetView


class GridCacheTests(unittest.TestCase):
    def setUp(self):
        self.draw = AsyncMock()
        self.update = AsyncMock()
        modules = {'netCDF4': types.SimpleNamespace(Dataset=None, num2date=None),
                   'pyodide.ffi': types.SimpleNamespace(to_js=lambda x: x),
                   'js': types.SimpleNamespace(drawMesh=self.draw, updateScalars=self.update)}
        spec = importlib.util.spec_from_file_location('viewer_cache_test', Path(__file__).resolve().parents[1] / 'python/viewer.py')
        self.viewer = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, modules):
            spec.loader.exec_module(self.viewer)
        self.viewer.nc = DatasetView(D())
        self.viewer.nc.variables.update(other=V(np.ones((2,2)), ('y','x')), shifted=V(np.ones((2,2)), ('y','x'), coordinates='lon_shift lat'), lon_shift=V([.5,1.5], ('x',), units='degrees_east'))

    def display(self, name, projection='linear', t=0):
        return json.loads(asyncio.run(self.viewer.display(name, json.dumps({'t':t}), projection)))

    def test_shared_grid_and_calculated(self):
        self.assertFalse(self.display('precip')['topology_reused'])
        self.assertTrue(self.display('other')['topology_reused'])
        self.viewer.nc.define('let derived = precip+1', '', '', axes)
        self.assertTrue(self.display('derived')['topology_reused'])
        self.assertTrue(self.display('precip', t=1)['topology_reused'])
        self.assertEqual(self.draw.await_count, 1)
        self.assertEqual(self.update.await_count, 3)
        np.testing.assert_array_equal(self.update.call_args.args[0], [4,5,6,7])

    def test_mask_projection_and_staggered_grid(self):
        self.display('precip')
        result = self.display('phis')
        self.assertTrue(result['grid_reused'])
        self.assertEqual(result['topology_reason'], 'mask changed')
        self.assertEqual(self.display('phis','sphere')['topology_reason'], 'projection changed')
        self.assertEqual(self.display('shifted','sphere')['topology_reason'], 'grid changed')
        self.assertEqual(self.draw.await_count, 4)

    def test_failed_draw_invalidates_topology(self):
        self.display('precip')
        self.draw.side_effect = RuntimeError('failed')
        with self.assertRaises(RuntimeError):
            self.display('phis')
        self.draw.side_effect = None
        self.assertFalse(self.display('precip')['topology_reused'])
