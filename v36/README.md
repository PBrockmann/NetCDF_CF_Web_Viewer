# NetCDF CF Web Viewer

Interactive scientific visualization of CF-compliant NetCDF datasets directly in a web browser.

**Zero installation · Client-side processing · No data upload · No backend required**

Developed for the exploration of climate, oceanographic and other geoscientific datasets, the viewer combines Python running through [Pyodide](https://pyodide.org/) with [VTK WebAssembly](https://github.com/Kitware/vtk-wasm) for interactive rendering. It builds on the geometry approach of [VTK_Mapper](https://github.com/PBrockmann/VTK_Mapper).

## Launch the viewer

[Open NetCDF CF Web Viewer](https://pbrockmann.github.io/NetCDF_CF_Web_Viewer/).

Wait for initialization, then drag and drop a NetCDF file into the application and select a variable. No Python or VTK installation is required on the user's machine.

## Screenshot

![NetCDF CF Web Viewer](../capture1.png)

## Features

- Geographic rectilinear, curvilinear and generic polygon grids, with CF coordinate bounds where required.
- Linear and spherical geographic representations, interactive zoom and pan, and periodic longitude navigation for global grids.
- Coastlines with antimeridian continuity, geographic axes, optional graticules and cell boundaries.
- Time and vertical dimension selection and animation, with CF coordinate labels and decoded dates.
- Continuous and discrete color scales, automatic or manual levels, and Nicopal and available VTK palettes.
- Cell picking with Shift + left click, displaying values and grid coordinates.
- Non-destructive Ferret-inspired arithmetic, scalar selections and dimension reductions.

## Data operations

Expressions operate on the original selected variable. Examples (replace `var` with the selected variable name):

```text
var = var - 273.15
var = var[t=@ave]
var = var[k=@max]
var = var[l=@max]
var = var[t=@max,z=@ave]
var = var[t=@max,k=1]
var = var[z=36]
```

For reductions, Z/K are equivalent vertical aliases and T/L are equivalent time aliases. Single reductions can also be entered as `z=@max`, `k=@max`, `t=@max` or `l=@max`. Supported reductions: `@min`, `@max`, `@ave`, `@sum`, `@var`, `@std`. Reductions are evaluated left to right, ignore missing values and are unweighted; variance is population variance. For scalar selections, K/L select one-based vertical/time indices, while Z/T select numeric coordinates in native units. The Estimate control reports approximate processing requirements.

## Architecture and privacy

Python handles NetCDF reading, CF metadata, grid geometry and data operations. VTK WebAssembly handles rendering and picking. JavaScript manages the interface, camera navigation and SVG geographic annotations. The application reads local datasets in browser memory without uploading them to a server. Internet access is required to load external runtime dependencies and resources.

## Deployment

The application consists of static files and can be hosted on GitHub Pages or another HTTP(S) server.

```text
NetCDF_CF_Web_Viewer/
├── README.md
├── LICENSE
├── capture1.png
├── continents/
│   ├── earth_continents.nc
│   └── earth_continents_detailed.nc
└── v36/
    ├── index.html
    ├── main.js
    ├── navigation.js
    ├── geographicAxes.js
    ├── viewer.css
    ├── python/
    └── tests/
```

Place the two coastline files in the shared `continents/` directory. The low-resolution file is the original `polysimple_earth_continents.nc` renamed to `earth_continents.nc`. Verify redistribution rights before publishing these datasets.

For local development, run the following command from the repository root:

```bash
python -m http.server 8000
```

Open <http://localhost:8000/v36/>. For GitHub Pages, select **Settings → Pages → Deploy from a branch**, then `main` and `/ (root)`.

## Requirements and limitations

- A recent browser supporting WebAssembly and WebGL, and sufficient available memory.
- The complete input file is copied into the browser's virtual filesystem; large files may exceed browser memory limits.
- Reductions stream horizontal slices but may temporarily block the interface.
- UGRID connectivity and rotated-pole conversion are not currently supported. Isolines and isobands are planned, not implemented.
- VTK runtime URLs are not yet version-pinned; browser and hosting compatibility should be validated before production deployment.

## Credits

Patrick Brockmann — LSCE (Laboratoire des Sciences du Climat et de l’Environnement).

Built with [Pyodide](https://pyodide.org/), [VTK](https://vtk.org/), [NumPy](https://numpy.org/), [netCDF4-python](https://github.com/Unidata/netcdf4-python), [Bootstrap](https://getbootstrap.com/) and [Nicopal](https://github.com/nicolastharaud/Nicopal).

## License

The application is intended for distribution under the CeCILL Free Software License, version 2.1 (SPDX: `CECILL-2.1`). See [LICENSE](LICENSE). Third-party libraries and datasets retain their respective licenses. The software is provided as is, subject to the warranty and liability limitations in the license.
