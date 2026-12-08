"""Read-only netCDF-like adapter for DAP2 datasets.

Only coordinate arrays are cached; data slices are requested on demand.
"""
import numpy as np


def decode_cf(raw, attributes):
    """Mask packed values before applying scale and offset."""
    a = np.ma.asarray(raw)
    data = np.asarray(a.data)
    mask = np.ma.getmaskarray(a).copy()
    unsigned = data.dtype.kind == 'i' and str(attributes.get('_Unsigned', '')).lower() == 'true'
    if unsigned:
        data = data.view(data.dtype.str.replace('i', 'u'))
    def packed(value):
        if unsigned:
            return np.asarray(value).astype(a.dtype).view(data.dtype)
        return np.asarray(value)
    for name in ('_FillValue', 'missing_value'):
        if name in attributes:
            for value in packed(attributes[name]).ravel():
                mask |= np.isnan(data) if np.issubdtype(type(value), np.floating) and np.isnan(value) else data == value
    limits = attributes.get('valid_range')
    low, high = (limits if limits is not None else (attributes.get('valid_min'), attributes.get('valid_max')))
    if low is not None:
        mask |= data < packed(low)
    if high is not None:
        mask |= data > packed(high)
    result = np.ma.array(data, mask=mask)
    if 'scale_factor' in attributes:
        result = result * attributes['scale_factor']
    if 'add_offset' in attributes:
        result = result + attributes['add_offset']
    return result


class RemoteVariable:
    def __init__(self, variable):
        self._variable = variable
        self.attributes = dict(variable.attributes)
        self.shape = tuple(variable.shape)
        self.dimensions = tuple(variable.dimensions)
        self.dtype = np.dtype(variable.dtype)
        self.ndim = len(self.shape)
        self._cached = None
        self.cache_coordinate = False

    def __getattr__(self, name):
        try:
            return self.attributes[name]
        except KeyError:
            raise AttributeError(name) from None

    def __getitem__(self, key):
        if self.cache_coordinate:
            if self._cached is None:
                self._cached = self._read(tuple(slice(None) for _ in self.shape))
            return self._cached[key]
        return self._read(key)

    def _read(self, key):
        # DAP2 retains singleton dimensions; explicitly restore NumPy indexing.
        if not isinstance(key, tuple):
            key = (key,)
        key += (slice(None),) * (self.ndim - len(key))
        request, squeeze, shape = [], [], []
        for axis, (index, size) in enumerate(zip(key, self.shape)):
            if isinstance(index, (int, np.integer)):
                index = int(index)
                if index < 0:
                    index += size
                if not 0 <= index < size:
                    raise IndexError(index)
                request.append(slice(index, index + 1))
                squeeze.append(axis)
                shape.append(1)
            else:
                start, stop, step = index.indices(size)
                request.append(slice(start, stop, step))
                shape.append(len(range(start, stop, step)))
        subset = self._variable[tuple(request)]
        raw = subset.data if not isinstance(subset, np.ndarray) else subset
        result = decode_cf(np.ma.asarray(raw).reshape(shape), self.attributes)
        return np.squeeze(result, axis=tuple(squeeze)) if squeeze else result


class RemoteDataset:
    def __init__(self, url):
        from pydap.client import open_url
        self._dataset = open_url(url, protocol='dap2')
        self.variables = {}
        self.dimensions = {}
        sizes = {}
        for name in self._dataset.keys():
            v = self._dataset[name]
            if not all(hasattr(v, attr) for attr in ('shape', 'dimensions', 'dtype')):
                continue
            wrapper = RemoteVariable(v)
            if len(wrapper.dimensions) != wrapper.ndim:
                raise ValueError(f'Unsupported DAP dimensions: {name}')
            self.variables[name] = wrapper
            for dim, size in zip(wrapper.dimensions, wrapper.shape):
                if dim in sizes and sizes[dim] != size:
                    raise ValueError(f'Inconsistent DAP dimension: {dim}')
                sizes[dim] = size
        self.dimensions = {name: range(size) for name, size in sizes.items()}
        coordinates = set(sizes)
        for name, v in self.variables.items():
            coordinates.update(str(v.attributes.get('coordinates', '')).split())
            if v.attributes.get('bounds'):
                coordinates.add(v.attributes['bounds'])
            if (name.lower() in ('lat', 'lon', 'latitude', 'longitude')
                    or v.attributes.get('standard_name') in ('latitude', 'longitude')
                    or str(v.attributes.get('units', '')).lower() in ('degrees_east', 'degrees_north', 'degree_east', 'degree_north', 'degrees_e', 'degrees_n', 'degree_e', 'degree_n', 'degreese', 'degreesn', 'degreee', 'degreen')):
                coordinates.add(name)
        for name in coordinates.intersection(self.variables):
            self.variables[name].cache_coordinate = True

    def close(self):
        self.variables.clear()
        self._dataset = None


def open_dataset(path):
    if path.startswith(('https://', 'http://')):
        return RemoteDataset(path)
    from netCDF4 import Dataset
    return Dataset(path)
