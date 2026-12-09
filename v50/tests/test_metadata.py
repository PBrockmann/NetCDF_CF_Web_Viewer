import unittest
from test_calculated import D, V, axes
from calculations import DatasetView
import numpy as np

class MetadataTests(unittest.TestCase):
    def setUp(self):
        self.d = DatasetView(D())
        self.d.variables['precip'] = V(np.arange(8).reshape(2,2,2), ('t','y','x'), units='K', long_name='Air temperature')
        self.d.variables['u'] = V(np.ones((2,2)), ('y','x'), units='m/s')
        self.d.variables['v'] = V(np.ones((2,2)), ('y','x'), units='m/s')
    def get(self, rhs, label='', units=''):
        return self.d.prepare('let result = '+rhs,label,units,axes)[1]
    def test_reductions(self):
        for op in ('min','max','ave','std','sum'):
            self.assertEqual(self.get('precip[t=@'+op+']').units,'K')
        self.assertEqual(self.get('precip[t=@var]').units,'K2')
        self.assertEqual(self.get('precip[t=@max]').long_name,'Air temperature')
        self.assertEqual(self.get('precip[l=1]').units,'K')
        self.assertEqual(self.get('precip[l=1]').long_name,'Air temperature')
    def test_condition(self):
        self.assertEqual(self.get('if phis GT 0 then precip').units,'K')
        self.assertEqual(self.get('if phis GT 0 then precip').long_name,'Air temperature')
        self.assertEqual(self.get('if phis GT 0 then precip else u').units,'')
    def test_arithmetic(self):
        self.assertEqual(self.get('precip - precip[t=@ave]').units,'K')
        self.assertEqual(self.get('sqrt(u*u+v*v)').units,'m/s')
        self.assertEqual(self.get('precip - 273.15').units,'')
        self.assertEqual(self.get('precip*86400').units,'')
    def test_override(self):
        v=self.get('precip[t=@max]','Custom','degC')
        self.assertEqual((v.long_name,v.units),('Custom','degC'))
    def test_dependency(self):
        self.d.define('let maximum = precip[t=@max]','','',axes)
        self.assertEqual(self.get('maximum').units,'K')
