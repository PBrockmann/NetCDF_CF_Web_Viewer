import sys, pathlib, unittest
import numpy as np
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'python'))
from calculations import DatasetView
class V:
    def __init__(self,a,d,**kw):
        self.a=np.ma.asarray(a); self.dimensions=d; self.shape=self.a.shape; self.ndim=self.a.ndim; self.dtype=self.a.dtype; self.__dict__.update(kw)
    def __getitem__(self,k): return self.a[k]
class D:
    dimensions={'t':range(2),'y':range(2),'x':range(2)}
    variables={'lat':V([0,1],('y',),units='degrees_north'),'lon':V([0,1],('x',),units='degrees_east'),'phis':V(np.ma.array([[1,0],[2,3]],mask=[[0,0],[1,0]]),('y','x')),'precip':V(np.arange(8).reshape(2,2,2),('t','y','x'))}
def axes(v,hd): return [dict(name=d,kind='time',size=2,coordinates=[0,1],units='days since 2000-01-01') for d in v.dimensions if d=='t']
class Tests(unittest.TestCase):
    def setUp(self): self.d=DatasetView(D())
    def define(self,e): return self.d.variables[self.d.define(e,'','',axes)]
    def test_mask(self):
        v=self.define('let land = if phis GT 0 then precip*86400'); a=v[:,:,1]; self.assertEqual(v.dimensions,('y','x','t')); np.testing.assert_array_equal(a.mask,[[0,1],[1,0]]); self.assertEqual(a[1,1],7*86400)
    def test_reduction(self):
        v=self.define('let anomaly = precip - precip[t=@ave]'); np.testing.assert_array_equal(v[0,:,:],-2*np.ones((2,2)))
    def test_dependency(self):
        self.define('let a = precip+1'); self.define('let b = a*2'); self.assertRaises(ValueError,self.d.delete,'a'); self.d.delete('b'); self.d.delete('a')
    def test_invalid(self):
        for e in ['let a = a+1','let precip = precip+1','let a = b+1','let a = precip.__class__','var = var - 273.15','let a = precip[t=@ave][l=1]']:
            with self.assertRaises(ValueError): self.define(e)
    def test_else(self):
        v=self.define('let land = if phis GT 0 then precip else 0'); a=v[:,:,1]; self.assertEqual(a[0,1],0); self.assertTrue(a.mask[1,0])
    def test_estimate(self):
        name,v=self.d.prepare('let anomaly = precip - precip[t=@ave]','','',axes)
        self.assertNotIn(name,self.d.variables)
        self.assertEqual(v.estimate(),(3,96))
    def test_scalar_and_alias(self):
        v=self.define('let frame = precip[l=2]')
        np.testing.assert_array_equal(v[:],np.arange(4,8).reshape(2,2))
        v=self.define('let maximum = precip[L=@MAX]')
        np.testing.assert_array_equal(v[:],np.arange(4,8).reshape(2,2))
    def test_math(self):
        v=self.define('let speed = sqrt(precip*precip + precip*precip)')
        np.testing.assert_allclose(v[:],np.arange(8).reshape(2,2,2)*np.sqrt(2))
    def test_ferret_operators(self):
        for i,(condition, expected) in enumerate([
            ('precip EQ 2', lambda a:a==2), ('precip NE 2',lambda a:a!=2),
            ('precip GT 2',lambda a:a>2), ('precip GE 2',lambda a:a>=2),
            ('precip LT 2',lambda a:a<2), ('precip LE 2',lambda a:a<=2),
            ('(precip GT 1) AND (precip LT 5)',lambda a:(a>1)&(a<5)),
            ('(precip LT 1) OR (precip GT 5)',lambda a:(a<1)|(a>5)),
            ('NOT (precip EQ 2)',lambda a:~(a==2)),
        ]):
            with self.subTest(condition=condition):
                v=self.define(f'let result{i} = if {condition.lower()} then precip else 0')
                a=np.arange(8).reshape(2,2,2)
                np.testing.assert_array_equal(v[:],np.where(expected(a),a,0))
if __name__=='__main__': unittest.main()
