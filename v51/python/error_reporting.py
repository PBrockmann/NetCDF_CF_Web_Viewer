"""Serialize calculation failures without exposing Python tracebacks in the UI."""
import json
import traceback


def calculation_result(function, *args):
    try:
        return json.dumps({'ok': True, 'result': json.loads(function(*args))})
    except Exception as error:
        if isinstance(error, (ValueError, SyntaxError, ZeroDivisionError, IndexError)):
            message = str(error).strip() or type(error).__name__
        else:
            message = 'Calculation failed. See browser console for details.'
        return json.dumps({'ok': False, 'message': ' '.join(message.split()),
                           'traceback': traceback.format_exc()})
