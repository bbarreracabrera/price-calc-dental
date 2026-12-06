/**
 * stlCore.js
 * Núcleo puro (sin DOM, sin three.js) para el visor STL:
 *  - parser STL binario (chunked, streaming) y ASCII
 *  - clustering de arcadas: flood fill voxelizado que separa mandíbula superior/inferior
 *    o detecta malla única (jawMode null)
 *  - utilidades de medición y bounding box
 * Usado por StlViewerModal.jsx y /tests/smoke.mjs. Debe seguir importable en node.
 */

/**
 * parseStl(arrayBuffer) -> { format:'binary'|'ascii', triangles: Float32Array (9 floats por triángulo), count }
 * Binario: header de 80 bytes + uint32 count + registros de 50 bytes, leído en chunks.
 * Si el tamaño no cuadra con la fórmula binaria, intenta ASCII.
 */
export function parseStl(arrayBuffer) {
    const u8 = new Uint8Array(arrayBuffer);
    if (u8.length < 84) {
        return parseStlAscii(u8);
    }
    const dv = new DataView(arrayBuffer);
    const count = dv.getUint32(80, true);
    const expected = 84 + count * 50;
    if (expected === u8.length) {
        const triangles = new Float32Array(count * 9);
        const totalBytes = count * 50;
        // Chunked: procesar en bloques de ~2 MB para no bloquear el hilo en mallas grandes
        const CHUNK = Math.max(50, Math.floor((2 * 1024 * 1024) / 50) * 50);
        let ti = 0;
        for (let base = 84; base < 84 + totalBytes; base += CHUNK) {
            const end = Math.min(base + CHUNK, 84 + totalBytes);
            for (let off = base; off + 50 <= end; off += 50) {
                for (let v = 0; v < 9; v++) {
                    triangles[ti++] = dv.getFloat32(off + 12 + v * 4, true);
                }
            }
        }
        return { format: 'binary', triangles, count };
    }
    return parseStlAscii(u8);
}

function parseStlAscii(u8) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(u8);
    if (!/solid/i.test(text.slice(0, 200)) && !/facet/i.test(text)) {
        throw new Error('STL no válido (ni binario ni ASCII reconocible)');
    }
    const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
    const verts = [];
    let m;
    while ((m = re.exec(text)) !== null) {
        verts.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
    }
    if (verts.length === 0 || verts.length % 9 !== 0) {
        throw new Error('STL ASCII sin triángulos válidos');
    }
    return { format: 'ascii', triangles: Float32Array.from(verts), count: verts.length / 9 };
}

// --- Bounding box ---
export function boundsOf(triangles, nTris) {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < nTris * 9; i += 3) {
        const x = triangles[i], y = triangles[i + 1], z = triangles[i + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    if (!Number.isFinite(minX)) return { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0] };
    return {
        min: [minX, minY, minZ],
        max: [maxX, maxY, maxZ],
        size: [maxX - minX, maxY - minY, maxZ - minZ],
    };
}

/**
 * splitJaws(triangles, count)
 * Separa el modelo en arcadas superior/inferior vía flood fill voxelizado:
 *  1. voxelize a resolución adaptativa (~128 en el eje mayor)
 *  2. flood fill 6-conectado sobre los voxels ocupados
 *  3. si hay al menos 2 clusters grandes (>= 15% de voxels ocupados cada uno)
 *     y no comparten ninguna columna (x,z) (gap bucal), devolver los dos mayores
 *     como upper (mayor Y) / lower (menor Y)
 *  4. si no, devolver jawMode null (malla única)
 * Devuelve { jawMode:'split'|null, upper:{tris}, lower:{tris}, voxelCount, gapMm }
 * tris: array de índices de triángulo (0-based) que pertenecen a cada arcada.
 */
export function splitJaws(triangles, count) {
    const b = boundsOf(triangles, count);
    const size = b.size;
    const maxDim = Math.max(size[0], size[1], size[2]) || 1;
    const RES = 128;
    const NX = Math.max(2, Math.round((size[0] / maxDim) * RES));
    const NY = Math.max(2, Math.round((size[1] / maxDim) * RES));
    const NZ = Math.max(2, Math.round((size[2] / maxDim) * RES));
    const nCells = NX * NY * NZ;
    const occupied = new Uint8Array(nCells);
    const idx = (x, y, z) => (z * NY + y) * NX + x;
    const toGrid = (v, axis) => Math.min(gridN(axis) - 1, Math.max(0, Math.floor(((v - b.min[axis]) / (size[axis] || 1)) * gridN(axis))));
    const gridN = (axis) => (axis === 0 ? NX : axis === 1 ? NY : NZ);

    // Rasterizar: cada triángulo se muestrea con una retícula baricéntrica cuya
    // separación es ~1 voxel (calculada según el tamaño del triángulo en la grilla),
    // con dilatación 3x3x3 para garantizar conectividad entre muestras vecinas.
    for (let t = 0; t < count; t++) {
        const o = t * 9;
        const ax = triangles[o], ay = triangles[o + 1], az = triangles[o + 2];
        const bx = triangles[o + 3], by = triangles[o + 4], bz = triangles[o + 5];
        const cx = triangles[o + 6], cy = triangles[o + 7], cz = triangles[o + 8];
        // aristas en unidades de voxel (grilla)
        const eAB = Math.hypot(toGrid(bx, 0) - toGrid(ax, 0), toGrid(by, 1) - toGrid(ay, 1), toGrid(bz, 2) - toGrid(az, 2));
        const eAC = Math.hypot(toGrid(cx, 0) - toGrid(ax, 0), toGrid(cy, 1) - toGrid(ay, 1), toGrid(cz, 2) - toGrid(az, 2));
        const eBC = Math.hypot(toGrid(cx, 0) - toGrid(bx, 0), toGrid(cy, 1) - toGrid(by, 1), toGrid(cz, 2) - toGrid(bz, 2));
        const maxEdge = Math.max(eAB, eAC, eBC);
        const n = Math.min(48, Math.max(1, Math.ceil(maxEdge)));
        for (let i = 0; i <= n; i++) {
            const ui = i / n;
            for (let j = 0; j + i <= n; j++) {
                const w = j / n;
                const px = ax + (bx - ax) * ui + (cx - ax) * w;
                const py = ay + (by - ay) * ui + (cy - ay) * w;
                const pz = az + (bz - az) * ui + (cz - az) * w;
                const gx = toGrid(px, 0), gy = toGrid(py, 1), gz = toGrid(pz, 2);
                for (let dz = -1; dz <= 1; dz++) {
                    const zz = gz + dz; if (zz < 0 || zz >= NZ) continue;
                    for (let dy = -1; dy <= 1; dy++) {
                        const yy = gy + dy; if (yy < 0 || yy >= NY) continue;
                        for (let dx = -1; dx <= 1; dx++) {
                            const xx = gx + dx; if (xx < 0 || xx >= NX) continue;
                            occupied[idx(xx, yy, zz)] = 1;
                        }
                    }
                }
            }
        }
    }

    // Flood fill 6-conectado
    const label = new Int32Array(nCells);
    const stack = new Int32Array(nCells);
    const clusters = [];
    let nextLabel = 0;
    for (let start = 0; start < nCells; start++) {
        if (!occupied[start] || label[start]) continue;
        const lab = ++nextLabel;
        let sp = 0, sizeVox = 0;
        stack[sp++] = start;
        label[start] = lab;
        let minY = Infinity, maxY = -Infinity;
        while (sp > 0) {
            const v = stack[--sp];
            sizeVox++;
            const x = v % NX;
            const y = Math.floor(v / NX) % NY;
            const z = Math.floor(v / (NX * NY));
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            if (x > 0 && occupied[v - 1] && !label[v - 1]) { label[v - 1] = lab; stack[sp++] = v - 1; }
            if (x < NX - 1 && occupied[v + 1] && !label[v + 1]) { label[v + 1] = lab; stack[sp++] = v + 1; }
            if (y > 0 && occupied[v - NX] && !label[v - NX]) { label[v - NX] = lab; stack[sp++] = v - NX; }
            if (y < NY - 1 && occupied[v + NX] && !label[v + NX]) { label[v + NX] = lab; stack[sp++] = v + NX; }
            if (z > 0 && occupied[v - NX * NY] && !label[v - NX * NY]) { label[v - NX * NY] = lab; stack[sp++] = v - NX * NY; }
            if (z < NZ - 1 && occupied[v + NX * NY] && !label[v + NX * NY]) { label[v + NX * NY] = lab; stack[sp++] = v + NX * NY; }
        }
        clusters.push({ label: lab, size: sizeVox, minY, maxY });
    }

    const occupiedTotal = clusters.reduce((a, c) => a + c.size, 0);
    const big = clusters.filter((c) => c.size >= occupiedTotal * 0.15).sort((a, b) => b.size - a.size);

    if (big.length >= 2) {
        // Criterio de separación: los dos clusters grandes con rangos Y disjuntos.
        // Las arcadas SÍ se solapan en proyección X/Z; lo que las separa es el gap vertical.
        const pair = [big[0], big[1]];
        pair.sort((a, b2) => a.minY - b2.minY);
        const lower = pair[0], upper = pair[1];
        const yGapVox = upper.minY - lower.maxY;
        if (yGapVox >= 2) {
            // Asignar triángulos por voxel del centroide; huérfanos por Y relativo al gap
            const gapVoxY = (upper.minY + lower.maxY) / 2;
            const yMmPerVox = size[1] / Math.max(1, NY - 1);
            const upperTris = [], lowerTris = [];
            for (let t = 0; t < count; t++) {
                const o = t * 9;
                const cy = (triangles[o + 1] + triangles[o + 4] + triangles[o + 7]) / 3;
                const gx = toGrid((triangles[o] + triangles[o + 3] + triangles[o + 6]) / 3, 0);
                const gy = toGrid(cy, 1);
                const gz = toGrid((triangles[o + 2] + triangles[o + 5] + triangles[o + 8]) / 3, 2);
                const v = idx(gx, gy, gz);
                const lab = occupied[v] ? label[v] : 0;
                if (lab === upper.label) upperTris.push(t);
                else if (lab === lower.label) lowerTris.push(t);
                else (cy >= b.min[1] + gapVoxY * yMmPerVox ? upperTris : lowerTris).push(t);
            }
            return {
                jawMode: 'split',
                upper: { tris: upperTris },
                lower: { tris: lowerTris },
                voxelCount: occupiedTotal,
                gapMm: Math.max(0, yGapVox - 1) * yMmPerVox,
            };
        }
    }

    return { jawMode: null, voxelCount: occupiedTotal, upper: null, lower: null, gapMm: 0 };
}

// Distancia euclídea en mm entre 2 puntos 3D
export function dist3(ax, ay, az, bx, by, bz) {
    const dx = ax - bx, dy = ay - by, dz = az - bz;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
