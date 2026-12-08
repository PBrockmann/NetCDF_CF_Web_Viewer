// The far clipping plane passes through the origin, even after camera panning.
// With a centered camera this is exactly camera.getDistance(), as in VTK_Mapper.
function viewNormal(camera) {
    const position = camera.getPosition(), focal = camera.getFocalPoint();
    const direction = Array.from(position, (value, i) => value - focal[i]);
    const length = Math.hypot(...direction);
    return length > 0 ? direction.map(value => value / length) : null;
}
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);

export function isFrontHemisphere(camera, point) {
    const normal = viewNormal(camera);
    return normal !== null && dot(normal, point) >= -1e-8;
}

export function applySphericalClipping(camera) {
    const normal = viewNormal(camera);
    if (!normal) return;
    const far = dot(normal, camera.getPosition());
    if (!Number.isFinite(far) || far <= 0) return;
    const near = Math.min(0.1, far * 0.5);
    const range = camera.getClippingRange();
    if (Math.abs(range[0] - near) > 1e-10 || Math.abs(range[1] - far) > 1e-10) {
        camera.setClippingRange(near, far);
    }
}

export function installSphericalClipping(renderer, enabled) {
    const update = () => {
        if (enabled()) applySphericalClipping(renderer.getActiveCamera());
    };
    // Native trackball interactions reset clipping automatically. Reapply the
    // central plane after those resets and before rendering each frame.
    renderer.$observe('ResetCameraClippingRangeEvent', update);
    renderer.$observe('StartEvent', update);
}
