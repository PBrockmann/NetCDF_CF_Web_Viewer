// Absolute tolerance in projected coordinates (unit sphere or degrees).
export const MERGE_TOLERANCE = 1e-6;

// Weld vertices using a spatial hash and a Euclidean distance test.
// Neighbouring buckets must be searched: rounding alone misses close points.
export function buildVertexGroups(xyz, projection, tolerance = MERGE_TOLERANCE) {
    const buckets = new Map(), points = [];
    const ids = new Int32Array(xyz.length / 3);
    const periodic = projection === 'linear';
    const key = (x,y,z) => `${x},${y},${z}`;
    for (let i = 0; i < ids.length; i++) {
        let x = xyz[3*i], y = xyz[3*i+1], z = xyz[3*i+2];
        if (periodic) x = ((x + 180) % 360 + 360) % 360 - 180;
        let id = -1;
        for (const shift of periodic ? [0,-360,360] : [0]) {
            const xx = x + shift;
            const a = Math.floor(xx/tolerance), b = Math.floor(y/tolerance), c = Math.floor(z/tolerance);
            for (let dx=-1; dx<=1 && id<0; dx++) for (let dy=-1; dy<=1 && id<0; dy++) for (let dz=-1; dz<=1 && id<0; dz++) {
                for (const j of buckets.get(key(a+dx,b+dy,c+dz)) || []) {
                    const p = points[j];
                    if (Math.hypot(xx-p[0],y-p[1],z-p[2]) <= tolerance) { id=j; break; }
                }
            }
            if (id>=0) break;
        }
        if (id<0) {
            id=points.length; points.push([x,y,z]);
            const k=key(Math.floor(x/tolerance),Math.floor(y/tolerance),Math.floor(z/tolerance));
            if (!buckets.has(k)) buckets.set(k,[]);
            buckets.get(k).push(id);
        }
        ids[i]=id;
    }
    return {ids,size:points.length,points};
}

// Identify coincident polygons independently of winding and starting vertex.
// Periodic IDs identify halo copies across the longitude seam.
export function uniqueCells(xyz, values, n, projection) {
    const groups = buildVertexGroups(xyz, projection);
    const seen = new Map(), keep = [];
    let duplicates = 0, degenerate = 0, conflicts = 0;
    for (let i=0;i<values.length;i++) {
        const ids = [...new Set(groups.ids.slice(i*n,(i+1)*n))];
        if (ids.length<3) { degenerate++; continue; }
        // Canonical cyclic ordering, including reversed winding.
        const start = ids.indexOf(Math.min(...ids));
        const forward = ids.map((_,j)=>ids[(start+j)%ids.length]).join(',');
        const reverse = ids.map((_,j)=>ids[(start-j+ids.length)%ids.length]).join(',');
        const key = forward<reverse?forward:reverse;
        if (seen.has(key)) {
            duplicates++;
            if (values[seen.get(key)]!==values[i]) conflicts++;
        } else { seen.set(key,i); keep.push(i); }
    }
    return {keep,duplicates,degenerate,conflicts};
}
