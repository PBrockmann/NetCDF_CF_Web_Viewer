import sys
from pathlib import Path
import unittest
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'python'))
from operations import compile_expression, reduce_stream

AXES = [{'name':'time_counter','kind':'time'}, {'name':'deptht','kind':'vertical'}]

class OperationsTest(unittest.TestCase):
    def test_reduction_shorthand(self):
        for alias, axis in [('t', 'time_counter'), ('z', 'deptht'), ('k', 'deptht'), ('l', 'time_counter')]:
            for op in ('min', 'max', 'ave', 'sum', 'var', 'std'):
                for expr in (f'{alias}=@{op}', f' {alias.upper()} = @{op.upper()} ', f'var = var[{alias}=@{op}]', f'var=var[{alias}=@{op}]'):
                    reductions, transform = compile_expression(expr, AXES)
                    self.assertEqual(reductions, [(axis, op)])
                    np.testing.assert_equal(transform(np.array([2.])), [2.])
        for expr, axes in [('z=@max', AXES[:1]), ('t=@foo', AXES), ('k=@max', AXES[:1])]:
            with self.assertRaises(ValueError):
                compile_expression(expr, axes)

    def test_arithmetic(self):
        x = np.array([273.15, 283.15, 293.15, np.nan])
        for expr, expected in [('var = var -273.15', x-273.15),
                               ('var=var+2', x+2), ('var=var*2', x*2),
                               ('var=var/2', x/2), ('var=var**2', x**2),
                               ('var=-var', -x), ('var=(var-273.15)/2', (x-273.15)/2)]:
            with self.subTest(expr=expr):
                _, transform = compile_expression(expr, [])
                np.testing.assert_allclose(transform(x), expected, atol=1e-12)
        for name, fn in [('sqrt', np.sqrt), ('log10', np.log10), ('log', np.log), ('abs', np.abs), ('exp', np.exp)]:
            _, transform = compile_expression(f'var={name}(var)', [])
            np.testing.assert_allclose(transform(x/100), fn(x/100))

    def test_order(self):
        a, _ = compile_expression('var = var[t=@max, z=@ave]', AXES)
        self.assertEqual(a,[('time_counter','max'),('deptht','ave')])
        c, _ = compile_expression('var = var[Z=@AVE, T=@MAX]', AXES)
        self.assertEqual(c,list(reversed(a)))
        x = np.array([[2,8,4],[6,3,7],[4,5,9]],float)
        self.assertAlmostEqual(float(reduce_stream(iter(reduce_stream(iter(x),'max')), 'ave')), 23/3)
        self.assertAlmostEqual(float(reduce_stream(iter(reduce_stream(iter(x.T),'ave')), 'max')), 6)
    def test_chained_brackets_rejected(self):
        for expr in ("var = var[t=@max][z=@ave]", "var = var[t=@max] [z=@ave]"):
            with self.assertRaisesRegex(ValueError, "comma-separated"):
                compile_expression(expr, AXES)
    def test_invalid(self):
        for expr, axes in [('var = var[z=@max]', AXES[:1]), ('var = var[t=@max,t=@min]', AXES), ('var = var[k=@max,z=@min]', AXES), ('var = var[l=@max,t=@min]', AXES), ('var = var[t=@foo]', AXES), ('var = var / (2-2)', AXES), ('var = var[t=@max,]', AXES), ('var = 2', AXES), ('var = var[x=@max]', AXES)]:
            with self.subTest(expr=expr), self.assertRaises(ValueError):
                compile_expression(expr, axes)
    def test_scalar_selections(self):
        axes = [dict(AXES[0], size=3, coordinates=[0, 30, 60]),
                dict(AXES[1], size=3, coordinates=[5, 25, 50], bounds=[[0,10],[10,40],[40,60]])]
        for expr, expected in [('var = var[t=@max,k=1]', {'deptht':0}),
                               ('var = var[z=36,l=2]', {'deptht':1,'time_counter':1}),
                               ('var = var[t=29,K=3]', {'time_counter':1,'deptht':2})]:
            selected = {}
            reductions, transform = compile_expression(expr, axes, selected)
            self.assertEqual(selected, expected)
            self.assertEqual(reductions, [('time_counter','max')] if '@max' in expr else [])
            np.testing.assert_equal(transform(np.array([2.])), [2.])
        for expr in ['var = var[k=0]', 'var = var[k=4]', 'var = var[k=1.5]',
                     'var = var[z=61]', 'var = var[z=@max,k=1]', 'var = var[l=1:2]',
                     'var = var[t=1,l=2]']:
            with self.subTest(expr=expr), self.assertRaises(ValueError):
                compile_expression(expr, axes, {})

    def test_missing(self):
        x = np.array([[1,np.nan,3],[2,np.nan,7],[np.nan,np.nan,8]])
        for op, fn in [('max',np.nanmax),('min',np.nanmin),('ave',np.nanmean),('var',np.nanvar),('std',np.nanstd),('sum',np.nansum)]:
            with np.errstate(all='ignore'):
                expected = fn(x[:,[0,2]],axis=0)
                actual = reduce_stream(iter(x),op)
            np.testing.assert_allclose(actual[[0,2]],expected)
            self.assertTrue(np.isnan(actual[1]))
if __name__ == '__main__': unittest.main()
