"""Read CF datasets and transfer visible cells to the VTK renderer."""
import json
from cf_diagnostics import rejection_summary
from error_reporting import calculation_result
import numpy as np
from netCDF4 import Dataset, num2date
from dataset import open_dataset
from calculations import DatasetView, CalculatedVariable
from grid import grid_identity, grid, compute_projection, coordinates, geographic_domain, split_coastline, array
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
    nc = DatasetView(open_dataset(path))
    diagnostics = []
    variables = json.loads(list_variables(diagnostics))
    return json.dumps(dict(variables=variables, diagnostics=diagnostics,
                           default_variable=default_variable(nc, variables),
                           rejection_summary=rejection_summary(nc, diagnostics) if not variables else ""))


def default_variable(dataset, variables):
    """Prefer the last displayable variable not referenced as CF bounds."""
    bounds = {str(getattr(v, 'bounds', '')).strip()
              for v in dataset.variables.values()}
    return next((v['name'] for v in reversed(variables) if v['name'] not in bounds),
                variables[-1]['name'] if variables else None)


def grid_description(v):
    """Describe the selected coordinates without reading their arrays again."""
    lon, lat = coordinates(nc, v)
    rect = lon.ndim == lat.ndim == 1 and lon.dimensions != lat.dimensions
    kind = 'Rectilinear' if rect else ('Generic' if lon.ndim == 1 else 'Curvilinear')
    dims = lat.dimensions + lon.dimensions if rect else lon.dimensions
    def describe(c):
        name = next((n for n, item in nc.variables.items() if item is c), '?')
        bound = getattr(c, 'bounds', '')
        source = bound if bound in nc.variables else ('reconstructed' if rect else 'missing')
        if bound and bound not in nc.variables:
            source += f' (reference not found: {bound})'
        return f'{name} {c.dimensions}; bounds: {source}'
    return f'Grid type: {kind}\nLongitude: {describe(lon)}\nLatitude: {describe(lat)}\nHorizontal dimensions: {dims}'


def list_variables(diagnostics=None):
    result = []
    for name, v in nc.variables.items():
        if v.dtype.kind not in 'iuf':
            if diagnostics is not None:
                diagnostics.append(dict(name=name, reason='Non-numeric variable'))
            continue
        try:
            dims, _, _ = grid(nc, v)
            if set(v.dimensions) == set(dims) and name in dims:
                if diagnostics is not None: diagnostics.append(dict(name=name, reason='Dimension coordinate'))
                continue
            if getattr(v, 'standard_name', '') in ('latitude', 'longitude'):
                if diagnostics is not None: diagnostics.append(dict(name=name, reason='Geographic coordinate'))
                continue
            if name.lower() in ('lat', 'lon', 'latitude', 'longitude'):
                if diagnostics is not None: diagnostics.append(dict(name=name, reason='Geographic coordinate'))
                continue
            result.append(dict(name=name, calculated=isinstance(v, CalculatedVariable), label=getattr(v, 'long_name', name), units=getattr(v, 'units', ''), axes=[axis_metadata(nc, v, d) for d in v.dimensions if d not in dims]))
            if diagnostics is not None:
                diagnostics.append(dict(name=name, grid=grid_description(v), accepted=True))
        except (ValueError, KeyError, IndexError, TypeError) as error:
            if diagnostics is not None:
                try:
                    description = grid_description(v)
                except (ValueError, KeyError, IndexError, TypeError):
                    description = ''
                diagnostics.append(dict(name=name, grid=description, reason=str(error)))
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
            axis['units'] = getattr(coord, 'units', '')
            axis['coordinates'] = np.ma.asarray(coord[:], dtype=float).filled(np.nan)
            bounds_name = getattr(coord, 'bounds', '')
            bounds = nc.variables.get(bounds_name)
            if bounds_name: axis['bounds'] = []
            if bounds is not None and bounds.shape == (axis['size'], 2) and bounds.dimensions[0] == d:
                axis['bounds'] = np.ma.asarray(bounds[:], dtype=float).filled(np.nan)
        axes.append(axis)
    return axes


async def display(name, indices_json, projection):
    global _geometry, _grid_cache
    v = nc.variables[name]
    # Retain only the current horizontal grid, independently of field name.
    grid_key = grid_identity(nc, v)
    grid_reused = _grid_cache is not None and _grid_cache[0] == grid_key
    if not grid_reused:
        dims, lon, lat = grid(nc, v)
        geographic_valid = np.isfinite(lon).all(-1) & np.isfinite(lat).all(-1)
        _grid_cache = (grid_key, dims, lon, lat, geographic_valid)
    _, dims, lon, lat, geographic_valid = _grid_cache
    indices = json.loads(indices_json)
    remaining = [d for d in v.dimensions if d in dims]
    key = tuple(slice(None) if d in dims else int(indices.get(d, 0)) for d in v.dimensions)
    values = np.ma.asarray(v[key], dtype=float).filled(np.nan).transpose([remaining.index(d) for d in dims])
    # Exclude masked values and invalid geographic vertices.
    valid = np.isfinite(values) & geographic_valid
    if not valid.any():
        raise ValueError('No valid cells in this slice')
    vals = values[valid].astype('float32')
    # Reuse topology only when grid, projection and valid-cell mask match.
    geometry_key = (grid_key, projection)
    topology_reused = (_geometry is not None and _geometry[0] == geometry_key
                       and np.array_equal(_geometry[1], valid))
    reason = ('initial mesh' if _geometry is None else
              'grid changed' if _geometry[0][0] != grid_key else
              'projection changed' if _geometry[0][1] != projection else
              'mask changed')
    if topology_reused:
        await updateScalars(to_js(vals))
    else:
        xyz = compute_projection(lon[valid].astype("float64"), lat[valid].astype("float64"), projection).astype('float64')
        # Determine periodicity from the complete grid, not the current data mask.
        domain = geographic_domain(lon, lat, geographic_valid)
        _geometry = None  # Do not reuse a partially replaced scene after an error.
        await drawMesh(to_js(xyz.ravel()), to_js(vals), xyz.shape[1], projection, to_js(np.flatnonzero(valid).astype(np.int32)), json.dumps(domain), int(valid.size))
        _geometry = (geometry_key, valid.copy())
    return json.dumps(dict(grid_reused=grid_reused, topology_reused=topology_reused,
                           topology_reason=None if topology_reused else reason, cells=int(valid.sum()), minimum=float(vals.min()), maximum=float(vals.max()), units=getattr(v, 'units', '')))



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
    if _grid_cache is None or _grid_cache[0] != grid_identity(nc, v):
        raise ValueError("Selected grid is not currently displayed")
    _, dims, lon, lat, _ = _grid_cache
    ij = np.unravel_index(int(flat_index), lon.shape[:-1])
    lookup = dict(zip(dims, ij))
    x, y = coordinates(nc, v)
    def center(c):
        value = c[tuple(int(lookup[d]) for d in c.dimensions)]
        return None if np.ma.is_masked(value) or not np.isfinite(value) else float(value)
    return json.dumps(dict(indices=[int(i)+1 for i in ij], dimensions=dims,
                           longitude=center(x), latitude=center(y)))


def define_calculated(expression, label, units):
    name = nc.define(expression, label, units, operation_axes)
    try:
        grid(nc, nc.variables[name])
        return json.dumps(dict(name=name, variables=json.loads(list_variables())))
    except Exception:
        nc.delete(name)
        raise

def delete_calculated(name):
    nc.delete(name)
    return list_variables()


def estimate_calculated(expression, label, units):
    v = nc.prepare(expression, label, units, operation_axes)[1]
    grid(nc, v)
    reads, volume = v.estimate()
    return json.dumps(dict(reads=reads, volume=volume, long_name=v.long_name, units=v.units, weighting=[f"{d}: {origin} ({unit})" for (_,d), (_,unit,origin) in v.weights.items()]))
