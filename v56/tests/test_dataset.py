import sys
from pathlib import Path
import unittest
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'python'))
from dataset import RemoteVariable, decode_cf

class MockVariable:
    def __init__(self):
        self.data = np.arange(24, dtype='int16').reshape(2,3,4)
        self.shape = self.data.shape
        self.dtype = self.data.dtype
        self.dimensions = ('time','y','x')
        self.attributes = {'scale_factor': .5, 'add_offset': 10}
        self.requests = []
    def __getitem__(self, key):
        self.requests.append(key)
        return self.data[key]

class DatasetTest(unittest.TestCase):
    def test_slice(self):
        source = MockVariable()
        v = RemoteVariable(source)
        np.testing.assert_array_equal(v[1,:,:], source.data[1]*.5+10)
        self.assertEqual(source.requests, [(slice(1,2),slice(0,3,1),slice(0,4,1))])
        self.assertEqual(v[0,1,2].shape, ())
    def test_cache(self):
        source = MockVariable()
        v = RemoteVariable(source)
        v.cache_coordinate = True
        v[0]; v[1]
        self.assertEqual(len(source.requests), 1)
    def test_mask_scale(self):
        a = decode_cf(np.array([-32768, 0, 100, 101], dtype='int16'), {'_FillValue':-32768,'valid_range':[0,100],'scale_factor':.1,'add_offset':273.15})
        np.testing.assert_array_equal(a.mask, [True,False,False,True])
        np.testing.assert_allclose(a.compressed(), [273.15,283.15])
    def test_unsigned(self):
        a = decode_cf(np.array([-1,-2,0], dtype='int16'), {'_Unsigned':'true','_FillValue':-1})
        np.testing.assert_array_equal(a.mask, [True,False,False])
        np.testing.assert_array_equal(a.compressed(), [65534,0])
