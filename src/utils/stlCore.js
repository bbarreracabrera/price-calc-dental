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

// ============================================================================
// V3 — CUT VIEW: intersección malla-plano
// ============================================================================

/**
 * sliceMesh(triangles, count, point, normal) -> Float32Array de segmentos
 * (6 floats por segmento: x1,y1,z1, x2,y2,z2, en coords del modelo, mm).
 *
 * Intersección de la malla con el plano (point, normal): para cada triángulo
 * clasifica los vértices por signo de la distancia firmada al plano y cruza las
 * aristas que cambian de signo. Degenerados (vértice sobre el plano) se resuelven
 * deduplicando puntos con tolerancia 1e-6 mm; un triángulo aporta 0 o 1 segmento.
 * Puro y sin DOM: la UI lo llama desde el Web Worker (stlCutWorker) para no
 * bloquear el hilo principal, y los tests de humo lo ejercitan en node.
 */
export function sliceMesh(triangles, count, point, normal) {
    const px = point[0], py = point[1], pz = point[2];
    const nx = normal[0], ny = normal[1], nz = normal[2];
    const EPS = 1e-9;
    const segs = [];
    for (let t = 0; t < count; t++) {
        const o = t * 9;
        const d = [
            (triangles[o] - px) * nx + (triangles[o + 1] - py) * ny + (triangles[o + 2] - pz) * nz,
            (triangles[o + 3] - px) * nx + (triangles[o + 4] - py) * ny + (triangles[o + 5] - pz) * nz,
            (triangles[o + 6] - px) * nx + (triangles[o + 7] - py) * ny + (triangles[o + 8] - pz) * nz,
        ];
        const s0 = d[0] > EPS ? 1 : d[0] < -EPS ? -1 : 0;
        const s1 = d[1] > EPS ? 1 : d[1] < -EPS ? -1 : 0;
        const s2 = d[2] > EPS ? 1 : d[2] < -EPS ? -1 : 0;
        if (s0 === 0 && s1 === 0 && s2 === 0) continue;
        const pts = [];
        for (let e = 0; e < 3; e++) {
            const a = e, b = (e + 1) % 3;
            const sa = e === 0 ? s0 : e === 1 ? s1 : s2;
            const sb = b === 1 ? s1 : b === 2 ? s2 : s0;
            const da = d[a], db = d[b];
            const oa = a * 3, ob = b * 3;
            if (sa === 0 && sb === 0) continue;
            if (sa === 0) {
                pts.push(triangles[o + oa], triangles[o + oa + 1], triangles[o + oa + 2]);
            } else if (sb === 0) {
                pts.push(triangles[o + ob], triangles[o + ob + 1], triangles[o + ob + 2]);
            } else if (sa !== sb) {
                const f = da / (da - db);
                pts.push(
                    triangles[o + oa] + (triangles[o + ob] - triangles[o + oa]) * f,
                    triangles[o + oa + 1] + (triangles[o + ob + 1] - triangles[o + oa + 1]) * f,
                    triangles[o + oa + 2] + (triangles[o + ob + 2] - triangles[o + oa + 2]) * f,
                );
            }
        }
        // deduplicar y emitir 1 segmento por los 2 puntos distintos
        const uniq = [];
        for (let i = 0; i + 2 < pts.length + 1 && uniq.length < 2; i += 3) {
            const qx = pts[i], qy = pts[i + 1], qz = pts[i + 2];
            const dup = uniq.some((p) => Math.abs(p[0] - qx) < 1e-6 && Math.abs(p[1] - qy) < 1e-6 && Math.abs(p[2] - qz) < 1e-6);
            if (!dup) uniq.push([qx, qy, qz]);
        }
        if (uniq.length === 2) segs.push(uniq[0][0], uniq[0][1], uniq[0][2], uniq[1][0], uniq[1][1], uniq[1][2]);
    }
    return Float32Array.from(segs);
}

/**
 * stitchSegments(segs2D) -> array de polilíneas 2D (cada una: Float32Array plana
 * [u0,v0, u1,v1, ...]). Encadena los segmentos de un corte por sus extremos
 * (cuantizados a 0.01 mm) para obtener contornos cerrados/abiertos dibujables.
 */
export function stitchSegments(segs) {
    const n = Math.floor(segs.length / 4);
    if (!n) return [];
    const key = (x, y) => `${Math.round(x * 100)},${Math.round(y * 100)}`;
    const adj = new Map(); // key de extremo -> [{ seg, end }]
    const add = (k, seg, end) => {
        if (!adj.has(k)) adj.set(k, []);
        adj.get(k).push({ seg, end });
    };
    for (let i = 0; i < n; i++) {
        add(key(segs[i * 4], segs[i * 4 + 1]), i, 0);
        add(key(segs[i * 4 + 2], segs[i * 4 + 3]), i, 1);
    }
    const used = new Uint8Array(n);
    const lines = [];
    for (let i = 0; i < n; i++) {
        if (used[i]) continue;
        used[i] = 1;
        const pts = [[segs[i * 4], segs[i * 4 + 1]], [segs[i * 4 + 2], segs[i * 4 + 3]]];
        const walk = (forward) => {
            for (let guard = 0; guard < n; guard++) {
                const [cx, cy] = forward ? pts[pts.length - 1] : pts[0];
                const cands = (adj.get(key(cx, cy)) || []).filter((c) => !used[c.seg]);
                if (!cands.length) break;
                const c = cands[0];
                used[c.seg] = 1;
                const other = 1 - c.end;
                const ox = segs[c.seg * 4 + other * 2], oy = segs[c.seg * 4 + other * 2 + 1];
                if (forward) pts.push([ox, oy]);
                else pts.unshift([ox, oy]);
            }
        };
        walk(true);
        walk(false);
        const flat = new Float32Array(pts.length * 2);
        for (let j = 0; j < pts.length; j++) { flat[j * 2] = pts[j][0]; flat[j * 2 + 1] = pts[j][1]; }
        lines.push(flat);
    }
    return lines;
}

/**
 * planeFrame(normal) -> base ortonormal { u, v } del plano (u arbitrario estable).
 * u/v: Float32Array(3), unitarios y ortogonales entre sí y a la normal.
 */
export function planeFrame(normal) {
    let n = Math.hypot(normal[0], normal[1], normal[2]) || 1;
    const nx = normal[0] / n, ny = normal[1] / n, nz = normal[2] / n;
    // u = eje menos alineado con n (evita degenerar cuando n ~ eje)
    let ux, uy, uz;
    if (Math.abs(nx) <= Math.abs(ny) && Math.abs(nx) <= Math.abs(nz)) { ux = 1; uy = 0; uz = 0; }
    else if (Math.abs(ny) <= Math.abs(nz)) { ux = 0; uy = 1; uz = 0; }
    else { ux = 0; uy = 0; uz = 1; }
    const d = ux * nx + uy * ny + uz * nz;
    ux -= d * nx; uy -= d * ny; uz -= d * nz;
    n = Math.hypot(ux, uy, uz) || 1;
    ux /= n; uy /= n; uz /= n;
    // v = n × u
    const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
    return { u: Float32Array.from([ux, uy, uz]), v: Float32Array.from([vx, vy, vz]) };
}

/**
 * projectSegments(segs, origin, u, v) -> Float32Array (4 floats por segmento:
 * u1,v1,u2,v2) en mm, coordenadas 2D del plano con origen en `origin`.
 * u,v ortonormales => las distancias 2D reproducen las 3D del corte.
 */
export function projectSegments(segs, origin, u, v) {
    const n = segs.length / 6;
    const out = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
        const o = i * 6;
        for (let k = 0; k < 2; k++) {
            const dx = segs[o + k * 3] - origin[0];
            const dy = segs[o + k * 3 + 1] - origin[1];
            const dz = segs[o + k * 3 + 2] - origin[2];
            out[i * 4 + k * 2] = dx * u[0] + dy * u[1] + dz * u[2];
            out[i * 4 + k * 2 + 1] = dx * v[0] + dy * v[1] + dz * v[2];
        }
    }
    return out;
}

// ============================================================================
// V6 — MULTI-STL: agrupación por caso/paciente, arcadas y composición
// ============================================================================
// Helpers puros (sin DOM ni three.js) usados por StlViewerModal y por
// tests/stl-multi.test.mjs. El visor recibe `stlFiles` (metadata de
// patient.files) + `activeFileId`; aquí se decide qué modelo pertenece al
// grupo del archivo activo, qué arcada es cada uno y cómo se colocan para
// comparar superior/inferior sin deformar la geometría original.

export const ARCH_COMPARE_GAP_MM = 1;
export const ARCH_ROW_GAP_MM = 8;

const STL_HINT_RE = /\.stl(?:$|[?#])/i;

// Tokens (sin acentos, minúsculas) que identifican una arcada por nombre/ruta.
const UPPER_TOKENS = new Set([
    'superior', 'superieure', 'superieur', 'sup', 'upper', 'maxilar', 'maxila',
    'maxillary', 'maxilla', 'maxillaire', 'max', 'maxil',
]);
const LOWER_TOKENS = new Set([
    'inferior', 'inferieure', 'inferieur', 'inf', 'lower', 'mandibular',
    'mandibula', 'mandibule', 'mandible', 'mand', 'mandib',
]);

function archFromText(value) {
    if (value == null) return null;
    let s = String(value);
    if (!s.trim()) return null;
    // camelCase -> palabras (arcadaSuperior, upperJaw, lowerArch)
    s = s.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const phrase = s.replace(/[^a-z0-9]+/g, ' ').trim();
    if (!phrase) return null;
    // "maxilar inferior" es la mandíbula; se resuelve antes que el token suelto.
    if (/\bmaxilar(?:es)? inferior(?:es)?\b/.test(phrase)) return 'lower';
    if (/\bmandibula superior\b/.test(phrase)) return 'upper';
    let upper = false;
    let lower = false;
    for (const token of phrase.split(' ')) {
        if (UPPER_TOKENS.has(token)) upper = true;
        else if (LOWER_TOKENS.has(token)) lower = true;
    }
    if (upper && !lower) return 'upper';
    if (lower && !upper) return 'lower';
    return null;
}

/**
 * normalizeArch(value) -> 'upper' | 'lower' | null
 * Acepta los valores canónicos y también sinónimos ("superior", "mandibular"...).
 */
export function normalizeArch(value) {
    if (value == null) return null;
    const raw = String(value).trim();
    if (!raw) return null;
    const low = raw.toLowerCase();
    if (low === 'upper') return 'upper';
    if (low === 'lower') return 'lower';
    if (low === 'auto' || low === 'unknown' || low === 'null' || low === 'undefined') return null;
    return archFromText(raw);
}

/**
 * detectArch(source) -> 'upper' | 'lower' | null
 * Prioridad: metadata explícita (`arch`/`archHint`) > nombre > ruta relativa >
 * path/url. Si el texto es ambiguo (aparecen ambas arcadas) devuelve null:
 * el visor deja el modelo "sin clasificar" y el usuario elige manualmente.
 * No hay heurística geométrica ni por posición.
 */
export function detectArch(source) {
    if (source == null) return null;
    if (typeof source === 'string') return archFromText(source);
    const explicit = normalizeArch(source.arch ?? source.archHint ?? source.archada ?? null);
    if (explicit) return explicit;
    const probes = [
        source.name, source.fileName,
        source.relativePath,
        source.path, source.storagePath, source.url,
    ];
    for (const probe of probes) {
        const arch = archFromText(probe);
        if (arch) return arch;
    }
    return null;
}

/** isStlEntry(entry) -> boolean. `kind:'stl'`, MIME STL o extensión .stl. */
export function isStlEntry(entry) {
    if (!entry || typeof entry !== 'object') return false;
    if (entry.kind === 'stl') return true;
    // Un `kind` explícito distinto de stl manda aunque quede una extensión .stl
    // residual en algún campo de path (p. ej. metadata mal migrada).
    if (typeof entry.kind === 'string' && entry.kind && entry.kind !== 'other' && entry.kind !== 'file') return false;
    const mime = String(entry.mimeType || entry.mime || '').toLowerCase();
    if (mime === 'model/stl' || mime === 'application/sla') return true;
    return [entry.name, entry.fileName, entry.path, entry.storagePath, entry.relativePath, entry.url]
        .some((v) => typeof v === 'string' && STL_HINT_RE.test(v));
}

/** stlEntryKey(entry) -> string estable para identificar una entrada. */
export function stlEntryKey(entry) {
    if (entry == null) return '';
    if (typeof entry !== 'object') return String(entry);
    const raw = entry.id ?? entry.fileId ?? entry.path ?? entry.storagePath ?? entry.url ?? entry.name ?? entry.fileName ?? '';
    return raw == null ? '' : String(raw);
}

function groupIdOf(entry) {
    const raw = entry.group ?? entry.groupId ?? entry.caseId ?? entry.case ?? entry.lote ?? entry.batch;
    return raw != null && String(raw).trim() ? String(raw).trim() : '__paciente__';
}

const UUID_LIKE_RE = /^[0-9a-f]{8}-[0-9a-f-]{20,}$/i;
const HEX_LIKE_RE = /^[0-9a-f]{16,}$/i;

/**
 * groupStlFiles(entries) -> [{ id, label, count, entries }]
 * Agrupa SOLO entradas STL por `group` (alias aceptados: groupId, caseId,
 * case, lote, batch). Las entradas legacy sin grupo caen en un grupo
 * `__paciente__` ("Modelos 3D del paciente") para no perder el multi-STL
 * anterior a esta metadata. El orden de entrada se preserva.
 */
export function groupStlFiles(entries) {
    const map = new Map();
    for (const entry of Array.isArray(entries) ? entries : []) {
        if (!isStlEntry(entry)) continue;
        const gid = groupIdOf(entry);
        let group = map.get(gid);
        if (!group) {
            group = { id: gid, label: '', count: 0, entries: [] };
            map.set(gid, group);
        }
        group.entries.push(entry);
    }
    const groups = [...map.values()];
    for (const group of groups) {
        group.count = group.entries.length;
        const withLabel = group.entries.find((e) => e.caseLabel || e.caseName || e.groupLabel);
        const explicit = withLabel ? String(withLabel.caseLabel || withLabel.caseName || withLabel.groupLabel || '') : '';
        if (explicit) group.label = explicit;
        else if (group.id === '__paciente__') group.label = 'Modelos 3D del paciente';
        else if (UUID_LIKE_RE.test(group.id) || HEX_LIKE_RE.test(group.id)) group.label = 'Caso STL';
        else group.label = group.id;
    }
    return groups;
}

const ENTRY_KEY_FIELDS = ['id', 'fileId', 'path', 'storagePath', 'url', 'name', 'fileName'];
const ACTIVE_KEY_FIELDS = ['id', 'fileId', 'path', 'storagePath', 'url', 'signedUrl', 'name', 'fileName'];

function keyValues(obj, fields) {
    const values = [];
    for (const field of fields) {
        const value = obj[field];
        if (value != null && String(value).trim()) values.push(String(value).trim());
    }
    return values;
}

function baseNameOf(value) {
    const clean = String(value ?? '').split('?')[0].split('#')[0];
    return clean.split(/[\\/]/).pop() || '';
}

/**
 * resolveStlGroup(entries, active) -> group | null
 * Busca el grupo que contiene la entrada activa (`activeFileId` o un objeto
 * con id/path/name). 1) match exacto id/ruta/url/nombre; 2) match por nombre
 * base; 3) si solo hay un grupo, ese. Si hay varios y no hay match, null
 * (el visor cae al modo STL único).
 */
export function resolveStlGroup(entries, active) {
    const groups = groupStlFiles(entries);
    if (!groups.length) return null;
    const keys = active == null
        ? []
        : (typeof active === 'object' ? keyValues(active, ACTIVE_KEY_FIELDS) : [String(active).trim()].filter(Boolean));
    if (keys.length) {
        for (const group of groups) {
            for (const entry of group.entries) {
                const values = keyValues(entry, ENTRY_KEY_FIELDS);
                if (keys.some((key) => values.includes(key))) return group;
            }
        }
        const baseKeys = keys.map(baseNameOf).filter(Boolean);
        if (baseKeys.length) {
            for (const group of groups) {
                for (const entry of group.entries) {
                    const bases = keyValues(entry, ENTRY_KEY_FIELDS).map(baseNameOf).filter(Boolean);
                    if (baseKeys.some((key) => bases.includes(key))) return group;
                }
            }
        }
    }
    if (groups.length === 1) return groups[0];
    return null;
}

/** unionBounds(list) -> { min, max, size } | null */
export function unionBounds(boundsList) {
    const list = (Array.isArray(boundsList) ? boundsList : []).filter((b) => b && b.min && b.max);
    if (!list.length) return null;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const b of list) {
        for (let axis = 0; axis < 3; axis++) {
            if (b.min[axis] < min[axis]) min[axis] = b.min[axis];
            if (b.max[axis] > max[axis]) max[axis] = b.max[axis];
        }
    }
    return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

function shiftedBounds(bounds, t) {
    return {
        min: [bounds.min[0] + t[0], bounds.min[1] + t[1], bounds.min[2] + t[2]],
        max: [bounds.max[0] + t[0], bounds.max[1] + t[1], bounds.max[2] + t[2]],
        size: [bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2]],
    };
}

/**
 * buildArchLayout(models, opts) -> {
 *   mode: 'empty'|'single'|'paired'|'row'|'original',
 *   transforms: { [id]: [tx,ty,tz] },   // solo traslación (nunca espejo/escala)
 *   frame: { min, max, size } | null,
 *   pair: { upperId, lowerId } | null,
 *   upperIds, lowerIds, unclassifiedIds, fullIds,
 *   gapMm, compare,
 * }
 *
 * models: [{ id, arch:'upper'|'lower'|null, jawMode:'split'|null, bounds:{min,max} }]
 * Ya filtrado a los modelos VISIBLES.
 *  - 'paired': exactamente 1 superior + 1 inferior (sin sin-clasificar). La
 *    inferior conserva su posición; la superior se traslada en X/Z para
 *    centrar su arcada sobre la inferior y en Y para que su plano oclusal
 *    (`minY` de la superior) quede `gapMm` sobre el plano oclusal inferior
 *    (`maxY` de la inferior). Así la superior siempre queda ARRIBA.
 *  - 'row': varios modelos sin pareja inequívoca (misma arcada, sin clasificar,
 *    etc.): fila en X preservando orden, con `rowGapMm`. NO se coloca nada en
 *    posición oclusal si hay arcadas sin clasificar.
 *  - 'original': un modelo con 2 arcadas (`splitJaws`) u opción compare=false:
 *    se respeta la posición original de cada archivo.
 *  - 'single': un solo modelo visible, sin traslación.
 */
export function buildArchLayout(models, opts = {}) {
    const list = (Array.isArray(models) ? models : [])
        .filter((m) => m && m.id != null && m.bounds && m.bounds.min && m.bounds.max);
    const compare = opts.compare !== false;
    const gapMm = Number.isFinite(opts.gapMm) ? Math.max(0, opts.gapMm) : ARCH_COMPARE_GAP_MM;
    const rowGapMm = Number.isFinite(opts.rowGapMm) ? Math.max(0, opts.rowGapMm) : ARCH_ROW_GAP_MM;
    const transforms = {};
    const upperIds = [];
    const lowerIds = [];
    const unclassifiedIds = [];
    const fullIds = [];
    for (const m of list) {
        transforms[m.id] = [0, 0, 0];
        const arch = m.arch === 'upper' || m.arch === 'lower' ? m.arch : null;
        if (m.jawMode === 'split') fullIds.push(m.id);
        else if (arch === 'upper') upperIds.push(m.id);
        else if (arch === 'lower') lowerIds.push(m.id);
        else unclassifiedIds.push(m.id);
    }
    const base = { transforms, upperIds, lowerIds, unclassifiedIds, fullIds, gapMm, compare };
    if (!list.length) return { ...base, mode: 'empty', frame: null, pair: null };

    if (!compare || list.length === 1) {
        return {
            ...base,
            mode: list.length === 1 ? 'single' : 'original',
            frame: unionBounds(list.map((m) => m.bounds)),
            pair: null,
        };
    }

    // Un archivo con dos arcadas ya trae su relación espacial: no se toca.
    if (fullIds.length > 0) {
        return { ...base, mode: 'original', frame: unionBounds(list.map((m) => m.bounds)), pair: null };
    }

    if (upperIds.length === 1 && lowerIds.length === 1 && unclassifiedIds.length === 0) {
        const upper = list.find((m) => m.id === upperIds[0]);
        const lower = list.find((m) => m.id === lowerIds[0]);
        const ucx = (upper.bounds.min[0] + upper.bounds.max[0]) / 2;
        const ucz = (upper.bounds.min[2] + upper.bounds.max[2]) / 2;
        const lcx = (lower.bounds.min[0] + lower.bounds.max[0]) / 2;
        const lcz = (lower.bounds.min[2] + lower.bounds.max[2]) / 2;
        const t = [
            lcx - ucx,
            lower.bounds.max[1] + gapMm - upper.bounds.min[1],
            lcz - ucz,
        ];
        transforms[upper.id] = t;
        return {
            ...base,
            mode: 'paired',
            frame: unionBounds([shiftedBounds(upper.bounds, t), lower.bounds]),
            pair: { upperId: upper.id, lowerId: lower.id },
        };
    }

    // Fila: sin solape en X, mismo Y/Z originales, preservando el orden recibido.
    let cursor = 0;
    const shifted = [];
    for (const m of list) {
        const t = [cursor - m.bounds.min[0], 0, 0];
        transforms[m.id] = t;
        shifted.push(shiftedBounds(m.bounds, t));
        cursor += (m.bounds.max[0] - m.bounds.min[0]) + rowGapMm;
    }
    return { ...base, mode: 'row', frame: unionBounds(shifted), pair: null };
}
