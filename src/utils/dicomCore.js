/**
 * dicomCore.js
 * Núcleo puro (sin DOM) para el visor DICOM/CBCT:
 *  - parseo con dicom-parser de archivos DICOM sin comprimir (implícito/explícito VR little endian)
 *  - construcción de volumen HU (slope/intercept) desde frames multi-frame o single-frame
 *  - inferencia de spacing.z real desde la serie de IPP entre frames consecutivos (multi-frame)
 *  - extracción de planos MPR (axial/sagital/coronal)
 *  - LUT de ventana (WC/WW + invertir) y presets de ventana
 *  - detección del primer frame con contenido (CBCT reales suelen traer frames vacíos al inicio)
 *
 * Lo usan DicomViewerModal.jsx (navegador) y /tests/smoke.mjs (node). Debe seguir importable en node.
 */
import dicomParser from 'dicom-parser';

// --- Presets de ventana (estilo CBCTHub) ---
export const PRESETS = [
    { id: 'bone', label: 'Hueso', wc: 500, ww: 2500 },
    { id: 'soft', label: 'Tejido blando', wc: 40, ww: 400 },
    { id: 'auto', label: 'Auto 2-98%', auto: 'percentile' },
    { id: 'full', label: 'Rango completo', auto: 'full' },
];

const CLAMP = (v, min, max) => Math.min(max, Math.max(min, v));

// Sintaxis de transferencia sin comprimir: implicit VR LE y explicit VR LE
const UNCOMPRESSED_TS = new Set([
    '1.2.840.10008.1.2',
    '1.2.840.10008.1.2.1',
    '1.2.840.10008.1.2.1.99', // deflated: dicom-parser no lo infla; tratarlo como no soportado
]);
const DEFLATED_TS = '1.2.840.10008.1.2.1.99';

export function isCompressedTransferSyntax(uid) {
    if (!uid) return true; // sin UID no podemos garantizar decode propio
    if (uid === DEFLATED_TS) return true;
    return !UNCOMPRESSED_TS.has(uid);
}

function multiDS(dataSet, tag) {
    const s = dataSet.string(tag);
    if (!s) return null;
    const parts = s.split('\\').map(parseFloat).filter((n) => Number.isFinite(n));
    return parts.length ? parts : null;
}

function firstNum(dataSet, tag) {
    const arr = multiDS(dataSet, tag);
    return arr ? arr[0] : null;
}

/**
 * inferSpacingZ({ perFrameIpp, nFrames, sliceThickness, sliceGap, iop })
 * Inferencia del espaciado entre cortes (eje Z del volumen):
 *  1. Fuente primaria: la serie de IPP (Image Position Patient) de frames CONSECUTIVOS.
 *     El paso entre cortes es la proyección del delta IPP sobre la normal del plano
 *     (producto cruz de la IOP, Image Orientation Patient); sin IOP válida, distancia
 *     euclídea. Se usa la MEDIANA de los pasos: es robusta a IPP no uniforme
 *     (jitter del equipo, cortes duplicados) y a un frame desalineado aislado.
 *  2. Fallback: SliceThickness (o SliceGap si existe).
 * Devuelve { z: número mm, source: 'ipp' | 'thickness' | 'default' }.
 */
export function inferSpacingZ({ perFrameIpp, nFrames, sliceThickness, sliceGap, iop }) {
    const fallback = sliceGap || sliceThickness || 1;
    const fallbackSource = (sliceGap || sliceThickness) ? 'thickness' : 'default';
    if (!nFrames || nFrames < 2) return { z: fallback, source: fallbackSource };
    const pts = (Array.isArray(perFrameIpp) ? perFrameIpp : []).filter((p) => Array.isArray(p) && p.length >= 3 && p.every((n) => Number.isFinite(n)));
    if (pts.length < 2) return { z: fallback, source: fallbackSource };

    // Normal del plano de corte desde IOP (row x column), normalizada
    let normal = null;
    if (Array.isArray(iop) && iop.length >= 6 && iop.every((n) => Number.isFinite(n))) {
        const nx = iop[1] * iop[5] - iop[2] * iop[4];
        const ny = iop[2] * iop[3] - iop[0] * iop[5];
        const nz = iop[0] * iop[4] - iop[1] * iop[3];
        const len = Math.hypot(nx, ny, nz);
        if (len > 1e-8) normal = [nx / len, ny / len, nz / len];
    }

    const steps = [];
    for (let k = 1; k < pts.length; k++) {
        const dx = pts[k][0] - pts[k - 1][0];
        const dy = pts[k][1] - pts[k - 1][1];
        const dz = pts[k][2] - pts[k - 1][2];
        const d = normal
            ? Math.abs(dx * normal[0] + dy * normal[1] + dz * normal[2])
            : Math.hypot(dx, dy, dz);
        if (d > 1e-6 && Number.isFinite(d)) steps.push(d);
    }
    if (!steps.length) return { z: fallback, source: fallbackSource };

    steps.sort((a, b) => a - b);
    const mid = (steps.length - 1) >> 1;
    const median = steps.length % 2 === 1
        ? steps[mid]
        : (steps[mid] + steps[mid + 1]) / 2;
    if (!Number.isFinite(median) || median <= 1e-4) return { z: fallback, source: fallbackSource };
    return { z: median, source: 'ipp' };
}

// media de voxels > 0 tras aplicar slope/intercept (criterio del diseño validado)
export function frameHasContent(hu, threshold = 0) {
    let sum = 0;
    for (let i = 0; i < hu.length; i++) sum += hu[i];
    return (sum / hu.length) > threshold;
}

/**
 * extractPerFrameIpp(ds, nFrames) -> array de [x,y,z] por frame (o null)
 * Lee la secuencia Per-frame Functional Groups (5200,9230): cada item trae
 * Plane Position Sequence (0020,9113) con Image Position Patient (0020,0032).
 * Si la secuencia no existe o está incompleta, devuelve null (fallback thickness).
 */
function extractPerFrameIpp(ds, nFrames) {
    const seq = ds.elements['x52009230'];
    if (!seq || !Array.isArray(seq.items) || seq.items.length < 2) return null;
    const out = [];
    for (let i = 0; i < Math.min(seq.items.length, nFrames); i++) {
        const item = seq.items[i];
        const planePos = item?.dataSet?.elements?.['x00209113'];
        // dicom-parser expone los items de una SQ como planePos.items[].dataSet
        // (no como .dataSet directo sobre el elemento)
        const pds = planePos?.items?.[0]?.dataSet;
        const v = pds ? multiDS(pds, 'x00200032') : null;
        out.push(v && v.length >= 3 ? [v[0], v[1], v[2]] : null);
    }
    // exigir al menos 2 posiciones legibles para considerar la serie utilizable
    const usable = out.filter(Boolean).length;
    return usable >= 2 ? out : null;
}

/**
 * buildDicomVolume(bytes: Uint8Array)
 * Devuelve { ok, reason, compressed, dims, spacing, slope, intercept, voi, volume, info, firstContentFrame, huMin, huMax }
 * volume es Float32Array en HU, indexado (frame*rows + y)*cols + x.
 */
export function buildDicomVolume(bytes) {
    let ds;
    try {
        ds = dicomParser.parseDicom(bytes);
    } catch {
        return { ok: false, reason: 'parse' };
    }

    const tsUID = ds.string('x00020010') || '';
    const compressed = isCompressedTransferSyntax(tsUID);
    // TS comprimido: el decodificador CPU propio no aplica; el visor usa el respaldo cornerstone
    if (compressed) return { ok: false, reason: 'compressed', compressed: true };

    const rows = ds.uint16('x00280010');
    const cols = ds.uint16('x00280011');
    const frames = ds.intString('x00280008') || 1;
    const bitsAllocated = ds.uint16('x00280100');
    const pixelRepresentation = ds.uint16('x00280103') || 0;
    const samplesPerPixel = ds.uint16('x00280002') || 1;
    const photo = (ds.string('x00280004') || '').trim();

    const slope = firstNum(ds, 'x00281053') ?? 1;
    const intercept = firstNum(ds, 'x00281052') ?? 0;
    const wcTag = multiDS(ds, 'x00281050');
    const wwTag = multiDS(ds, 'x00281051');
    const wc = wcTag ? wcTag[0] : null;
    const ww = wwTag ? wwTag[0] : null;
    const spacingTag = multiDS(ds, 'x00280030');
    const sliceThickness = firstNum(ds, 'x00180050');
    const sliceGap = firstNum(ds, 'x00180088');
    const iop = multiDS(ds, 'x00200037');
    const modality = (ds.string('x00080060') || '').trim();
    const patientName = (ds.string('x00100010') || '').replace(/\^/g, ' ').trim();
    const studyDate = (ds.string('x00080020') || '').trim();
    const seriesDescription = (ds.string('x0008103e') || '').trim();
    const manufacturer = (ds.string('x00080070') || '').trim();
    const kvp = firstNum(ds, 'x00180060');
    const mas = firstNum(ds, 'x00181151');

    if (!rows || !cols) return { ok: false, reason: 'dims', compressed };
    if (samplesPerPixel !== 1) return { ok: false, reason: 'samples', compressed };
    if (bitsAllocated !== 8 && bitsAllocated !== 16) return { ok: false, reason: 'bits', compressed };

    const pxElement = ds.elements['x7fe00010'];
    if (!pxElement) return { ok: false, reason: 'pixeldata', compressed };

    const voxelsPerFrame = rows * cols;
    const bytesPerVoxel = bitsAllocated / 8;
    const expected = voxelsPerFrame * frames * bytesPerVoxel;
    const available = pxElement.length;
    if (available < expected) {
        // length indefinido (encapsulado) o truncado: no podemos decodificar por CPU
        return { ok: false, reason: 'encapsulated', compressed: true };
    }

    const nFramesReal = Math.floor(available / (voxelsPerFrame * bytesPerVoxel));
    const pixelOffset = pxElement.dataOffset;

    // Lectura cruda -> HU
    const nVox = voxelsPerFrame * nFramesReal;
    const volume = new Float32Array(nVox);
    const view8 = new DataView(bytes.buffer, bytes.byteOffset + pixelOffset, available);

    if (bitsAllocated === 8) {
        for (let i = 0; i < nVox; i++) volume[i] = view8.getUint8(i) * slope + intercept;
    } else if (pixelRepresentation === 1) {
        for (let i = 0; i < nVox; i++) volume[i] = view8.getInt16(i * 2, true) * slope + intercept;
    } else {
        for (let i = 0; i < nVox; i++) volume[i] = view8.getUint16(i * 2, true) * slope + intercept;
    }

    // Estadísticas por frame + primer frame con contenido (media > 0 en HU)
    const frameStats = new Array(nFramesReal);
    let firstContentFrame = -1;
    for (let f = 0; f < nFramesReal; f++) {
        const off = f * voxelsPerFrame;
        let sum = 0;
        for (let i = 0; i < voxelsPerFrame; i++) sum += volume[off + i];
        const mean = sum / voxelsPerFrame;
        frameStats[f] = { mean };
        if (firstContentFrame < 0 && frameHasContent(volume.subarray(off, off + voxelsPerFrame))) {
            firstContentFrame = f;
        }
    }
    if (firstContentFrame < 0) firstContentFrame = 0;

    // Rango HU global (muestreo estrided para velocidad)
    let huMin = Infinity, huMax = -Infinity;
    const stride = Math.max(1, Math.floor(nVox / 400000));
    for (let i = 0; i < nVox; i += stride) {
        const v = volume[i];
        if (v < huMin) huMin = v;
        if (v > huMax) huMax = v;
    }
    if (!Number.isFinite(huMin)) { huMin = 0; huMax = 1; }

    // Percentiles 2-98 (muestreo)
    const sample = [];
    const stride2 = Math.max(1, Math.floor(nVox / 200000));
    for (let i = 0; i < nVox; i += stride2) sample.push(volume[i]);
    sample.sort((a, b) => a - b);
    const p2 = sample.length ? sample[Math.floor(0.02 * (sample.length - 1))] : huMin;
    const p98 = sample.length ? sample[Math.floor(0.98 * (sample.length - 1))] : huMax;

    // Espaciado físico en mm
    const sx = spacingTag ? spacingTag[1] : 1; // PixelSpacing[1] = espaciado entre columnas (x)
    const sy = spacingTag ? spacingTag[0] : sx; // PixelSpacing[0] = espaciado entre filas (y)
    // FIX visores-2 (V0): la inferencia previa de spacing.z era un no-op (asignaba
    // sliceThickness || sz sin usar el IPP). Ahora se infiere el espaciado REAL
    // entre cortes desde la serie de IPP de la secuencia Per-frame Functional
    // Groups (0020,9113 -> 0020,0032), con mediana de pasos consecutivos y
    // fallback a SliceThickness. Medir en mm sobre los planos con Z depende de esto.
    const perFrameIpp = extractPerFrameIpp(ds, nFramesReal);
    const spacingZ = inferSpacingZ({ perFrameIpp, nFrames: nFramesReal, sliceThickness, sliceGap, iop });
    const sz = spacingZ.z;

    return {
        ok: true,
        compressed: false,
        dims: { x: cols, y: rows, z: nFramesReal },
        spacing: { x: sx, y: sy, z: sz },
        spacingZSource: spacingZ.source,
        slope, intercept,
        voi: {
            wc: wc ?? Math.round((huMin + huMax) / 2),
            ww: ww ?? Math.max(1, huMax - huMin),
        },
        autoRange: { lower: p2, upper: p98 },
        fullRange: { lower: huMin, upper: huMax },
        firstContentFrame,
        frameStats,
        huMin, huMax,
        photo,
        info: {
            modality, patientName, studyDate, seriesDescription, manufacturer,
            kvp, mas, thickness: sliceThickness, transferSyntax: tsUID,
        },
        volume,
    };
}

// --- Extracción de planos MPR ---
// Convención: volume[(z*rows + y)*cols + x]; dims {x: cols, y: rows, z: nFrames}
// Axial: matriz rows x cols   (fila de salida = y, columna = x)
export function extractAxial(volume, dims, z, out) {
    const { x: nx, y: ny } = dims;
    const base = z * nx * ny;
    for (let y = 0; y < ny; y++) {
        const src = base + y * nx;
        const dst = y * nx;
        for (let x = 0; x < nx; x++) out[dst + x] = volume[src + x];
    }
    return { w: nx, h: ny };
}

// Coronal: matriz nz x cols (fila de salida = z, columna = x)
export function extractCoronal(volume, dims, y, out) {
    const { x: nx, y: ny, z: nz } = dims;
    for (let z = 0; z < nz; z++) {
        const src = (z * ny + y) * nx;
        const dst = z * nx;
        for (let x = 0; x < nx; x++) out[dst + x] = volume[src + x];
    }
    return { w: nx, h: nz };
}

// Sagital: matriz nz x rows (fila de salida = z, columna = y)
export function extractSagittal(volume, dims, x, out) {
    const { x: nx, y: ny, z: nz } = dims;
    for (let z = 0; z < nz; z++) {
        const base = z * ny * nx + x;
        const dst = z * ny;
        for (let y = 0; y < ny; y++) out[dst + y] = volume[base + y * nx];
    }
    return { w: ny, h: nz };
}

// --- LUT de ventana: HU -> byte gris ---
// out: Uint8ClampedArray RGBA. matW/matH según el plano. skipAlpha: deja alpha en 255 ya inicializado.
export function applyWindowLUT(src, srcLen, out, wc, ww, invert, offset = 0) {
    const half = ww / 2;
    const lo = wc - half;
    const scale = 255 / Math.max(1e-6, ww);
    for (let i = 0; i < srcLen; i++) {
        let g = (src[i] - lo) * scale;
        g = g < 0 ? 0 : g > 255 ? 255 : g;
        if (invert) g = 255 - g;
        const o = offset + i * 4;
        out[o] = g; out[o + 1] = g; out[o + 2] = g; out[o + 3] = 255;
    }
}

// Vector en mm entre dos puntos del panel (coords voxel/fraccionales), según el plano
// plane: 'axial' (dx=spacing.x, dy=spacing.y) | 'coronal' (dx=spacing.x, dy=spacing.z) | 'sagittal' (dx=spacing.y, dy=spacing.z)
export function vectorMm(dxVox, dyVox, spacing, plane) {
    const sx = plane === 'sagittal' ? spacing.y : spacing.x;
    const sy = plane === 'axial' ? spacing.y : spacing.z;
    return { x: dxVox * sx, y: dyVox * sy };
}

// Distancia en mm entre dos voxels, según el plano y el espaciado
export function distanceMm(dxVox, dyVox, spacing, plane) {
    const v = vectorMm(dxVox, dyVox, spacing, plane);
    return Math.sqrt(v.x * v.x + v.y * v.y);
}

/**
 * angleDeg(a, b, c, spacing, plane) -> ángulo en grados con vértice en b.
 * Puntos {u,v} en coords voxel del panel; los vectores se llevan a mm con el
 * spacing del plano (si no, un voxel anisotrópico distorsionaría el ángulo).
 */
export function angleDeg(a, b, c, spacing, plane) {
    const va = vectorMm(a.u - b.u, a.v - b.v, spacing, plane);
    const vc = vectorMm(c.u - b.u, c.v - b.v, spacing, plane);
    const la = Math.hypot(va.x, va.y);
    const lc = Math.hypot(vc.x, vc.y);
    if (la < 1e-9 || lc < 1e-9) return 0;
    const cos = (va.x * vc.x + va.y * vc.y) / (la * lc);
    return Math.acos(CLAMP(cos, -1, 1)) * (180 / Math.PI);
}

/**
 * densityStats(src, w, h, roi) -> estadísticas de densidad HU dentro de un ROI
 * circular sobre el buffer HU del panel (Float32Array de w*h, exacto, no LUT).
 * roi: { cx, cy, r } en voxels del panel (centro fraccional, radio en voxels).
 * Devuelve { n, mean, min, max, sd } o null si el ROI no cubre ningún voxel.
 */
export function densityStats(src, w, h, roi) {
    if (!src || !w || !h || !roi) return null;
    const r = Math.max(0.5, roi.r);
    const x0 = Math.max(0, Math.floor(roi.cx - r));
    const x1 = Math.min(w - 1, Math.ceil(roi.cx + r));
    const y0 = Math.max(0, Math.floor(roi.cy - r));
    const y1 = Math.min(h - 1, Math.ceil(roi.cy + r));
    if (x1 < x0 || y1 < y0) return null;
    const r2 = r * r;
    let n = 0, sum = 0, sumSq = 0, min = Infinity, max = -Infinity;
    for (let y = y0; y <= y1; y++) {
        const dy = y - roi.cy;
        const rowOff = y * w;
        for (let x = x0; x <= x1; x++) {
            const dx = x - roi.cx;
            if (dx * dx + dy * dy > r2) continue;
            const hu = src[rowOff + x];
            if (!Number.isFinite(hu)) continue;
            n++; sum += hu; sumSq += hu * hu;
            if (hu < min) min = hu;
            if (hu > max) max = hu;
        }
    }
    if (!n) return null;
    const mean = sum / n;
    const variance = Math.max(0, sumSq / n - mean * mean);
    return { n, mean, min, max, sd: Math.sqrt(variance) };
}

/**
 * quantizeVolume(volume, huMin, huMax) -> Uint8Array 0..255
 * Cuantiza el volumen HU a 8 bits para la textura 3D del DVR/MIP (V2) y para la
 * copia liviana que viaja al worker de la panorámica (V4). Los valores fuera del
 * rango se clampean; la medición HU del MPR sigue leyendo el Float32Array original.
 */
export function quantizeVolume(volume, huMin = -1000, huMax = 3095) {
    const n = volume.length;
    const out = new Uint8Array(n);
    const scale = 255 / Math.max(1e-6, huMax - huMin);
    for (let i = 0; i < n; i++) {
        const t = (volume[i] - huMin) * scale;
        out[i] = t < 0 ? 0 : t > 255 ? 255 : t | 0;
    }
    return out;
}

// ============================================================================
// V4 — CURVA PANORÁMICA + CROSS-SECTIONS
// ============================================================================

/**
 * sampleTrilinear(volume, dims, x, y, z, outside) -> HU interpolado.
 * (x,y,z) en coords voxel fraccionales; convención (z*rows + y)*cols + x.
 * Fuera del volumen (con margen de medio voxel) devuelve `outside` (aire).
 * Array-agnóstico: sirve para el Float32Array HU y para la copia Uint8
 * cuantizada del worker (que luego de-quantiza a HU).
 */
export function sampleTrilinear(volume, dims, x, y, z, outside = -1000) {
    if (x < -0.5 || y < -0.5 || z < -0.5 || x > dims.x - 0.5 || y > dims.y - 0.5 || z > dims.z - 0.5) return outside;
    const x0 = CLAMP(Math.floor(x), 0, dims.x - 1), xf = CLAMP(x0 + 1, 0, dims.x - 1), tx = x - x0;
    const y0 = CLAMP(Math.floor(y), 0, dims.y - 1), yf = CLAMP(y0 + 1, 0, dims.y - 1), ty = y - y0;
    const z0 = CLAMP(Math.floor(z), 0, dims.z - 1), zf = CLAMP(z0 + 1, 0, dims.z - 1), tz = z - z0;
    const nx = dims.x, ny = dims.y;
    const c000 = volume[(z0 * ny + y0) * nx + x0], c100 = volume[(z0 * ny + y0) * nx + xf];
    const c010 = volume[(z0 * ny + yf) * nx + x0], c110 = volume[(z0 * ny + yf) * nx + xf];
    const c001 = volume[(zf * ny + y0) * nx + x0], c101 = volume[(zf * ny + y0) * nx + xf];
    const c011 = volume[(zf * ny + yf) * nx + x0], c111 = volume[(zf * ny + yf) * nx + xf];
    const c00 = c000 + (c100 - c000) * tx, c10 = c010 + (c110 - c010) * tx;
    const c01 = c001 + (c101 - c001) * tx, c11 = c011 + (c111 - c011) * tx;
    const c0 = c00 + (c10 - c00) * ty, c1 = c01 + (c11 - c01) * ty;
    return c0 + (c1 - c0) * tz;
}

/**
 * suggestCurveColumns(volume, dims, opts) -> Float32Array [x, y, peso] por columna.
 * Sugerencia automática de la curva panorámica (V4): umbral de hueso (HU >
 * `threshold`, ~350 con ventana hueso) acumulado sobre las axiales superpuestas
 * (rango z0..z1 con paso zStep); para cada columna x devuelve el centroide en y
 * de los voxels hueso ponderado por HU, junto a su peso total. Las columnas sin
 * hueso no se emiten. Corre en el worker (dicomPanoWorker) para no bloquear la UI.
 */
export function suggestCurveColumns(volume, dims, opts = {}) {
    const threshold = opts.threshold ?? 350;
    const z0 = Math.max(0, Math.floor(opts.z0 ?? 0));
    const z1 = Math.min(dims.z - 1, Math.ceil(opts.z1 ?? dims.z - 1));
    const zStep = Math.max(1, opts.zStep ?? 1);
    const sumY = new Float64Array(dims.x);
    const sumW = new Float64Array(dims.x);
    for (let z = z0; z <= z1; z += zStep) {
        const base = z * dims.y * dims.x;
        for (let y = 0; y < dims.y; y++) {
            const row = base + y * dims.x;
            for (let x = 0; x < dims.x; x++) {
                const hu = volume[row + x];
                if (hu > threshold) { sumY[x] += y * hu; sumW[x] += hu; }
            }
        }
    }
    const out = [];
    for (let x = 0; x < dims.x; x++) {
        if (sumW[x] > (opts.minWeight ?? 0)) out.push(x, sumY[x] / sumW[x], sumW[x]);
    }
    return Float32Array.from(out);
}

/**
 * curveFromCandidates(cands, maxPoints, minWeightFrac) -> Float32Array [x,y,...]
 * (coords voxel del plano axial) o null si no hay arco detectable.
 * Filtra columnas débiles (peso < mediana*minWeightFrac), toma hasta maxPoints
 * puntos equiespaciados en x dentro del rango válido e interpola y en los huecos.
 */
export function curveFromCandidates(cands, maxPoints = 14, minWeightFrac = 0.3) {
    const n = Math.floor(cands.length / 3);
    if (n < 2) return null;
    const rows = [];
    for (let i = 0; i < n; i++) rows.push([cands[i * 3], cands[i * 3 + 1], cands[i * 3 + 2]]);
    rows.sort((a, b) => a[0] - b[0]);
    const weights = rows.map((r) => r[2]).sort((a, b) => a - b);
    const medianW = weights[n >> 1];
    const strong = rows.filter((r) => r[2] >= medianW * minWeightFrac);
    if (strong.length < 2) return null;
    const x0 = strong[0][0], x1 = strong[strong.length - 1][0];
    if (x1 - x0 < 2) return null;
    const K = Math.max(3, Math.min(maxPoints, strong.length));
    const out = [];
    let j = 0;
    for (let k = 0; k < K; k++) {
        const xt = x0 + ((x1 - x0) * k) / (K - 1);
        while (j < strong.length - 1 && strong[j + 1][0] < xt) j++;
        const a = strong[j], b = strong[Math.min(strong.length - 1, j + 1)];
        const f = b[0] > a[0] ? CLAMP((xt - a[0]) / (b[0] - a[0]), 0, 1) : 0;
        out.push(Math.round(xt), a[1] + (b[1] - a[1]) * f);
    }
    return Float32Array.from(out);
}

/**
 * catmullRomSpline(ctrl, samplesPerSeg) -> Float32Array [x,y,...] muestreada.
 * Catmull-Rom estándar (tangentes por diferencias finitas de vecinos); pasa
 * exactamente por los puntos de control. ctrl: flat [x0,y0,x1,y1,...], n>=2.
 */
export function catmullRomSpline(ctrl, samplesPerSeg = 16) {
    const n = Math.floor(ctrl.length / 2);
    if (n < 2) return Float32Array.from(ctrl);
    const cr = (p0, p1, p2, p3, t) => {
        const t2 = t * t, t3 = t2 * t;
        return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
    };
    const out = [];
    for (let i = 0; i < n - 1; i++) {
        const i0 = 2 * Math.max(0, i - 1), i1 = 2 * i, i2 = 2 * (i + 1), i3 = 2 * Math.min(n - 1, i + 2);
        const p0x = ctrl[i0], p0y = ctrl[i0 + 1], p1x = ctrl[i1], p1y = ctrl[i1 + 1];
        const p2x = ctrl[i2], p2y = ctrl[i2 + 1], p3x = ctrl[i3], p3y = ctrl[i3 + 1];
        for (let k = 0; k < samplesPerSeg; k++) {
            const t = k / samplesPerSeg;
            out.push(cr(p0x, p1x, p2x, p3x, t), cr(p0y, p1y, p2y, p3y, t));
        }
    }
    out.push(ctrl[2 * (n - 1)], ctrl[2 * (n - 1) + 1]);
    return Float32Array.from(out);
}

/**
 * resampleByStep(points, stepMm, spacing) -> { pts, cum, totalMm }
 * Re-muestrea la polilínea (flat voxel [x,y] del plano axial) a paso fijo en mm
 * de arco (usa spacing.x/y para pasar a mm). Devuelve pts en voxel y cum (mm
 * acumulado por punto); el último punto siempre se incluye.
 */
export function resampleByStep(points, stepMm, spacing) {
    const n = Math.floor(points.length / 2);
    const mm = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) { mm[2 * i] = points[2 * i] * spacing.x; mm[2 * i + 1] = points[2 * i + 1] * spacing.y; }
    // longitud total
    let total = 0;
    for (let i = 1; i < n; i++) total += Math.hypot(mm[2 * i] - mm[2 * i - 2], mm[2 * i + 1] - mm[2 * i - 1]);
    const count = Math.max(2, Math.floor(total / Math.max(1e-6, stepMm)) + 1);
    const pts = new Float32Array(count * 2);
    const cum = new Float32Array(count);
    let seg = 1, segLen = 0, acc = 0;
    pts[0] = points[0]; pts[1] = points[1];
    for (let k = 1; k < count; k++) {
        const target = Math.min(total, k * stepMm);
        while (seg < n) {
            const segStart = acc;
            const a = [mm[2 * (seg - 1)], mm[2 * (seg - 1) + 1]], b = [mm[2 * seg], mm[2 * seg + 1]];
            segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
            if (segStart + segLen >= target - 1e-9 || seg === n - 1) {
                const f = segLen > 1e-12 ? CLAMP((target - segStart) / segLen, 0, 1) : 0;
                pts[2 * k] = (a[0] + (b[0] - a[0]) * f) / spacing.x;
                pts[2 * k + 1] = (a[1] + (b[1] - a[1]) * f) / spacing.y;
                cum[k] = target;
                break;
            }
            acc = segStart + segLen;
            seg++;
        }
    }
    cum[0] = 0;
    return { pts, cum, totalMm: total, count };
}

/**
 * sampleOblique(volume, dims, spacing, o) -> { w, h, stepMm, data: Float32Array HU }
 * Cross-section perpendicular a la curva panorámica (V4): grilla regular en mm
 * centrada en (px,py,pz) voxel; eje horizontal = normal in-plane unitaria en mm
 * (nX,nY); eje vertical = eje z del volumen. Muestreo trilineal; fuera del
 * volumen devuelve `outside` (aire). data[j*w + i], origen arriba-izquierda.
 */
export function sampleOblique(volume, dims, spacing, o) {
    const step = o.stepMm ?? Math.min(spacing.x, spacing.z);
    const w = Math.max(2, Math.round(o.wMm / step) + 1);
    const h = Math.max(2, Math.round(o.hMm / step) + 1);
    const data = new Float32Array(w * h);
    const nxV = o.nX / spacing.x, nyV = o.nY / spacing.y;
    const zStepVox = step / spacing.z;
    for (let j = 0; j < h; j++) {
        const z = o.pz + (j - (h - 1) / 2) * zStepVox;
        const base = j * w;
        for (let i = 0; i < w; i++) {
            const a = (i - (w - 1) / 2) * step;
            data[base + i] = sampleTrilinear(volume, dims, o.px + nxV * a, o.py + nyV * a, z, o.outside ?? -1000);
        }
    }
    return { w, h, stepMm: step, data };
}

/**
 * sampleStrip(volume, dims, spacing, o) -> { w, h, stepMm, data }
 * Panorámica compuesta (bonus V4): para cada punto de la curva re-muestreada
 * (flat voxel [x,y]) genera una columna cuyo valor es el MÁXIMO HU a lo largo
 * de la normal in-plane dentro de la semiventana ±wMm/2 (re-proyección tipo MIP
 * perpendicular al arco). data[j*w + i], fila j = altura (z), columna i = punto i.
 */
export function sampleStrip(volume, dims, spacing, o) {
    const step = o.stepMm ?? Math.min(spacing.x, spacing.z);
    const nPts = Math.floor(o.pts.length / 2);
    const h = Math.max(2, Math.round(o.hMm / step) + 1);
    const data = new Float32Array(nPts * h);
    const half = o.wMm / 2;
    const zStepVox = step / spacing.z;
    for (let i = 0; i < nPts; i++) {
        // tangente en mm por vecinos -> normal in-plane unitaria
        const ia = Math.max(0, i - 1), ib = Math.min(nPts - 1, i + 1);
        const tx = (o.pts[2 * ib] - o.pts[2 * ia]) * spacing.x;
        const ty = (o.pts[2 * ib + 1] - o.pts[2 * ia + 1]) * spacing.y;
        const tl = Math.hypot(tx, ty) || 1;
        const nxV = (-ty / tl) / spacing.x, nyV = (tx / tl) / spacing.y;
        for (let j = 0; j < h; j++) {
            const z = (o.pz ?? dims.z / 2) + (j - (h - 1) / 2) * zStepVox;
            let best = -Infinity;
            const nA = Math.max(1, Math.round(half / step));
            for (let a = -nA; a <= nA; a++) {
                const d = a * step;
                const v = sampleTrilinear(volume, dims, o.pts[2 * i] + nxV * d, o.pts[2 * i + 1] + nyV * d, z, o.outside ?? -1000);
                if (v > best) best = v;
            }
            data[j * nPts + i] = best;
        }
    }
    return { w: nPts, h, stepMm: step, data };
}

// ============================================================================
// CBCT MULTIARCHIVO — carpeta de cortes DICOM individuales y varias series
// ----------------------------------------------------------------------------
// Flujo:
//   1. probeDicom(bytes): lee cabecera + metadatos de un archivo (single o
//      multi-frame) sin copiar el pixel data. Devuelve StudyInstanceUID,
//      SeriesInstanceUID, InstanceNumber, IPP/IOP, dimensiones, etc.
//   2. groupDicomSeries(items): agrupa por estudio/serie usando los UIDs DICOM
//      (con fallback a la metadata de subida: studyUid/seriesUid/series/carpeta).
//   3. orderDicomSlices(items): ordena por posición geométrica (IPP proyectado
//      sobre la normal de IOP) y, si no hay IPP, por InstanceNumber o nombre.
//   4. buildDicomVolumeFromSlices(items): arma el MISMO volumen HU Float32 que
//      buildDicomVolume a partir de N cortes single-frame. Detecta huecos de
//      posición (los rellena con aire -1000 HU para conservar la escala y los
//      reporta), separa archivos corruptos/inservibles y devuelve `warnings`.
// El CBCT de archivo único sigue usando buildDicomVolume (sin cambios).
// ============================================================================
export const MAX_MULTISLICE_VOXELS = 140_000_000; // ~560 MB en Float32
export const MAX_MULTISLICE_SLICES = 2000;
export const MAX_MISSING_FILL = 256;

const DICOM_ISSUE_LABELS = {
    empty: 'archivo vacío',
    parse: 'archivo dañado o no es un DICOM válido',
    compressed: 'transfer syntax comprimida (no permite reconstrucción MPR)',
    dims: 'faltan dimensiones de imagen (Rows/Columns)',
    samples: 'formato de píxel no soportado (SamplesPerPixel distinto de 1)',
    bits: 'profundidad de bits no soportada (solo 8 o 16 bits)',
    pixeldata: 'sin datos de píxel (PixelData)',
    encapsulated: 'datos de píxel truncados o encapsulados',
    'dims-mismatch': 'tamaño de imagen distinto al resto de la serie',
    multiframe: 'archivo multi-frame combinado con cortes individuales',
    download: 'no se pudo descargar el archivo',
    'no-bytes': 'sin contenido para leer',
};

export function dicomIssueLabel(reason) {
    return DICOM_ISSUE_LABELS[reason] || 'archivo DICOM no utilizable';
}

const isFiniteTriple = (v) => Array.isArray(v) && v.length >= 3
    && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]);
const hasIpp = (meta) => isFiniteTriple(meta?.ipp);

function dicomStr(ds, tag) {
    return (ds.string(tag) || '').replace(/\0/g, '').trim();
}

function normalFromIop(iop) {
    if (!Array.isArray(iop) || iop.length < 6 || !iop.every((n) => Number.isFinite(n))) return null;
    const nx = iop[1] * iop[5] - iop[2] * iop[4];
    const ny = iop[2] * iop[3] - iop[0] * iop[5];
    const nz = iop[0] * iop[4] - iop[1] * iop[3];
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 1e-8)) return null;
    return [nx / len, ny / len, nz / len];
}

// Sin IOP válida: eje con mayor rango de IPP (funciona para series axiales u oblicuas).
function dominantIppAxis(ipps) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const p of ipps) {
        if (!isFiniteTriple(p)) continue;
        for (let k = 0; k < 3; k++) {
            if (p[k] < min[k]) min[k] = p[k];
            if (p[k] > max[k]) max[k] = p[k];
        }
    }
    let axis = 2;
    let best = -1;
    for (let k = 0; k < 3; k++) {
        const span = max[k] - min[k];
        if (Number.isFinite(span) && span > best) { best = span; axis = k; }
    }
    const n = [0, 0, 0];
    n[axis] = 1;
    return n;
}

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Lee los campos de cabecera que necesita el visor multiarchivo.
function readDicomHeader(ds) {
    const tsUid = dicomStr(ds, 'x00020010');
    const framesRaw = ds.intString('x00280008');
    const seriesNumberRaw = ds.intString('x00200011');
    const instanceNumberRaw = ds.intString('x00200013');
    const wcTag = multiDS(ds, 'x00281050');
    const wwTag = multiDS(ds, 'x00281051');
    const iop = multiDS(ds, 'x00200037');
    const ipp = multiDS(ds, 'x00200032');
    return {
        tsUid,
        transferSyntax: tsUid,
        compressed: isCompressedTransferSyntax(tsUid),
        rows: ds.uint16('x00280010') || 0,
        cols: ds.uint16('x00280011') || 0,
        framesDeclared: Number.isFinite(framesRaw) && framesRaw > 0 ? framesRaw : 1,
        bitsAllocated: ds.uint16('x00280100') || 0,
        pixelRepresentation: ds.uint16('x00280103') || 0,
        samplesPerPixel: ds.uint16('x00280002') || 1,
        photo: dicomStr(ds, 'x00280004'),
        slope: firstNum(ds, 'x00281053') ?? 1,
        intercept: firstNum(ds, 'x00281052') ?? 0,
        wc: wcTag ? wcTag[0] : null,
        ww: wwTag ? wwTag[0] : null,
        spacingTag: multiDS(ds, 'x00280030'),
        sliceThickness: firstNum(ds, 'x00180050'),
        sliceGap: firstNum(ds, 'x00180088'),
        iop: iop && iop.length >= 6 ? iop : null,
        ipp: isFiniteTriple(ipp) ? [ipp[0], ipp[1], ipp[2]] : null,
        modality: dicomStr(ds, 'x00080060'),
        patientName: dicomStr(ds, 'x00100010').replace(/\^/g, ' ').replace(/\s+/g, ' ').trim(),
        studyDate: dicomStr(ds, 'x00080020'),
        studyDescription: dicomStr(ds, 'x00081030'),
        seriesDescription: dicomStr(ds, 'x0008103e'),
        seriesNumber: Number.isFinite(seriesNumberRaw) ? seriesNumberRaw : null,
        instanceNumber: Number.isFinite(instanceNumberRaw) ? instanceNumberRaw : null,
        seriesUid: dicomStr(ds, 'x0020000e'),
        studyUid: dicomStr(ds, 'x0020000d'),
        frameOfReferenceUid: dicomStr(ds, 'x00200052'),
        manufacturer: dicomStr(ds, 'x00080070'),
        kvp: firstNum(ds, 'x00180060'),
        mas: firstNum(ds, 'x00181151'),
    };
}

/**
 * probeDicom(bytes) -> metadata + factibilidad de decodificación CPU.
 * No copia el pixel data: solo valida y devuelve offsets. `ok:true` significa
 * que buildDicomVolume / buildDicomVolumeFromSlices pueden leer ese archivo.
 * Aun con ok:false devuelve los metadatos de cabecera legibles (seriesUid,
 * ipp, instanceNumber...) para poder ubicar el corte faltante en la serie.
 */
export function probeDicom(bytes) {
    const u8 = bytes instanceof Uint8Array
        ? bytes
        : (bytes && typeof bytes.byteLength === 'number'
            ? new Uint8Array(bytes.buffer || bytes, bytes.byteOffset || 0, bytes.byteLength)
            : null);
    if (!u8 || u8.length < 8) return { ok: false, reason: 'empty' };
    let ds;
    try {
        ds = dicomParser.parseDicom(u8);
    } catch {
        return { ok: false, reason: 'parse' };
    }
    const header = readDicomHeader(ds);
    const base = {
        ...header,
        ok: false,
        frames: header.framesDeclared,
        pixelOffset: null,
        pixelLength: 0,
        hasPixelData: !!ds.elements['x7fe00010'],
    };
    if (header.compressed) return { ...base, reason: 'compressed', compressed: true };
    if (!header.rows || !header.cols) return { ...base, reason: 'dims' };
    if (header.samplesPerPixel !== 1) return { ...base, reason: 'samples' };
    if (header.bitsAllocated !== 8 && header.bitsAllocated !== 16) return { ...base, reason: 'bits' };
    const px = ds.elements['x7fe00010'];
    if (!px) return { ...base, reason: 'pixeldata' };
    const frameBytes = header.rows * header.cols * (header.bitsAllocated / 8);
    const available = px.length;
    const pixelInfo = { pixelOffset: px.dataOffset, pixelLength: available, hasPixelData: true };
    if (frameBytes <= 0 || available < frameBytes * header.framesDeclared) {
        return { ...base, ...pixelInfo, reason: 'encapsulated' };
    }
    const nFramesReal = Math.floor(available / frameBytes);
    return { ...base, ...pixelInfo, ok: true, reason: undefined, frames: nFramesReal };
}

function naturalCompare(a, b) {
    return String(a ?? '').localeCompare(String(b ?? ''), 'es', { numeric: true, sensitivity: 'base' });
}

function parentFolderOf(relPath) {
    const s = String(relPath || '').replace(/\\/g, '/');
    const i = s.lastIndexOf('/');
    return i > 0 ? s.slice(0, i) : '';
}

/**
 * groupDicomSeries(items) -> { studies, series }
 * items: [{ id?, name?, relativePath?, group?, study?, studyUid?, series?, seriesUid?,
 *           seriesNumber?, seriesDescription?, modality?, meta? }]
 * `meta` es el resultado de probeDicom (recomendado). Agrupa por
 * StudyInstanceUID/SeriesInstanceUID real; si el archivo no tiene UID (p.ej.
 * corrupto) usa la metadata de subida o la carpeta padre. Los archivos
 * ilegibles sin UID se adjuntan a la única serie legible del estudio (o al
 * mismo `group`) para que el visor los reporte junto a la serie.
 * `series` es la lista plana ordenada (la usa el selector de serie/archivo);
 * cada serie incluye `items` con los objetos originales.
 */
export function groupDicomSeries(items) {
    const list = Array.isArray(items) ? items.filter(Boolean) : [];
    const raw = new Map();
    list.forEach((item, index) => {
        const meta = item.meta || null;
        const realStudy = meta?.studyUid || item.studyUid || '';
        const realSeries = meta?.seriesUid || item.seriesUid || '';
        const folder = parentFolderOf(item.relativePath || item.path || '');
        const labelSeries = item.series || '';
        const studyKey = realStudy || item.study || item.group || '__study__';
        const seriesKey = realSeries
            ? `uid:${realSeries}`
            : labelSeries
                ? `label:${labelSeries}`
                : folder ? `dir:${folder}` : '__series__';
        const key = `${studyKey}::${seriesKey}`;
        let g = raw.get(key);
        if (!g) {
            g = {
                key, studyKey, seriesKey, realStudy, realSeries,
                groupIds: new Set(), hints: new Set(), items: [], firstIndex: index,
            };
            raw.set(key, g);
        }
        if (item.group) g.groupIds.add(String(item.group));
        // Pistas legibles (etiqueta de subida, carpeta, descripción) para reubicar
        // archivos sin UID legible dentro de un estudio con varias series.
        if (labelSeries) g.hints.add(labelSeries);
        if (folder) g.hints.add(folder);
        if (meta?.seriesDescription) g.hints.add(meta.seriesDescription);
        g.items.push(item);
        g.firstIndex = Math.min(g.firstIndex, index);
        g.realStudy = g.realStudy || realStudy;
        g.realSeries = g.realSeries || realSeries;
    });
    const all = [...raw.values()];

    const decorate = (g) => {
        const probed = g.items.map((it) => ({ item: it, meta: it.meta || null }));
        const valid = probed.filter((p) => p.meta?.ok);
        // Comprimidos (JPEG, etc.): no pasan por el MPR CPU, pero el visor los
        // abre como pila 2D con cornerstone; cuentan como serie "viva" para no
        // fusionarlos con otra serie ni tratarlos como corruptos.
        const compressed = probed.filter((p) => p.meta?.reason === 'compressed');
        const firstValid = valid[0]?.meta || null;
        const findMeta = (pick) => {
            for (const it of g.items) {
                const v = it.meta ? pick(it.meta) : null;
                if (v != null && v !== '') return v;
            }
            return null;
        };
        g.validCount = valid.length;
        g.compressedCount = compressed.length;
        g.readableCount = valid.length + compressed.length;
        g.invalidCount = g.items.length - g.readableCount;
        g.frameCount = valid.reduce((n, p) => n + (p.meta.frames || 1), 0)
            + compressed.reduce((n, p) => n + (p.meta.frames || 1), 0);
        g.seriesUid = firstValid?.seriesUid || g.realSeries || '';
        g.studyUid = firstValid?.studyUid || g.realStudy || '';
        g.dims = firstValid ? { x: firstValid.cols, y: firstValid.rows } : null;
        g.spacing = firstValid?.spacingTag ? { x: firstValid.spacingTag[1], y: firstValid.spacingTag[0] } : null;
        g.seriesDescription = firstValid?.seriesDescription || findMeta((m) => m.seriesDescription) || '';
        // Etiqueta de respaldo que ya calculó el uploader (descripción > carpeta > modalidad).
        g.uploadSeriesLabel = g.items.map((it) => it.series).find((v) => typeof v === 'string' && v.trim()) || '';
        g.seriesNumber = firstValid?.seriesNumber ?? findMeta((m) => (Number.isFinite(m.seriesNumber) ? m.seriesNumber : null));
        g.modality = firstValid?.modality || findMeta((m) => m.modality) || '';
        g.patientName = firstValid?.patientName || findMeta((m) => m.patientName) || '';
        g.studyDate = firstValid?.studyDate || findMeta((m) => m.studyDate) || '';
        g.studyDescription = firstValid?.studyDescription || findMeta((m) => m.studyDescription) || '';
        return g;
    };
    all.forEach(decorate);

    // Archivos ilegibles sin UID de serie: adjuntar a la única serie legible que corresponda.
    const validGroups = all.filter((g) => g.readableCount > 0);
    const deadGroups = all.filter((g) => g.readableCount === 0);
    const mergedAway = new Set();
    for (const dead of deadGroups) {
        let candidates = [];
        const matchHint = (list) => {
            const byHint = list.filter((v) => [...dead.hints].some((h) => v.hints.has(h)));
            return byHint.length === 1 ? byHint : list;
        };
        if (dead.realStudy) {
            // Estudio real conocido: solo puede pertenecer a una serie de ese estudio.
            candidates = matchHint(validGroups.filter((v) => v.realStudy === dead.realStudy));
        } else if (dead.groupIds.size) {
            candidates = matchHint(validGroups.filter((v) => [...dead.groupIds].some((id) => v.groupIds.has(id))));
        } else {
            candidates = matchHint(validGroups);
        }
        if (candidates.length === 1) {
            const target = candidates[0];
            target.items.push(...dead.items);
            dead.items.forEach((it) => { if (it.group) target.groupIds.add(String(it.group)); });
            mergedAway.add(dead.key);
        }
    }
    const groups = all.filter((g) => !mergedAway.has(g.key));
    groups.forEach(decorate);
    groups.sort((a, b) => a.firstIndex - b.firstIndex);

    const studyMap = new Map();
    let studyAuto = 0;
    for (const g of groups) {
        // Sin StudyInstanceUID real: mismo `study`/`group` declarado (o "__study__")
        // comparte estudio; así una carpeta sin UIDs no se parte en estudios falsos.
        const skey = g.realStudy || g.studyKey || 'auto:__study__';
        let st = studyMap.get(skey);
        if (!st) {
            studyAuto++;
            st = {
                key: skey,
                studyUid: g.realStudy || '',
                label: g.studyDescription || `Estudio ${studyAuto}`,
                patientName: g.patientName || '',
                studyDate: g.studyDate || '',
                firstIndex: g.firstIndex,
                series: [],
            };
            studyMap.set(skey, st);
        }
        st.firstIndex = Math.min(st.firstIndex, g.firstIndex);
        st.patientName = st.patientName || g.patientName;
        st.studyDate = st.studyDate || g.studyDate;
        if (g.studyDescription && (!st.label || st.label.startsWith('Estudio '))) st.label = g.studyDescription;
        g.studyKeyFinal = skey;
        st.series.push(g);
    }
    const studies = [...studyMap.values()].sort((a, b) => a.firstIndex - b.firstIndex);
    const series = [];
    studies.forEach((st, si) => {
        st.series.sort((a, b) => a.firstIndex - b.firstIndex);
        st.series.forEach((g, gi) => {
            g.label = g.seriesDescription || g.uploadSeriesLabel
                || (g.seriesNumber != null ? `Serie ${g.seriesNumber}` : `Serie ${gi + 1}`);
            g.studyLabel = st.label;
            g.studyIndex = si;
            g.index = series.length;
            g.key = `${g.studyKeyFinal}::${g.seriesKey}`;
            series.push(g);
        });
    });
    return { studies, series };
}

// Decide el criterio de ordenamiento de una lista de cortes con `meta`.
function chooseOrder(entries) {
    let normal = null;
    const iop = entries.map((e) => e.meta?.iop).find((v) => Array.isArray(v) && v.length >= 6 && v.every(Number.isFinite));
    if (iop) normal = normalFromIop(iop);
    const allIpp = entries.length > 0 && entries.every((e) => hasIpp(e.meta));
    const allInst = entries.length > 0 && entries.every((e) => Number.isFinite(e.meta?.instanceNumber));
    if (allIpp) {
        if (!normal) normal = dominantIppAxis(entries.map((e) => e.meta.ipp));
        return { mode: 'ipp', normal };
    }
    if (allInst) return { mode: 'instance', normal: null };
    return { mode: 'name', normal: null };
}

function sliceName(item) {
    return item?.name || item?.relativePath || 'archivo';
}
function sliceLongName(item) {
    return `${item?.relativePath || ''}/${item?.name || ''}`;
}

function orderValue(entry, mode, normal) {
    if (mode === 'ipp') return dot3(entry.meta.ipp, normal);
    if (mode === 'instance') return Number(entry.meta.instanceNumber);
    return 0;
}

/**
 * orderDicomSlices(items) -> items ordenados (mismo array de objetos, sin mutar).
 * Criterio: proyección del IPP sobre la normal de la IOP (ascendente); si todos
 * tienen InstanceNumber, por instancia; si no, por ruta/nombre natural.
 * No elimina duplicados ni rellena huecos: eso lo hace buildDicomVolumeFromSlices.
 */
export function orderDicomSlices(items) {
    const list = (Array.isArray(items) ? items : []).filter(Boolean);
    if (list.length < 2) return list.slice();
    const entries = list.map((item) => ({ item, meta: item.meta || {} }));
    const { mode, normal } = chooseOrder(entries);
    return entries
        .map((e, i) => ({ e, v: orderValue(e, mode, normal), i }))
        .sort((a, b) => {
            if (mode === 'name') return naturalCompare(sliceLongName(a.e.item), sliceLongName(b.e.item)) || a.i - b.i;
            return (a.v - b.v) || naturalCompare(sliceLongName(a.e.item), sliceLongName(b.e.item)) || a.i - b.i;
        })
        .map((x) => x.e.item);
}

function medianSorted(sorted) {
    if (!sorted.length) return null;
    const mid = (sorted.length - 1) >> 1;
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid] + sorted[mid + 1]) / 2;
}

function decodeSliceInto(bytes, meta, out, offset, count) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + meta.pixelOffset, meta.pixelLength);
    const slope = Number.isFinite(meta.slope) ? meta.slope : 1;
    const intercept = Number.isFinite(meta.intercept) ? meta.intercept : 0;
    if (meta.bitsAllocated === 8) {
        for (let i = 0; i < count; i++) out[offset + i] = view.getUint8(i) * slope + intercept;
    } else if (meta.pixelRepresentation === 1) {
        for (let i = 0; i < count; i++) out[offset + i] = view.getInt16(i * 2, true) * slope + intercept;
    } else {
        for (let i = 0; i < count; i++) out[offset + i] = view.getUint16(i * 2, true) * slope + intercept;
    }
}

// Mismas estadísticas que buildDicomVolume (frameStats, primer frame con
// contenido, rango HU y percentiles 2-98 muestreados).
function computeVolumeStats(volume, voxelsPerFrame, nFrames) {
    const frameStats = new Array(nFrames);
    let firstContentFrame = -1;
    for (let f = 0; f < nFrames; f++) {
        const off = f * voxelsPerFrame;
        let sum = 0;
        for (let i = 0; i < voxelsPerFrame; i++) sum += volume[off + i];
        frameStats[f] = { mean: sum / voxelsPerFrame };
        if (firstContentFrame < 0 && frameHasContent(volume.subarray(off, off + voxelsPerFrame))) firstContentFrame = f;
    }
    if (firstContentFrame < 0) firstContentFrame = 0;
    const nVox = volume.length;
    let huMin = Infinity;
    let huMax = -Infinity;
    const stride = Math.max(1, Math.floor(nVox / 400000));
    for (let i = 0; i < nVox; i += stride) {
        const v = volume[i];
        if (v < huMin) huMin = v;
        if (v > huMax) huMax = v;
    }
    if (!Number.isFinite(huMin)) { huMin = 0; huMax = 1; }
    const sample = [];
    const stride2 = Math.max(1, Math.floor(nVox / 200000));
    for (let i = 0; i < nVox; i += stride2) sample.push(volume[i]);
    sample.sort((a, b) => a - b);
    const p2 = sample.length ? sample[Math.floor(0.02 * (sample.length - 1))] : huMin;
    const p98 = sample.length ? sample[Math.floor(0.98 * (sample.length - 1))] : huMax;
    return {
        frameStats, firstContentFrame, huMin, huMax,
        autoRange: { lower: p2, upper: p98 },
        fullRange: { lower: huMin, upper: huMax },
    };
}

function issueOut(issue) {
    return {
        name: issue.name || sliceName(issue.item),
        relativePath: issue.relativePath || '',
        reason: issue.reason,
        message: issue.message || dicomIssueLabel(issue.reason),
        ...(issue.meta?.error ? { error: issue.meta.error } : {}),
    };
}

/**
 * buildDicomVolumeFromSlices(items, opts) -> mismo contrato que buildDicomVolume
 * para una SERIE de cortes DICOM individuales (carpeta). `items`:
 *   [{ bytes: Uint8Array, name?, relativePath?, meta? }]  (meta = probeDicom).
 * Acepta también archivos corruptos dentro de `items`: los separa, intenta
 * ubicarlos por IPP/InstanceNumber y los rellena con aire si es posible.
 *
 * Éxito: { ok:true, multiSlice:true, volume, dims, spacing, spacingZSource,
 *          voi, autoRange, fullRange, firstContentFrame, frameStats, huMin, huMax,
 *          info, warnings:[{code,message}], corrupt:[...], missing:{count,gaps},
 *          sliceOrder:[nombre|'(aire)'], sliceCount, filledSlices, fileCount,
 *          incomplete }
 * Fallo: { ok:false, reason, message, errors?:[...], compressed? }
 *   reason: empty | corrupt | compressed | multiframe-mixed | too-large |
 *           too-many-missing | ...
 */
export function buildDicomVolumeFromSlices(items, opts = {}) {
    const maxVoxels = opts.maxVoxels ?? MAX_MULTISLICE_VOXELS;
    const maxMissingFill = opts.maxMissingFill ?? MAX_MISSING_FILL;
    const maxSlices = opts.maxSlices ?? MAX_MULTISLICE_SLICES;
    const list = (Array.isArray(items) ? items : []).filter(Boolean);
    if (!list.length) {
        return { ok: false, reason: 'empty', message: 'No hay archivos DICOM para reconstruir la serie.' };
    }

    const probed = list.map((it) => {
        let bytes = it.bytes;
        if (bytes && !(bytes instanceof Uint8Array)) {
            try { bytes = new Uint8Array(bytes); } catch { bytes = null; }
        }
        const meta = it.meta && typeof it.meta === 'object' && ('pixelOffset' in it.meta || it.meta.ok === false)
            ? it.meta
            : (bytes ? probeDicom(bytes) : { ok: false, reason: 'no-bytes' });
        return { item: it, bytes, meta };
    });

    const validAll = probed.filter((p) => p.meta.ok);
    const rawIssues = probed.filter((p) => !p.meta.ok).map(({ item, meta }) => ({
        item, meta,
        name: sliceName(item),
        relativePath: item.relativePath || '',
        reason: meta.reason || 'parse',
        message: meta.reason === 'download' && meta.error
            ? `no se pudo descargar: ${meta.error}`
            : dicomIssueLabel(meta.reason),
        compressed: meta.reason === 'compressed',
    }));

    if (!validAll.length) {
        const compressedOnly = rawIssues.length > 0 && rawIssues.every((i) => i.reason === 'compressed');
        return {
            ok: false,
            reason: compressedOnly ? 'compressed' : 'corrupt',
            compressed: compressedOnly,
            message: compressedOnly
                ? 'La serie usa compresión DICOM no soportada por el reconstruidor MPR.'
                : `No se pudo leer ningún corte de la serie: ${rawIssues.length} archivo(s) corrupto(s) o no soportado(s).`,
            errors: rawIssues.map(issueOut),
        };
    }

    // Un solo archivo multi-frame: misma ruta que el CBCT de archivo único actual.
    if (validAll.length === 1 && validAll[0].meta.frames > 1) {
        const v = validAll[0];
        const legacy = buildDicomVolume(v.bytes);
        if (!legacy.ok) {
            return {
                ...legacy,
                message: `No se pudo reconstruir el archivo multi-frame (${dicomIssueLabel(legacy.reason)}).`,
                errors: rawIssues.map(issueOut),
            };
        }
        const issues = rawIssues.map(issueOut);
        const warnings = [];
        if (issues.length) {
            warnings.push({
                code: 'unusable-files',
                message: `${issues.length} archivo(s) de la serie no se pudieron usar: ${issues.slice(0, 4).map((i) => i.name).join(', ')}${issues.length > 4 ? ` y ${issues.length - 4} más` : ''}.`,
            });
        }
        return {
            ...legacy,
            info: {
                ...legacy.info,
                seriesUid: v.meta.seriesUid || '',
                studyUid: v.meta.studyUid || '',
                seriesNumber: v.meta.seriesNumber ?? null,
                studyDescription: v.meta.studyDescription || '',
            },
            multiSlice: false,
            fileCount: list.length,
            sliceCount: 1,
            filledSlices: 0,
            sliceOrder: [sliceName(v.item)],
            corrupt: issues,
            warnings,
            incomplete: issues.length > 0,
        };
    }

    if (validAll.some((p) => p.meta.frames > 1)) {
        return {
            ok: false,
            reason: 'multiframe-mixed',
            message: 'No se pueden combinar archivos multi-frame con cortes individuales en la misma serie. Abre el archivo multi-frame por separado.',
            errors: rawIssues.map(issueOut),
        };
    }

    // Dimensiones de referencia: la más frecuente entre los cortes válidos.
    const dimCounts = new Map();
    for (const p of validAll) {
        const k = `${p.meta.rows}x${p.meta.cols}`;
        dimCounts.set(k, (dimCounts.get(k) || 0) + 1);
    }
    const refDimKey = [...dimCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    const [rows, cols] = refDimKey.split('x').map(Number);
    const issues = [...rawIssues];
    const valid = [];
    for (const p of validAll) {
        if (p.meta.rows !== rows || p.meta.cols !== cols) {
            issues.push({
                item: p.item,
                meta: p.meta,
                name: sliceName(p.item),
                relativePath: p.item.relativePath || '',
                reason: 'dims-mismatch',
                message: `mide ${p.meta.rows}×${p.meta.cols} y el resto de la serie ${rows}×${cols}`,
                compressed: false,
            });
        } else {
            valid.push(p);
        }
    }

    // Cortes inservibles que sí tienen posición conocida (cabecera legible):
    // se rellenan con aire en su posición para no comprimir la escala.
    const entries = valid.map((p) => ({ kind: 'valid', item: p.item, bytes: p.bytes, meta: p.meta }));
    const unplaced = [];
    for (const issue of issues) {
        const frames = Number.isFinite(issue.meta?.frames) ? issue.meta.frames : 1;
        const positionable = issue.reason !== 'dims-mismatch'
            && frames === 1
            && (hasIpp(issue.meta) || Number.isFinite(issue.meta?.instanceNumber));
        if (positionable) {
            entries.push({ kind: 'placeholder', item: issue.item, meta: issue.meta, issue });
        } else {
            unplaced.push(issue);
        }
    }

    const { mode, normal } = chooseOrder(entries.map((e) => ({ meta: e.meta })));
    entries.forEach((e) => { e.val = orderValue(e, mode, normal); });
    entries.sort((a, b) => {
        if (mode === 'name') return naturalCompare(sliceLongName(a.item), sliceLongName(b.item));
        return (a.val - b.val) || naturalCompare(sliceLongName(a.item), sliceLongName(b.item));
    });

    // Paso típico entre cortes (mediana de diferencias positivas).
    let step = null;
    if (mode !== 'name') {
        const diffs = [];
        for (let i = 1; i < entries.length; i++) {
            const d = entries[i].val - entries[i - 1].val;
            if (d > (mode === 'ipp' ? 1e-4 : 0)) diffs.push(d);
        }
        diffs.sort((a, b) => a - b);
        step = medianSorted(diffs);
        if (mode === 'ipp' && !(step > 1e-4)) step = null;
        if (mode === 'instance' && !(step > 0)) step = null;
    }

    // Duplicados (misma posición): se conserva un solo corte (preferimos el válido).
    const kept = [];
    const duplicates = [];
    for (const e of entries) {
        const prev = kept[kept.length - 1];
        if (prev && mode !== 'name') {
            const d = e.val - prev.val;
            const tol = mode === 'ipp' ? (step ? step * 0.25 : 1e-4) : 1e-9;
            if (d <= tol) {
                if (prev.kind === 'placeholder' && e.kind === 'valid') {
                    kept[kept.length - 1] = e;
                    duplicates.push(prev);
                } else {
                    duplicates.push(e);
                }
                continue;
            }
        }
        kept.push(e);
    }

    // Huecos de posición (faltan cortes entre dos consecutivos).
    const expanded = [];
    const gaps = [];
    let totalMissing = 0;
    for (let i = 0; i < kept.length; i++) {
        const cur = kept[i];
        if (i > 0 && mode !== 'name' && step) {
            const ratio = (cur.val - kept[i - 1].val) / step;
            if (ratio >= 1.75) {
                const missing = Math.max(0, Math.round(ratio) - 1);
                if (missing > 0) {
                    const gap = {
                        after: sliceName(kept[i - 1].item),
                        before: sliceName(cur.item),
                        missing,
                        ...(mode === 'ipp' ? { positionMm: Math.round(kept[i - 1].val * 10) / 10 } : {}),
                    };
                    gaps.push(gap);
                    totalMissing += missing;
                    for (let k = 0; k < missing; k++) expanded.push({ kind: 'air' });
                }
            }
        }
        expanded.push(cur);
    }

    if (totalMissing > maxMissingFill) {
        return {
            ok: false,
            reason: 'too-many-missing',
            message: `Se detectaron demasiados cortes faltantes o posiciones inconsistentes (${totalMissing} huecos; ${expanded.length} cortes esperados). Revisa la subida de la serie.`,
            errors: issues.map(issueOut),
        };
    }
    if (expanded.length > maxSlices) {
        return {
            ok: false,
            reason: 'too-many-slices',
            message: `La serie tiene demasiados cortes para el visor (${expanded.length}; máximo ${maxSlices}). Divide la serie o usa un CBCT con menos cortes.`,
            errors: issues.map(issueOut),
        };
    }

    const zCount = expanded.length;
    const voxelsPerFrame = rows * cols;
    const voxels = voxelsPerFrame * zCount;
    if (!Number.isFinite(voxels) || voxels <= 0 || voxels > maxVoxels) {
        return {
            ok: false,
            reason: 'too-large',
            message: `El estudio es demasiado grande para el visor (${cols}×${rows}×${zCount} ≈ ${Math.round(voxels * 4 / 1048576)} MB de volumen HU). Reduce la serie o usa un CBCT con menos cortes.`,
            errors: issues.map(issueOut),
        };
    }

    // Volumen HU: fondo aire (-1000 HU) para huecos y cortes corruptos ubicados.
    const volume = new Float32Array(voxels);
    volume.fill(-1000);
    const sliceOrder = [];
    for (let k = 0; k < zCount; k++) {
        const e = expanded[k];
        if (e.kind === 'valid') {
            decodeSliceInto(e.bytes, e.meta, volume, k * voxelsPerFrame, voxelsPerFrame);
            sliceOrder.push(sliceName(e.item));
        } else {
            sliceOrder.push('(aire)');
        }
    }

    const firstValid = valid[0].meta;
    const stats = computeVolumeStats(volume, voxelsPerFrame, zCount);
    const sx = firstValid.spacingTag ? firstValid.spacingTag[1] : 1;
    const sy = firstValid.spacingTag ? firstValid.spacingTag[0] : sx;
    const spacingZ = mode === 'ipp' && step
        ? { z: step, source: 'ipp' }
        : inferSpacingZ({
            perFrameIpp: null,
            nFrames: zCount,
            sliceThickness: firstValid.sliceThickness,
            sliceGap: firstValid.sliceGap,
            iop: firstValid.iop,
        });

    const corrupt = issues.map(issueOut);
    const warnings = [];
    if (totalMissing > 0) {
        warnings.push({
            code: 'missing-slices',
            message: `Faltan ${totalMissing} ${totalMissing === 1 ? 'corte' : 'cortes'} en la serie (${gaps.length} ${gaps.length === 1 ? 'hueco' : 'huecos'} de posición). Se rellenaron con aire para conservar la escala; revisa la subida.`,
        });
    }
    if (corrupt.length) {
        const names = corrupt.slice(0, 4).map((i) => i.name).join(', ');
        const more = corrupt.length > 4 ? ` y ${corrupt.length - 4} más` : '';
        const reasons = [...new Set(corrupt.map((i) => i.message))].slice(0, 2).join('; ');
        warnings.push({
            code: 'unusable-files',
            message: `${corrupt.length} ${corrupt.length === 1 ? 'archivo' : 'archivos'} de la serie no se ${corrupt.length === 1 ? 'pudo' : 'pudieron'} usar (${names}${more}): ${reasons}.`,
        });
    }
    if (unplaced.length) {
        warnings.push({
            code: 'unplaced-files',
            message: `${unplaced.length} archivo(s) ilegible(s) no tienen posición (IPP/InstanceNumber): la serie puede estar incompleta.`,
        });
    }
    if (duplicates.length) {
        warnings.push({
            code: 'duplicate-slices',
            message: `Se ignoraron ${duplicates.length} ${duplicates.length === 1 ? 'corte duplicado' : 'cortes duplicados'} en la misma posición: ${duplicates.slice(0, 4).map((d) => sliceName(d.item)).join(', ')}${duplicates.length > 4 ? ` y ${duplicates.length - 4} más` : ''}.`,
        });
    }

    const info = {
        modality: firstValid.modality,
        patientName: firstValid.patientName,
        studyDate: firstValid.studyDate,
        studyDescription: firstValid.studyDescription,
        seriesDescription: firstValid.seriesDescription,
        seriesUid: firstValid.seriesUid,
        studyUid: firstValid.studyUid,
        seriesNumber: firstValid.seriesNumber,
        manufacturer: firstValid.manufacturer,
        kvp: firstValid.kvp,
        mas: firstValid.mas,
        thickness: firstValid.sliceThickness,
        transferSyntax: firstValid.tsUid,
        fileCount: list.length,
        sliceCount: valid.length,
        filledSlices: totalMissing,
    };

    return {
        ok: true,
        compressed: false,
        multiSlice: true,
        dims: { x: cols, y: rows, z: zCount },
        spacing: { x: sx, y: sy, z: spacingZ.z },
        spacingZSource: spacingZ.source,
        slope: firstValid.slope,
        intercept: firstValid.intercept,
        voi: {
            wc: firstValid.wc ?? Math.round((stats.huMin + stats.huMax) / 2),
            ww: firstValid.ww ?? Math.max(1, stats.huMax - stats.huMin),
        },
        autoRange: stats.autoRange,
        fullRange: stats.fullRange,
        firstContentFrame: stats.firstContentFrame,
        frameStats: stats.frameStats,
        huMin: stats.huMin,
        huMax: stats.huMax,
        photo: firstValid.photo,
        info,
        volume,
        fileCount: list.length,
        sliceCount: valid.length,
        filledSlices: totalMissing,
        sliceOrder,
        corrupt,
        missing: { count: totalMissing, gaps },
        warnings,
        incomplete: totalMissing > 0 || corrupt.length > 0 || unplaced.length > 0,
    };
}

export { CLAMP };
