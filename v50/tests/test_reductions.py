import sys
from pathlib import Path
import unittest
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'python'))
from calculations import parse_axes, reduce_stream

class ReductionTests(unittest.TestCase):
    def test_axes(self):
        axes = [dict(name='time',kind='time',size=3,coordinates=[0,30,60]),dict(name='depth',kind='vertical',size=3,coordinates=[5,25,50])]
        for alias, name in [('t','time'),('l','time'),('z','depth'),('k','depth')]:
            for op in ('min','max','ave','sum','var','std'):
                self.assertEqual(parse_axes(f'[{alias}=@{op}]',axes), ([(name,op)],{}))
        self.assertEqual(parse_axes('[t=@max,k=1]',axes),([('time','max')],{'depth':0}))
        self.assertEqual(parse_axes('[z=36,l=2]',axes),([],{'depth':1,'time':1}))
        for spec in ('[k=0]','[k=4]','[t=@foo]','[z=@max,k=1]','[t=1,l=2]','[x=@ave]'):
            with self.assertRaises(ValueError): parse_axes(spec,axes)
    def test_missing(self):
        x = np.array([[1,np.nan,3],[2,np.nan,7],[np.nan,np.nan,8]])
        for op, fn in [('max',np.nanmax),('min',np.nanmin),('ave',np.nanmean),('var',np.nanvar),('std',np.nanstd),('sum',np.nansum)]:
            with np.errstate(all='ignore'):
                expected = fn(x[:,[0,2]],axis=0)
                actual = reduce_stream(iter(x),op)
            np.testing.assert_allclose(actual[[0,2]],expected)
            self.assertTrue(np.isnan(actual[1]))
if __name__ == '__main__': unittest.main()
