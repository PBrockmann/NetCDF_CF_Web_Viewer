"""CF cell geometry; adapted from the VTK_Mapper approach (CeCILL)."""
import numpy as np


def array(v):
    return np.ma.asarray(v[:], dtype=float).filled(np.nan)


def bounds(nc, v, latitude=False):
    if getattr(v, 'bounds', '') in nc.variables:
        return array(nc.variables[v.bounds])
    a = array(v)
    if a.ndim != 1 or len(a) < 2:
        raise ValueError(bounds_issue(nc, v) or 'Explicit CF bounds required')
    if not latitude:
        a = np.rad2deg(np.unwrap(np.deg2rad(a)))
    d = np.diff(a)
    if not (np.all(d > 0) or np.all(d < 0)):
        raise ValueError('Non-monotonic axis')
    e = np.r_[a[0] - d[0] / 2, (a[:-1] + a[1:]) / 2, a[-1] + d[-1] / 2]
    if latitude:
        e = np.clip(e, -90, 90)
    return np.column_stack((e[:-1], e[1:]))


def coordinates(nc, v):
    names = list(dict.fromkeys(getattr(v, 'coordinates', '').split() + list(v.dimensions) + list(nc.variables)))

    def find(kind):
        units = {'longitude': {'degrees_east', 'degree_east', 'degrees_e', 'degree_e', 'degreese', 'degreee'}, 'latitude': {'degrees_north', 'degree_north', 'degrees_n', 'degree_n', 'degreesn', 'degreen'}}[kind]
        for name in names:
            if name not in nc.variables:
                continue
            c = nc.variables[name]
            if c.dimensions and set(c.dimensions) <= set(v.dimensions) and (getattr(c, 'standard_name', '') == kind or getattr(c, 'units', '').lower() in units or name.lower() in ({'lon', 'longitude'} if kind == 'longitude' else {'lat', 'latitude'})):
                return c
        raise ValueError('No geographic ' + kind)
    return (find('longitude'), find('latitude'))


def grid_identity(nc, v):
    """Identify the actual CF coordinate and bounds objects, not the field name.

    DatasetView retains these objects for the lifetime of the open dataset.
    Distinct staggered coordinates must never share a topology by shape alone.
    """
    lon, lat = coordinates(nc, v)
    return tuple((id(c), tuple(c.dimensions), tuple(c.shape),
                  getattr(c, 'bounds', ''),
                  id(nc.variables.get(getattr(c, 'bounds', ''))))
                 for c in (lon, lat))


def bounds_issue(nc, coord):
    name = getattr(coord, 'bounds', '')
    label = getattr(coord, 'name', getattr(coord, 'standard_name', 'coordinate'))
    if not name:
        return f'{label}: missing CF bounds attribute'
    if name not in nc.variables:
        return f'{label}: referenced CF bounds variable not found: {name}'
    return None


def grid(nc, v):
    lon, lat = coordinates(nc, v)
    # Rectilinear grids: construct one quadrilateral per cell.
    if lon.ndim == lat.ndim == 1 and lon.dimensions != lat.dimensions:
        dims = lat.dimensions + lon.dimensions
        a, b = (bounds(nc, lon), bounds(nc, lat, True))
        ll, bb = np.meshgrid(a[:, 0], b[:, 0])
        rr, tt = np.meshgrid(a[:, 1], b[:, 1])
        return (dims, np.stack((ll, rr, rr, ll), -1), np.stack((bb, bb, tt, tt), -1))
    if lon.dimensions != lat.dimensions:
        raise ValueError('Incompatible coordinates')
    if not all((getattr(c, 'bounds', '') in nc.variables for c in (lon, lat))):
        raise ValueError('CF polygon bounds required; ' + '; '.join(
            issue for c in (lon, lat) if (issue := bounds_issue(nc, c))))
    a, b = (array(nc.variables[lon.bounds]), array(nc.variables[lat.bounds]))
    if a.shape != b.shape or a.shape[:-1] != lon.shape or a.shape[-1] < 3:
        raise ValueError(f'Invalid polygon bounds: {lon.bounds} {a.shape}, {lat.bounds} {b.shape}; expected matching shapes {lon.shape} + (vertices >= 3,)')
    return (lon.dimensions, a, b)


def compute_projection(lon, lat, projection):
    # Convert geographic coordinates to a unit sphere.
    if projection == 'sphere':
        lon = np.deg2rad(lon)
        lat = np.deg2rad(np.clip(lat, -90, 90))
        return np.stack((np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)), -1)
    lon = np.rad2deg(np.unwrap(np.deg2rad(lon), axis=-1))
    lon -= 360 * np.floor((lon.mean(axis=-1, keepdims=True) + 180) / 360)
    return np.stack((lon, lat, np.zeros_like(lon)), -1)


def geographic_domain(lon, lat, valid):
    """Detect longitude coverage using polygon intervals on a circular axis."""
    x = np.rad2deg(np.unwrap(np.deg2rad(lon[valid]), axis=-1))
    if not len(x):
        return dict(bounds=[-180, 180, -90, 90], periodic=False)
    x -= 360 * np.floor((x.mean(axis=-1, keepdims=True) + 180) / 360)
    lo, hi = x.min(-1), x.max(-1)
    # Merge projected intervals, splitting those crossing the reference seam.
    a = (lo + 180) % 360
    b = a + hi - lo
    intervals = np.concatenate((np.column_stack((a, np.minimum(b, 360))),
                                np.column_stack((np.zeros(np.count_nonzero(b > 360)), b[b > 360] - 360))))
    intervals = intervals[np.argsort(intervals[:, 0])]
    end = 0.0
    covered = 0.0
    for start, stop in intervals:
        covered += max(0.0, stop - max(start, end))
        end = max(end, stop)
    periodic = bool(covered >= 359.999)
    ymin, ymax = float(np.min(lat[valid])), float(np.max(lat[valid]))
    return dict(bounds=[-180, 180, -90, 90] if periodic else [float(lo.min()), float(hi.max()), ymin, ymax], periodic=periodic)


def split_coastline(lon, lat):
    """Split a finite polyline at the seam, preserving crossing segments."""
    lon = (np.asarray(lon, dtype=float) + 180) % 360 - 180
    lat = np.asarray(lat, dtype=float)
    if len(lon) < 2:
        return []
    paths = []
    current = [(lon[0], lat[0])]
    for a, b, ya, yb in zip(lon[:-1], lon[1:], lat[:-1], lat[1:]):
        delta = b - a
        if abs(delta) > 180:
            edge = 180.0 if delta < 0 else -180.0
            unwrapped = b + 2 * edge
            fraction = (edge - a) / (unwrapped - a)
            crossing = ya + fraction * (yb - ya)
            current.append((edge, crossing))
            paths.append(current)
            current = [(-edge, crossing)]
        current.append((b, yb))
    paths.append(current)
    # Do not re-normalize these paths: the explicit +180 endpoint matters.
    return [np.column_stack((path, np.zeros(len(path)))).tolist()
            for path in paths if len(path) >= 2]



def spherical_graticule():
    """Generate unit-sphere graticule paths at 30-degree intervals.

    Sample each curve every degree and close parallels exactly.
    """
    paths = []
    latitudes = np.arange(-90, 91, dtype=float)
    for longitude in range(-180, 180, 30):
        paths.append(compute_projection(
            np.full_like(latitudes, longitude), latitudes, 'sphere').tolist())

    longitudes = np.arange(-180, 180, dtype=float)
    for latitude in range(-60, 61, 30):
        points = compute_projection(
            longitudes, np.full_like(longitudes, latitude), 'sphere')
        paths.append(np.concatenate((points, points[:1]), axis=0).tolist())
    return paths
