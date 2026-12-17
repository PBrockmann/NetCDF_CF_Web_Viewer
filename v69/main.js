import {uniqueCells} from './isobands.js';
import {saveView} from './exportView.js';
import {statusError, unwrapCalculation} from './errorReporting.js';
import {createBackgroundSphere} from './backgroundSphere.js';
import {installSphericalClipping, isFrontHemisphere} from './sphericalClipping.js';
import {resolveThreddsUrl, checkOpendap} from './thredds.js';
import {createNavigation} from './navigation.js';
import {updateAxes} from './geographicAxes.js';
const $ = id => document.getElementById(id);

let py, vtk, session, renderer, win, interactor;
let actor, boundaryActor, lastProjection;
let activeLut, coastActor, coastObjects = [], coastKey;
let sphericalGridPaths = [];
let cameraStyle, imageStyle;
let backgroundSphere;
const coastCache = new Map();
const palettes = new Map();
let resizeFrame = 0;
let viewportObserver;
let resizing = false;
let lastViewportWidth = 0;
let lastViewportHeight = 0;
let objects = [];
let variables = [];
let busy = false;
let ready = false;
let boundariesAdded = false;
let activeScalars, activePoly, activeMapper, rawValues;
let meshCellIds, retainedCells;
let representation = "cells";
let isobandPipeline = null;
let meshDiagnostics = null, totalCells = 0;
let lastMeshUpdate = null;

// Diagnostics must never interrupt the rendering pipeline.
function measured(read) {
    try { return read(); } catch (error) { console.warn('Mesh diagnostic:', error); return null; }
}
function scalarRange(values) {
    let lo = Infinity, hi = -Infinity;
    for (const v of values) { if (Number.isFinite(v)) { lo = Math.min(lo,v); hi = Math.max(hi,v); } }
    return [lo,hi];
}
function meshStatus() {
    if (!meshDiagnostics) return '';
    const d = meshDiagnostics;
    const fmt = v => v == null ? 'Unavailable' : String(v);
    const range = r => r && Number.isFinite(r[0]) && Number.isFinite(r[1]) ? r.map(v => v.toPrecision(7)).join(' … ') : 'Unavailable';
    const merged = d.before != null && d.after != null ? d.before - d.after : null;
    return [`Representation: ${isIsobands() ? "Isobands" : "Cells"}`,
        `Total cells: ${totalCells}`, `Valid cells: ${rawValues.length}`, `Displayed physical cells: ${meshCellIds.length}`,
        `Excluded cells (mask / coordinates): ${totalCells - rawValues.length}`,
        `Points before merge (unique cells): ${fmt(d.before)}`, `Points after merge: ${fmt(d.after)}`,
        `Merged points: ${fmt(merged)}${merged != null && d.before ? ` (${(100*merged/d.before).toFixed(2)}%)` : ''}`,
        'Merge tolerance: 1e-6 (absolute)',
        `Output polygons: ${fmt(d.polygons)}`,
        ...(d.cleanup ? [`Duplicate cells excluded: ${d.cleanup.duplicates}`, `Degenerate cells excluded: ${d.cleanup.degenerate}`, `Duplicate value conflicts: ${d.cleanup.conflicts}`, `Duplicate filter: ${d.filter}`] : []),
        ...(lastMeshUpdate ? [
            `Grid: ${lastMeshUpdate.grid_reused ? "reused" : "loaded"}`,
            `Topology: ${lastMeshUpdate.topology_reused ? "reused" : `rebuilt (${lastMeshUpdate.topology_reason})`}`,
            'Scalars: updated'
        ] : []),
        `Isoband topology cache: ${d.cached ? "enabled" : "native pipeline"}`,
        `Cell scalar range: ${range(scalarRange(rawValues))}`,
        `Point scalar range: ${range(d.range)}`,
        ...Object.entries(d.timings || {}).map(([name, ms]) => `${name}: ${ms.toFixed(2)} ms`),
        `Pipeline elapsed: ${d.ms.toFixed(2)} ms (excludes render)`].join('\n');
}
function publishMeshStatus() { const message = meshStatus(); if (message) log(message); }

const isIsobands = () => representation === "isobands";
let pickCoordinates, pickIndices, pickVertices, picked = null, pickObjects = [], pickActor;
let displayed = null;
let navigation, navigationKey, gridActor, gridObjects = [], gridKey = '';
const copies = new Map();
function removeActor(source) {
    renderer.removeActor(source);
    for (const copy of copies.get(source) || []) { renderer.removeActor(copy); copy.$delete(); }
    copies.delete(source);
}
function addActor(source, periodic = navigation?.periodic && lastProjection === 'linear') {
    renderer.addActor(source);
    if (!periodic || copies.has(source)) return;
    const replicas = [];
    for (const offset of [-360,360]) {
        const copy = vtk.vtkActor();
        copy.setMapper(source.getMapper());
        copy.setProperty(source.getProperty());
        copy.setPickable(source === actor ? 1 : 0);
        copy.setPosition(offset,0,0);
        renderer.addActor(copy); replicas.push(copy);
    }
    copies.set(source,replicas);
}
function setGrid(lines, spherical = false) {
    const key= spherical ? 'sphere' : JSON.stringify(lines);
    if(key===gridKey) return;
    gridKey=key;
    if(gridActor) renderer.removeActor(gridActor);
    for(const o of gridObjects.reverse()) o.$delete();
    gridObjects=[]; gridActor=null;
    if(!lines.length) return;
    const create=name=>{const o=vtk[name]();gridObjects.push(o);return o;};
    const points=create('vtkPoints'), cells=create('vtkCellArray'), xyz=[];
    // Spherical paths are sampled curves; planar paths are straight segments.
    const paths = spherical ? lines : lines.map(([x0,y0,x1,y1]) => [[x0,y0,.015],[x1,y1,.015]]);
    for (const path of paths) {
        cells.insertNextCell(path.length);
        for (const point of path) {
            cells.insertCellPoint(xyz.length / 3);
            if (spherical) {
                const radius = 1.002;
                xyz.push(...point.map(value => value * radius));
            } else xyz.push(...point);
        }
    }
    const array=session.typedArrayInterface.toVTKAoSArray(new Float32Array(xyz),3,'Graticule');gridObjects.push(array);points.setData(array);
    const poly=create('vtkPolyData');poly.setPoints(points);poly.setLines(cells);
    const mapper=create('vtkPolyDataMapper');mapper.setInputData(poly);mapper.scalarVisibilityOff();
    gridActor=create('vtkActor');gridActor.setMapper(mapper);gridActor.setPickable(0);
    const property=gridActor.getProperty();property.setColor(...pickerRGB('graticule-color'));property.setOpacity(.55);property.setAmbient(1);property.setDiffuse(0);
    renderer.addActor(gridActor);
}
function refreshAxes() {
    const linear=lastProjection==='linear' && !!navigation;
    $('linear-options').hidden=!linear;
    $('graticule-option').hidden=!lastProjection;
    const svg=$('geographic-overlay');
    if (!linear) {
        svg.replaceChildren();
        if (lastProjection === 'sphere' && $('graticule').checked) {
            // Reuse the actor until the projection changes.
            if (gridKey !== 'sphere') {
                setGrid(sphericalGridPaths, true);
                renderer.resetCameraClippingRange();
            }
        } else setGrid([]);
        return;
    }
    updateAxes({navigation,canvas:$('vtk-canvas'),svg,axes:$('geo-axes').checked,graticule:$('graticule').checked,setGrid});
}


function clearPick() {
    if (pickActor) removeActor(pickActor);
    for (const object of pickObjects.reverse()) object.$delete();
    pickObjects = []; pickActor = null; picked = null;
}

function pickedIndex(flat) {
    // The compacted IDs are sorted in original NetCDF order.
    let lo = 0, hi = pickIndices.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (pickIndices[mid] < flat) lo = mid + 1; else hi = mid; }
    return pickIndices[lo] === flat && retainedCells.has(lo) ? lo : -1;
}

function highlightCell(id) {
    if (pickActor) removeActor(pickActor);
    for (const object of pickObjects.reverse()) object.$delete();
    pickObjects = []; pickActor = null;
    if (id < 0) return;
    const create = name => { const o = vtk[name](); pickObjects.push(o); return o; };
    const xyz = pickCoordinates.slice(id * pickVertices * 3, (id + 1) * pickVertices * 3);
    pickActor = createBoundaryActor(create, pickObjects, 1, pickVertices, lastProjection, xyz, 3);
    pickActor.getProperty().setColor(1, 1, 0);
    pickActor.getProperty().setLineWidth(3);
    addActor(pickActor);
}

function pickedStatus() {
    const id = pickedIndex(picked.flat);
    const c = picked.info;
    const lines = [`Variable: ${displayed.variable.name}`, `Value: ${id < 0 ? 'Masked' : Number(rawValues[id]).toPrecision(7)} ${displayed.units}`];
    if (c.longitude !== null) lines.push(`Longitude: ${c.longitude.toFixed(5)}°`);
    if (c.latitude !== null) lines.push(`Latitude: ${c.latitude.toFixed(5)}°`);
    lines.push(c.dimensions.map((d,i) => `${c.indices.length === 2 ? ['J','I'][i] : d}=${c.indices[i]}`).join(', '));
    for (const a of displayed.variable.axes) {
        const key = a.kind === 'time' ? 'L' : a.kind === 'vertical' ? 'K' : a.name;
        lines.push(`${key}: ${displayed.reduced.includes(a.name) ? 'Reduced' : axisDescription(a, displayed.selected[a.name] ?? displayed.indices[a.name] ?? 0)}`);
    }
    log(lines.join('\n'));
}

async function pickCell(event) {
    if (busy || resizing || !displayed || !actor || !pickIndices) return;
    busy = true;
    let picker;
    try {
        if (typeof vtk.vtkCellPicker !== 'function') throw Error('Cell picker unavailable in this VTK.wasm build');
        picker = vtk.vtkCellPicker();
        picker.setTolerance(0.00001);
        const canvas = $('vtk-canvas'), rect = canvas.getBoundingClientRect();
        const x = (event.clientX - rect.left) * canvas.width / rect.width;
        const y = canvas.height - 1 - (event.clientY - rect.top) * canvas.height / rect.height;
        await picker.pick(x, y, 0, renderer);
        let id = Number(picker.getCellId());
        if (id >= 0 && isIsobands()) {
            const ids = (isobandPipeline.triangles || isobandPipeline.triangle.getOutput()).getCellData().getArray("OriginalCellId");
            if (!ids) throw Error("Original cell IDs unavailable");
            id = Number(typeof ids.getTuple1 === "function" ? ids.getTuple1(id) : ids.getValue(id));
            if (!Number.isInteger(id)) throw Error("Invalid original cell ID");
        }
        if (id >= 0 && !isIsobands()) id = meshCellIds[id] ?? -1;
        if (id < 0 || id >= pickIndices.length) { clearPick(); log('No cell selected'); await win.render(); return; }
        // Reject picks behind the same central plane used for rendering.
        if (lastProjection === 'sphere' && !isFrontHemisphere(renderer.getActiveCamera(), picker.getPickPosition())) {
            clearPick(); log('No cell selected'); await win.render(); return;
        }
        const flat = pickIndices[id];
        py.globals.set('pick_name', displayed.variable.name);
        py.globals.set('pick_flat', flat);
        const info = JSON.parse(await py.runPythonAsync('picked_cell(pick_name, pick_flat)'));
        picked = {flat, info, name: displayed.variable.name};
        highlightCell(id); pickedStatus(); await win.render();
    } catch (error) { log('Picking unavailable: ' + error.message); console.error(error); }
    finally { if (picker) picker.$delete(); busy = false; scheduleCanvasResize(); }
}

let levelSettings = { mode: 'discrete', pending: true };
let renderedPaletteKey = '';
let activePlayer = null, playGeneration = 0;
let geometryChanged = false;
let frameBusy = false;
const colors = [
    [49, 54, 149], [116, 173, 209], [255, 255, 191],
    [244, 109, 67], [165, 0, 38]
];

// Display only the latest status message.
function log(message) {
    $('status').textContent = message;
    $('status').scrollTop = 0;
    if (!ready) $('startup-status').textContent = message;
}

async function processingStage(message) {
    log(message + '…');
    $('processing-status').textContent = message + '…';
    $('processing-overlay').hidden = false;
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
}
function endProcessing() { $('processing-overlay').hidden = true; }

function report(error) {
    log(statusError(error));
    console.error(error.pythonTraceback ?? error);
}

// Convert an HTML color picker value to normalized VTK RGB components.
function pickerRGB(id) {
    const hex = $(id).value;
    return [1, 3, 5].map(offset =>
        parseInt(hex.slice(offset, offset + 2), 16) / 255
    );
}

// Use the same color for the HTML placeholder and the VTK renderer.
function applyBackground() {
    const color = $('background-color').value;
    $('viewport').style.backgroundColor = color;
    renderer.setBackground(...pickerRGB('background-color'));
    if (typeof renderer.setBackground2 === 'function') {
        renderer.setBackground2(...pickerRGB('background-color'));
    }
    if (typeof renderer.gradientBackgroundOff === 'function') {
        renderer.gradientBackgroundOff();
    }
}

// Keep the sphere independent of the data mesh and camera navigation.
function updateBackgroundSphere(projection = lastProjection) {
    const spherical = projection === 'sphere';
    const enabled = $('background-sphere').checked;
    $('sphere-options').hidden = !spherical;
    $('sphere-radius').disabled = !enabled;
    $('sphere-color').disabled = !enabled;
    backgroundSphere?.(projection, enabled, Number($('sphere-radius').value), pickerRGB('sphere-color'));
}

// Update existing actors without rebuilding geometry or resetting the camera.
async function updateDisplayColors() {
    if (!renderer || !win) return;
    applyBackground();
    if (coastActor) coastActor.getProperty().setColor(...pickerRGB('coast-color'));
    if (boundaryActor) boundaryActor.getProperty().setColor(...pickerRGB('bounds-color'));
    if (gridActor) gridActor.getProperty().setColor(...pickerRGB('graticule-color'));
    await win.render();
}

// Add or remove the independent boundary actor, without rebuilding the mesh.
function updateBoundaries() {
    if (!boundaryActor) return;
    if ($('edges').checked && !boundariesAdded) {
        addActor(boundaryActor);
        boundariesAdded = true;
    } else if (!$('edges').checked && boundariesAdded) {
        removeActor(boundaryActor);
        boundariesAdded = false;
    }
}

// Read the container, never the canvas: its size is independent of VTK.
function synchronizeCanvas() {
    const viewport = $('viewport');
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;

    if (width <= 0 || height <= 0) return false;

    const canvas = $('vtk-canvas');
    if (canvas.width === width && canvas.height === height &&
        lastViewportWidth === width && lastViewportHeight === height) {
        return false;
    }

    // VTK owns the drawing buffer. Do not assign canvas.width/height.
    win.setSize(width, height);
    lastViewportWidth = width;
    lastViewportHeight = height;
    return true;
}

// Coalesce layout changes and defer them while a mesh is being replaced.
function scheduleCanvasResize() {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(async () => {
        if (!ready || busy || resizing) return;
        resizing = true;
        try {
            if (synchronizeCanvas()) { if(lastProjection==='linear') navigation.resize(); await win.render(); }
        } catch (error) {
            report(error);
        } finally {
            resizing = false;
        }
    });
}

// Keep original scalar values separate from the display mapping.
function dataRange(values) {
    let lo = Infinity, hi = -Infinity;
    for (const value of values) {
        if (!Number.isFinite(value)) continue;
        lo = Math.min(lo, value);
        hi = Math.max(hi, value);
    }
    if (!Number.isFinite(lo)) return [0, 1];
    if (lo === hi) {
        const delta = Math.max(1, Math.abs(lo)) * 1e-6;
        lo -= delta;
        hi += delta;
    }
    return [lo, hi];
}

// Choose a readable decimal step close to twenty classes, rounding bounds inward.
function initializeLevels(values) {
    if (!levelSettings.pending) return;
    const [min, max] = dataRange(values);
    if (levelSettings.mode === 'continuous') {
        levelSettings = { mode: 'continuous', lo: min, hi: max };
        $('level-min').value = min;
        $('level-max').value = max;
        levelInputs();
        return;
    }
    const target = (max - min) / 20;
    const power = Math.pow(10, Math.floor(Math.log10(target)));
    const candidates = [0.5, 1, 2, 2.5, 5, 10, 20].map(v => v * power);
    const options = candidates.map(delta => {
        const lo = Number((Math.ceil(min / delta - 1e-10) * delta).toPrecision(14));
        const hi = Number((Math.floor(max / delta + 1e-10) * delta).toPrecision(14));
        return { mode: 'discrete', lo, hi, delta, count: Math.round((hi - lo) / delta) };
    }).filter(option => option.count > 0 && option.hi > option.lo);
    if (!options.length) {
        options.push({ mode: 'discrete', lo: min, hi: max, delta: target, count: 20 });
    }
    levelSettings = options.reduce((a, b) => Math.abs(b.count - 20) < Math.abs(a.count - 20) ? b : a);
    for (const [id, value] of [['min', levelSettings.lo], ['max', levelSettings.hi], ['delta', levelSettings.delta]]) {
        $('level-' + id).value = Number(value.toPrecision(14));
    }
    levelInputs();
}

function displayRange(values) {
    return [levelSettings.lo, levelSettings.hi];
}

function paletteColor(stops, fraction) {
    const t = fraction * (stops.length - 1);
    const k = Math.min(stops.length - 2, Math.floor(t));
    return stops[k].map((x, j) =>
        (x * (1 - (t - k)) + stops[k + 1][j] * (t - k)) / 255);
}

function applyPalette(lut, values = rawValues) {
    renderedPaletteKey = `${$('palette').value}:${$('reverse').checked}`;
    const source = palettes.get($('palette').value) || colors;
    const stops = $('reverse').checked ? [...source].reverse() : source;
    const [lo, hi] = displayRange(values);
    const discrete = levelSettings.mode === 'discrete';
    const count = discrete ? levelSettings.count : 256;
    lut.setNumberOfTableValues(count);
    lut.setTableRange(discrete ? 0 : lo, discrete ? count : hi);
    lut.build();
    const css = [];
    for (let i = 0; i < count; i++) {
        const rgb = paletteColor(stops, count === 1 ? 0.5 : i / (count - 1));
        lut.setTableValue(i, ...rgb, 1);
        if (discrete) {
            const start = 100 * i * levelSettings.delta / (hi - lo);
            const end = Math.min(100, 100 * (i + 1) * levelSettings.delta / (hi - lo));
            css.push(`rgb(${rgb.map(x => Math.round(x * 255)).join(',')}) ${start}% ${end}%`);
        }
    }
    lut.modified();
    $('legend').style.background = discrete && count === 1 ? `rgb(${paletteColor(stops, 0.5).map(x => Math.round(x * 255)).join(',')})` : `linear-gradient(to right, ${discrete ? css.join(',') : stops.map(c => `rgb(${c.join(',')})`).join(',')})`;
    $('min').textContent = lo.toPrecision(5);
    $('max').textContent = hi.toPrecision(5);
    $('legend').title = discrete ? `Class width: ${levelSettings.delta}; ${count} classes` : '';
    const ticks = $('level-ticks');
    ticks.replaceChildren();
    if (discrete) {
        // Limit labels, not classes, to avoid overlapping text.
        const stride = Math.max(1, Math.ceil(count / 8));
        for (let i = stride; i < count; i += stride) {
            if (i * levelSettings.delta / (hi - lo) > 0.94) continue;
            const tick = document.createElement('span');
            tick.style.left = `${100 * i * levelSettings.delta / (hi - lo)}%`;
            tick.textContent = Number((lo + i * levelSettings.delta).toPrecision(5));
            ticks.append(tick);
        }
    }
}

function mappedValues(values) {
    if (levelSettings.mode === 'continuous') return Float32Array.from(values, v => Math.max(levelSettings.lo, Math.min(levelSettings.hi, v)));
    const { lo, delta, count } = levelSettings;
    // Map to bin centres; the final bin may be narrower than delta.
    return Float32Array.from(values, v => Math.max(0, Math.min(count - 1,
        Math.floor((v - lo) / delta))) + 0.5);
}

function createLookupTable(create, values) {
    const [lo, hi] = displayRange(values);
    const lut = create('vtkLookupTable');
    applyPalette(lut, values);
    return { lut, lo: levelSettings.mode === 'discrete' ? 0 : lo,
        hi: levelSettings.mode === 'discrete' ? levelSettings.count : hi };
}

// Prepare one physical mesh for both representations. OriginalCellId indexes
// the compact CF slice, not the cleaned VTK cell ordering.
function originalCellIds(poly, count) {
    const ids = poly.getCellData().getArray('OriginalCellId');
    if (!ids) throw Error('Original cell IDs unavailable after cleaning');
    return Int32Array.from({length: poly.getNumberOfCells()}, (_, i) => {
        const id = Number(typeof ids.getTuple1 === 'function' ? ids.getTuple1(i) : ids.getValue(i));
        if (!Number.isInteger(id) || id < 0 || id >= count) throw Error('Invalid original cell ID');
        return id;
    });
}

async function prepareMesh(create, fresh, xyz, values, n, projection) {
    if (!frameBusy) await processingStage('Removing duplicate cells');
    const started = performance.now();
    const cleanup = uniqueCells(xyz, values, n, projection);
    if (!cleanup.keep.length) throw Error('No valid unique polygons');
    const coordinates = new Float64Array(cleanup.keep.length*n*3);
    cleanup.keep.forEach((id, i) => coordinates.set(xyz.subarray(id*n*3,(id+1)*n*3),i*n*3));
    const poly = create('vtkPolyData'), points = create('vtkPoints'), cells = create('vtkCellArray');
    const coords = session.typedArrayInterface.toVTKAoSArray(coordinates,3,'Points');
    fresh.push(coords); points.setData(coords);
    for (let i=0;i<cleanup.keep.length;i++) {
        cells.insertNextCell(n);
        for (let j=0;j<n;j++) cells.insertCellPoint(i*n+j);
    }
    poly.setPoints(points); poly.setPolys(cells);
    const ids = session.typedArrayInterface.toVTKAoSArray(Float64Array.from(cleanup.keep),1,'OriginalCellId');
    fresh.push(ids); poly.getCellData().addArray(ids);
    const clean = create('vtkCleanPolyData');
    clean.setInputData(poly); clean.pointMergingOn(); clean.toleranceIsAbsoluteOn();
    clean.setAbsoluteTolerance(1e-6); clean.convertPolysToLinesOff?.(); clean.convertLinesToPointsOff?.();
    if (!frameBusy) await processingStage('Merging vertices');
    clean.update();
    let source = clean.getOutput(), filter = 'Geometric';
    try {
        const duplicate = create('vtkRemoveDuplicatePolys');
        duplicate.setInputConnection(clean.getOutputPort());
        if (!frameBusy) await processingStage('Removing duplicate polygons');
        duplicate.update(); source = duplicate.getOutput(); filter += ' + vtkRemoveDuplicatePolys';
    } catch (error) { console.warn('Native duplicate filter unavailable',error); }
    const cellIds = originalCellIds(source, values.length);
    if (!cellIds.length) throw Error('No polygons after cleaning');
    const cleaned = create('vtkPolyData'); cleaned.shallowCopy(source);
    const diagnostics = {before: poly.getNumberOfPoints(), after: cleaned.getNumberOfPoints(),
        polygons: cleaned.getNumberOfPolys(), cleanup, filter, cached: true, range: null,
        timings: {}, ms: performance.now()-started};
    return {cleaned, cellIds, diagnostics};
}

async function refreshIsobands() {
    const started = performance.now();
    const create = name => { const object = vtk[name](); objects.push(object); return object; };
    if (!isobandPipeline) {
        const input = create('vtkPolyData'); input.shallowCopy(activePoly);
        const c2p = create('vtkCellDataToPointData'); c2p.setInputData(input); c2p.setPassCellData(1);
        const triangle = create('vtkTriangleFilter'); triangle.setInputConnection(c2p.getOutputPort());
        triangle.passLinesOff?.(); triangle.passVertsOff?.();
        isobandPipeline = {input,c2p,triangle,scalars:null,triangles:null};
    }
    const p = isobandPipeline;
    const selected = Float32Array.from(meshCellIds, i => rawValues[i]);
    const values = levelSettings.mode === 'discrete' ? Float32Array.from(selected,v=>(v-levelSettings.lo)/levelSettings.delta) : selected;
    const next = session.typedArrayInterface.toVTKAoSArray(values,1,'IsobandValues');
    objects.push(next); p.input.getCellData().setScalars(next);
    if (p.scalars) { objects.splice(objects.indexOf(p.scalars),1); p.scalars.$delete(); }
    p.scalars=next; p.input.modified();
    if (!frameBusy) await processingStage('Interpolating cell data to vertices');
    p.c2p.update();
    if (!p.triangles && !p.cacheAttempted) {
        p.cacheAttempted=true;
        if (!frameBusy) await processingStage('Triangulating polygons');
        p.triangle.update();
        const output=p.triangle.getOutput();
        if (output.getNumberOfPoints() === p.input.getNumberOfPoints()) {
            p.triangles=create('vtkPolyData'); p.triangles.shallowCopy(output);
        }
    }
    if (p.triangles) {
        p.triangles.getPointData().setScalars(p.c2p.getOutput().getPointData().getScalars());
        p.triangles.modified(); activeMapper.setInputData(p.triangles);
    } else { p.triangle.update(); activeMapper.setInputConnection(p.triangle.getOutputPort()); }
    activeMapper.setScalarModeToUsePointData(); activeMapper.interpolateScalarsBeforeMappingOn();
    meshDiagnostics.range=measured(()=>{
        const r=Array.from(p.c2p.getOutput().getPointData().getScalars().getRange(0));
        return levelSettings.mode==='discrete'?r.map(v=>v*levelSettings.delta+levelSettings.lo):r;
    });
    meshDiagnostics.cached=Boolean(p.triangles);
    meshDiagnostics.polygons=(p.triangles||p.triangle.getOutput()).getNumberOfPolys();
    meshDiagnostics.ms=performance.now()-started;
}

function syncRepresentation() {
    for (const input of $('representation').querySelectorAll('input')) {
        input.checked = input.value === representation;
    }
}

async function changeRepresentation() {
    if (busy || !activePoly) { syncRepresentation(); return; }
    stopPlayback();
    busy = true;
    try {
        representation = $('representation').querySelector('input:checked').value;
        if (isIsobands()) { clearPick(); await refreshIsobands(); }
        else {
            activeMapper.setInputData(activePoly);
            activeMapper.setScalarModeToUseCellData();
            activeMapper.interpolateScalarsBeforeMappingOff();
            await refreshScalars(false);
        }
        await processingStage("Rendering");
        await win.render();
        publishMeshStatus();
    } catch (error) {
        activeMapper.setInputData(activePoly);
        activeMapper.setScalarModeToUseCellData();
        activeMapper.interpolateScalarsBeforeMappingOff();
        representation = 'cells'; syncRepresentation();
        await refreshScalars(false);
        await win.render();
        report(error);
    } finally { endProcessing(); busy = false; scheduleCanvasResize(); }
}

async function refreshScalars(refreshPalette = true) {
    if (isIsobands()) {
        await refreshIsobands();
        if (refreshPalette) {
            applyPalette(activeLut);
            const [lo, hi] = displayRange(rawValues);
            activeMapper.setScalarRange(levelSettings.mode === "discrete" ? 0 : lo, levelSettings.mode === "discrete" ? levelSettings.count : hi);
        }
        return;
    }
    meshDiagnostics.range = null;
    meshDiagnostics.polygons = activePoly.getNumberOfPolys();
    const values = mappedValues(Float32Array.from(meshCellIds, i => rawValues[i]));
    if (typeof activeScalars.setValue === 'function') {
        for (let i = 0; i < values.length; i++) activeScalars.setValue(i, values[i]);
        activeScalars.modified();
    } else {
        // Some WASM builds do not expose setValue. Replace only the scalar array.
        const next = session.typedArrayInterface.toVTKAoSArray(values, 1, 'Values');
        activePoly.getCellData().setScalars(next);
        objects.splice(objects.indexOf(activeScalars), 1, next);
        activeScalars.$delete();
        activeScalars = next;
    }
    activePoly.modified();
    if (!refreshPalette) return;
    applyPalette(activeLut);
    const [lo, hi] = displayRange(rawValues);
    activeMapper.setScalarRange(levelSettings.mode === 'discrete' ? 0 : lo,
        levelSettings.mode === 'discrete' ? levelSettings.count : hi);
}

window.updateScalars = async function(values) {
    rawValues = new Float32Array(values);
    const levelsChanged = levelSettings.pending;
    initializeLevels(rawValues);
    await refreshScalars(levelsChanged);
    await win.render();
};

function levelInputs() {
    const mode = $('level-mode').value;
    $('level-delta').disabled = mode !== 'discrete';
}

function resetLevels() {
    levelSettings = { mode: $('level-mode').value, pending: true };
    levelInputs();
}

// Recalculate and immediately apply levels using the current raw data slice.
async function autoLevels() {
    if (busy || !rawValues || !activeLut) return;
    stopPlayback();
    busy = true;
    try {
        levelSettings = { mode: $('level-mode').value, pending: true };
        initializeLevels(rawValues);
        await refreshScalars(true);
        await win.render();
        publishMeshStatus();
    } catch (error) { report(error); }
    finally { endProcessing(); busy = false; scheduleCanvasResize(); }
}

async function applyLevels() {
    if (busy || !rawValues) return;
    stopPlayback();
    const mode = $('level-mode').value;
    const lo = $('level-min').valueAsNumber, hi = $('level-max').valueAsNumber;
    const delta = $('level-delta').valueAsNumber;
    const count = Math.ceil((hi - lo) / delta - 1e-10);
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) {
        log('Levels: maximum must be greater than minimum.'); return;
    }
    if (mode === 'discrete' && (!Number.isFinite(delta) || delta <= 0 || count < 1 || count > 1024)) {
        log('Levels: choose a positive delta giving 1–1024 classes.'); return;
    }
    levelSettings = { mode, lo, hi, delta, count };
    busy = true;
    try { await refreshScalars(true); await win.render(); publishMeshStatus(); }
    catch (error) { report(error); }
    finally { endProcessing(); busy = false; scheduleCanvasResize(); }
}

// Read the actual VTK color schemes exposed by the WASM runtime.
function loadVTKPalettes() {
    if (typeof vtk.vtkColorSeries !== 'function') {
        log('vtkColorSeries is not exposed by this WASM build.');
        return;
    }
    const series = vtk.vtkColorSeries();
    const selected = $('palette').value;
    try {
        for (let i = 0; i < series.getNumberOfColorSchemes(); i++) {
            series.setColorScheme(i);
            const name = series.getColorSchemeName();
            const rgb = [];
            for (let j = 0; j < series.getNumberOfColors(); j++) {
                const color = series.getColor(j);
                rgb.push([0, 1, 2].map(k => Number(color[k] ?? color.get?.(k))));
            }
            if (rgb.length < 2 || !rgb.flat().every(Number.isFinite)) continue;
            const key = `VTK:${i}`;
            palettes.set(key, rgb);
            $('vtk-palettes').append(new Option(name, key));
        }
    } finally {
        series.$delete();
        $('palette').value = selected;
    }
    log(`VTK palettes: ${$('vtk-palettes').children.length}`);
}

// Nicopal is installed in Pyodide; no palette approximation is used.
async function loadPalettes() {
    await py.loadPackage(['micropip', 'matplotlib']);
    await py.runPythonAsync("import micropip\nawait micropip.install('nicopal')");
    const names = ['Arsenic','Boron','Carbon','Caesium','Chlorine','Iodine','Iridium','Krypton','Magnesium','Manganese','Neon','Nitrogen','Oxygen','Radium','Selenium','Silver','Tin','Uranium','Xenon','Zinc','Cobalt','Hydrogen','Iron','Mercury','Nickel','Osmium','Rubidium','Silicon','Sulfur','Vanadium','Lithium','Sodium'];
    py.globals.set('palette_names_json', JSON.stringify(names));
    const data = JSON.parse(await py.runPythonAsync(`
import json
import nicopal as ncp
json.dumps({name: [[int(h[i:i+2],16) for i in (1,3,5)] for h in ncp.pal_hex(name, N=256)] for name in json.loads(palette_names_json)})
`));
    const selected = $('palette').value;
    for (const [name, rgb] of Object.entries(data)) {
        palettes.set(name, rgb);
        $('nicopal-palettes').append(new Option(name, name));
    }
    $('palette').value = selected;
}

// Coastlines are fetched only on demand and cached in browser memory.
async function updateContinents() {
    if (coastActor) removeActor(coastActor);
    if (!$('continents').checked) return;
    const projection = $('projection').value;
    const filename = $('coastfile').value;
    const key = `${filename}:${projection}`;
    if (coastActor && coastKey === key) {
        addActor(coastActor);
        return;
    }
    if (!coastCache.has(filename)) {
        log(`Loading coastline: ${filename}`);
        const response = await fetch(`../continents/${filename}`);
        if (!response.ok) throw Error(`Cannot load ${filename}`);
        coastCache.set(filename, new Uint8Array(await response.arrayBuffer()));
    }
    py.FS.writeFile('/coast.nc', coastCache.get(filename));
    py.globals.set('coast_projection', projection);
    const paths = JSON.parse(await py.runPythonAsync('coastlines("/coast.nc", coast_projection)'));
    const fresh = [];
    const create = name => { const o = vtk[name](); fresh.push(o); return o; };
    const points = create('vtkPoints');
    const lines = create('vtkCellArray');
    const xyz = [];
    let index = 0;
    for (const path of paths) {
        lines.insertNextCell(path.length);
        for (const [x,y,z] of path) {
            const r = 1.002;
            xyz.push(...(projection === 'sphere' ? [x*r,y*r,z*r] : [x,y,0.01]));
            lines.insertCellPoint(index++);
        }
    }
    const array = session.typedArrayInterface.toVTKAoSArray(new Float32Array(xyz), 3, 'Coastlines');
    fresh.push(array);
    points.setData(array);
    const poly = create('vtkPolyData');
    poly.setPoints(points);
    poly.setLines(lines);
    const mapper = create('vtkPolyDataMapper');
    mapper.setInputData(poly);
    mapper.scalarVisibilityOff();
    const next = create('vtkActor');
    next.setMapper(mapper);
    next.setPickable(0);
    next.getProperty().setColor(...pickerRGB('coast-color'));
    next.getProperty().setAmbient(1);
    next.getProperty().setDiffuse(0);
    if (coastActor) removeActor(coastActor);
    for (const object of coastObjects.reverse()) object.$delete();
    coastObjects = fresh;
    coastActor = next;
    coastKey = key;
    if ($('continents').checked) addActor(coastActor);
}

function createBoundaryActor(create, fresh, count, n, projection, xyz, offsetMultiplier = 1) {
    // Closed polylines preserve native cell edges, not triangulation edges.
    const lines = create('vtkCellArray');
    for (let i = 0; i < count; i++) {
        lines.insertNextCell(n + 1);
        for (let j = 0; j < n; j++) {
            lines.insertCellPoint(i * n + j);
        }
        lines.insertCellPoint(i * n);
    }
    const poly = create('vtkPolyData');
    // Slight geometric offset prevents depth conflicts with the surface.
    const edgePoints = create('vtkPoints');
    const coordinates = new Float32Array(xyz);
    if (projection === 'sphere') {
        for (let i = 0; i < coordinates.length; i++) coordinates[i] *= 1 + 0.0001 * offsetMultiplier;
    } else {
        for (let i = 2; i < coordinates.length; i += 3) coordinates[i] += 0.001 * offsetMultiplier;
    }
    const array = session.typedArrayInterface.toVTKAoSArray(coordinates, 3, 'Boundary points');
    fresh.push(array);
    edgePoints.setData(array);
    poly.setPoints(edgePoints);
    poly.setLines(lines);
    const mapper = create('vtkPolyDataMapper');
    mapper.setInputData(poly);
    mapper.scalarVisibilityOff();
    const result = create('vtkActor');
    result.setMapper(mapper);
    const property = result.getProperty();
    property.setColor(...pickerRGB('bounds-color'));
    property.setAmbient(1);
    property.setDiffuse(0);
    property.setLineWidth(1);
    result.setPickable(0);
    return result;
}

// Entry point called by Python after CF grid extraction and projection.
window.drawMesh = async function (xyz, values, n, projection, originalIndices, domainJSON, cellCount) {
    totalCells = Number(cellCount);
    meshDiagnostics = null;
    const fresh = [];
    const create = name => {
        const object = vtk[name]();
        fresh.push(object);
        return object;
    };
    try {
        const tai = session.typedArrayInterface;
        const coordinates = new Float32Array(xyz);
        const prepared = await prepareMesh(create, fresh, new Float64Array(xyz), values, n, projection);
        const poly = prepared.cleaned;
        initializeLevels(values);
        const scalars = tai.toVTKAoSArray(mappedValues(Float32Array.from(prepared.cellIds, i => values[i])), 1, 'Values');
        fresh.push(scalars);
        poly.getCellData().setScalars(scalars);
        const { lut, lo, hi } = createLookupTable(create, values);
        const mapper = create('vtkPolyDataMapper');
        mapper.setInputData(poly);
        mapper.setScalarModeToUseCellData();
        mapper.setLookupTable(lut);
        mapper.setScalarRange(lo, hi);
        const next = create('vtkActor');
        next.setMapper(mapper);
        next.getProperty().setAmbient(1);
        next.getProperty().setDiffuse(0);
        next.getProperty().edgeVisibilityOff();
        const boundaryCoordinates = new Float32Array(prepared.cellIds.length*n*3);
        prepared.cellIds.forEach((id,i)=>boundaryCoordinates.set(coordinates.subarray(id*n*3,(id+1)*n*3),i*n*3));
        const nextBoundary = createBoundaryActor(create, fresh, prepared.cellIds.length, n, projection, boundaryCoordinates);

        // Replace the previous scene only after the new mesh is ready.
        if (pickActor) { removeActor(pickActor); for (const o of pickObjects.reverse()) o.$delete(); pickObjects = []; pickActor = null; }
        meshCellIds = prepared.cellIds; retainedCells = new Set(meshCellIds); meshDiagnostics = prepared.diagnostics;
        pickCoordinates = coordinates; pickIndices = new Int32Array(originalIndices); pickVertices = n;
        if (actor) removeActor(actor);
        if (boundaryActor && boundariesAdded) removeActor(boundaryActor);
        boundariesAdded = false;
        actor = next;
        activeLut = lut;
        activeScalars = scalars;
        activePoly = poly;
        activeMapper = mapper;
        rawValues = new Float32Array(values);
        geometryChanged = true;
        boundaryActor = nextBoundary;
        const domainInfo=JSON.parse(domainJSON);
        const nextKey=JSON.stringify([projection,domainInfo]);
        const resetNavigation=lastProjection!==projection || navigationKey!==nextKey;
        // Remove overlays in the previous coordinate system before fitting the camera.
        if (coastActor) removeActor(coastActor);
        if (resetNavigation) setGrid([]);
        updateBackgroundSphere(projection);
        if(resetNavigation && projection==='linear') {
            lastProjection='linear';
            interactor.setInteractorStyle(imageStyle);
            navigation.configure(domainInfo.bounds,domainInfo.periodic);
        }
        navigationKey=nextKey;
        addActor(actor,projection==='linear' && navigation.periodic);
        if(projection!=='linear') { if ($("edges").checked) { addActor(boundaryActor,false); boundariesAdded=true; } } else updateBoundaries();
        for (const object of objects.reverse()) object.$delete();
        objects = fresh;
        isobandPipeline = null;
        synchronizeCanvas();
        if (lastProjection !== projection) {
            interactor.setInteractorStyle(projection === 'sphere' ? cameraStyle : imageStyle);
            const camera = renderer.getActiveCamera();
            camera.setFocalPoint(0, 0, 0);
            camera.setPosition(...(projection === 'sphere' ? [3, 0, 0] : [0, 0, 400]));
            camera.setViewUp(...(projection === 'sphere' ? [0, 0, 1] : [0, 1, 0]));
            camera.parallelProjectionOn();
            lastProjection = projection;
            // Fit only the current spherical scene, never stale planar overlays.
            renderer.resetCamera();
            // Regional data must not shift the globe's initial rotation center.
            if (projection === 'sphere') {
                const position = camera.getPosition();
                const focal = camera.getFocalPoint();
                camera.setPosition(position[0]-focal[0], position[1]-focal[1], position[2]-focal[2]);
                camera.setFocalPoint(0, 0, 0);
                camera.setParallelScale(Math.max(camera.getParallelScale(), 1.05 * Math.max(1, $('viewport').clientHeight / Math.max(1, $('viewport').clientWidth))));
            }
        }
        if (isIsobands()) await refreshIsobands();
        if (!frameBusy) await processingStage("Rendering");
        refreshAxes();
        renderer.resetCameraClippingRange();
        applyBackground();
        await win.render();
        // Reveal the canvas only when the first data scene is ready.
        $('viewport').classList.add('render-ready');
    } catch (error) {
        if (objects !== fresh) {
            for (const object of fresh.reverse()) object.$delete();
        }
        throw error;
    }
};

async function update(animation = false) {
    if (busy || !ready || !variables.length) return;
    while (resizing) await new Promise(resolve => requestAnimationFrame(resolve));
    if (busy) return;
    busy = true;
    // Keep controls visually stable during playback.
    frameBusy = animation;
    if (!animation) $('controls').disabled = true;
    try {
        if (!animation) await processingStage("Preparing data");
        const variable = variables[$('variable').selectedIndex];
        const indices = {};
        for (const input of $('axes').querySelectorAll('input')) {
            if (input.dataset.axis) {
                indices[input.dataset.axis] = Number(input.value);
            }
        }
        py.globals.set('selected', variable.name);
        py.globals.set('indices_json', JSON.stringify(indices));
        py.globals.set('projection', $('projection').value);
        geometryChanged = false;
        const info = JSON.parse(await py.runPythonAsync(
            'await display(selected, indices_json, projection)'
        ));
        lastMeshUpdate = info;
        if (geometryChanged) {
            try { await updateContinents(); renderer.resetCameraClippingRange(); await win.render(); } catch (error) { report(error); }
        }
        $('title').textContent = variable.label && variable.label !== variable.name
            ? `${variable.label} [${variable.name}]` : variable.name;
        $('slice-title').textContent = variable.axes.map(axis => `${axis.name}: ${axisDescription(axis, indices[axis.name] ?? 0)}`).join('\n');
        $('units').textContent = info.units;
        displayed = {variable, indices, units: info.units, reduced: [], selected: {}};
        $('save-png').disabled = false;
        if (picked && picked.name !== variable.name) clearPick();
        if (picked) {
            if (geometryChanged) { highlightCell(pickedIndex(picked.flat)); await win.render(); }
            pickedStatus();
        } else if (meshStatus()) publishMeshStatus();
        else log(`${info.cells.toLocaleString()} valid cells\nMin: ${Number(info.minimum).toPrecision(7)}\nMax: ${Number(info.maximum).toPrecision(7)}`);
        return true;
    } catch (error) {
        stopPlayback();
        report(error);
        return false;
    } finally {
        busy = false;
        frameBusy = false;
        endProcessing();
        if (!animation) $('controls').disabled = false;
        if (!animation) scheduleCanvasResize();
    }
}

// Display one-based indices while keeping zero-based NetCDF slicing.
function axisDescription(axis, index) {
    const physical = axis.labels?.[index];
    return `${index + 1}/${axis.size}${physical ? ` — ${physical}` : ''}`;
}

function stopPlayback() {
    playGeneration++;
    if (activePlayer) activePlayer.textContent = 'Play';
    activePlayer = null;
}

// Only one dimension plays at a time; wait for each render before advancing.
async function togglePlayback(input, button, speed, repeat) {
    if (activePlayer === button) { stopPlayback(); return; }
    stopPlayback();
    activePlayer = button;
    const generation = ++playGeneration;
    button.textContent = 'Pause';
    let direction = 1;
    while (activePlayer === button && generation === playGeneration && input.isConnected) {
        const started = performance.now();
        if (!busy) {
            const min = Number(input.min), max = Number(input.max);
            let next = Number(input.value) + direction;
            if (next > max || next < min) {
                if (repeat.value === 'once') break;
                if (repeat.value === 'back') {
                    direction = -direction;
                    next = Number(input.value) + direction;
                } else {
                    direction = 1;
                    next = min;
                }
            }
            input.value = next;
            input.oninput();
            await update(true);
        }
        if (generation !== playGeneration) break;
        await new Promise(resolve => setTimeout(resolve, Math.max(0, 1000 / Number(speed.value) - (performance.now() - started))));
    }
    if (generation === playGeneration) stopPlayback();
}

function axes(preserve = false) {
    stopPlayback();
    const root = $('axes');
    const old = Object.fromEntries([...root.querySelectorAll('input[data-axis]')].map(input => [input.dataset.axis, input.value]));
    root.replaceChildren();
    const available = variables[$('variable').selectedIndex]?.axes || [];

    // Reserve permanent slots for time and vertical dimensions.
    const slots = [
        ['Time dimension', available.find(axis => axis.kind === 'time')],
        ['Vertical dimension', available.find(axis => axis.kind === 'vertical')]
    ];
    const assigned = new Set(slots.map(([, axis]) => axis?.name));
    for (const axis of available) {
        if (!assigned.has(axis.name)) slots.push([axis.name, axis]);
    }

    for (const [title, axis] of slots) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'range';
        input.className = 'form-range';
        input.min = 0;
        input.max = axis ? Math.max(0, axis.size - 1) : 1;
        const reduced = false;
        const selected = false;
        input.value = preserve && axis ? (old[axis.name] ?? 0) : 0;
        input.disabled = !axis || axis.size <= 1 || reduced || selected;
        input.setAttribute('aria-label', title);
        if (axis) input.dataset.axis = axis.name;
        label.textContent = axis ? `${title} (${axis.name})` : title;
        const value = document.createElement('span');
        value.className = 'axis-value';
        label.append(value);
        const updateLabel = () => {
            value.textContent = reduced ? 'Reduced' : axis ? axisDescription(axis, Number(input.value)) + (selected ? ' — Selected' : '') : '—';
        };
        updateLabel();
        input.oninput = updateLabel;
        input.onchange = () => { stopPlayback(); update(); };
        root.append(label, input);
        if (['Time dimension', 'Vertical dimension'].includes(title) && axis?.size > 1 && !reduced && !selected) {
            const player = document.createElement('div');
            player.className = 'time-player';
            player.innerHTML = `<button type="button" class="btn btn-outline-primary btn-sm">Play</button>
                <select class="form-select form-select-sm" aria-label="${title}: frames per second">
                    <option value="1">1 fps</option><option value="2" selected>2 fps</option>
                    <option value="5">5 fps</option><option value="10">10 fps</option>
                </select>
                <select class="form-select form-select-sm" aria-label="${title}: repeat mode">
                    <option value="once">Once</option>
                    <option value="loop" selected>Loop</option>
                    <option value="back">Loop back</option>
                </select>`;
            root.append(player);
            const button = player.querySelector('button');
            const [speed, repeat] = player.querySelectorAll('select');
            button.onclick = () => togglePlayback(input, button, speed, repeat);
        }
    }
}

let remoteReady = false;
async function load(file) {
    if (!file || !ready || busy) return;
    clearPick(); displayed = null; lastMeshUpdate = null;
    const remote = typeof file === 'string';
    const label = remote ? file : file.name;
    stopPlayback();
    resetLevels();
    busy = true;
    $('controls').disabled = true;
    log(`Reading ${label}…`);
    let selectedGrid = '';
    try {
        let path = '/input.nc';
        if (remote) {
            path = await resolveThreddsUrl(file, log);
            log(`Checking OPeNDAP server: ${path}`);
            await checkOpendap(path);
            if (!remoteReady) {
                log('Loading PyDAP and browser HTTP support…');
                await py.loadPackage('micropip');
                await py.runPythonAsync(`import micropip
await micropip.install('pyodide-http==0.2.2')
await micropip.install('pydap==3.5.11')
import pyodide_http
pyodide_http.patch_all()`);
                remoteReady = true;
            }
            log(`Opening OPeNDAP dataset: ${path}`);
        }
        await py.runPythonAsync('import viewer\nif viewer.nc is not None: viewer.nc.close()\nviewer.nc = None');
        if (py.FS.analyzePath('/input.nc').exists) py.FS.unlink('/input.nc');
        if (!remote) py.FS.writeFile(path, new Uint8Array(await file.arrayBuffer()));
        py.globals.set('input_path', path);
        const result = JSON.parse(await py.runPythonAsync('open_file(input_path)'));
        variables = result.variables;
        console.groupCollapsed('CF grid detection: ' + label);
        for (const item of result.diagnostics) {
            console.log(item.name, item.accepted ? 'Accepted' : item.reason, item.grid || '');
        }
        console.groupEnd();
        $('filename').textContent = remote ? new URL(path).pathname.split('/').pop() : label;
        $('filename').title = remote ? path : label;
        populateVariables(result.default_variable);
        $('calculated-expression').value = '';
        $('calculated-label').value = '';
        $('calculated-units').value = '';
        if (!variables.length) {
            log(result.rejection_summary);
            return;
        }
        selectedGrid = result.diagnostics.find(item => item.name === result.default_variable)?.grid || '';
        axes();
        lastProjection = undefined;
    } catch (error) {
        variables = [];
        report(error);
    } finally {
        busy = false;
        $('controls').disabled = !variables.length;
    }
    const success = await update();
    if (success && selectedGrid) log(selectedGrid + '\n\n' + $('status').textContent);
}

// Resize the sidebar without touching the camera or canvas attributes.
function bindSplitter() {
    const splitter = $('splitter');
    const main = splitter.parentElement;
    const aside = main.querySelector('aside');
    function setWidth(width) {
        const maximum = Math.max(240, Math.min(560, main.clientWidth - 340));
        const size = Math.round(Math.max(240, Math.min(maximum, width)));
        main.style.setProperty('--sidebar-width', `${size}px`);
        splitter.setAttribute('aria-valuemax', maximum);
        splitter.setAttribute('aria-valuenow', size);
    }
    splitter.addEventListener('pointerdown', event => {
        if (!ready || event.button !== 0) return;
        event.preventDefault();
        splitter.setPointerCapture(event.pointerId);
        const start = event.clientX;
        const width = aside.getBoundingClientRect().width;
        const move = e => setWidth(width + e.clientX - start);
        const stop = () => {
            splitter.removeEventListener('pointermove', move);
            splitter.removeEventListener('lostpointercapture', stop);
        };
        splitter.addEventListener('pointermove', move);
        splitter.addEventListener('lostpointercapture', stop);
    });
    splitter.addEventListener('keydown', event => {
        if (!ready || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        setWidth(aside.getBoundingClientRect().width + (event.key === 'ArrowRight' ? 16 : -16));
    });
    window.addEventListener('resize', () => {
        if (window.innerWidth > 650) setWidth(aside.getBoundingClientRect().width);
    });
}

function populateVariables(selected) {
    $('variable').replaceChildren();
    for (const variable of variables) {
        const option = document.createElement('option');
        option.textContent = `${variable.name}${variable.calculated ? ' (calculated)' : ''} — ${variable.label}`;
        option.value = variable.name;
        $('variable').append(option);
    }
    if (selected) $('variable').value = selected;
}

async function changeCalculated(remove = false, estimate = false) {
    if (busy || !variables.length) return;
    stopPlayback(); busy = true; $('controls').disabled = true;
    try {
        if (remove) {
            py.globals.set('calc_name', variables[$('variable').selectedIndex].name);
            variables = unwrapCalculation(await py.runPythonAsync('calculation_result(delete_calculated, calc_name)'));
            populateVariables();
        } else {
            py.globals.set('calc_expression', $('calculated-expression').value);
            py.globals.set('calc_label', $('calculated-label').value.trim());
            py.globals.set('calc_units', $('calculated-units').value.trim());
            const info = unwrapCalculation(await py.runPythonAsync('calculation_result(estimate_calculated, calc_expression, calc_label, calc_units)'));
            const message = `${info.reads} source reads per frame\n~${(info.volume / 1e9).toFixed(3)} GB decoded data per frame\nLong name: ${info.long_name}\nUnits: ${info.units || "Undetermined"}${info.weighting?.length ? "\nWeights: " + info.weighting.join("; ") : ""}`;
            log(message);
            if (estimate) return;
            if ((info.volume > 0.5e9 || info.reads >= 100) && !window.confirm(message + '\nDefine variable?')) return;
            const result = unwrapCalculation(await py.runPythonAsync('calculation_result(define_calculated, calc_expression, calc_label, calc_units)'));
            variables = result.variables; populateVariables(result.name);
        }
        clearPick(); resetLevels(); axes();
    } catch (error) { report(error); return; }
    finally { busy = false; $('controls').disabled = false; }
    await update();
}

function bindEvents() {
    $('save-png').onclick = async () => {
        if (!ready || !displayed || busy || resizing) return;
        busy = true;
        $('save-png').disabled = true;
        try {
            const name = displayed.variable.name.replace(/[^a-zA-Z0-9_.-]/g, '_');
            await saveView({render: () => win.render(), filename: name + '.png'});
        } catch (error) { report(error); }
        finally { busy = false; $('save-png').disabled = false; scheduleCanvasResize(); }
    };
    $('estimate-calculated').onclick = () => changeCalculated(false, true);
    $('define-calculated').onclick = () => changeCalculated();
    $('delete-calculated').onclick = () => changeCalculated(true);
    $('calculated-help').onclick = async () => {
        const target = $('calculations-documentation');
        $('calculated-help-dialog').showModal();
        if (target.dataset.loaded) return;
        target.textContent = 'Loading documentation…';
        try {
            const response = await fetch('docs/calculations.md');
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const markdown = await response.text();
            try {
                const {marked} = await import('https://cdn.jsdelivr.net/npm/marked@15.0.12/lib/marked.esm.js');
                target.innerHTML = marked.parse(markdown);
            } catch (error) {
                const pre = document.createElement('pre'); pre.textContent = markdown;
                target.replaceChildren(pre);
            }
            target.dataset.loaded = 'true';
        } catch (error) { target.textContent = 'Unable to load documentation: ' + error.message; }
    };
    for (const id of ['calculated-expression','calculated-label','calculated-units'])
        for (const type of ['keydown','keyup']) $(id).addEventListener(type, e => e.stopPropagation());
    // Clear only the displayed message, without changing application state.
    $('clear-status').addEventListener('click', () => {
        $('status').textContent = '';
        $('status').scrollTop = 0;
    });
    bindSplitter();
    // Do not toggle fieldset.disabled on every frame. Block conflicting edits
    // only while a frame is in flight; Pause remains available.
    for (const type of ['pointerdown', 'click', 'keydown', 'wheel', 'input', 'change']) {
        $('controls').addEventListener(type, event => {
            if (!frameBusy || event.target === activePlayer) return;
            event.preventDefault();
            event.stopImmediatePropagation();
        }, true);
    }
    $('drop').onclick = () => {
        if (ready && !busy) $('file').click();
    };
    // Prevent the browser from navigating to a dropped file during startup.
    for (const type of ['dragover', 'drop']) {
        document.addEventListener(type, event => {
            if (!ready && event.dataTransfer) {
                event.preventDefault();
            }
        });
    }
    $('file').onchange = event => load(event.target.files[0]);
    $('drop').ondragover = event => {
        event.preventDefault();
        $('drop').classList.add('hover');
    };
    $('drop').ondragleave = () => $('drop').classList.remove('hover');
    $('drop').ondrop = event => {
        event.preventDefault();
        $('drop').classList.remove('hover');
        const transfer = event.dataTransfer;
        if (transfer.files.length) { load(transfer.files[0]); return; }
        const url = (transfer.getData('text/uri-list') || transfer.getData('text/plain'))
            .split(/\r?\n/).map(line => line.trim()).find(line => /^https?:\/\//i.test(line));
        if (url) load(url);
        else log('Drop a netCDF file or HTTP(S) dataset URL.');
    };
    $('variable').onchange = () => { resetLevels(); axes(); update(); };

    $('level-mode').onchange = levelInputs;
    $('apply-levels').onclick = applyLevels;
    $('auto-levels').onclick = autoLevels;
    $('projection').onchange = () => { stopPlayback(); update(); };
    for (const id of ['background-sphere', 'sphere-radius', 'sphere-color']) {
        $(id).onchange = async () => {
            const radius = $('sphere-radius');
            if (!radius.checkValidity() || Number(radius.value) <= 0) {
                radius.value = radius.dataset.lastValid || '0.999';
                log('Sphere radius must be greater than 0 and at most 1.');
                return;
            }
            radius.dataset.lastValid = radius.value;
            try { updateBackgroundSphere(); await win.render(); }
            catch (error) { report(error); }
        };
        for (const type of ['keydown', 'keyup']) {
            $(id).addEventListener(type, event => event.stopPropagation());
        }
    }
    $('representation').onchange = changeRepresentation;
    $('edges').onchange = async () => {
        updateBoundaries();
        if (win) await win.render();
    };
    $('palette').onchange = $('reverse').onchange = async () => {
        const key = `${$('palette').value}:${$('reverse').checked}`;
        if (!activeLut || key === renderedPaletteKey) return;
        applyPalette(activeLut);
        log(`Palette: ${$('palette').selectedOptions[0].textContent}`);
        await win.render();
    };
    // Keep select keyboard events away from VTK's global shortcuts.
    for (const type of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'wheel']) {
        $('palette').addEventListener(type, event => event.stopPropagation());
    }
    $('continents').onchange = $('coastfile').onchange = async () => {
        if (busy) return;
        busy = true;
        $('controls').disabled = true;
        try { await updateContinents(); renderer.resetCameraClippingRange(); await win.render(); }
        catch (error) { report(error); }
        finally { busy = false; $('controls').disabled = false; scheduleCanvasResize(); }
    };
    for (const id of ['coast-color', 'bounds-color', 'background-color', 'graticule-color']) {
        // Apply the chosen color once the native picker commits its value.
        $(id).addEventListener('change', async () => {
            try { await updateDisplayColors(); }
            catch (error) { report(error); }
        });
        $(id).addEventListener('keydown', event => event.stopPropagation());
        $(id).addEventListener('keyup', event => event.stopPropagation());
    }
    $('reset').onclick = async () => {
        if(lastProjection==='linear') navigation.reset(); else renderer.resetCamera();
        await win.render();
    };
    for(const id of ['geo-axes','graticule']) $(id).onchange=async()=>{refreshAxes();await win.render();};
    $('vtk-canvas').onpointerdown = () => $('vtk-canvas').focus();
    // Capture Shift-click before the VTK interactor starts a camera gesture.
    const canvas = $('vtk-canvas');
    let pickGesture = false;
    canvas.addEventListener('pointerdown', event => {
        if (event.button !== 0 || !event.shiftKey) return;
        pickGesture = true; event.preventDefault(); event.stopImmediatePropagation();
        pickCell(event);
    }, true);
    for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, event => {
        if (!pickGesture) return;
        pickGesture = false; event.preventDefault(); event.stopImmediatePropagation();
    }, true);
}

async function initialize() {
    log('Loading Pyodide…');
    await window.viewerStartup.loadScript('https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.js');
    py = await window.loadPyodide();
    log('Loading NumPy and netCDF4…');
    await py.loadPackage(['numpy', 'netcdf4']);
    log('Loading VTK.wasm…');
    await window.viewerStartup.loadScript('https://unpkg.com/@kitware/vtk-wasm/vtk-umd.js');
    const runtime = await window.vtkwasm.loadAsync({
        url: 'https://raw.githack.com/Kitware/vtk-wasm/dist/latest/vtk-wasm32-emscripten.tar.gz',
        rendering: 'webgl'
    });
    session = runtime.createStandaloneSession();
    vtk = session.vtk;
    const selector = session.registerCanvas('!vtk-canvas', $('vtk-canvas'));
    renderer = vtk.vtkRenderer();
    backgroundSphere = createBackgroundSphere(vtk, renderer);
    applyBackground();
    interactor = vtk.vtkWebAssemblyRenderWindowInteractor();
    interactor.setCanvasSelector(selector);
    cameraStyle = vtk.vtkInteractorStyleTrackballCamera();
    imageStyle = vtk.vtkInteractorStyleImage();
    interactor.setInteractorStyle(cameraStyle);
    win = vtk.vtkWebAssemblyOpenGLRenderWindow();
    win.setCanvasSelector(selector);
    win.setInteractor(interactor);
    win.addRenderer(renderer);
    installSphericalClipping(renderer, () => lastProjection === 'sphere');
    navigation=createNavigation({canvas:$('vtk-canvas'),renderer,render:()=>win.render(),enabled:()=>ready&&lastProjection==='linear',changed:refreshAxes,blocked:()=>busy||resizing});
    // Wait for layout before the first render, then synchronize again
    // after the interactor has installed its browser event handlers.
    await new Promise(resolve => requestAnimationFrame(resolve));
    synchronizeCanvas();
    await win.render();
    interactor.start();
    // Keep the framebuffer in the same color space as the CSS placeholder.
    if (typeof win.setUseSRGBColorSpace === 'function') {
        win.setUseSRGBColorSpace(false);
    }
    applyBackground();
    lastViewportWidth = 0;
    lastViewportHeight = 0;
    await new Promise(resolve => requestAnimationFrame(resolve));
    synchronizeCanvas();
    await win.render();
    // Observe the layout container, not the canvas modified by VTK.
    viewportObserver = new ResizeObserver(scheduleCanvasResize);
    viewportObserver.observe($('viewport'));
    window.addEventListener('resize', scheduleCanvasResize);
    for (const name of ['dataset.py', 'grid.py', 'calculations.py', 'error_reporting.py', 'cf_diagnostics.py', 'viewer.py']) {
        const response = await fetch('python/' + name + '?rev=69.0', {cache: 'no-store'});
        if (!response.ok) throw Error('Cannot fetch ' + name);
        py.FS.writeFile('/' + name, await response.text());
    }
    await py.runPythonAsync("import sys\nsys.path.insert(0,'/')\nfrom viewer import *");
    // Compute unit-sphere geometry once, outside Python-to-JS rendering callbacks.
    sphericalGridPaths = JSON.parse(await py.runPythonAsync(
        'from grid import spherical_graticule\njson.dumps(spherical_graticule())'));
    try { loadVTKPalettes(); } catch (error) { log(`VTK palettes: ${error}`); }
    log('Loading Nicopal…');
    try { await loadPalettes(); } catch (error) { log(`Nicopal unavailable: ${error}`); }
    ready = true;
    $('app-header').inert = false;
    $('app-main').inert = false;
    $('startup-overlay').hidden = true;
    $('drop').inert = false;
    $('drop').setAttribute('aria-disabled', 'false');
    $('file').disabled = false;
    $('viewport').inert = false;
    $('viewport').setAttribute('aria-disabled', 'false');
    scheduleCanvasResize();
    log('Ready — drop a netCDF file or THREDDS / OPeNDAP URL.');
}

axes();
bindEvents();
// Block VTK keyboard and pointer shortcuts until initialization completes.
for (const type of ['keydown', 'keyup', 'pointerdown', 'wheel']) {
    window.addEventListener(type, event => {
        if (!ready) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, { capture: true, passive: false });
}
try {
    await initialize();
} catch (error) {
    const stage = $('startup-status').textContent;
    report(error);
    window.viewerStartup.fail(stage + ': ' + error);
}
