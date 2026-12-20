/**
 * tests/stl-multi.test.mjs — V6 multi-STL (node puro, sin DOM ni three.js).
 * Uso: node tests/stl-multi.test.mjs   (exit 0 = verde)
 *
 * Cubre:
 *  - agrupación de STL por caso/paciente (`group`) y resolución del grupo activo
 *  - detección conservadora de arcada por nombre/ruta/metadata (sin geometría)
 *  - composición de comparación: superior encima de inferior con gap, centrado
 *    X/Z, solo traslación; fila para modelos sin clasificar; fallback original
 *  - compatibilidad con STL único y con archivo de 2 arcadas (`splitJaws`)
 *  - estática del visor: props nuevas opcionales, props antiguas preservadas,
 *    UI de mostrar/ocultar y comparar arcadas, textos CAD/CAM sin prometer fresado
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    isStlEntry, stlEntryKey, groupStlFiles, resolveStlGroup,
    detectArch, normalizeArch, unionBounds, buildArchLayout,
    parseStl, boundsOf, splitJaws, sliceMesh,
    ARCH_COMPARE_GAP_MM,
} from '../src/utils/stlCore.js';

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
            console.error(`FAIL  ${name}\n      ${err?.stack?.split('\n').slice(0, 3).join('\n      ')}`);
        }
    }
}

// ======================================================================
// Helpers de datos
// ======================================================================
const entry = (over = {}) => ({
    id: 'id-1', name: 'superior.stl', kind: 'stl', group: 'g1', ...over,
});

function bounds(min, max) {
    return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

// Losas sintéticas: una arcada = 2 triángulos en un plano Y. `splitJaws` la
// detecta como malla única (no hay dos clusters separados en Y).
function slabTris(y0, x0 = 0, z0 = 0) {
    return [
        [x0, y0, z0, x0 + 10, y0, z0, x0, y0 + 3, z0],
        [x0 + 10, y0, z0, x0 + 10, y0 + 3, z0, x0, y0 + 3, z0],
    ];
}
function binaryStl(tris) {
    const buf = Buffer.alloc(84 + tris.length * 50);
    buf.writeUInt32LE(tris.length, 80);
    tris.forEach((t, i) => {
        const off = 84 + i * 50;
        for (let k = 0; k < 9; k++) buf.writeFloatLE(t[k], off + 12 + k * 4);
    });
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

// ======================================================================
// isStlEntry / stlEntryKey
// ======================================================================
test('isStlEntry: kind, extensión, MIME y rechazo de imágenes/DICOM', () => {
    assert.equal(isStlEntry({ kind: 'stl', name: 'x' }), true);
    assert.equal(isStlEntry({ name: 'arco_superior.STL' }), true);
    assert.equal(isStlEntry({ path: 'patient-images/abc/model.stl?token=1' }), true);
    assert.equal(isStlEntry({ mimeType: 'model/stl', name: 'modelo' }), true);
    assert.equal(isStlEntry({ kind: 'image', name: 'foto.jpg' }), false);
    assert.equal(isStlEntry({ kind: 'dicom', name: 'scan.dcm' }), false);
    assert.equal(isStlEntry({ name: 'informe.pdf', kind: 'pdf' }), false);
    assert.equal(isStlEntry(null), false);
    assert.equal(isStlEntry('modelo.stl'), false);
});

test('stlEntryKey: id > path > nombre, estable', () => {
    assert.equal(stlEntryKey({ id: 'a', path: 'p' }), 'a');
    assert.equal(stlEntryKey({ path: 'p/q.stl' }), 'p/q.stl');
    assert.equal(stlEntryKey({ name: 'x.stl' }), 'x.stl');
    assert.equal(stlEntryKey(null), '');
});

// ======================================================================
// Agrupación por caso/paciente
// ======================================================================
test('groupStlFiles: agrupa por `group`, ignora no-STL y preserva orden', () => {
    const files = [
        entry({ id: 'a', group: 'caso-1', name: 'sup.stl' }),
        entry({ id: 'foto', kind: 'image', name: 'sonrisa.jpg' }),
        entry({ id: 'b', group: 'caso-1', name: 'inf.stl' }),
        entry({ id: 'c', group: 'caso-2', name: 'control.stl' }),
        entry({ id: 'doc', kind: 'pdf', name: 'informe.pdf' }),
    ];
    const groups = groupStlFiles(files);
    assert.equal(groups.length, 2);
    const g1 = groups.find((g) => g.id === 'caso-1');
    assert.ok(g1);
    assert.equal(g1.count, 2);
    assert.deepEqual(g1.entries.map((e) => e.id), ['a', 'b']);
    assert.deepEqual(groups.find((g) => g.id === 'caso-2').entries.map((e) => e.id), ['c']);
});

test('groupStlFiles: STL legacy sin grupo caen al grupo del paciente', () => {
    const groups = groupStlFiles([
        { id: '1', name: 'maxilar.stl' },
        { id: '2', name: 'mandibula.stl' },
    ]);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].id, '__paciente__');
    assert.equal(groups[0].count, 2);
    assert.match(groups[0].label, /paciente/i);
});

test('groupStlFiles: alias groupId/caseId y labels (caseLabel / UUID / legible)', () => {
    const groups = groupStlFiles([
        entry({ id: 'a', group: undefined, groupId: 'c1', caseLabel: 'Ortodoncia marzo' }),
        entry({ id: 'b', group: undefined, groupId: 'c1' }),
        entry({ id: 'c', group: undefined, caseId: 'c2' }),
        entry({ id: 'd', group: '11111111-2222-3333-4444-555555555555' }),
    ]);
    assert.equal(groups.length, 3);
    assert.equal(groups.find((g) => g.id === 'c1').label, 'Ortodoncia marzo');
    assert.ok(groups.find((g) => g.id === 'c2'));
    assert.equal(groups.find((g) => g.id.startsWith('1111')).label, 'Caso STL');
});

test('resolveStlGroup: encuentra el grupo por id, path o nombre activo', () => {
    const files = [
        entry({ id: 'a', group: 'g1', path: 'p/a.stl', name: 'a.stl' }),
        entry({ id: 'b', group: 'g2', path: 'p/b.stl', name: 'b.stl' }),
        entry({ id: 'c', group: 'g2', path: 'p/c.stl', name: 'c.stl' }),
    ];
    assert.equal(resolveStlGroup(files, 'b').id, 'g2');
    assert.equal(resolveStlGroup(files, { id: 'a' }).id, 'g1');
    assert.equal(resolveStlGroup(files, { path: 'p/c.stl' }).id, 'g2');
    assert.equal(resolveStlGroup(files, { fileName: 'b.stl' }).id, 'g2');
    // varias opciones sin match -> null (el visor cae a STL único)
    assert.equal(resolveStlGroup(files, { id: 'fantasma' }), null);
    assert.equal(resolveStlGroup(files, 'fantasma'), null);
    // un solo grupo -> se devuelve aunque el activo no calce (tolerancia a wiring parcial)
    assert.equal(resolveStlGroup(files.filter((f) => f.group === 'g1'), { id: 'otro' }).id, 'g1');
    // sin STL -> null
    assert.equal(resolveStlGroup([{ id: 'x', kind: 'image', name: 'a.jpg' }], 'x'), null);
});

test('resolveStlGroup: match por basename cuando el path difiere', () => {
    const files = [
        entry({ id: 'a', group: 'g1', path: 'p/caso/sup.stl', name: 'sup.stl' }),
        entry({ id: 'b', group: 'g2', path: 'p/otro/inf.stl', name: 'inf.stl' }),
    ];
    assert.equal(resolveStlGroup(files, { fileName: 'inf.stl' }).id, 'g2');
});

// ======================================================================
// Detección de arcada (conservadora, sin geometría)
// ======================================================================
test('detectArch: español, inglés, acentos, camelCase y separadores', () => {
    const upper = [
        'superior.stl', 'Arcada_Superior.stl', 'maxilar superior.stl', 'maxila_sup.stl',
        'UpperJaw.stl', 'upper_arch.stl', 'ARCO-SUPERIOR.stl', 'maxillary.stl',
    ];
    const lower = [
        'inferior.stl', 'Arcada_Inferior.stl', 'mandibular.stl', 'mandíbula.stl',
        'LowerJaw.stl', 'lower-arch.stl', 'mandibula_inf.stl', 'maxilar inferior.stl',
    ];
    for (const name of upper) assert.equal(detectArch({ name }), 'upper', `upper: ${name}`);
    for (const name of lower) assert.equal(detectArch({ name }), 'lower', `lower: ${name}`);
});

test('detectArch: prioriza metadata explícita y luego nombre > ruta', () => {
    assert.equal(detectArch({ arch: 'lower', name: 'superior.stl' }), 'lower');
    assert.equal(detectArch({ arch: 'upper', name: 'modelo.stl' }), 'upper');
    assert.equal(detectArch({ arch: 'superior', name: 'modelo.stl' }), 'upper');
    assert.equal(detectArch({ name: 'scan.stl', relativePath: 'Inferior/scan.stl' }), 'lower');
    assert.equal(detectArch({ name: 'modelo.stl', path: 'patient-images/upper/modelo.stl' }), 'upper');
    assert.equal(detectArch({ name: 'modelo.stl' }), null);
    assert.equal(detectArch(null), null);
});

test('detectArch: ambiguo no adivina (ambas arcadas -> null)', () => {
    assert.equal(detectArch({ name: 'superior_inferior.stl' }), null);
    assert.equal(detectArch({ name: 'upper_lower_compare.stl' }), null);
    assert.equal(detectArch({ arch: 'unknown', name: 'modelo.stl' }), null);
    assert.equal(detectArch({ arch: 'auto', name: 'modelo.stl' }), null);
    // una pista clara en el nombre manda aunque la carpeta sea genérica
    assert.equal(detectArch({ name: 'superior.stl', relativePath: 'arcadas/enero/superior.stl' }), 'upper');
    // "max" como token de maxilar; "mand" como mandibular
    assert.equal(detectArch({ name: 'max_scan.stl' }), 'upper');
    assert.equal(detectArch({ name: 'mand_scan.stl' }), 'lower');
    // no confundir palabras que contienen las siglas
    assert.equal(detectArch({ name: 'maximo_informe.stl' }), null);
    assert.equal(detectArch({ name: 'info_scan.stl' }), null);
});

test('normalizeArch: canónicos, sinónimos, auto/unknown', () => {
    assert.equal(normalizeArch('upper'), 'upper');
    assert.equal(normalizeArch('lower'), 'lower');
    assert.equal(normalizeArch('maxilar'), 'upper');
    assert.equal(normalizeArch('mandíbula'), 'lower');
    assert.equal(normalizeArch('auto'), null);
    assert.equal(normalizeArch(''), null);
    assert.equal(normalizeArch(null), null);
});

// ======================================================================
// Composición / layout de comparación
// ======================================================================
test('unionBounds: une cajas y devuelve null si vacío', () => {
    const u = unionBounds([bounds([0, 0, 0], [10, 4, 2]), bounds([5, -2, 1], [20, 6, 8])]);
    assert.deepEqual(u.min, [0, -2, 0]);
    assert.deepEqual(u.max, [20, 6, 8]);
    assert.deepEqual(u.size, [20, 8, 8]);
    assert.equal(unionBounds([]), null);
});

test('buildArchLayout: vacío / un modelo -> identidad, modo single', () => {
    const empty = buildArchLayout([]);
    assert.equal(empty.mode, 'empty');
    assert.equal(empty.frame, null);

    const b = bounds([1, 2, 3], [11, 7, 9]);
    const one = buildArchLayout([{ id: 'a', arch: 'upper', jawMode: null, bounds: b }]);
    assert.equal(one.mode, 'single');
    assert.deepEqual(one.transforms.a, [0, 0, 0]);
    assert.deepEqual(one.frame.min, [1, 2, 3]);
    assert.deepEqual(one.frame.max, [11, 7, 9]);
});

test('buildArchLayout: superior + inferior -> paired, superior encima con gap y centrado X/Z', () => {
    // upper: x [5,15], y [20,23], z [0,2]  -> centro XZ (10,1), minY 20
    // lower: x [0,10], y [0,3], z [4,6]    -> centro XZ (5,5),  maxY 3
    const upper = { id: 'sup', arch: 'upper', jawMode: null, bounds: bounds([5, 20, 0], [15, 23, 2]) };
    const lower = { id: 'inf', arch: 'lower', jawMode: null, bounds: bounds([0, 0, 4], [10, 3, 6]) };
    const layout = buildArchLayout([upper, lower], { gapMm: 1 });
    assert.equal(layout.mode, 'paired');
    assert.deepEqual(layout.pair, { upperId: 'sup', lowerId: 'inf' });
    assert.deepEqual(layout.transforms.inf, [0, 0, 0]);
    const t = layout.transforms.sup;
    assert.deepEqual(t, [-5, -16, 4]); // centros XZ alineados; minY 20-16 = 4 = maxY inf 3 + 1
    assert.equal(layout.gapMm, 1);

    // Verificación aplicando la traslación: upper arriba, gap exacto, tamaños intactos
    const upB = { min: [upper.bounds.min[0] + t[0], upper.bounds.min[1] + t[1], upper.bounds.min[2] + t[2]], max: [upper.bounds.max[0] + t[0], upper.bounds.max[1] + t[1], upper.bounds.max[2] + t[2]] };
    assert.ok(upB.min[1] > lower.bounds.max[1], 'superior debe quedar sobre inferior');
    assert.ok(Math.abs(upB.min[1] - (lower.bounds.max[1] + 1)) < 1e-9, 'gap oclusal de 1 mm');
    assert.ok(Math.abs((upB.min[0] + upB.max[0]) / 2 - (lower.bounds.min[0] + lower.bounds.max[0]) / 2) < 1e-9, 'centro X');
    assert.ok(Math.abs((upB.min[2] + upB.max[2]) / 2 - (lower.bounds.min[2] + lower.bounds.max[2]) / 2) < 1e-9, 'centro Z');
    assert.deepEqual([upB.max[0] - upB.min[0], upB.max[1] - upB.min[1], upB.max[2] - upB.min[2]], [10, 3, 2], 'sin escala');
    // frame contiene ambas y llega hasta la superior
    assert.equal(layout.frame.min[1], 0);
    assert.equal(layout.frame.max[1], upB.max[1]);
    assert.equal(layout.frame.max[0], 10);
});

test('buildArchLayout: funciona con el orden invertido (inferior primero) y gap 0', () => {
    const lower = { id: 'inf', arch: 'lower', jawMode: null, bounds: bounds([0, 0, 0], [10, 3, 2]) };
    const upper = { id: 'sup', arch: 'upper', jawMode: null, bounds: bounds([0, 20, 0], [10, 23, 2]) };
    const layout = buildArchLayout([lower, upper], { gapMm: 0 });
    assert.equal(layout.mode, 'paired');
    assert.equal(layout.transforms.inf[1], 0);
    assert.equal(layout.transforms.sup[1], -17); // 3 + 0 - 20
    assert.equal(layout.frame.max[1], 6, 'la superior conserva su alto: 23 - 17 = 6');
    // con gap 0 ambos planos oclusales coinciden en Y=3 (minY sup == maxY inf)
    assert.equal(20 + layout.transforms.sup[1], 3);
    assert.equal(ARCH_COMPARE_GAP_MM, 1);
});

test('buildArchLayout: ambiguo/sin clasificar o misma arcada -> fila (NO oclusal)', () => {
    const a = { id: 'a', arch: null, jawMode: null, bounds: bounds([0, 0, 0], [10, 3, 2]) };
    const b = { id: 'b', arch: null, jawMode: null, bounds: bounds([0, 20, 0], [10, 23, 2]) };
    const row = buildArchLayout([a, b], { rowGapMm: 8 });
    assert.equal(row.mode, 'row');
    assert.equal(row.pair, null);
    assert.deepEqual(row.unclassifiedIds, ['a', 'b']);
    assert.deepEqual(row.transforms.a, [0, 0, 0]);
    assert.deepEqual(row.transforms.b, [18, 0, 0]); // cursor = 10 + 8 -> minX 18
    assert.equal(row.frame.min[0], 0);
    assert.equal(row.frame.max[0], 28);
    // las Y originales no se tocan: no hay comparación oclusal inventada
    assert.equal(row.transforms.a[1], 0);
    assert.equal(row.transforms.b[1], 0);

    // dos superiores -> fila, no se apilan
    const twoUpper = buildArchLayout([
        { id: 'u1', arch: 'upper', jawMode: null, bounds: bounds([0, 0, 0], [10, 3, 2]) },
        { id: 'u2', arch: 'upper', jawMode: null, bounds: bounds([0, 0, 0], [8, 3, 2]) },
    ]);
    assert.equal(twoUpper.mode, 'row');
    assert.deepEqual(twoUpper.upperIds, ['u1', 'u2']);
    assert.equal(twoUpper.transforms.u2[0], 18); // 10 + 8
});

test('buildArchLayout: upper + lower + un tercero sin clasificar -> fila (no arma pareja parcial)', () => {
    const layout = buildArchLayout([
        { id: 'u', arch: 'upper', jawMode: null, bounds: bounds([0, 20, 0], [10, 23, 2]) },
        { id: 'l', arch: 'lower', jawMode: null, bounds: bounds([0, 0, 0], [10, 3, 2]) },
        { id: 'x', arch: null, jawMode: null, bounds: bounds([0, 10, 0], [10, 13, 2]) },
    ]);
    assert.equal(layout.mode, 'row');
    assert.equal(layout.pair, null);
    assert.deepEqual(layout.unclassifiedIds, ['x']);
});

test('buildArchLayout: archivo con 2 arcadas o compare=false -> posiciones originales', () => {
    const full = { id: 'full', arch: 'upper', jawMode: 'split', bounds: bounds([0, 0, 0], [50, 40, 30]) };
    const other = { id: 'other', arch: 'lower', jawMode: null, bounds: bounds([0, 0, 0], [50, 10, 30]) };
    const original = buildArchLayout([full, other]);
    assert.equal(original.mode, 'original');
    assert.deepEqual(original.transforms.full, [0, 0, 0]);
    assert.deepEqual(original.transforms.other, [0, 0, 0]);
    assert.deepEqual(original.fullIds, ['full']);
    assert.equal(original.pair, null);

    const off = buildArchLayout([
        { id: 'u', arch: 'upper', jawMode: null, bounds: bounds([0, 20, 0], [10, 23, 2]) },
        { id: 'l', arch: 'lower', jawMode: null, bounds: bounds([0, 0, 0], [10, 3, 2]) },
    ], { compare: false });
    assert.equal(off.mode, 'original');
    assert.deepEqual(off.transforms.u, [0, 0, 0]);
    assert.deepEqual(off.transforms.l, [0, 0, 0]);
});

test('integración: STL únicos separados -> splitJaws null, detectArch por nombre, layout oclusal', () => {
    // Dos archivos STL binarios independientes (una losa cada uno). Sus
    // posiciones originales NO están en relación oclusal (Y muy distintas).
    const upperBuf = binaryStl(slabTris(20, 5, 0));
    const lowerBuf = binaryStl(slabTris(0, 0, 4));
    const upParsed = parseStl(upperBuf);
    const loParsed = parseStl(lowerBuf);
    const upJaws = splitJaws(upParsed.triangles, upParsed.count);
    const loJaws = splitJaws(loParsed.triangles, loParsed.count);
    assert.equal(upJaws.jawMode, null, 'arcada única no debe partirse');
    assert.equal(loJaws.jawMode, null);

    const upArch = detectArch({ name: 'arcada_superior.stl' });
    const loArch = detectArch({ name: 'arcada_inferior.stl' });
    assert.equal(upArch, 'upper');
    assert.equal(loArch, 'lower');

    const layout = buildArchLayout([
        { id: 'up', arch: upArch, jawMode: upJaws.jawMode, bounds: boundsOf(upParsed.triangles, upParsed.count) },
        { id: 'lo', arch: loArch, jawMode: loJaws.jawMode, bounds: boundsOf(loParsed.triangles, loParsed.count) },
    ]);
    assert.equal(layout.mode, 'paired');
    const upB0 = boundsOf(upParsed.triangles, upParsed.count);
    const loB0 = boundsOf(loParsed.triangles, loParsed.count);
    const t = layout.transforms.up;
    assert.ok(Math.abs(upB0.min[1] + t[1] - (loB0.max[1] + ARCH_COMPARE_GAP_MM)) < 1e-6);
    assert.ok(upB0.max[1] + t[1] > loB0.max[1]);
    assert.ok(Math.abs((upB0.min[0] + upB0.max[0]) / 2 + t[0] - (loB0.min[0] + loB0.max[0]) / 2) < 1e-6);
});

test('compatibilidad: parseStl/sliceMesh existentes siguen funcionando', () => {
    const tris = Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0]);
    const p = parseStl(binaryStl([[0, 0, 0, 10, 0, 0, 0, 10, 0]]));
    assert.equal(p.count, 1);
    assert.ok(tris.length === 9);
    const segs = sliceMesh(tris, 1, [5, 0, 0], [1, 0, 0]);
    assert.equal(segs.length, 6); // el plano x=5 corta el triángulo en un segmento
});

// ======================================================================
// Estática: contrato del visor y textos (sin importar React/three.js)
// ======================================================================
const readSrc = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

test('estática: StlViewerModal conserva props de STL único y agrega stlFiles/activeFileId/caseLabel', () => {
    const src = readSrc('../src/components/StlViewerModal.jsx');
    assert.match(src, /export default function StlViewerModal\(\{[^}]*\bfile\b[^}]*\bsignedUrl\b[^}]*\bstoragePath\b[^}]*\bfileName\b[^}]*\bonClose\b[^}]*\}\)/s,
        'firma con props actuales');
    for (const prop of ['stlFiles', 'activeFileId', 'caseLabel']) {
        assert.match(src, new RegExp(`\\b${prop}\\b`), `prop nueva ${prop}`);
    }
    // Fallback de un solo archivo intacto: descarga directa / URL firmada
    assert.match(src, /getSecureUrl\('patient-images'/);
    assert.match(src, /parseStl\(/);
    assert.match(src, /splitJaws\(/);
    assert.match(src, /createStlCutController\(/);
});

test('estática: el visor usa los helpers de agrupación/arcada/composición', () => {
    const src = readSrc('../src/components/StlViewerModal.jsx');
    for (const fn of ['groupStlFiles', 'resolveStlGroup', 'detectArch', 'buildArchLayout', 'normalizeArch']) {
        assert.match(src, new RegExp(`\\b${fn}\\b`), `debe usar ${fn}`);
    }
    assert.match(src, /from '\.\.\/utils\/stlCore'/);
    // UI de selección y comparación
    assert.match(src, /Comparar arcadas/);
    assert.match(src, /Ocultar' : 'Mostrar/);
    assert.match(src, /aria-label=/);
    assert.match(src, /Mostrar todos/);
    assert.match(src, /Solo\b/);
});

test('estática: corte 2D indica que actúa sobre la malla visible combinada', () => {
    const viewer = readSrc('../src/components/StlViewerModal.jsx');
    const panel = readSrc('../src/components/StlCutPanel.jsx');
    assert.match(viewer, /scopeNote=/);
    assert.match(panel, /scopeNote/);
    assert.match(viewer, /malla visible|mallas visibles/i);
});

test('estática: narrativa CAD/CAM sin prometer fresado ni validación clínica', () => {
    const viewer = readSrc('../src/components/StlViewerModal.jsx');
    const panel = readSrc('../src/components/StlCutPanel.jsx');
    assert.match(viewer, /CAD\/CAM/);
    assert.match(viewer, /Sin fresado/i);
    assert.match(viewer, /no reemplaza software CAD/i);
    assert.match(viewer, /validación clínica/i);
    const all = `${viewer}\n${panel}`;
    assert.doesNotMatch(all, /fresado\s+(automático|incluido|integrado|disponible|preciso)|listo para fresar|garantiza(mos)?\s+(el\s+)?(ajuste|fresado|precisión)|reemplaza\s+(al\s+)?software\s+CAD\b(?!\s*\.)/i);
    // No espejar ni escalar geometría en la composición: transforms son traslación
    const core = readSrc('../src/utils/stlCore.js');
    assert.match(core, /solo traslación/i);
});

runTests();
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
