"""Ferret-inspired LET expressions and lazy streaming reductions."""
import ast
import re
import operator
import numpy as np

OPS = {'min', 'max', 'ave', 'sum', 'var', 'std', 'din'}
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


def compute_axis_weights(axis):
    """Positive cell widths from CF bounds or midpoint interfaces."""
    n = axis['size']
    x = np.asarray(axis.get('coordinates', []), dtype=float)
    if x.shape != (n,) or not np.isfinite(x).all() or n == 0:
        raise ValueError('Missing or invalid physical coordinates: ' + axis['name'])
    dx = np.diff(x)
    if n > 1 and not (np.all(dx > 0) or np.all(dx < 0)):
        raise ValueError('Non-monotonic coordinate: ' + axis['name'])
    if 'bounds' in axis:
        b = np.asarray(axis['bounds'], dtype=float)
        if b.shape != (n, 2) or not np.isfinite(b).all():
            raise ValueError('Invalid CF bounds: ' + axis['name'])
        w = np.abs(b[:, 1] - b[:, 0])
        if np.any(x < b.min(axis=1)) or np.any(x > b.max(axis=1)):
            raise ValueError('Coordinate outside CF bounds: ' + axis['name'])
        origin = 'CF bounds'
    else:
        if n < 2: raise ValueError('Cannot infer bounds for single level: ' + axis['name'])
        edges = np.r_[x[0]-dx[0]/2, x[:-1]+dx/2, x[-1]+dx[-1]/2]
        w = np.abs(np.diff(edges))
        origin = 'Inferred bounds'
    unit = str(axis.get('units', '')).strip()
    if axis['kind'] == 'time':
        base = re.split(r'\s+since\s+', unit, flags=re.I)[0].lower()
        factors = {'s':1,'sec':1,'second':1,'seconds':1,'min':60,'minute':60,'minutes':60,'h':3600,'hour':3600,'hours':3600,'d':86400,'day':86400,'days':86400,'ms':.001,'millisecond':.001,'milliseconds':.001}
        if base not in factors: raise ValueError('Unsupported time units: ' + unit)
        w *= factors[base]; unit = 's'
    else:
        factors = {'m':1,'meter':1,'meters':1,'metre':1,'metres':1,'km':1000,'cm':.01,'mm':.001}
        if unit.lower() in factors: w *= factors[unit.lower()]; unit = 'm'
    if not unit: raise ValueError('Missing axis units: ' + axis['name'])
    if not np.isfinite(w).all() or np.any(w <= 0): raise ValueError('Invalid cell widths: ' + axis['name'])
    return w, unit, origin


def reduce_stream(slices, op, weights=None):
    """One slice at a time; Welford variance, ignoring missing values."""
    count = result = m2 = denominator = None
    for i, a in enumerate(slices):
        good = np.isfinite(a)
        if count is None:
            count = np.zeros(a.shape, dtype=np.int64)
            result = np.zeros(a.shape, dtype=float)
            if op in ('var','std'): m2 = np.zeros_like(result)
            if op == 'ave': denominator = np.zeros_like(result)
        if op in ('min','max'):
            result = np.where(good, np.where(count == 0, a, (np.minimum if op=='min' else np.maximum)(result,a)), result)
            count += good
        elif op in ('sum','ave','din'):
            weight = weights[i] if weights is not None else 1.0
            result += np.where(good,a,0) * weight
            if op == 'ave': denominator += good * weight
            count += good
        else:
            count += good
            delta = np.where(good,a-result,0)
            result += delta / np.maximum(count,1)
            m2 += delta * np.where(good,a-result,0)
    if count is None: raise ValueError('Empty reduction axis')
    if op == 'ave': result /= np.where(denominator > 0, denominator, 1)
    if op in ('var','std'):
        result = m2 / np.maximum(count,1)
        if op == 'std': result = np.sqrt(np.maximum(result,0))
    return np.where(count>0,result,np.nan)


def parse_axes(spec, axes):
    reductions, selected, seen = [], {}, set()
    for item in spec[1:-1].split(','):
        match = re.fullmatch(r'\s*([tzkl])\s*=\s*(@[a-z]+|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*', item, re.I)
        if not match: raise ValueError('Invalid axis specification: ' + item)
        alias, value = (x.lower() for x in match.groups())
        kind = 'time' if alias in ('t', 'l') else 'vertical'
        candidates = [a for a in axes if a['kind'] == kind]
        if len(candidates) != 1: raise ValueError('Missing or ambiguous ' + kind + ' dimension')
        axis = candidates[0]; name = axis['name']
        if name in seen: raise ValueError('Dimension already reduced or selected: ' + name)
        seen.add(name)
        if value.startswith('@'):
            if value[1:] not in OPS: raise ValueError('Unknown reduction operator: ' + value)
            reductions.append((name, value[1:]))
        else:
            if not np.isfinite(float(value)): raise ValueError('Invalid coordinate')
            selected[name] = select_index(axis, alias, value)
    return reductions, selected

from grid import coordinates, grid

CMP = {ast.Gt: operator.gt, ast.GtE: operator.ge, ast.Lt: operator.lt,
       ast.LtE: operator.le, ast.Eq: operator.eq, ast.NotEq: operator.ne}


def parse(rhs):
    # Translate conditional syntax recursively, including parenthesized branches.
    # Split only at top-level keywords; brackets contain axis specifications.
    def convert(s):
        s = s.strip()
        if re.match(r'^if\b', s, re.I):
            depth = nested = 0
            then = otherwise = None
            for m in re.finditer(r'\b(?:if|then|else)\b|[()]', s, re.I):
                t = m[0].lower()
                if t == '(': depth += 1
                elif t == ')': depth -= 1
                elif depth == 0:
                    if t == 'if' and m.start() != 0: nested += 1
                    elif t == 'then' and nested == 0 and then is None: then = m
                    elif t == 'else':
                        if nested: nested -= 1
                        else: otherwise = m; break
            if then is None: raise ValueError('Expected THEN')
            return '(' + convert(s[then.end():otherwise.start() if otherwise else len(s)]) + ' if ' + convert(s[2:then.start()]) + ' else ' + (convert(s[otherwise.end():]) if otherwise else 'missing') + ')'
        # Parentheses may contain another conditional.
        out = ''; start = 0; depth = 0
        for i,c in enumerate(s):
            if c == '(':
                if depth == 0: out += s[start:i]; start = i+1
                depth += 1
            elif c == ')':
                depth -= 1
                if depth == 0: out += '(' + convert(s[start:i]) + ')'; start = i+1
        return out + s[start:]
    if re.search(r'\b__slice_', rhs): raise ValueError('Reserved identifier')
    rhs = convert(rhs)
    aliases = {'GT':'>','GE':'>=','LT':'<','LE':'<=','EQ':'==','NE':'!=','AND':'and','OR':'or','NOT':'not','MISSING':'missing'}
    rhs = re.sub(r'\b(GT|GE|LT|LE|EQ|NE|AND|OR|NOT|MISSING)\b', lambda m: aliases[m[0].upper()], rhs, flags=re.I)
    specs = {}
    def replace(m):
        key = f'__slice_{len(specs)}'; specs[key] = (m[1], m[2]); return key
    rhs = re.sub(r'\b([A-Za-z_]\w*)\s*(\[[^\[\]]+\])', replace, rhs)
    try: return ast.parse(rhs.strip(), mode='eval').body, specs
    except SyntaxError as exc: raise ValueError('Invalid calculated expression') from exc


def infer_metadata(tree, refs, weights):
    """Infer labels and units from validated AST, without reading data.

    Unit signatures retain exact source strings as opaque factors. This is
    deliberately not a unit conversion or general UDUNITS parser.
    """
    def walk(n):
        if isinstance(n, ast.Name):
            if n.id == 'missing': return None, '', True
            v, _, reductions, selected = refs[n.id]
            unit = str(getattr(v, 'units', '') or '').strip()
            sig = getattr(v, '_unit_signature', None)
            if sig is None and unit:
                sig = {} if unit == '1' else {unit: 1}
            label = str(getattr(v, 'long_name', '') or '')
            for d, op in reductions:
                if op == 'var' and sig is not None: sig = {u: 2*p for u,p in sig.items()}
                if op == 'din' and sig is not None:
                    unit = weights[(n.id, d)][1]
                    sig = sig.copy()
                    if unit != '1': sig[unit] = sig.get(unit, 0) + 1
            return sig, label, False
        if isinstance(n, ast.Constant): return None, '', False
        if isinstance(n, ast.IfExp):
            a, label, missing = walk(n.body)
            b, other, missing_b = walk(n.orelse)
            if missing: return b, other, missing_b
            if missing_b: return a, label, False
            return (a if a is not None and a == b else None), (label if label == other else ''), False
        if isinstance(n, ast.UnaryOp):
            a, label, _ = walk(n.operand)
            return ({} if isinstance(n.op, ast.Not) else a), '', False
        if isinstance(n, (ast.Compare, ast.BoolOp)): return {}, '', False
        if isinstance(n, ast.BinOp):
            a, _, _ = walk(n.left); b, _, _ = walk(n.right)
            if a is None or b is None: return None, '', False
            if isinstance(n.op, (ast.Add, ast.Sub)): return (a if a == b else None), '', False
            if isinstance(n.op, (ast.Mult, ast.Div)):
                out = a.copy()
                for u,p in b.items(): out[u] = out.get(u,0) + p * (1 if isinstance(n.op,ast.Mult) else -1)
                return {u:p for u,p in out.items() if p}, '', False
        if isinstance(n, ast.Call):
            a, _, _ = walk(n.args[0])
            if n.func.id == 'abs': return a, '', False
            if n.func.id == 'sqrt' and a is not None and all(p % 2 == 0 for p in a.values()):
                return {u:p//2 for u,p in a.items()}, '', False
        return None, '', False
    return walk(tree)[:2]


def format_units(signature):
    if signature is None: return ''
    if not signature: return '1'
    return ' '.join(u if p == 1 else (f'{u}{p}' if re.fullmatch(r'[A-Za-z]+', u) else f'({u})^{p}') for u,p in signature.items())


class CalculatedVariable:
    dtype = np.dtype('float64')
    def __init__(self, dataset, name, rhs, label, units, axis_reader):
        self.tree, specs = parse(rhs)
        self.weights = {}; self.refs = {}; self.dependencies = set(); self.dataset = dataset
        self.long_name = label or name; self.units = units
        self.dimensions = (); self.coordinates = ''; self.horizontal = None
        def reference(key):
            source, spec = specs.get(key, (key, ''))
            if source == name: raise ValueError('Circular definition: ' + name)
            if source not in dataset.variables: raise ValueError('Unknown variable: ' + source)
            v = dataset.variables[source]
            if v.dtype.kind not in 'iuf': raise ValueError('Non-numeric variable: ' + source)
            self.dependencies.add(source)
            # Require identical coordinate objects for horizontal fields. No implicit regridding.
            try: xy = coordinates(dataset, v)
            except ValueError: xy = None
            if xy is not None:
                if self.horizontal is not None and any(a is not b for a,b in zip(self.horizontal,xy)):
                    raise ValueError('Incompatible geographic grids')
                self.horizontal = xy
                self.coordinates = ' '.join(dict.fromkeys(self.coordinates.split() + str(getattr(v,'coordinates','')).split()))
            elif len(v.dimensions) > 1:
                raise ValueError('Variable has no compatible geographic grid: ' + source)
            reductions, selected = [], {}
            if spec:
                hd = set(d for c in xy or () for d in c.dimensions)
                axes = axis_reader(v, hd)
                reductions, selected = parse_axes(spec, axes)
                for d, op in reductions:
                    if op in ('ave', 'din'):
                        self.weights[(key,d)] = compute_axis_weights(next(a for a in axes if a['name'] == d))
            dims = tuple(d for d in v.dimensions if d not in selected and d not in dict(reductions))
            self.dimensions = tuple(dict.fromkeys(self.dimensions + dims))
            self.refs[key] = (v, dims, reductions, selected)
        def validate(n):
            if isinstance(n, ast.Name):
                if n.id != 'missing' and n.id not in self.refs: reference(n.id)
            elif isinstance(n, ast.Constant) and type(n.value) in (int,float): pass
            elif isinstance(n, ast.BinOp) and type(n.op) in BIN: validate(n.left); validate(n.right)
            elif isinstance(n, ast.UnaryOp) and isinstance(n.op,(ast.UAdd,ast.USub,ast.Not)): validate(n.operand)
            elif isinstance(n, ast.BoolOp) and isinstance(n.op,(ast.And,ast.Or)):
                for x in n.values: validate(x)
            elif isinstance(n, ast.Compare) and len(n.ops)==1 and type(n.ops[0]) in CMP: validate(n.left); validate(n.comparators[0])
            elif isinstance(n, ast.IfExp): validate(n.test); validate(n.body); validate(n.orelse)
            elif isinstance(n, ast.Call) and isinstance(n.func,ast.Name) and n.func.id in FUN and len(n.args)==1 and not n.keywords: validate(n.args[0])
            else: raise ValueError('Unsupported calculated expression')
        validate(self.tree)
        signature, inferred_label = infer_metadata(self.tree, self.refs, self.weights)
        self.long_name = label.strip() or inferred_label or name
        self.units = units.strip() or format_units(signature)
        self._unit_signature = ({units.strip(): 1} if units.strip() != "1" else {}) if units.strip() else signature
        if self.horizontal is None: raise ValueError('No geographic grid in expression')
        self.coordinates = ' '.join(dict.fromkeys([n for n,c in dataset.variables.items() if any(c is x for x in self.horizontal)] + self.coordinates.split()))
        self.shape = tuple(len(dataset.dimensions[d]) for d in self.dimensions); self.ndim = len(self.shape)
        # Disallow independent time/vertical axes rather than forming a Cartesian product.
        from collections import Counter
        hd = set(d for c in self.horizontal for d in c.dimensions)
        kinds = Counter(a['kind'] for a in axis_reader(self,hd) if a['kind'] in ('time','vertical'))
        if any(n>1 for n in kinds.values()): raise ValueError('Incompatible time or vertical axes')

    def estimate(self):
        """Approximate native reads and decoded bytes for one horizontal frame."""
        reads = volume = 0
        for v, dims, reductions, selected in self.refs.values():
            count = 1
            for d, _ in reductions:
                count *= len(self.dataset.dimensions[d])
            hd = set(d for coord in self.horizontal for d in coord.dimensions)
            if isinstance(v, CalculatedVariable):
                r, b = v.estimate()
            else:
                r = 1
                b = 8 * int(np.prod([len(self.dataset.dimensions[d]) for d in v.dimensions if d in hd]))
            reads += count * r
            volume += count * b
        return reads, volume

    def __getitem__(self, key):
        if not isinstance(key,tuple): key=(key,)
        key += (slice(None),)*(self.ndim-len(key))
        indices = dict(zip(self.dimensions,key)); outdims = [d for d in self.dimensions if isinstance(indices[d],slice)]
        cache = {}
        def read(name):
            if name in cache: return cache[name]
            v,dims,reductions,selected = self.refs[name]; ix = dict(indices); ix.update(selected)
            remaining = [d for d in dims if d in outdims]
            def calc(level):
                if level < 0: return np.ma.asarray(v[tuple(ix[d] for d in v.dimensions)],dtype=float).filled(np.nan)
                d,op = reductions[level]
                def slices():
                    for i in range(len(self.dataset.dimensions[d])): ix[d]=i; yield calc(level-1)
                return reduce_stream(slices(),op,self.weights[(name,d)][0] if (name,d) in self.weights else None)
            a = calc(len(reductions)-1)
            ordered = [d for d in outdims if d in remaining]
            a = a.transpose([remaining.index(d) for d in ordered])
            shape = iter(a.shape); a = a.reshape(tuple(next(shape) if d in ordered else 1 for d in outdims))
            cache[name] = np.ma.masked_invalid(a); return cache[name]
        def evaluate(n):
            if isinstance(n,ast.Name): return np.ma.masked if n.id=='missing' else read(n.id)
            if isinstance(n,ast.Constant): return float(n.value)
            if isinstance(n,ast.BinOp): return BIN[type(n.op)](evaluate(n.left),evaluate(n.right))
            if isinstance(n,ast.UnaryOp):
                a=evaluate(n.operand); return np.ma.logical_not(a) if isinstance(n.op,ast.Not) else (-a if isinstance(n.op,ast.USub) else a)
            if isinstance(n,ast.Compare): return CMP[type(n.ops[0])](evaluate(n.left),evaluate(n.comparators[0]))
            if isinstance(n,ast.BoolOp):
                f=np.ma.logical_and if isinstance(n.op,ast.And) else np.ma.logical_or
                a=evaluate(n.values[0])
                for x in n.values[1:]: a=f(a,evaluate(x))
                return a
            if isinstance(n,ast.IfExp): return np.ma.where(evaluate(n.test),evaluate(n.body),evaluate(n.orelse))
            return FUN[n.func.id](evaluate(n.args[0]))
        with np.errstate(all='ignore'):
            a=np.ma.masked_invalid(evaluate(self.tree))
        shape=tuple(len(range(*indices[d].indices(len(self.dataset.dimensions[d])))) for d in outdims)
        return np.ma.array(np.broadcast_to(a.data,shape),mask=np.broadcast_to(np.ma.getmaskarray(a),shape))


class DatasetView:
    def __init__(self, source):
        self.source=source; self.variables=dict(source.variables); self.dimensions=source.dimensions
    def close(self): self.source.close(); self.variables.clear()
    def prepare(self, expression, label, units, axis_reader):
        m=re.fullmatch(r'\s*let\s+([A-Za-z_]\w*)\s*=\s*(.+)',expression,re.I|re.S)
        if not m or len(expression)>2000: raise ValueError('Expected LET name = expression')
        name,rhs=m.groups()
        if name in self.variables or name.lower() in {'missing', 'if', 'then', 'else', 'let', 'gt', 'ge', 'lt', 'le', 'eq', 'ne', 'and', 'or', 'not'} or name.startswith('__slice_'):
            raise ValueError('Variable already exists or reserved name: '+name)
        v=CalculatedVariable(self,name,rhs,label,units,axis_reader)
        return name, v
    def define(self, expression, label, units, axis_reader):
        name, v = self.prepare(expression, label, units, axis_reader)
        self.variables[name] = v
        return name
    def delete(self,name):
        if not isinstance(self.variables.get(name),CalculatedVariable): raise ValueError('Select a calculated variable')
        if any(name in v.dependencies for v in self.variables.values() if isinstance(v,CalculatedVariable)):
            raise ValueError('Variable is used by another calculated variable')
        del self.variables[name]
