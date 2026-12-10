import unittest
import numpy as np
from test_calculated import D, V
from calculations import DatasetView, compute_axis_weights, reduce_stream

class WeightedTests(unittest.TestCase):
    def test_inferred(self):
        for x in ([10,30,70,130],[130,70,30,10]):
            w,u,o=compute_axis_weights(dict(name='z',kind='vertical',size=4,coordinates=x,units='m'))
            np.testing.assert_allclose(w,[20,30,50,60] if x[0]==10 else [60,50,30,20])
            self.assertEqual((u,o),('m','Inferred bounds'))
    def test_bounds(self):
        w,u,o=compute_axis_weights(dict(name='t',kind='time',size=2,coordinates=[1,3],bounds=[[0,2],[2,5]],units='days since 2000-01-01'))
        np.testing.assert_allclose(w,[172800,259200]); self.assertEqual((u,o),('s','CF bounds'))
    def test_missing(self):
        x=np.array([[2,np.nan,4],[8,np.nan,np.nan]])
        np.testing.assert_allclose(reduce_stream(x,'din',[2,3]),[28,np.nan,8])
        np.testing.assert_allclose(reduce_stream(x,'ave',[2,3]),[5.6,np.nan,4])
    def test_invalid(self):
        for x,b in [([1],None),([1,1],None),([1,2],[[0,1],[2,2]]),([1,2],[])]:
            a=dict(name='z',kind='vertical',size=len(x),coordinates=x,units='m')
            if b is not None:a['bounds']=b
            with self.assertRaises(ValueError):compute_axis_weights(a)
    def test_expression(self):
        d=DatasetView(D()); d.variables['precip']=V(np.arange(8).reshape(2,2,2),('t','y','x'),units='K',long_name='Temperature')
        def axes(v,hd):return [dict(name='t',kind='time',size=2,coordinates=[1,3],bounds=[[0,2],[2,5]],units='days since 2000-01-01')] if 't' in v.dimensions else []
        for op,expected,unit in [('din',(np.arange(4)*2+np.arange(4,8)*3)*86400,'K s'),('ave',(np.arange(4)*2+np.arange(4,8)*3)/5,'K')]:
            v=d.prepare('let result = precip[t=@'+op+']','','',axes)[1]
            np.testing.assert_allclose(v[:],expected.reshape(2,2));self.assertEqual((v.units,v.long_name),(unit,'Temperature'))
