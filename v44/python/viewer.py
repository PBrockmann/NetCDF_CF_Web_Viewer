"""Read CF datasets and transfer visible cells to the VTK renderer."""
import json
import numpy as np
from netCDF4 import Dataset, num2date
from dataset import open_dataset
from grid import grid, compute_projection, coordinates, geographic_domain, split_coastline
from operations import compile_expression, reduce_stream, normalize_expression
from pyodide.ffi import to_js
from js import drawMesh, updateScalars
nc = None
_geometry = None
_grid_cache = None


def axis_kind(dataset, name):
    """Classify an extra dimension using CF coordinate metadata."""
    candidates = [v for v in dataset.variables.values()
                  if v.dimensions == (name,)]
    for v in candidates:
        axis = str(getattr(v, 'axis', '')).upper()
        standard = str(getattr(v, 'standard_name', '')).lower()
        units = str(getattr(v, 'units', '')).lower()
        positive = str(getattr(v, 'positive', '')).lower()
        if axis == 'T' or standard == 'time' or ' since ' in units:
            return 'time'
        if (axis == 'Z' or positive in ('up', 'down')
                or standard in ('depth', 'height', 'altitude', 'air_pressure')
                or standard.startswith(('ocean_', 'atmosphere_')) and 'coordinate' in standard):
            return 'vertical'
    lower = name.lower()
    if lower in ('t', 'time', 'time_counter', 'time_centered') or lower.startswith('time'):
        return 'time'
    if lower in ('z', 'lev', 'level', 'plev', 'olevel', 'nav_lev', 'depth', 'altitude', 'height') or lower.startswith('depth'):
        return 'vertical'
    return 'other'


def axis_metadata(dataset, variable, name):
    """Return coordinate labels, preserving CF calendars and physical units."""
    kind = axis_kind(dataset, name)
    result = dict(name=name, size=len(dataset.dimensions[name]), kind=kind)
    names = [name] + str(getattr(variable, 'coordinates', '')).split()
    names += list(dataset.variables)
    candidates = [dataset.variables[n] for n in dict.fromkeys(names)
                  if n in dataset.variables and dataset.variables[n].dimensions == (name,)]
    if not candidates:
        return result
    coord = candidates[0]
    if kind == 'time':
        coord = next((v for v in candidates if ' since ' in str(getattr(v, 'units', '')).lower()), coord)
    units = str(getattr(coord, 'units', ''))
    calendar = str(getattr(coord, 'calendar', 'standard'))
    labels = []
    for value in coord[:]:
        if np.ma.is_masked(value):
            labels.append('—')
            continue
        if kind == 'time' and ' since ' in units.lower():
            try:
                date = num2date(value, units, calendar=calendar)
                labels.append(date.isoformat(sep=' ') + (f' [{calendar}]' if calendar not in ('standard', 'gregorian', 'proleptic_gregorian') else ''))
                continue
            except (ValueError, TypeError, OverflowError):
                pass
        text = format(float(value), '.8g') if np.issubdtype(type(value), np.number) else str(value)
        labels.append(f'{text} {units}'.strip())
    result['labels'] = labels
    return result


def open_file(path):
    global nc, _geometry, _grid_cache
    _geometry = None
    _grid_cache = None
    if nc is not None:
        nc.close()
    nc = None
    nc = open_dataset(path)
    result = []
    for name, v in nc.variables.items():
        if v.dtype.kind not in 'iuf':
            continue
        try:
            dims, _, _ = grid(nc, v)
            if set(v.dimensions) == set(dims) and name in dims:
                continue
            if getattr(v, 'standard_name', '') in ('latitude', 'longitude'):
                continue
            if name.lower() in ('lat', 'lon', 'latitude', 'longitude'):
                continue
            result.append(dict(name=name, label=getattr(v, 'long_name', name), units=getattr(v, 'units', ''), axes=[axis_metadata(nc, v, d) for d in v.dimensions if d not in dims]))
        except (ValueError, KeyError, IndexError, TypeError):
            pass
    return json.dumps(result)


def operation_axes(v, dims):
    """Read only one-dimensional coordinate metadata for scalar selections."""
    axes = []
    for d in v.dimensions:
        if d in dims:
            continue
        kind = axis_kind(nc, d)
        axis = dict(name=d, kind=kind, size=len(nc.dimensions[d]))
        names = [d] + str(getattr(v, 'coordinates', '')).split() + list(nc.variables)
        candidates = [nc.variables[n] for n in dict.fromkeys(names)
                      if n in nc.variables and nc.variables[n].dimensions == (d,)
                      and nc.variables[n].dtype.kind in 'iuf']
        if kind == 'time':
            candidates.sort(key=lambda c: ' since ' not in str(getattr(c, 'units', '')).lower())
        if candidates:
            coord = candidates[0]
            axis['coordinates'] = np.ma.asarray(coord[:], dtype=float).filled(np.nan)
            bounds = nc.variables.get(getattr(coord, 'bounds', ''))
            if bounds is not None and bounds.shape == (axis['size'], 2) and bounds.dimensions[0] == d:
                axis['bounds'] = np.ma.asarray(bounds[:], dtype=float).filled(np.nan)
        axes.append(axis)
    return axes


def operation_info(name, expression):
    v = nc.variables[name]
    dims = _grid_cache[1] if _grid_cache is not None and _grid_cache[0] == name else grid(nc, v)[0]
    expression = normalize_expression(expression)
    axes = operation_axes(v, dims) if '[' in expression else []
    selections = {}
    reductions, _ = compile_expression(expression, axes, selections)
    cells = int(np.prod([len(nc.dimensions[d]) for d in dims]))
    reads = int(np.prod([len(nc.dimensions[d]) for d, _ in reductions]))
    return json.dumps(dict(reduced=[d for d, _ in reductions], selected=selections, order=[f"{d}: index {i+1}" for d,i in selections.items()] + [f"{d}=@{op}" for d, op in reductions], reads=reads,
                           volume=cells*reads*8, workspace=cells*8*(8+10*len(reductions))))


async def display(name, indices_json, projection, expression='var = var', output_units=''):
    global _geometry, _grid_cache
    v = nc.variables[name]
    # Keep only the current variable grid; never cache the full data cube.
    if _grid_cache is None or _grid_cache[0] != name:
        dims, lon, lat = grid(nc, v)
        geographic_valid = np.isfinite(lon).all(-1) & np.isfinite(lat).all(-1)
        _grid_cache = (name, dims, lon, lat, geographic_valid)
    _, dims, lon, lat, geographic_valid = _grid_cache
    indices = json.loads(indices_json)
    expression = normalize_expression(expression)
    axes = operation_axes(v, dims) if '[' in expression else []
    selections = {}
    reductions, transform = compile_expression(expression, axes, selections)
    indices.update(selections)
    remaining = [d for d in v.dimensions if d in dims]
    def read_slice():
        key = tuple(slice(None) if d in dims else int(indices.get(d,0)) for d in v.dimensions)
        return np.ma.asarray(v[key], dtype=float).filled(np.nan).transpose([remaining.index(d) for d in dims])
    def calculate(level):
        if level < 0: return read_slice()
        dim, op = reductions[level]
        def slices():
            for i in range(len(nc.dimensions[dim])):
                indices[dim] = i
                yield calculate(level-1)
        return reduce_stream(slices(), op)
    with np.errstate(all='ignore'):
        values = np.broadcast_to(transform(calculate(len(reductions)-1)), geographic_valid.shape)
    # Exclude masked values and invalid geographic vertices.
    valid = np.isfinite(values) & geographic_valid
    if not valid.any():
        raise ValueError('No valid cells in this slice')
    vals = values[valid].astype('float32')
    # Reuse topology only when the variable, projection and valid-cell mask match.
    geometry_key = (name, projection)
    if (_geometry is not None and _geometry[0] == geometry_key
            and np.array_equal(_geometry[1], valid)):
        await updateScalars(to_js(vals))
    else:
        xyz = compute_projection(lon[valid], lat[valid], projection).astype('float32')
        # Determine periodicity from the complete grid, not the current data mask.
        domain = geographic_domain(lon, lat, geographic_valid)
        await drawMesh(to_js(xyz.ravel()), to_js(vals), xyz.shape[1], projection, to_js(np.flatnonzero(valid).astype(np.int32)), json.dumps(domain))
        _geometry = (geometry_key, valid.copy())
    return json.dumps(dict(cells=int(valid.sum()), minimum=float(vals.min()), maximum=float(vals.max()), units=output_units or (getattr(v, 'units', '') if expression == 'var = var' else '')))



def coastlines(path, projection):
    """Read masked coastline segments from the original VTK_Mapper files."""
    with Dataset(path) as dataset:
        lon = np.ma.asarray(dataset.variables['CONT_LON'][:], dtype=float).filled(np.nan).ravel()
        lat = np.ma.asarray(dataset.variables['CONT_LAT'][:], dtype=float).filled(np.nan).ravel()
    valid = np.isfinite(lon) & np.isfinite(lat)
    paths = []
    start = None
    for i in range(len(lon) + 1):
        end = i == len(lon) or not valid[i]
        if end:
            if start is not None and i - start >= 2:
                x, y = lon[start:i], lat[start:i]
                if projection == 'linear':
                    paths.extend(split_coastline(x, y))
                else:
                    paths.append(compute_projection(x, y, projection).tolist())
            start = None
        elif start is None:
            start = i
    return json.dumps(paths)


def picked_cell(name, flat_index):
    """Resolve the original CF cell, not the compacted VTK cell ID."""
    v = nc.variables[name]
    _, dims, lon, lat, _ = _grid_cache
    ij = np.unravel_index(int(flat_index), lon.shape[:-1])
    lookup = dict(zip(dims, ij))
    x, y = coordinates(nc, v)
    def center(c):
        value = c[tuple(int(lookup[d]) for d in c.dimensions)]
        return None if np.ma.is_masked(value) or not np.isfinite(value) else float(value)
    return json.dumps(dict(indices=[int(i)+1 for i in ij], dimensions=dims,
                           longitude=center(x), latitude=center(y)))
