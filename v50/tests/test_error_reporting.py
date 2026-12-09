import json
import unittest
from error_reporting import calculation_result
from test_calculated import D, axes
from calculations import DatasetView

class ErrorReportingTests(unittest.TestCase):
    def test_parser_errors(self):
        dataset = DatasetView(D())
        for expression, message in [
            ('let precip = phis', 'Variable already exists or reserved name: precip'),
            ('let bathy_mask = if BATHY GT 0 then precip', 'Unknown variable: BATHY'),
            ('let a = a+1', 'Circular definition: a')]:
            result = json.loads(calculation_result(dataset.prepare, expression, '', '', axes))
            self.assertFalse(result['ok'])
            self.assertEqual(result['message'], message)
            self.assertIn('Traceback', result['traceback'])
            self.assertNotIn('Traceback', result['message'])
    def test_success_and_internal_error(self):
        self.assertEqual(json.loads(calculation_result(lambda: '{"reads": 2}')), {'ok': True, 'result': {'reads': 2}})
        def fail():
            raise RuntimeError('internal detail')
        result = json.loads(calculation_result(fail))
        self.assertIn('See browser console', result['message'])
        self.assertIn('internal detail', result['traceback'])
