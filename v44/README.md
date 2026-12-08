# NetCDF CF Web Viewer

Interactive scientific visualization of CF-compliant NetCDF datasets directly in a web browser.

**Zero installation · Client-side processing · No data upload · No backend required**

Developed for the exploration of climate, oceanographic and other geoscientific datasets, the viewer combines Python running through [Pyodide](https://pyodide.org/) with [VTK WebAssembly](https://github.com/Kitware/vtk-wasm) for interactive rendering. It builds on the geometry approach of [VTK_Mapper](https://github.com/PBrockmann/VTK_Mapper).

## Launch the viewer

[Open NetCDF CF Web Viewer](https://pbrockmann.github.io/NetCDF_CF_Web_Viewer/).

Wait for initialization, then drag and drop a NetCDF file into the application and select a variable. No Python or VTK installation is required on the user's machine.

A browser compatibility check is performed at startup before loading the scientific libraries. Incompatible environments are reported, along with warnings about potential memory and screen size limitations.

## Features

- Geographic rectilinear, curvilinear and generic polygon grids, with CF coordinate bounds where required.
- Spherical rendering clips the rear hemisphere at the plane through the globe center; data vertices remain on the unit sphere.
- Linear and spherical geographic representations, interactive zoom and pan, and periodic longitude navigation for global grids.
- Coastlines with antimeridian continuity, geographic axes, optional graticules (adaptive in linear projection, fixed 30° spacing in spherical projection) and cell boundaries, with configurable overlay colors.
- Time and vertical dimension selection and animation, with CF coordinate labels and decoded dates.
- Continuous and discrete color scales, automatic or manual levels, and Nicopal and available VTK palettes.
- Cell picking with Shift + left click, displaying values and grid coordinates.
- Non-destructive Ferret-inspired arithmetic, scalar selections and dimension reductions.
- Automatic browser compatibility checks and explicit diagnostics for initialization failures.

## Screenshots

<img src="../captures/capture1.png" alt="NetCDF CF Web Viewer" width="600">

<img src="../captures/capture2.png" alt="NetCDF CF Web Viewer" width="600">

## Data operations

Expressions operate on the original selected variable, referred to as `var` regardless of its actual name.

Examples:

```text
var = var - 273.15
var = var[t=@ave]
var = var[t=@max,z=@ave]
var = var[t=@max,k=1]
var = var[z=36]
var = var[k=@max]
var = var[l=@ave]
z=@max
t=@ave
```

Supported reductions: `@min`, `@max`, `@ave`, `@sum`, `@var`, `@std`. Reductions are evaluated left to right, ignore missing values and are unweighted; variance is population variance. K/L select one-based vertical/time indices, while Z/T select numeric coordinates in native units. The Estimate control reports approximate processing requirements.

For dimension reductions, K and Z are equivalent, as are L and T. Standalone reductions such as `z=@max` or `k=@max` are also supported.

## Remote datasets (THREDDS / OPeNDAP)

Drop a THREDDS dataset catalog URL or a direct DAP2 URL onto the same drop zone as local files. Catalog URLs are resolved through the declared XML services; OPeNDAP access-form URLs ending in `.html` are normalized. The remote server must allow browser CORS requests. Catalog retrieval and the initial DDS availability check each have a 10-second timeout. HTTP, network/CORS and timeout errors are reported in Status. This check does not guarantee availability during subsequent PyDAP reads.

Pyodide 314.0.8 loads PyDAP 3.5.11 and pyodide-http 0.2.2 on first remote access. The read-only adapter in `python/dataset.py` exposes dimensions, attributes and NumPy slices to the existing viewer. Coordinates and bounds are cached; data slices are read on demand. Animation retains the existing mesh when the valid-cell mask is unchanged. Remote reductions may be slow and synchronous HTTP can block the interface. DAP2 only; arbitrary HTTP file URLs, authentication and DAP4 are not implemented. Packed-data equivalence and browser integration require validation against representative datasets.

## Architecture and privacy

Python handles NetCDF reading, CF metadata, grid geometry and data operations. VTK WebAssembly handles rendering and picking. JavaScript manages the interface, camera navigation and SVG geographic annotations. The application reads local datasets in browser memory without uploading them to a server. Internet access is required to load external runtime dependencies and resources.

## Deployment

The application consists of static files and can be hosted on GitHub Pages or another HTTP(S) server.

```text
NetCDF_CF_Web_Viewer/
├── README.md
├── LICENSE
├── index.html
├── captures/
│   ├── capture1.png
│   └── capture2.png
├── continents/
│   ├── earth_continents.nc
│   └── earth_continents_detailed.nc
└── v../
    ├── index.html
    ├── main.js
    ├── thredds.js
    ├── compatibility.js
    ├── navigation.js
    ├── geographicAxes.js
    ├── viewer.css
    ├── python/
    │   ├── grid.py
    │   ├── operations.py
    │   └── viewer.py
    └── tests/
```

Place the two coastline files in the shared `continents/` directory. The low-resolution file is the original `polysimple_earth_continents.nc` renamed to `earth_continents.nc`. Verify redistribution rights before publishing these datasets.

For local development, run the following command from the repository root:

```bash
python -m http.server 8000
```

Open <http://localhost:8000/>.

## Requirements and limitations

- A recent browser supporting WebAssembly and WebGL 2, with sufficient available memory.
- A compatibility check is performed at startup. Passing this check does not guarantee sufficient memory for processing large datasets.
- The application is primarily designed for desktop browsers. Mobile devices may have limited memory, graphics capabilities and interaction support.
- The complete input file is copied into the browser's virtual filesystem; large files may exceed browser memory limits.
- Reductions stream horizontal slices but may temporarily block the interface.
- UGRID connectivity and rotated-pole conversion are not currently supported. Isolines and isobands are planned, not implemented.
- VTK runtime URLs are not yet version-pinned; browser and hosting compatibility should be validated before production deployment.

## Credits

Patrick Brockmann — LSCE (Laboratoire des Sciences du Climat et de l’Environnement).

Built with [Pyodide](https://pyodide.org/), [VTK](https://vtk.org/), [NumPy](https://numpy.org/), [netCDF4-python](https://github.com/Unidata/netcdf4-python), [Bootstrap](https://getbootstrap.com/) and [Nicopal](https://github.com/nicolastharaud/Nicopal).

The redevelopment was assisted by ChatGPT, building on the original VTK_Mapper source code and expertise.

## License

The application is intended for distribution under the CeCILL Free Software License, version 2.1 (SPDX: `CECILL-2.1`). See [LICENSE](../LICENSE). Third-party libraries and datasets retain their respective licenses. The software is provided as is, subject to the warranty and liability limitations in the license.
