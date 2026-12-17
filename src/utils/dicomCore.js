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
    const ipp = multiDS(ds, 'x00200032');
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
 * Cuantiza el volumen HU a 8 bits para la textura 3D del DVR/MIP (V2).
 * Los valores fuera del rango se clampean; la medición HU sigue leyendo el
 * Float32Array original, no esta copia.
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

export { CLAMP };
