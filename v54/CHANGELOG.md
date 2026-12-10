## v54

- Reveal the PNG export button only in the upper-right corner of the viewport.

## v53

- Export PNG with white margins, dynamically sized metadata and a hover-only camera button.

## v52

- Add PNG export of the current view with geographic labels, metadata and colorbar.

## v51

- Add CF-weighted @DIN and @AVE; share Markdown calculation help and simplify level controls.

## v50

- Preserve source long names without generated reduction, selection or masking suffixes.

## v49

- Infer calculated variable metadata conservatively from the expression AST; show proposed metadata in Estimate.

## v48

- Show concise calculation errors in Status and retain Python tracebacks in the browser console.

## v47

- Add an optional non-pickable background sphere with adjustable radius and independent color in spherical projection.
- Add explicit tests for Ferret comparison and logical operators.

## v46

- Unify calculations in a single LET-only panel and Python evaluator. Remove temporary var assignments.
- Estimate source reads and decoded data per horizontal frame before defining variables.

## v45

- Add lazy calculated variables with Ferret-style LET, conditional expressions, implicit missing values, named-dimension broadcasting and streaming reductions.
- Reject name collisions, circular and forward references; protect dependencies on deletion.

## v44

- Replace the opaque globe and global mesh dilation with camera clipping through the globe center in spherical projection.
- Preserve unit-sphere geometry and reject rear-hemisphere picks.

## v43

- Add asynchronous THREDDS catalog and OPeNDAP DDS availability checks with a 10-second timeout per request and explicit Status errors.

## v42

- Upgrade Pyodide to 314.0.8.
- Add THREDDS catalog XML resolution and DAP2 URL drop support.
- Add lazy PyDAP adapter with CF mask/scale handling and coordinate caching.
- Preserve scalar-only animation updates when topology and mask match.

# NetCDF CF Web Viewer — prototype

Run `python -m http.server 8000` here, then open http://localhost:8000. Internet access is required for CDN runtimes. Local files are not uploaded. Based on the VTK_Mapper geometry approach by Patrick Brockmann (CEA/LSCE), CeCILL: https://www.cecill.info/ ; upstream https://github.com/PBrockmann/VTK_Mapper .

Supports geographic rectilinear axes (midpoint bounds fallback), curvilinear and generic polygon grids with explicit CF bounds; extra dimensions are selected by zero-based index. No regridding. Spherical mapping uses the upstream unit-sphere equations, without rounding. Parallel camera. Linear mode unwraps individual polygons but does not clip the map seam. Missing cells omitted. No UGRID connectivity, rotated pole conversion, coastlines, isolines or progressive file access yet. Entire local file is copied into MEMFS. The geometry is rebuilt for each slice. CDN VTK bundle is unpinned, matching the earlier sphere demo. Browser integration not tested; typed array and VTK method exposure require validation. Errors are displayed in the sidebar and console.

## Version 2

Fixed 1000 x 720 CSS canvas; horizontal scrolling on narrow screens. Independent boundary actor with a small geometric depth offset. Browser rendering has not been tested.

## Version 3

An opaque unit-radius globe masks rear-facing cells in missing-data areas. The spherical mesh is lifted uniformly by a factor derived from the largest cell chord depth; boundary lines follow the lifted mesh. The globe is hidden in linear mode. Canvas and VTK viewport sizes are synchronized before rendering and after initialization, with a ResizeObserver for later changes. Browser integration remains untested.

## Version 4

The canvas is isolated in a fixed-size viewport. VTK manages its drawing buffer. The canvas ResizeObserver has been removed to avoid resize feedback. The opaque globe and independent cell boundary actor are unchanged. Browser rendering still requires validation.

## Version 5: responsive viewport

The page fills the browser window. The canvas is absolutely positioned inside a size-contained grid area. A fixed-height footer prevents metadata changes from resizing the viewport. The sidebar scrolls independently. A ResizeObserver watches the viewport, not the canvas. Python modules and mesh actors are unchanged.

## Version 6
Bootstrap 5.3.3, planar image interaction, optional VTK_Mapper coastlines fetched from GitHub, and Nicopal palettes installed via micropip. Internet access is required for these dependencies. Nicopal by Nicolas Tharaud: https://github.com/nicolastharaud/Nicopal. Coastlines: https://github.com/PBrockmann/VTK_Mapper. Browser integration has not been tested.

## Local coastlines

Copy the two original NetCDF coastline files from VTK_Mapper into `continents/` at the project root:

- `earth_continents.nc`
- `earth_continents_detailed.nc`

The viewer fetches only local coastline URLs. No download script is required.

## Version 8

The status box displays only the latest message, replacing the previous one. The responsive viewport and VTK pipeline are unchanged.

## Version 9
Nicopal precedes VTK in the palette selector. Time and vertical sliders remain visible and are disabled when absent; extra dimensions retain their own sliders. CF metadata and common dimension names identify time and vertical axes. Startup locks the controls, file drop and VTK interactions until initialization completes. Optional palette failures retain the existing fallback behavior.

Coastlines now use `../continents/`, shared by sibling viewer directories. Serve the parent directory with `python -m http.server 8000`, then open `http://localhost:8000/NetCDF_CF_Web_Viewer_v9/`. No coastline files are duplicated.

## Version 10
Bootstrap color pickers control coastlines, cell boundaries and renderer background (default #303030). Colors persist across mesh rebuilds and coastline resolution changes during the session. Changes update existing actors without resetting the camera. The shared coastline directory and dimension handling are unchanged.

## Version 11
Default background #606060. Drag the sidebar separator (or use arrow keys when focused) to resize the controls. Dimension labels and the legend title show one-based indices and coordinate values with units; CF time coordinates are decoded with netCDF4.num2date and their calendar. Missing coordinates show indices only. The footer has a fixed height to preserve viewport stability.

## Version 12

- Independent collapsible Dimensions and Controls panels, open by default.
- Removed the interaction hint; VTK shortcuts remain available.
- Unified the initial viewport and renderer background; reveal the canvas after its initial renders.

## Version 13

- Status is displayed above Variable, outside the disabled fieldset.
- Dimensions starts open; Controls starts collapsed.

### Version 14

Keep the CSS background visible until the first data scene is rendered. Reapply the background after OpenGL initialization and before rendering the data scene. Disable sRGB framebuffer conversion when exposed by VTK.

## Version 15

- Time player: Play/Pause, loop and target frame rate. Actual speed depends on reading and rendering time.
- Reuse the VTK mesh when variable, projection and valid-cell mask are unchanged; update only cell scalars. A changed mask rebuilds geometry.
- Levels: automatic continuous, manual continuous, or discrete with min/max/delta. Apply commits settings. Outliers saturate. Discrete classes use display-only bin indices, retaining original values in memory. Up to 1024 classes; the final class may be shorter. Manual levels persist across slices and reset on variable/file change.

## Version 16

- Time and vertical dimensions have independent player controls (one active player at a time). Once stops at the endpoint; Loop wraps; Loop back reverses direction at each endpoint without repeating it.
- Palette and reverse palette controls are now in Levels / Colors.
- Automatic levels use the valid values of the current slice; constant slices receive a small symmetric range expansion.

## V17

Default discrete levels cover the first displayed slice with readable decimal steps near 20 classes. The range remains fixed until a variable/file change or manual Apply levels. Palette events are isolated from VTK shortcuts and unchanged selections do not rebuild the LUT. Default sidebar width: 340 px. American English spelling.

## Version 19

Default discrete bounds are rounded inward to multiples of the selected decimal step, targeting about 20 classes. Values outside the range saturate. If no valid inward interval exists, use the data range. The page header and browser title display v19.

## Version 20

- Continuous and Discrete scales only; Discrete is the startup default. Auto levels immediately recalculates and applies levels from the current slice. Continuous uses exact valid extrema; Discrete uses inward rounded bounds and about 20 classes. The selected scale persists across variables, with fresh bounds.
- The colorbar title uses long_name [variable_name], or the variable name alone.
- A full-page startup overlay and inert application block interactions until resources are ready. Startup failures remain visible and require a page reload. Optional palette failures retain the existing fallback behavior.

## Version 21

- Left-align the variable title and display each dimension on its own line. The fixed-height metadata area scrolls when necessary, preserving viewport stability.

## Version 22

Playback keeps controls visually stable, updates existing axis labels, and reuses the lookup table and legend for unchanged geometry. The current variable grid and geographic validity mask are cached; data slices are still read on demand. No operations engine or data-cube cache is introduced. Browser performance remains to be measured.

## v23 — Operations

Operations are non-destructive and evaluated from the original variable. Use
`var = var + 273.15`, `var = var[z=@max]`, `var = var[t=@var]` or multiple
reductions such as `var = var[z=@max, t=@ave]`. Supported reductions: min,
max, ave, sum, var, std. Means are unweighted and variance is population
variance. Missing values are ignored; all-missing cells remain missing.
Output units can be supplied manually; transformed units are otherwise blank.
Estimate reports decoded float64 volume and approximate temporary workspace
per displayed result, excluding file storage, geometry and runtime overhead.
Confirmation is requested above 0.5 GB decoded volume, 0.25 GB workspace or
100 slices. Reductions stream horizontal slices and do not cache full cubes.
Calculations run on the main thread and can temporarily block the browser.
Reset restores the original variable. Changing variable or file resets operations.

## v24 — Ferret-style multiple reductions

Multiple reductions must be comma-separated inside a single pair of brackets and are evaluated left to right.
Example: `var = var[t=@max, z=@ave]`. Axis aliases and reduction operators
are case insensitive. Missing or ambiguous axes, duplicate reductions,
unknown operators and constant division by zero are rejected before data reads.
The estimate shows reduction order; confirmation is required at 100 slices or
above the existing volume/workspace thresholds. Estimates are per output frame.
Unreduced dimension indices are preserved on Apply. Reduced sliders remain
visible but disabled. Failed calculations restore previous operation settings;
rendering failures may still require a refresh. No new representation modes.
Reductions remain unweighted and stream horizontal slices on the main thread.
Run `python -m unittest discover -s tests` for parser and reducer tests (NumPy).

## v25 — Interface refinements

- Light gray cell boundaries (#B0B0B0).
- Concise operation errors in Status; full diagnostics in the browser console.
- Reserved single-line filename area with an initial underscore and a tooltip for long names.

## v26 — Controls and estimate status

Cell boundaries and their color picker are first in Controls. Operation estimates are displayed in the fixed-height, vertically scrollable Status area, with one item per line. The heavy-operation confirmation retains the complete estimate. No calculation or rendering changes.

## v27 — Clear status

A small close button clears the current Status message and resets its scroll position without changing the layout, stopping playback, or altering any calculation.

## v28 — Scalar axis selections

`var = var[t=@max,k=1]`, `var = var[z=36]`, `var = var[l=12]`,
`var = var[t=120]`. K/L are one-based vertical/time indices; Z/T are
numeric coordinates in native CF units. Bounds take precedence; otherwise
nearest coordinate within the coordinate range is selected. Shared bounds
are resolved by nearest center, then first index. No interpolation or ranges.
Scalar selections are pushed into netCDF reads before streaming reductions.
Duplicate axes (including aliases) are rejected. Selected sliders are locked.

## Version 29

Shift + left click selects a cell using vtkCellPicker when exposed by the WASM bundle. The status shows the displayed scalar, original one-based grid indices and CF coordinate centers, plus current extra dimensions. The selected cell is outlined in yellow and tracked across slices, including changing masks. The footer reserves four metadata lines; header has left padding. Browser picking API and rendering require integration testing.

## Version 30

Status is vertically resizable, with its heading and clear button outside the bordered message area. Operations help is moved to a dedicated English modal dialog. The selected-cell outline uses a larger geometric depth offset than ordinary cell boundaries (three times the normal offset), retaining globe occlusion. Browser rendering and depth ordering still require validation.

## v32 — Coastline seam and geographic labels

Linear coastline segments crossing the antimeridian are split at interpolated matching endpoints. Periodic actors and spherical geometry are unchanged. Only Simple and Detailed coastline files are required. Geographic SVG labels use 14 px semibold white text with a dark halo, longer ticks and wider horizontal spacing. Browser rendering remains to be tested.

## v33 — Coastline filename

The Simple coastline now loads `earth_continents.nc`.

## v34 — Status height

Reserve seven lines for cell picking details by default. Manual vertical resizing and scrolling remain available.

## v35 — Spherical globe actor

Add the opaque unit sphere to the renderer only in spherical projection. Remove it in linear projection, including from camera bounds.

## Version 36

Accept standalone T/Z reduction shorthand (for example `z=@max` or `t=@max`) in Estimate and Apply operation. Document the shorthand in Operations Help and README. Align the Help button with the Expression label and add spacing above the textarea.

- v36 revision: accept K/L aliases for all reductions and shorthand; reject duplicate physical dimensions; update Operations Help and README.

### v36 revision 2

- Bypass stale HTTP cache for Python modules and version the JavaScript entry point.
- Test compact reduction expressions without spaces for all four aliases.
- Include the underlying exception in Status for syntax errors.

## Version 37

Browser capability preflight before loading Pyodide or VTK; explicit missing API and runtime initialization diagnostics, advisory memory and touch/screen warnings. Correct README description of the generic `var` identifier. Mobile rendering not yet validated.

## Version 38

Add optional spherical graticules with 30° meridian and parallel spacing, sampled at 1° intervals. Reuse the existing Graticule checkbox and depth-tested, non-pickable VTK line actor. Linear graticules remain adaptive.

- v38 revision: generate spherical graticule geometry in Python using the shared geographic projection; cache unit-sphere paths at startup and scale them for VTK rendering.

## v39

- Explicitly center the opaque unit sphere and hide/remove it in linear projection.
- Remove stale overlays before camera fitting and center the initial spherical camera on the origin.

## v40

- Add a shared graticule color picker for linear and spherical projections; update the existing actor property without rebuilding geometry or resetting the camera.

## Version 41

Refresh the lookup table, mapper range and legend when automatic levels are recalculated on a reused mesh. Preserve fixed levels during animation. Report actual data extrema in Status.
