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
- Cells and Isobands representations, with shared mesh cleaning and duplicate polygon removal.
- GPU-based interpolated color rendering without explicit construction of isoband polygons.
- Reuse of cleaned mesh topology across variable changes and animations when the grid, projection and validity mask remain unchanged.
- Export the current view as a PNG image at native rendering resolution, including geographic axes, variable title, dimension information and colorbar, using the camera icon revealed when hovering over the upper-right corner of the viewport.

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

Define lazy calculated variables using Ferret-inspired `LET` expressions, including weighted averages (`@AVE`) and definite integrals (`@DIN`). The original dataset is never modified. See the [Calculations help](v69/docs/calculations.md), also displayed directly by the application's Help button.

## Cells and Isobands

Two representations are available for the same geographic mesh:

- **Cells** displays the original scalar values as piecewise constant colors on the retained cells.
- **Isobands** reconstructs a continuous field by averaging cell values at shared vertices and interpolating over explicitly triangulated polygons. Discrete color scales produce isobands, while continuous color scales produce smooth gradients.

Both representations share a mesh cleaning stage that detects redundant polygons, including potential halo cells, and merges coincident vertices. The native VTK duplicate polygon filter is used when available. Diagnostics report duplicate cells and conflicting scalar values.

In Isobands mode, mesh preparation and cell-to-point interpolation run on the CPU. The GPU interpolates texture coordinates across triangles and applies the color palette during rendering, without explicitly generating isoband polygons. The cleaned mesh and triangulated topology can be reused during animations and variable changes when the grid, projection and validity mask remain unchanged.

Isobands represent an interpolated field rather than the original cell values. Averaging may attenuate local extrema, and the reconstructed field depends on the triangulation. Cell picking reports the original value of the selected retained cell.

## Architecture and privacy

Python handles NetCDF and OPeNDAP reading, CF metadata, grid geometry and data operations. VTK WebAssembly handles rendering and picking. JavaScript manages the interface, camera navigation and SVG geographic annotations. Local and remote datasets share the same processing and visualization pipeline. The application reads local datasets in browser memory without uploading them to a server, and accesses remote datasets directly from their OPeNDAP endpoints.

All data processing and rendering take place in the browser. Internet access is required to load external runtime dependencies and resources and to access remote datasets.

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
- Mesh cleaning and Isobands preparation may temporarily block the interface on large grids, particularly when the validity mask changes.
- Isobands are rendered visually and are not available as explicit contour polygons for export.
- UGRID connectivity and rotated-pole conversion are not currently supported. Isolines are not implemented.
- VTK runtime URLs are not yet version-pinned; browser and hosting compatibility should be validated before production deployment.

## Credits

Patrick Brockmann — LSCE (Laboratoire des Sciences du Climat et de l’Environnement).

Built with [Pyodide](https://pyodide.org/), [VTK](https://vtk.org/), [NumPy](https://numpy.org/), [netCDF4-python](https://github.com/Unidata/netcdf4-python), [Bootstrap](https://getbootstrap.com/), [Nicopal](https://github.com/nicolastharaud/Nicopal), [PyDAP](https://www.pydap.org/) and [pyodide-http](https://github.com/koenvo/pyodide-http).

## License

The application is intended for distribution under the CeCILL Free Software License, version 2.1 (SPDX: `CECILL-2.1`). See [LICENSE](LICENSE). Third-party libraries and datasets retain their respective licenses. The software is provided as is, subject to the warranty and liability limitations in the license.
