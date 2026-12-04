// Parallel geographic camera. All distances are in longitude/latitude degrees.
export const wrapLongitude = x => ((x + 180) % 360 + 360) % 360 - 180;
export function niceStep(span, pixels) {
    const target = span / Math.max(2, pixels / 85);
    const power = 10 ** Math.floor(Math.log10(target));
    return ([1, 2, 2.5, 5, 10].find(n => n * power >= target) || 10) * power;
}
export function createNavigation({canvas, renderer, render, enabled, changed, blocked}) {
    let domain = [-180, 180, -90, 90], periodic = false, drag = null;
    const camera = () => renderer.getActiveCamera();
    const aspect = () => canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const maxScale = () => Math.max((domain[3]-domain[2])/2, (domain[1]-domain[0])/2/aspect(), 0.00001);
    function view() {
        const c = camera(), p = c.getFocalPoint(), h = c.getParallelScale();
        return {x:p[0], y:p[1], h, w:h*aspect()};
    }
    function clampCenter(x, lo, hi, half) {
        return hi-lo <= 2*half ? (lo+hi)/2 : Math.max(lo+half, Math.min(hi-half,x));
    }
    function setView(x,y,h) {
        h = Math.max(maxScale()*1e-5, Math.min(maxScale(),h));
        x = periodic ? wrapLongitude(x) : clampCenter(x,domain[0],domain[1],h*aspect());
        y = clampCenter(y,domain[2],domain[3],h);
        const c = camera();
        c.setFocalPoint(x,y,0); c.setPosition(x,y,400); c.setViewUp(0,1,0);
        c.parallelProjectionOn(); c.setParallelScale(h);
        changed();
    }
    function reset() { setView((domain[0]+domain[1])/2,(domain[2]+domain[3])/2,maxScale()); }
    function configure(bounds, wraps) { domain = bounds; periodic = wraps; reset(); }
    function resize() { const v=view(); setView(v.x,v.y,v.h); }
    function consume(e) { e.preventDefault(); e.stopImmediatePropagation(); }
    let pending = false;
    function redraw() { if (pending) return; pending=true; requestAnimationFrame(async()=>{try { if(enabled()) await render(); } finally {pending=false;}}); }
    // Capture browser events before the native VTK image interactor.
    canvas.addEventListener('pointerdown', e=>{
        if(!enabled() || e.shiftKey || e.button!==0) return;
        consume(e); if(blocked()) return;
        canvas.focus(); canvas.setPointerCapture(e.pointerId);
        drag={id:e.pointerId,x:e.clientX,y:e.clientY};
    },true);
    canvas.addEventListener('pointermove',e=>{
        if(!enabled() || !drag || drag.id!==e.pointerId) return;
        consume(e); const v=view(), scale=2*v.h/Math.max(1,canvas.clientHeight);
        setView(v.x-(e.clientX-drag.x)*scale,v.y+(e.clientY-drag.y)*scale,v.h);
        drag.x=e.clientX; drag.y=e.clientY; redraw();
    },true);
    for(const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type,e=>{
        if(drag?.id===e.pointerId){drag=null;consume(e);}
    },true);
    // VTK also registers legacy mouse events; suppress them in linear mode.
    for(const type of ['mousedown','mousemove','mouseup','dblclick','contextmenu']) canvas.addEventListener(type,e=>{if(enabled()) consume(e);},true);
    canvas.addEventListener('wheel',e=>{
        if(!enabled()) return; consume(e); if(blocked()) return;
        const v=view(), r=canvas.getBoundingClientRect();
        const u=2*(e.clientX-r.left)/r.width-1, q=1-2*(e.clientY-r.top)/r.height;
        const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?r.height:1);
        const h=Math.max(maxScale()*1e-5,Math.min(maxScale(),v.h*Math.exp(Math.max(-2,Math.min(2,delta*.0015)))));
        setView(v.x+u*(v.h-h)*aspect(),v.y+q*(v.h-h),h); redraw();
    },{capture:true,passive:false});
    canvas.addEventListener('keydown',e=>{if(enabled() && ['r','R'].includes(e.key)){consume(e);reset();redraw();}},true);
    return {configure,reset,resize,view,get periodic(){return periodic;},get domain(){return domain;}};
}
