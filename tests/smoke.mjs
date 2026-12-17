/**
 * tests/smoke.mjs — Smoke tests del núcleo de visores (node puro, sin DOM).
 * Uso: node tests/smoke.mjs   (exit 0 = verde)
 *
 * Cubre:
 *  - dicomCore: inferSpacingZ (V0: IPP uniforme, IPP no uniforme, fallback thickness),
 *    buildDicomVolume con DICOM sintético (HU slope/intercept, primer frame con
 *    contenido, spacing.z desde IPP), MPR (axial/coronal/sagital), LUT de ventana,
 *    distanceMm por plano.
 *  - stlCore: parseStl binario/ASCII, boundsOf, dist3, splitJaws (malla única y 2 arcadas).
 * Los núcleos deben seguir importables en node (sin DOM en el camino).
 */
import assert from 'node:assert/strict';
import {
    buildDicomVolume, extractAxial, extractCoronal, extractSagittal,
    applyWindowLUT, distanceMm, inferSpacingZ, vectorMm, angleDeg, densityStats, PRESETS, frameHasContent,
} from '../src/utils/dicomCore.js';
import { parseStl, boundsOf, dist3, splitJaws } from '../src/utils/stlCore.js';
import {
    quantizeVolume, catmullRomSpline, resampleByStep, sampleOblique, suggestCurveColumns,
} from '../src/utils/dicomCore.js';
import { sliceMesh, stitchSegments, planeFrame, projectSegments } from '../src/utils/stlCore.js';

let passed = 0;
const failures = [];
const TESTS = [];
function test(name, fn) {
    TESTS.push({ name, fn });
}
function runTests() {
    for (const { name, fn } of TESTS) {
        try {
            fn();
            passed++;
            console.log(`  ok  ${name}`);
        } catch (err) {
            failures.push({ name, err });
            console.error(`FAIL  ${name}\n      ${err?.message?.split('\n')[0]}`);
        }
    }
}

// ======================================================================
// Builder de DICOM sintético (Explicit VR Little Endian, multi-frame)
// ======================================================================
function str(vr, value) {
    const bytes = Buffer.from(value, 'ascii');
    // pad APPENDIENDO al final (nunca sobrescribir el último carácter real;
    // el padding de UI es NUL por estándar, para el resto un espacio vale)
    if (bytes.length % 2) {
        const padded = Buffer.alloc(bytes.length + 1);
        bytes.copy(padded, 0);
        padded[bytes.length] = vr === 'UI' ? 0 : 0x20;
        return { vr, value: padded };
    }
    return { vr, value: bytes };
}
function us(value) {
    const b = Buffer.alloc(2);
    b.writeUInt16LE(value);
    return { vr: 'US', value: b };
}
function ul(value) {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(value);
    return { vr: 'UL', value: b };
}
function dsNums(values) {
    return str('DS', values.map((v) => String(v)).join('\\'));
}
function pushEl(parts, group, elem, def) {
    const t = Buffer.alloc(4);
    t.writeUInt16LE(group, 0);
    t.writeUInt16LE(elem, 2);
    parts.push(t);
    parts.push(Buffer.from(def.vr, 'ascii'));
    const len = def.value.length;
    if (['OB', 'OW', 'OF', 'SQ', 'UT', 'UN'].includes(def.vr)) {
        const hdr = Buffer.alloc(2); // 2 bytes reservados + length uint32
        parts.push(hdr);
        const l = Buffer.alloc(4);
        l.writeUInt32LE(len);
        parts.push(l);
    } else {
        const l = Buffer.alloc(2);
        l.writeUInt16LE(len);
        parts.push(l);
    }
    parts.push(def.value);
}
function pushItem(parts, innerParts) {
    const itemTag = Buffer.from([0xfe, 0xff, 0x00, 0xe0]);
    const inner = Buffer.concat(innerParts);
    const len = Buffer.alloc(4);
    len.writeUInt32LE(inner.length);
    parts.push(itemTag, len, inner);
}
export function makeDicom({
    rows = 4, cols = 5, frames = 6, slope = 1, intercept = -1000,
    thickness = 1.0, pixelSpacing = [0.4, 0.4], ippStep = null, ippJitter = false,
    withPerFrameIpp = true, iop = [1, 0, 0, 0, 1, 0],
}) {
    const parts = [];
    // --- meta group (0002) siempre Explicit VR LE ---
    const metaInner = [];
    pushEl(metaInner, 0x0002, 0x0010, str('UI', '1.2.840.10008.1.2.1')); // Explicit VR LE
    const metaBody = Buffer.concat(metaInner);
    pushEl(parts, 0x0002, 0x0000, ul(metaBody.length));
    parts.push(metaBody);

    // --- dataset ---
    pushEl(parts, 0x0008, 0x0060, str('CS', 'CB')); // Modality
    pushEl(parts, 0x0018, 0x0050, dsNums([thickness])); // SliceThickness
    pushEl(parts, 0x0020, 0x0037, dsNums(iop)); // ImageOrientationPatient
    pushEl(parts, 0x0028, 0x0002, us(1)); // SamplesPerPixel
    pushEl(parts, 0x0028, 0x0004, str('CS', 'MONOCHROME2'));
    pushEl(parts, 0x0028, 0x0008, str('IS', String(frames))); // NumberOfFrames
    pushEl(parts, 0x0028, 0x0010, us(rows));
    pushEl(parts, 0x0028, 0x0011, us(cols));
    pushEl(parts, 0x0028, 0x0100, us(16)); // BitsAllocated
    pushEl(parts, 0x0028, 0x0101, us(16)); // BitsStored
    pushEl(parts, 0x0028, 0x0102, us(15)); // HighBit
    pushEl(parts, 0x0028, 0x0103, us(0)); // PixelRepresentation (unsigned)
    pushEl(parts, 0x0028, 0x0030, dsNums(pixelSpacing)); // PixelSpacing
    pushEl(parts, 0x0028, 0x1050, dsNums([500])); // WindowCenter
    pushEl(parts, 0x0028, 0x1051, dsNums([2500])); // WindowWidth
    pushEl(parts, 0x0028, 0x1052, dsNums([intercept]));
    pushEl(parts, 0x0028, 0x1053, dsNums([slope]));

    // PerFrameFunctionalGroupsSequence con IPP por frame
    if (withPerFrameIpp && ippStep != null && frames > 1) {
        const items = [];
        for (let f = 0; f < frames; f++) {
            const jitter = ippJitter && f === 2 ? 6 * ippStep : 0; // outlier en el frame 2
            const z = f * ippStep + jitter;
            const ippEl = [];
            pushEl(ippEl, 0x0020, 0x0032, dsNums([0, 0, z])); // IPP dentro del item del plano
            const planeSeq = [];
            pushItem(planeSeq, ippEl);
            const fgs = [];
            pushEl(fgs, 0x0020, 0x9113, { vr: 'SQ', value: Buffer.concat(planeSeq) });
            pushItem(items, fgs);
        }
        parts.push(...(() => {
            const p = [];
            pushEl(p, 0x5200, 0x9230, { vr: 'SQ', value: Buffer.concat(items) });
            return p;
        })());
    }

    // PixelData: frame f vacío (raw 0) si f===0, si no HU positivo
    const px = Buffer.alloc(rows * cols * frames * 2);
    for (let f = 1; f < frames; f++) {
        for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++) {
                const raw = 1000 + f * 100 + y * 3 + x;
                px.writeUInt16LE(raw, ((f * rows + y) * cols + x) * 2);
            }
        }
    }
    pushEl(parts, 0x7fe0, 0x0010, { vr: 'OW', value: px });

    const body = Buffer.concat(parts);
    const out = Buffer.alloc(132 + body.length);
    Buffer.from('DICM', 'ascii').copy(out, 128);
    body.copy(out, 132);
    return out;
}

// ======================================================================
// V0: inferSpacingZ
// ======================================================================
test('inferSpacingZ: IPP uniforme (paso exacto) gana sobre SliceThickness', () => {
    const ipp = [0, 1, 2, 3, 4].map((f) => [0, 0, f * 0.5]);
    const r = inferSpacingZ({ perFrameIpp: ipp, nFrames: 5, sliceThickness: 1.0, iop: [1, 0, 0, 0, 1, 0] });
    assert.equal(r.source, 'ipp');
    assert.ok(Math.abs(r.z - 0.5) < 1e-9, `esperaba 0.5, vino ${r.z}`);
});

test('inferSpacingZ: IPP no uniforme (outlier) -> mediana robusta', () => {
    // pasos: 0.5, 3.0 (outlier), 0.5, 0.5 -> mediana 0.5, no el promedio contaminado
    const ipp = [[0, 0, 0], [0, 0, 0.5], [0, 0, 3.5], [0, 0, 4.0], [0, 0, 4.5]];
    const r = inferSpacingZ({ perFrameIpp: ipp, nFrames: 5, sliceThickness: 1.0, iop: [1, 0, 0, 0, 1, 0] });
    assert.equal(r.source, 'ipp');
    assert.ok(Math.abs(r.z - 0.5) < 1e-9, `esperaba mediana 0.5, vino ${r.z}`);
});

test('inferSpacingZ: IOP oblicua proyecta el delta en la normal del plano', () => {
    // plano con normal (0,0,1) rotada: IOP row=(1,0,0), col=(0,0.6,0.8) -> normal (0,-0.8,0.6)
    const iop = [1, 0, 0, 0, 0.6, 0.8];
    const ipp = [[0, 0, 0], [0, -0.8, 0.6]]; // delta = 1.0 sobre la normal
    const r = inferSpacingZ({ perFrameIpp: ipp, nFrames: 2, sliceThickness: 99, iop });
    assert.equal(r.source, 'ipp');
    assert.ok(Math.abs(r.z - 1.0) < 1e-9, `esperaba 1.0, vino ${r.z}`);
});

test('inferSpacingZ: sin IPP usable -> fallback SliceThickness', () => {
    const r = inferSpacingZ({ perFrameIpp: null, nFrames: 8, sliceThickness: 0.7 });
    assert.equal(r.source, 'thickness');
    assert.equal(r.z, 0.7);
    const r2 = inferSpacingZ({ perFrameIpp: [[0, 0, 0]], nFrames: 8, sliceThickness: 0.7 });
    assert.equal(r2.z, 0.7);
});

test('inferSpacingZ: frame único nunca infiere por IPP', () => {
    const r = inferSpacingZ({ perFrameIpp: [[0, 0, 0], [0, 0, 2]], nFrames: 1, sliceThickness: 0.8 });
    assert.equal(r.source, 'thickness');
    assert.equal(r.z, 0.8);
});

// ======================================================================
// V0: buildDicomVolume con DICOM sintético
// ======================================================================
test('buildDicomVolume: spacing.z desde IPP de frames consecutivos (multi-frame)', () => {
    const buf = makeDicom({ frames: 6, ippStep: 0.5, thickness: 1.0 });
    const v = buildDicomVolume(new Uint8Array(buf));
    assert.equal(v.ok, true);
    assert.equal(v.spacingZSource, 'ipp');
    assert.ok(Math.abs(v.spacing.z - 0.5) < 1e-9, `spacing.z=${v.spacing.z}`);
    assert.deepEqual(v.dims, { x: 5, y: 4, z: 6 });
});

test('buildDicomVolume: IPP no uniforme en el archivo -> mediana, no thickness', () => {
    const buf = makeDicom({ frames: 6, ippStep: 0.5, ippJitter: true, thickness: 1.0 });
    const v = buildDicomVolume(new Uint8Array(buf));
    assert.equal(v.ok, true);
    assert.equal(v.spacingZSource, 'ipp');
    assert.ok(Math.abs(v.spacing.z - 0.5) < 1e-9, `spacing.z=${v.spacing.z}`);
});

test('buildDicomVolume: sin secuencia per-frame -> fallback a SliceThickness', () => {
    const buf = makeDicom({ frames: 6, ippStep: null, thickness: 0.8 });
    const v = buildDicomVolume(new Uint8Array(buf));
    assert.equal(v.ok, true);
    assert.equal(v.spacingZSource, 'thickness');
    assert.ok(Math.abs(v.spacing.z - 0.8) < 1e-9);
});

test('buildDicomVolume: HU con slope/intercept y dims correctos', () => {
    const buf = makeDicom({ frames: 6 });
    const v = buildDicomVolume(new Uint8Array(buf));
    assert.equal(v.ok, true);
    // frame 1, voxel (x=2,y=1): raw=1000+100+3+2=1105 -> HU=105
    const idx = (1 * 4 + 1) * 5 + 2;
    assert.equal(v.volume[idx], 105);
    assert.equal(v.huMin, -1000); // frame 0 vacío
});

test('buildDicomVolume: salta al primer frame con contenido', () => {
    const buf = makeDicom({ frames: 6 });
    const v = buildDicomVolume(new Uint8Array(buf));
    assert.equal(v.firstContentFrame, 1); // frame 0 queda en HU -1000 (sin contenido)
    assert.equal(v.frameStats[0].mean, -1000);
});

// ======================================================================
// MPR + LUT + distancia
// ======================================================================
test('extractAxial/Coronal/Sagittal: convención de índices (z*rows+y)*cols+x', () => {
    const buf = makeDicom({ frames: 6 });
    const v = buildDicomVolume(new Uint8Array(buf));
    const { volume, dims } = v;
    const ax = new Float32Array(dims.x * dims.y);
    extractAxial(volume, dims, 2, ax);
    assert.equal(ax[1 * dims.x + 2], 205); // frame 2 (raw 1000+200+3+2=1205) -> HU 205
    const co = new Float32Array(dims.x * dims.z);
    extractCoronal(volume, dims, 1, co);
    assert.equal(co[3 * dims.x + 2], 305); // fila=z=3, col=x=2, y=1 (raw 1305) -> HU 305
    const sa = new Float32Array(dims.y * dims.z);
    extractSagittal(volume, dims, 2, sa);
    assert.equal(sa[3 * dims.y + 1], 305); // fila=z=3, col=y=1, x=2 (raw 1305) -> HU 305
});

test('applyWindowLUT: mapea dentro de la ventana y clampea extremos', () => {
    const src = Float32Array.from([-5000, -1, 0, 1, 5000]);
    const out = new Uint8ClampedArray(src.length * 4);
    applyWindowLUT(src, src.length, out, 0, 2, false);
    assert.equal(out[0], 0); // muy bajo -> negro
    assert.equal(out[4], 0);
    assert.equal(out[8], 128); // centro -> gris medio
    assert.equal(out[12], 255);
    assert.equal(out[16], 255); // muy alto -> blanco
    applyWindowLUT(src, src.length, out, 0, 2, true);
    // invertido: el gris medio da 127/128 según el redondeo del clamped array
    assert.ok(out[8] === 127 || out[8] === 128, `invertido centro=${out[8]}`);
});

test('distanceMm: usa el spacing del plano correspondiente', () => {
    const sp = { x: 0.4, y: 0.4, z: 0.5 };
    assert.ok(Math.abs(distanceMm(3, 0, sp, 'axial') - 1.2) < 1e-9);
    assert.ok(Math.abs(distanceMm(0, 3, sp, 'axial') - 1.2) < 1e-9);
    assert.ok(Math.abs(distanceMm(0, 4, sp, 'coronal') - 2.0) < 1e-9);
    assert.ok(Math.abs(distanceMm(0, 4, sp, 'sagittal') - 2.0) < 1e-9);
});

test('PRESETS y frameHasContent siguen exportados (API estable)', () => {
    assert.ok(PRESETS.length >= 4);
    assert.equal(frameHasContent(Float32Array.from([5, 5, 6])), true);
    assert.equal(frameHasContent(Float32Array.from([-1000, -1000])), false);
});

// ======================================================================
// stlCore
// ======================================================================
function binaryStl(tris) {
    const buf = Buffer.alloc(84 + tris.length * 50);
    buf.writeUInt32LE(tris.length, 80);
    tris.forEach((t, i) => {
        const off = 84 + i * 50;
        for (let k = 0; k < 9; k++) buf.writeFloatLE(t[k], off + 12 + k * 4);
    });
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

test('parseStl: binario lee triángulos y count', () => {
    const tris = [
        [0, 0, 0, 1, 0, 0, 0, 1, 0],
        [1, 0, 0, 1, 1, 0, 0, 1, 0],
    ];
    const p = parseStl(binaryStl(tris));
    assert.equal(p.format, 'binary');
    assert.equal(p.count, 2);
    assert.deepEqual(Array.from(p.triangles.slice(0, 9)), tris[0]);
});

test('parseStl: ASCII también soportado', () => {
    const ascii = 'solid m\nfacet normal 0 0 1\n outer loop\n vertex 0 0 0\n vertex 1 0 0\n vertex 0 1 0\n endloop\n endfacet\nendsolid m\n';
    const p = parseStl(Buffer.from(ascii).buffer);
    assert.equal(p.format, 'ascii');
    assert.equal(p.count, 1);
});

test('boundsOf y dist3', () => {
    const tris = Float32Array.from([0, 0, 0, 4, 0, 0, 0, 2, 0]);
    const b = boundsOf(tris, 1);
    assert.deepEqual(b.size, [4, 2, 0]);
    assert.ok(Math.abs(dist3(0, 0, 0, 3, 4, 0) - 5) < 1e-9);
});

test('splitJaws: malla única -> jawMode null', () => {
    const tris = [
        [0, 0, 0, 10, 0, 0, 0, 4, 0],
        [10, 0, 0, 10, 4, 0, 0, 4, 0],
    ];
    const r = splitJaws(Float32Array.from(tris.flat()), 2);
    assert.equal(r.jawMode, null);
});

test('splitJaws: dos losas separadas en Y -> split upper/lower', () => {
    const tris = [];
    const slab = (y0) => {
        tris.push([0, y0, 0, 10, y0, 0, 0, y0 + 3, 0]);
        tris.push([10, y0, 0, 10, y0 + 3, 0, 0, y0 + 3, 0]);
    };
    slab(0); // inferior
    slab(20); // superior
    const r = splitJaws(Float32Array.from(tris.flat()), tris.length);
    assert.equal(r.jawMode, 'split');
    assert.ok(r.upper.tris.length >= 1 && r.lower.tris.length >= 1);
    // el superior debe ser el de mayor Y
    const tri = (t) => tris[t][1];
    assert.ok(tri(r.upper.tris[0]) > tri(r.lower.tris[0]));
});

// ======================================================================
// V1: densityStats / vectorMm / angleDeg
// ======================================================================
test('densityStats: media/sd/min/max sobre ROI circular (buffer HU exacto)', () => {
    // panel 5x4 lleno de HU = índice; ROI r=1.5 centrado en (2,1)
    const w = 5, h = 4;
    const src = new Float32Array(w * h);
    for (let i = 0; i < src.length; i++) src[i] = i;
    const s = densityStats(src, w, h, { cx: 2, cy: 1, r: 1.5 });
    assert.ok(s && s.n > 0, 'sin voxels');
    // voxels dentro: dist <= 1.5 de (2,1)
    const inside = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if ((x - 2) ** 2 + (y - 1) ** 2 <= 1.5 ** 2) inside.push(y * w + x);
    }
    assert.equal(s.n, inside.length);
    const mean = inside.reduce((a, i) => a + i, 0) / inside.length;
    assert.ok(Math.abs(s.mean - mean) < 1e-9, `mean ${s.mean} vs ${mean}`);
    assert.equal(s.min, Math.min(...inside));
    assert.equal(s.max, Math.max(...inside));
    const sd = Math.sqrt(inside.reduce((a, i) => a + (i - mean) ** 2, 0) / inside.length);
    assert.ok(Math.abs(s.sd - sd) < 1e-9);
    assert.equal(densityStats(src, w, h, { cx: 100, cy: 100, r: 2 }), null); // fuera del panel
});

test('vectorMm y angleDeg: ángulos exactos con spacing anisotrópico', () => {
    const sp = { x: 0.4, y: 0.4, z: 0.5 };
    const v = vectorMm(3, 0, sp, 'axial');
    assert.ok(Math.abs(v.x - 1.2) < 1e-9 && v.y === 0);
    // ángulo recto en el vértice b
    const d90 = angleDeg({ u: 0, v: 0 }, { u: 2, v: 2 }, { u: 4, v: 0 }, sp, 'axial');
    assert.ok(Math.abs(d90 - 90) < 1e-6, `90° vino ${d90}`);
    // con spacing anisotrópico el ángulo cambia vs. usar píxeles crudos:
    // a=(1,1) c=(0,1) vértice (0,0): axial (0.4,0.4) -> 45°; coronal (0.4,0.5) vs (0,0.5) -> ~38.7°
    const dA = angleDeg({ u: 1, v: 1 }, { u: 0, v: 0 }, { u: 0, v: 1 }, sp, 'axial');
    assert.ok(Math.abs(dA - 45) < 1e-6, `axial 45° vino ${dA}`);
    const dC = angleDeg({ u: 1, v: 1 }, { u: 0, v: 0 }, { u: 0, v: 1 }, sp, 'coronal');
    assert.ok(Math.abs(dC - 45) > 1, `coronal debía desviarse de 45, vino ${dC}`);
    const d45 = angleDeg({ u: 2, v: 0 }, { u: 0, v: 0 }, { u: 2, v: 2 }, sp, 'axial');
    assert.ok(Math.abs(d45 - 45) < 1e-6, `45° vino ${d45}`);
});

// ======================================================================
// V2: quantizeVolume (clamp + mapping a 8 bits para DVR/MIP)
// ======================================================================
test('quantizeVolume: mapping 8-bit exacto y clamp fuera de rango', () => {
    // rango simétrico -500..500 => scale = 255/1000 = 0.255
    const v = Float32Array.from([-600, -500, -100, 0, 100, 500, 600]);
    const q = quantizeVolume(v, -500, 500);
    assert.equal(q[0], 0, 'clamp bajo');
    assert.equal(q[1], 0, 'borde inferior');
    assert.equal(q[2], Math.floor(400 * 0.255)); // 102
    assert.equal(q[3], Math.floor(500 * 0.255)); // 127 (127.5 truncado)
    assert.equal(q[4], Math.floor(600 * 0.255)); // 153
    assert.equal(q[5], 255, 'borde superior');
    assert.equal(q[6], 255, 'clamp alto');
    // rango por defecto HU: -1000..3095
    const d = quantizeVolume(Float32Array.from([-1000, 3095, -2000, 5000]));
    assert.equal(d[0], 0);
    assert.equal(d[1], 255);
    assert.equal(d[2], 0, 'HU -2000 clamp a 0');
    assert.equal(d[3], 255, 'HU 5000 clamp a 255');
    // monotonía estricta dentro del rango
    assert.ok(q[2] < q[3] && q[3] < q[4] && q[4] < q[5]);
});

// ======================================================================
// V3: sliceMesh sobre cubo unitario (12 triángulos)
// ======================================================================
function cubeTriangles() {
    const V = [
        [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
        [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1],
    ];
    const faces = [
        [0, 1, 2, 3], // z=0
        [4, 5, 6, 7], // z=1
        [0, 1, 5, 4], // y=0
        [3, 2, 6, 7], // y=1
        [0, 3, 7, 4], // x=0
        [1, 2, 6, 5], // x=1
    ];
    const tris = [];
    for (const [a, b, c, d] of faces) {
        tris.push(V[a], V[b], V[c], V[a], V[c], V[d]);
    }
    return Float32Array.from(tris.flat());
}
function perimeterOfLoop(lines) {
    let per = 0;
    for (const line of lines) {
        const n = line.length / 2;
        for (let i = 1; i < n; i++) {
            per += Math.hypot(line[2 * i] - line[2 * i - 2], line[2 * i + 1] - line[2 * i - 1]);
        }
        // cerrar el lazo si el último punto vuelve al primero
        if (n > 2 && Math.hypot(line[2 * n - 2] - line[0], line[2 * n - 1] - line[1]) < 1e-6) {
            per += Math.hypot(line[2 * n - 2] - line[0], line[2 * n - 1] - line[1]);
        }
    }
    return per;
}

test('sliceMesh cubo: plano axial medio da 8 segmentos (2 por cara) y perímetro 4.0', () => {
    const tris = cubeTriangles();
    const segs = sliceMesh(tris, 12, [0.5, 0, 0], [1, 0, 0]);
    assert.equal(segs.length / 6, 8, `esperaba 8 segmentos, vino ${segs.length / 6}`);
    // proyectar al plano (u = +Y, v = +Z, origen en el corte) y coser
    const { u, v } = planeFrame([1, 0, 0]);
    const segs2 = projectSegments(segs, [0.5, 0, 0], u, v);
    const lines = stitchSegments(segs2);
    assert.equal(lines.length, 1, 'el cuadrado debe coserse en 1 sola polilínea');
    const pts = lines[0].length / 2;
    assert.ok(pts >= 4, `la polilínea debe tener >=4 vértices, vino ${pts}`);
    const per = perimeterOfLoop(lines);
    assert.ok(Math.abs(per - 4.0) < 1e-6, `perímetro esperado 4.0, vino ${per}`);
    // todos los puntos del corte viven en x = 0.5
    for (let i = 0; i < segs.length; i += 3) assert.ok(Math.abs(segs[i] - 0.5) < 1e-6);
});

test('sliceMesh cubo: plano oblicuo (1,1,1) da hexágono cerrado de perímetro 6·√0.5', () => {
    const tris = cubeTriangles();
    const segs = sliceMesh(tris, 12, [0.5, 0.5, 0.5], [1, 1, 1]);
    // 6 caras x 2 triángulos: 1 segmento por triángulo -> 12 segmentos crudos,
    // que comparten extremos y cosen en el mismo hexágono de 6 vértices
    assert.equal(segs.length / 6, 12, `esperaba 12 segmentos crudos (2 por cara), vino ${segs.length / 6}`);
    const { u, v } = planeFrame([1, 1, 1]);
    const segs2 = projectSegments(segs, [0.5, 0.5, 0.5], u, v);
    const lines = stitchSegments(segs2);
    assert.equal(lines.length, 1, 'el hexágono debe coserse en 1 sola polilínea');
    // vértices únicos del hexágono
    const verts = new Set();
    for (let i = 0; i < segs.length; i += 6) {
        verts.add(`${segs[i].toFixed(6)},${segs[i + 1].toFixed(6)},${segs[i + 2].toFixed(6)}`);
        verts.add(`${segs[i + 3].toFixed(6)},${segs[i + 4].toFixed(6)},${segs[i + 5].toFixed(6)}`);
    }
    // 12 vértices únicos: las 6 esquinas reales (sobre aristas del cubo, con dos
    // coordenadas en {0,1}) + los 6 cruces de diagonales de cara, colineales sobre
    // los lados del hexágono (no cambian el perímetro)
    assert.equal(verts.size, 12, `esperaba 12 vértices únicos, vino ${verts.size}`);
    const corners = [...verts].filter((k) => {
        const [x, y, z] = k.split(',').map(Number);
        return [x, y, z].filter((c) => c === 0 || c === 1).length >= 2;
    });
    assert.equal(corners.length, 6, `esperaba 6 esquinas reales sobre aristas, vino ${corners.length}`);
    const per = perimeterOfLoop(lines);
    const expected = 6 * Math.SQRT1_2;
    assert.ok(Math.abs(per - expected) < 1e-6, `perímetro esperado ${expected}, vino ${per}`);
});

test('sliceMesh: 0 segmentos si el plano no cruza la malla', () => {
    const tris = cubeTriangles();
    assert.equal(sliceMesh(tris, 12, [5, 0, 0], [1, 0, 0]).length, 0, 'plano lejos en +x');
    assert.equal(sliceMesh(tris, 12, [-5, 0, 0], [1, 0, 0]).length, 0, 'plano lejos en -x');
    assert.equal(sliceMesh(tris, 12, [0.5, 0.5, 5], [0, 0, 1]).length, 0, 'plano lejos en +z');
});

// ======================================================================
// V4: catmullRomSpline / resampleByStep / sampleOblique / suggestCurveColumns
// ======================================================================
test('catmullRomSpline: pasa exactamente por los puntos de control', () => {
    const ctrl = Float32Array.from([0, 0, 10, 5, 20, 0]);
    const sp = catmullRomSpline(ctrl, 16);
    assert.equal(sp.length, 2 * 16 * 2 + 2, `longitud (n-1)*16*2+2, vino ${sp.length}`);
    // el inicio de cada segmento (t=0) cae exactamente en el control i
    assert.equal(sp[0], 0); assert.equal(sp[1], 0);
    assert.equal(sp[32], 10, 'el punto de control (10,5) debe aparecer exacto');
    assert.equal(sp[33], 5);
    assert.equal(sp[64], 20); assert.equal(sp[65], 0, 'el último punto es el control final');
    // continuidad: la muestra previa al control 1 se acerca a él
    assert.ok(Math.abs(sp[30] - 10) < 1 && Math.abs(sp[31] - 5) < 1);
});

test('resampleByStep: re-muestreo a 5 mm exactos con spacing anisotrópico', () => {
    // recta de 25 voxels * 0.4 mm = 10 mm -> pasos de 5 mm: 3 puntos (0, 5, 10)
    const line = Float32Array.from([0, 0, 25, 0]);
    const r = resampleByStep(line, 5, { x: 0.4, y: 0.4 });
    assert.equal(r.count, 3, `esperaba 3 puntos, vino ${r.count}`);
    assert.ok(Math.abs(r.totalMm - 10) < 1e-9, `totalMm esperado 10, vino ${r.totalMm}`);
    assert.equal(r.cum[0], 0);
    assert.ok(Math.abs(r.cum[1] - 5) < 1e-6, `cum[1] esperado 5, vino ${r.cum[1]}`);
    assert.ok(Math.abs(r.cum[2] - 10) < 1e-6);
    assert.ok(Math.abs(r.pts[2] - 12.5) < 1e-5, `punto a 5 mm = voxel 12.5, vino ${r.pts[2]}`);
    assert.ok(Math.abs(r.pts[4] - 25) < 1e-6, 'el último punto original siempre se incluye');
    // total menor que el paso: al menos 2 puntos (inicio y algo)
    const r2 = resampleByStep(Float32Array.from([0, 0, 10, 0]), 5, { x: 0.4, y: 0.4 });
    assert.ok(r2.count >= 2);
    assert.ok(Math.abs(r2.totalMm - 4) < 1e-9);
    assert.equal(r2.pts[0], 0); assert.equal(r2.pts[1], 0);
});

test('sampleOblique: cross-section perpendicular sobre rampa HU = 250·z (centro = 2000 HU)', () => {
    const dims = { x: 16, y: 16, z: 16 };
    const vol = new Float32Array(dims.x * dims.y * dims.z);
    for (let z = 0; z < dims.z; z++) {
        for (let y = 0; y < dims.y; y++) {
            for (let x = 0; x < dims.x; x++) vol[(z * dims.y + y) * dims.x + x] = 250 * z;
        }
    }
    const spacing = { x: 0.5, y: 0.5, z: 0.5 };
    const o = { px: 8, py: 8, pz: 8, nX: 0, nY: 1, wMm: 5, hMm: 5, stepMm: 0.5 };
    const cs = sampleOblique(vol, dims, spacing, o);
    assert.equal(cs.w, 11); assert.equal(cs.h, 11);
    const cx = 5, cy = 5; // centro de la grilla 11x11
    assert.ok(Math.abs(cs.data[cy * cs.w + cx] - 2000) < 1e-6,
        `centro de la rampa esperado 2000 HU, vino ${cs.data[cy * cs.w + cx]}`);
    // eje vertical = z: cada fila baja 0.5 mm = 1 voxel = 250 HU
    assert.ok(Math.abs(cs.data[0 * cs.w + cx] - 750) < 1e-6, `fila superior esperado 750, vino ${cs.data[0 * cs.w + cx]}`);
    assert.ok(Math.abs(cs.data[10 * cs.w + cx] - 3250) < 1e-6, `fila inferior esperado 3250, vino ${cs.data[10 * cs.w + cx]}`);
    // la rampa es solo en z: toda la fila central vale 2000 (la normal in-plane no cambia HU)
    for (let i = 0; i < cs.w; i++) {
        assert.ok(Math.abs(cs.data[cy * cs.w + i] - 2000) < 1e-6, `columna ${i} de la fila central debía ser 2000`);
    }
});

test('suggestCurveColumns: anillo sintético de hueso cae en y=15', () => {
    const dims = { x: 32, y: 32, z: 4 };
    const vol = new Float32Array(dims.x * dims.y * dims.z);
    // anillo centrado en (16,15), radio ~10, grosor ~1.6 voxels, HU 1000
    for (let z = 0; z < dims.z; z++) {
        for (let y = 0; y < dims.y; y++) {
            for (let x = 0; x < dims.x; x++) {
                const d = Math.hypot(x - 16, y - 15);
                if (d >= 9.2 && d <= 10.8) vol[(z * dims.y + y) * dims.x + x] = 1000;
            }
        }
    }
    const cands = suggestCurveColumns(vol, dims, { threshold: 350 });
    assert.ok(cands.length >= 9, `debe sugerir varias columnas, vino ${cands.length / 3}`);
    // columna central x=16: corta el anillo en y=5 y y=25 -> centroide exacto y=15
    let found = null, hasX2 = false;
    for (let i = 0; i < cands.length; i += 3) {
        if (cands[i] === 16) found = cands[i + 1];
        if (cands[i] === 2) hasX2 = true;
    }
    assert.ok(found !== null, 'la columna x=16 debe aparecer');
    assert.ok(Math.abs(found - 15) < 0.01, `centroide esperado y=15, vino ${found}`);
    assert.ok(!hasX2, 'las columnas sin hueso no deben emitirse (x=2 está fuera del anillo)');
    // la sugerencia es simétrica alrededor del centro del anillo
    let foundL = null, foundR = null;
    for (let i = 0; i < cands.length; i += 3) {
        if (cands[i] === 12) foundL = cands[i + 1];
        if (cands[i] === 20) foundR = cands[i + 1];
    }
    assert.ok(foundL !== null && foundR !== null, 'columnas x=12 y x=20 deben aparecer');
    assert.ok(Math.abs(foundL - foundR) < 1e-6, `simetría y=${foundL} vs y=${foundR}`);
});

// ======================================================================
// Resumen
// ======================================================================
import { pathToFileURL } from 'node:url';
const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
    runTests();
    console.log(`\n${passed} ok, ${failures.length} fallidos`);
    if (failures.length) process.exit(1);
}
