// Optional visual backing for masked cells; independent of camera clipping.
export function createBackgroundSphere(vtk, renderer) {
    let source, actor, mapper, added = false;
    return function update(projection, enabled, radius, color) {
        if (projection !== 'sphere' || !enabled) {
            if (added) { renderer.removeActor(actor); added = false; }
            return;
        }
        if (!Number.isFinite(radius) || radius <= 0 || radius > 1) {
            throw new Error('Sphere radius must be greater than 0 and at most 1.');
        }
        if (!actor) {
            source = vtk.vtkSphereSource();
            source.setCenter(0, 0, 0);
            source.setThetaResolution(180);
            source.setPhiResolution(180);
            mapper = vtk.vtkPolyDataMapper();
            mapper.setInputConnection(source.getOutputPort());
            mapper.scalarVisibilityOff();
            actor = vtk.vtkActor();
            actor.setMapper(mapper);
            actor.setPickable(false);
            actor.getProperty().setAmbient(1);
            actor.getProperty().setDiffuse(0);
        }
        source.setRadius(radius);
        actor.getProperty().setColor(...color);
        if (!added) { renderer.addActor(actor); added = true; }
    };
}
