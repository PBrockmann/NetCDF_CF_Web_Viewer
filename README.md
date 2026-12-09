# NetCDF CF Web Viewer

Interactive scientific visualization of CF-compliant NetCDF datasets directly in a web browser.

**Zero installation · Client-side processing · No data upload · No backend required**

Developed for the exploration of climate, oceanographic and other geoscientific datasets, the viewer combines Python running through [Pyodide](https://pyodide.org/) with [VTK WebAssembly](https://github.com/Kitware/vtk-wasm) for interactive rendering. It builds on the geometry approach of [VTK_Mapper](https://github.com/PBrockmann/VTK_Mapper).

## Launch the viewer

<a href="https://pbrockmann.github.io/NetCDF_CF_Web_Viewer/" target="_blank">Open NetCDF CF Web Viewer</a>

Wait for initialization, then drag and drop a local NetCDF file, a THREDDS catalog dataset link or an OPeNDAP dataset URL into the application and select a variable. No Python or VTK installation is required on the user's machine.

## Features

- Local NetCDF files and remote OPeNDAP (DAP2) datasets, including automatic resolution of THREDDS catalog links.
- Geographic rectilinear, curvilinear and generic polygon grids, with CF coordinate bounds where required.
- Linear and spherical geographic representations, interactive zoom and pan, and periodic longitude navigation for global grids.
- Camera-based hemispheric clipping in spherical projection, preserving the original grid geometry.
- Optional background sphere with adjustable radius and color for masked regions.
- Coastlines with antimeridian continuity, geographic axes, optional graticules and cell boundaries.
- Time and vertical dimension selection and animation, with CF coordinate labels and decoded dates.
- Continuous and discrete color scales, automatic or manual levels, and Nicopal and available VTK palettes.
- Cell picking with Shift + left click, displaying values and grid coordinates.
- Ferret-inspired calculated variables, multivariable arithmetic, conditional expressions, scalar selections and dimension reductions.

The redevelopment was assisted by ChatGPT, building on the original VTK_Mapper source code and expertise.

## Screenshots

<img src="captures/capture1.png" width="600">

<img src="captures/capture2.png" width="600">

<img src="captures/capture3.png" width="600">

## Data access

The viewer supports both local and remote NetCDF datasets through the same interface.

- Local NetCDF files are read using netCDF4-python.
- Remote OPeNDAP (DAP2) datasets are accessed using PyDAP.
- THREDDS catalog dataset links are automatically resolved to their corresponding OPeNDAP endpoints.

Simply drag and drop a file or a dataset URL into the viewer.

Remote datasets are accessed on demand without downloading the entire dataset. Geographic coordinates and cell bounds are cached, while data slices are retrieved as needed.

Remote server availability is checked before opening a dataset, with a timeout for the initial check and explicit error reporting.

## Calculations

The Calculations panel uses a Ferret-inspired `LET` syntax to define new variables from native or previously calculated dataset variables. The original dataset is never modified.

Examples:

```text
let temp_celsius = temp - 273.15
let temp_mean = temp[t=@ave]
let temp_max = temp[k=@max]
let temp_mean_max = temp[t=@max,z=@ave]
let temp_surface = temp[k=1]
let temp_level = temp[z=36]
let temp_anomaly = temp - temp[t=@ave]
let wind_speed = sqrt(u*u + v*v)
let precip_continentale = if phis GT 0 then precip*86400
```

Supported reductions: `@min`, `@max`, `@ave`, `@sum`, `@var`, `@std`. Reductions are evaluated left to right, ignore missing values and are unweighted; variance is population variance. K/L select one-based vertical/time indices, while Z/T select numeric coordinates in native units. For reductions, K and Z are equivalent, as are L and T. Use a single pair of brackets per variable reference, with comma-separated specifications.

Conditional expressions support `IF ... THEN ... ELSE ...`, comparisons (`GT`, `GE`, `LT`, `LE`, `EQ`, `NE`) and logical operators (`AND`, `OR`, `NOT`). An omitted `ELSE` means `MISSING`. Missing conditions also produce missing values.

Calculated variables appear in the variable selector with the `(calculated)` suffix and can be visualized and animated like native variables. Compatible geographic grids are required; dimensions are broadcast by name. No automatic regridding or interpolation is performed.

Long names and units are inferred automatically when the corresponding fields are left empty. Explicitly supplied metadata takes precedence. The original `long_name` is preserved for direct variable references, reductions, scalar selections and conditional masking when it can be inferred unambiguously, without adding operation-specific suffixes. Otherwise, the calculated variable name is used.

Units are preserved for scalar selections and reductions (`@min`, `@max`, `@ave`, `@sum`, `@std`), while `@var` squares the units. Conditional expressions inherit units from their result branches when unambiguous. Units are also inferred for supported arithmetic expressions when possible. Inference is conservative: ambiguous units are left empty, and no automatic unit conversion or equivalence checking is performed.

Definitions are evaluated on demand, without materializing the full multidimensional result. The Estimate control reports approximate source reads and decoded data volume per horizontal frame, together with the inferred or explicitly supplied long name and units. Reductions may be expensive, especially on remote datasets.

Each definition must use a new name. Native and calculated variables cannot be overwritten; circular and forward references are rejected. Delete dependent variables first. Calculated variables are retained for the current dataset session only.

Calculation errors are reported as concise messages in the Status panel. Full Python tracebacks remain available in the browser developer console for debugging.

## Architecture and privacy

Python handles NetCDF and OPeNDAP reading, CF metadata, grid geometry and data operations. VTK WebAssembly handles rendering and picking. JavaScript manages the interface, camera navigation and SVG geographic annotations. Local and remote datasets share the same processing and visualization pipeline. The application reads local datasets in browser memory without uploading them to a server, and accesses remote datasets directly from their OPeNDAP endpoints. All data processing and rendering take place in the browser. Internet access is required to load external runtime dependencies and resources and to access remote datasets.

## Deployment

The application consists of static files and can be hosted on GitHub Pages or another HTTP(S) server.

```bash
python -m http.server 8000
```

Open <http://localhost:8000/NetCDF_CF_Web_Viewer/>.

## Requirements and limitations

- A recent browser supporting WebAssembly and WebGL2, and sufficient available memory.
- The application is primarily designed for desktop browsers.
- The complete local input file is copied into the browser's virtual filesystem; large files may exceed browser memory limits.
- Remote data access currently supports OPeNDAP (DAP2). Remote servers must allow cross-origin requests (CORS).
- Remote data access and animation performance depend on server responsiveness and network bandwidth.
- Reductions stream horizontal slices but may temporarily block the interface.
- UGRID connectivity and rotated-pole conversion are not currently supported. Isolines and isobands are planned, not implemented.
- VTK runtime URLs are not yet version-pinned; browser and hosting compatibility should be validated before production deployment.

## Credits

Patrick Brockmann — LSCE (Laboratoire des Sciences du Climat et de l’Environnement).

Built with [Pyodide](https://pyodide.org/), [VTK](https://vtk.org/), [NumPy](https://numpy.org/), [netCDF4-python](https://github.com/Unidata/netcdf4-python), [Bootstrap](https://getbootstrap.com/), [Nicopal](https://github.com/nicolastharaud/Nicopal), [PyDAP](https://www.pydap.org/) and [pyodide-http](https://github.com/koenvo/pyodide-http).

## License

The application is intended for distribution under the CeCILL Free Software License, version 2.1 (SPDX: `CECILL-2.1`). See [LICENSE](LICENSE). Third-party libraries and datasets retain their respective licenses. The software is provided as is, subject to the warranty and liability limitations in the license.
