"""Restricted expressions and streaming reductions over horizontal slices."""
import ast
import re
import operator
import numpy as np

OPS = {'min', 'max', 'ave', 'sum', 'var', 'std'}
FUN = {'sqrt': np.sqrt, 'log10': np.log10, 'log': np.log, 'abs': np.abs, 'exp': np.exp}
BIN = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv, ast.Pow: operator.pow}


def select_index(axis, alias, value):
    """Resolve one-based indices or numeric CF coordinates without interpolation."""
    size = axis['size']
    if alias in ('k', 'l'):
        if not re.fullmatch(r'[+-]?\d+', value):
            raise ValueError('Invalid index')
        index = int(value) - 1
        if not 0 <= index < size:
            raise ValueError('Index out of range')
        return index
    target = float(value)
    coords = np.asarray(axis.get('coordinates', []), dtype=float)
    if coords.shape != (size,) or not np.isfinite(coords).any():
        raise ValueError('No physical coordinate')
    distance = np.where(np.isfinite(coords), np.abs(coords-target), np.inf)
    bounds = axis.get('bounds')
    if bounds is not None:
        bounds = np.asarray(bounds, dtype=float)
        if bounds.shape == (size, 2):
            lo, hi = np.min(bounds, axis=1), np.max(bounds, axis=1)
            valid = np.isfinite(lo) & np.isfinite(hi)
            if valid.any():
                if target < lo[valid].min() or target > hi[valid].max():
                    raise ValueError('Coordinate out of range')
                inside = valid & (lo <= target) & (target <= hi) & np.isfinite(coords)
                if inside.any():
                    return int(np.argmin(np.where(inside, distance, np.inf)))
                return int(np.argmin(distance))
    finite = coords[np.isfinite(coords)]
    if target < finite.min() or target > finite.max():
        raise ValueError('Coordinate out of range')
    return int(np.argmin(distance))


def normalize_expression(expression):
    """Expand a standalone dimension reduction into a full expression."""
    if re.fullmatch(r'\s*[tzkl]\s*=\s*@[a-z]+\s*', expression, re.IGNORECASE):
        return 'var = var[' + expression.strip() + ']'
    return expression


def compile_expression(expression, axes, selections=None):
    expression = normalize_expression(expression)
    if len(expression) > 500:
        raise ValueError('Expression too long')
    match = re.fullmatch(r'\s*var\s*=\s*(.+)', expression.strip())
    if not match:
        raise ValueError('Expected var = expression')
    reductions = []
    selected = {} if selections is None else selections
    seen = set()
    def replace(match):
        for group in re.findall(r'\[([^\[\]]*)\]', match[0]):
            for item in group.split(','):
                spec = re.fullmatch(r'\s*([a-zA-Z])\s*=\s*(@[a-zA-Z]+|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*', item)
                if not spec:
                    raise ValueError('Invalid reduction: ' + item)
                alias, value = (part.lower() for part in spec.groups())
                if alias not in ('t', 'z', 'k', 'l'):
                    raise ValueError('Unsupported reduction axis: ' + alias)
                kind = 'time' if alias in ('t', 'l') else 'vertical'
                candidates = [a for a in axes if a['kind'] == kind]
                if not candidates:
                    raise ValueError('Variable has no ' + kind + ' dimension')
                if len(candidates) != 1:
                    raise ValueError('Ambiguous reduction axis: ' + alias)
                axis = candidates[0]
                name = axis['name']
                if name in seen:
                    raise ValueError('Dimension already reduced or selected: ' + name)
                seen.add(name)
                if value.startswith('@'):
                    op = value[1:]
                    if op not in OPS:
                        raise ValueError('Unknown reduction operator: @' + op)
                    reductions.append((name, op))
                else:
                    if not np.isfinite(float(value)):
                        raise ValueError('Invalid coordinate')
                    selected[name] = select_index(axis, alias, value)
        return 'var'
    rhs = match[1]
    if '[' in rhs:
        if re.search(r'\]\s*\[', rhs):
            raise ValueError('Use comma-separated reductions inside a single pair of brackets')
        if len(re.findall(r'\bvar\b', re.sub(r'\[[^\[\]]*\]', '', rhs))) != 1:
            raise ValueError('Use one variable reference when reducing dimensions')
        rhs = re.sub(r'\bvar\s*\[[^\[\]]*\]', replace, rhs)
    if not re.search(r'\bvar\b', rhs):
        raise ValueError('Expression must reference var')
    try:
        tree = ast.parse(rhs.strip(), mode='eval').body
    except SyntaxError as exc:
        raise ValueError("Invalid expression syntax") from exc
    def evaluate(node, values):
        if isinstance(node, ast.Name) and node.id == 'var': return values
        if isinstance(node, ast.Constant) and type(node.value) in (int, float): return float(node.value)
        if isinstance(node, ast.BinOp) and type(node.op) in BIN:
            left, right = evaluate(node.left, values), evaluate(node.right, values)
            if isinstance(node.op, ast.Div) and np.isscalar(right) and right == 0:
                raise ValueError("Division by zero")
            return BIN[type(node.op)](left, right)
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
            return evaluate(node.operand, values) * (-1 if isinstance(node.op, ast.USub) else 1)
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in FUN and len(node.args)==1 and not node.keywords:
            return FUN[node.func.id](evaluate(node.args[0], values))
        raise ValueError('Unsupported expression')
    with np.errstate(all='ignore'):
        evaluate(tree, np.ones(1))
    return reductions, lambda values: evaluate(tree, values)


def reduce_stream(slices, op):
    """One slice at a time; Welford variance, ignoring missing values."""
    count = result = m2 = None
    for a in slices:
        good = np.isfinite(a)
        if count is None:
            count = np.zeros(a.shape, dtype=np.int64)
            result = np.zeros(a.shape, dtype=float)
            if op in ('var','std'): m2 = np.zeros_like(result)
        if op in ('min','max'):
            result = np.where(good, np.where(count == 0, a, (np.minimum if op=='min' else np.maximum)(result,a)), result)
            count += good
        elif op in ('sum','ave'):
            result += np.where(good,a,0)
            count += good
        else:
            count += good
            delta = np.where(good,a-result,0)
            result += delta / np.maximum(count,1)
            m2 += delta * np.where(good,a-result,0)
    if count is None: raise ValueError('Empty reduction axis')
    if op == 'ave': result /= np.maximum(count,1)
    if op in ('var','std'):
        result = m2 / np.maximum(count,1)
        if op == 'std': result = np.sqrt(np.maximum(result,0))
    return np.where(count>0,result,np.nan)
