import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
    buildSepaLayout,
    computeBopStats,
    computeOlearyStats,
    bopRiskBand,
    olearyRiskBand,
    furcationGradeColor,
    furcationGradeLabel,
    buildPerioSnapshot,
    comparePerioSnapshots,
    summarizePerioSnapshotDiff,
    adjacentPerioTooth,
    PERIO_SNAPSHOT_SCHEMA_VERSION,
    BOP_LOW_PCT,
    BOP_HIGH_PCT,
    OLEARY_GOAL_PCT,
} from '../src/utils/perioE2.js';
import {
    PERIO_SCHEMA_VERSION,
    editablePerioTooth,
    updatePatientPerioTooth,
    getToothPerio,
} from '../src/utils/perioData.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const ADULTO = ['adulto'];
const TEETH_ADULTO = [
    18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28,
    48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38,
];

const pacienteBase = () => ({
    id: 'p1',
    clinical: { teeth: {}, perio: {}, hygiene: {} },
});

// ============================================================================
// 1) LAYOUT SEPA — cuadrantes 1-3 / 2-4 (adulto) y 5/6, 8/7 (temporal)
// ============================================================================
test('layout SEPA adulto: cuadrantes 1 y 2 arriba, 4 y 3 abajo, 6 sitios por pieza', () => {
    const layout = buildSepaLayout('adulto');
    assert.equal(layout.dentition, 'adulto');
    assert.equal(layout.sitesPerTooth, 6);
    assert.deepEqual(layout.arches.map((a) => a.id), ['superior', 'inferior']);
    const [sup, inf] = layout.arches;
    assert.deepEqual(sup.quadrants.map((q) => q.quadrant), [1, 2]);
    assert.deepEqual(inf.quadrants.map((q) => q.quadrant), [4, 3]);
    assert.deepEqual(sup.quadrants[0].teeth, [18, 17, 16, 15, 14, 13, 12, 11]);
    assert.deepEqual(sup.quadrants[1].teeth, [21, 22, 23, 24, 25, 26, 27, 28]);
    assert.deepEqual(inf.quadrants[0].teeth, [48, 47, 46, 45, 44, 43, 42, 41]);
    assert.deepEqual(inf.quadrants[1].teeth, [31, 32, 33, 34, 35, 36, 37, 38]);
    // Cada pieza aporta 6 sitios (3 vestibulares + 3 palatinos/linguales)
    for (const arch of layout.arches) {
        assert.equal(arch.sitesPerTooth, 6);
        for (const q of arch.quadrants) assert.equal(q.teeth.length, 8);
    }
});

test('layout SEPA temporal y mixto: cuadrantes FDI 5/6 y 8/7, 4 arcadas en mixto', () => {
    const ped = buildSepaLayout('pediatrico');
    assert.deepEqual(ped.arches.map((a) => a.id), ['superiorPed', 'inferiorPed']);
    assert.deepEqual(ped.arches[0].quadrants.map((q) => q.quadrant), [5, 6]);
    assert.deepEqual(ped.arches[1].quadrants.map((q) => q.quadrant), [8, 7]);
    const mixto = buildSepaLayout('mixto');
    assert.equal(mixto.arches.length, 4);
});

// ============================================================================
// 2) FURCA POR GRADO (Hamp 0–3, por pieza, decisión del dueño)
// ============================================================================
test('furca por grado: paleta 0–3 y etiquetas Hamp; el adaptador conserva furcation', () => {
    assert.equal(furcationGradeColor(0), '#D9D2C7');
    assert.equal(furcationGradeColor(1), '#5F7A61');
    assert.equal(furcationGradeColor(2), '#9A6E2C');
    assert.equal(furcationGradeColor(3), '#B92323');
    assert.equal(furcationGradeColor(9), '#B92323'); // clamp defensivo
    assert.equal(furcationGradeLabel(0), 'Sin compromiso');
    assert.equal(furcationGradeLabel(3), 'Grado III (Hamp)');

    const paciente = pacienteBase();
    paciente.clinical.perio['16'] = { furcation: 2, note: 'x' };
    const siguiente = updatePatientPerioTooth(paciente, '16', (d) => ({ ...d, pd_v: ['5', '', ''] }));
    const tooth = getToothPerio(siguiente.clinical.perio, 16);
    assert.equal(tooth.furcation, 2); // el grado por pieza sobrevive a una edición de sitios
    assert.equal(tooth.note, 'x');
});

test('furca sigue siendo por pieza: no se inventa furcationSites ni campos por sitio', () => {
    const chart = read('src/components/PerioChart.jsx');
    assert.match(chart, /furcation: v >= 3 \? 0 : v \+ 1/); // ciclo 0→3 por pieza
    const e2 = read('src/utils/perioE2.js');
    assert.doesNotMatch(e2, /furcationSites/);
});

// ============================================================================
// 3) BOP — denominador = sitios sondados (Lang & Tonetti 2003)
// ============================================================================
test('BOP: denominador son sitios con dato (PD/MG/BOP), no presencia×6; vacío ≠ 0', () => {
    const paciente = pacienteBase();
    paciente.clinical.perio['16'] = {
        // 3 sitios vestibulares con PD real, 1 con BOP positivo
        pd_v: [4, 5, ''],
        bop_v: [true, false, true], // el tercer sitio no tiene PD pero sí BOP: cuenta como sondado
        // lingual sin datos: NO entra al denominador
        pd_l: ['', '', ''],
    };
    paciente.clinical.perio['17'] = { pd_v: ['', '', ''], pd_l: ['', '', ''] };
    paciente.clinical.teeth['18'] = { status: ['missing'] };

    const stats = computeBopStats(paciente, TEETH_ADULTO);
    // 16: 2 sitios por PD + 1 por BOP = 3 sondados, 2 sangran (sitio 1 BOP? sí; sitio 2 no; sitio 3 sí)
    // Ojo: bop_v = [true, false, true] → sangran 2
    // 17: sin datos → 0 sondados; 18: ausente → excluida
    assert.equal(stats.probed, 3);
    assert.equal(stats.bleeding, 2);
    assert.equal(stats.pct, 67);
    assert.equal(stats.teethPresent, 31);
    assert.equal(stats.teethExcluded, 1);
});

test('BOP: bandas de riesgo <10% bajo, 10–25% moderado, >25% alto', () => {
    assert.equal(BOP_LOW_PCT, 10);
    assert.equal(BOP_HIGH_PCT, 25);
    assert.equal(bopRiskBand(9), 'bajo');
    assert.equal(bopRiskBand(10), 'moderado');
    assert.equal(bopRiskBand(25), 'moderado');
    assert.equal(bopRiskBand(26), 'alto');
});

test('BOP: valores crudos "1"/"si"/true cuentan; false explícito NO prueba sondeo (artefacto UI)', () => {
    const paciente = pacienteBase();
    paciente.clinical.perio['36'] = {
        pd_v: ['', '', ''],
        bop_v: ['1', 0, 'si'],
    };
    const stats = computeBopStats(paciente, [36]);
    // Solo los BOP VERDADEROS prueban sondeo (la UI materializa false en los
    // 3 sitios al escribir uno solo: un false explícito no distingue "sondeado
    // sin sangrado" de "nunca sondeado"). El denominador correcto aquí es 2.
    assert.equal(stats.probed, 2);
    assert.equal(stats.bleeding, 2);
    assert.equal(stats.pct, 100);
    // Pero con PD real en el sitio del 0, ese sitio sí es sondado:
    paciente.clinical.perio['36'].pd_v = ['', 3, ''];
    const stats2 = computeBopStats(paciente, [36]);
    assert.equal(stats2.probed, 3);
    assert.equal(stats2.bleeding, 2);
    assert.equal(stats2.pct, 67);
});

// ============================================================================
// 4) O'LEARY — 4 superficies por pieza presente; ≤10/≤20/>20
// ============================================================================
test("O'Leary: 4 superficies (v/m/d/l) por pieza presente, ausentes fuera", () => {
    const paciente = pacienteBase();
    paciente.clinical.hygiene['16'] = { v: true, m: false, d: true, l: false, o: true }; // 'o' no cuenta (4 superficies)
    paciente.clinical.hygiene['17'] = { v: true, m: true, d: true, l: true };
    paciente.clinical.teeth['18'] = { status: ['missing'] };
    const stats = computeOlearyStats(paciente, TEETH_ADULTO);
    assert.equal(stats.totalSurfaces, 31 * 4);
    assert.equal(stats.plaqueSurfaces, 6);
    assert.equal(stats.pct, Math.round((6 / (31 * 4)) * 100));
});

test("O'Leary: bandas ≤10 excelente, ≤20 aceptable, >20 deficiente; objetivo 20%", () => {
    assert.equal(OLEARY_GOAL_PCT, 20);
    assert.equal(olearyRiskBand(10), 'excelente');
    assert.equal(olearyRiskBand(19), 'aceptable');
    assert.equal(olearyRiskBand(20), 'aceptable');
    assert.equal(olearyRiskBand(21), 'deficiente');
    assert.equal(olearyRiskBand(40), 'deficiente');
});

// ============================================================================
// 5) SNAPSHOT v2 — schemaVersion + dateISO + examNote
// ============================================================================
test('snapshot v2: sello schemaVersion, dateISO ISO-8601 y examNote recortado', () => {
    const paciente = pacienteBase();
    paciente.clinical.perio['16'] = { pd_v: [3, 2, 1] };
    const now = new Date('2026-12-20T15:30:00.000Z');
    const snap = buildPerioSnapshot({
        patient: paciente,
        dentition: 'adulto',
        stats: { bop: 12, plaque: 18, nic: 3 },
        examNote: '  Reevaluación 3 meses post RA.  ',
        now,
    });
    assert.equal(snap.schemaVersion, PERIO_SNAPSHOT_SCHEMA_VERSION);
    assert.equal(PERIO_SNAPSHOT_SCHEMA_VERSION, 2);
    assert.equal(snap.dateISO, '2026-12-20T15:30:00.000Z');
    assert.equal(snap.examNote, 'Reevaluación 3 meses post RA.');
    assert.equal(snap.perioDentition, 'adulto');
    assert.deepEqual(snap.stats, { bop: 12, plaque: 18, nic: 3 });
    assert.ok(snap.date); // etiqueta visual es-CL se conserva
    // Copia profunda: mutar el original no altera el snapshot
    paciente.clinical.perio['16'].pd_v[0] = 9;
    assert.equal(snap.perio['16'].pd_v[0], 3);
    // examNote opcional
    const snap2 = buildPerioSnapshot({ patient: paciente, dentition: 'adulto' });
    assert.equal(snap2.examNote, '');
});

// ============================================================================
// 6) DIFF REAL ENTRE SNAPSHOTS — sitio a sitio
// ============================================================================
const snapshotCon = (perio) => ({ perio });

test('diff entre snapshots: detecta el sitio exacto que cambió (cara/campo/índice)', () => {
    const a = snapshotCon({ '16': { pd_v: [3, 2, 1], mg_v: ['', '', ''], bop_v: [false, false, false], mobility: 0, furcation: 1 } });
    const b = snapshotCon({ '16': { pd_v: [3, 5, 1], mg_v: ['', '', ''], bop_v: [false, false, false], mobility: 0, furcation: 1 } });
    const diff = comparePerioSnapshots(a, b);
    assert.equal(diff.sitesChanged, 1);
    assert.deepEqual(diff.changes[0], { toothId: '16', kind: 'site', face: 'v', field: 'pd', index: 1, from: 2, to: 5 });
    assert.equal(diff.teethChanged, 1);
    assert.match(summarizePerioSnapshotDiff(a, b), /Δ 1 sitio/);
});

test('diff entre snapshots: BOP como booleano crudo vs "1", movilidad/furca y notas', () => {
    const a = snapshotCon({ '46': { bop_v: [false, false, false], mobility: 1, furcation: 0, note: '' } });
    const b = snapshotCon({ '46': { bop_v: ['1', false, false], mobility: 2, furcation: 2, note: 'mejora' } });
    const diff = comparePerioSnapshots(a, b);
    assert.equal(diff.sitesChanged, 1); // bop sitio 0 (false vs '1')
    const kinds = diff.changes.map((c) => `${c.kind}:${c.field}`);
    assert.ok(kinds.includes('grade:mobility'));
    assert.ok(kinds.includes('grade:furcation'));
    assert.ok(kinds.includes('note:note'));
    assert.equal(diff.teethChanged, 1);
});

test('diff entre snapshots: pieza nueva y pieza eliminada cuentan como cambios', () => {
    const a = snapshotCon({ '16': { pd_v: [3, 2, 1] } });
    const b = snapshotCon({ '17': { pd_v: [4, 4, 4] } });
    const diff = comparePerioSnapshots(a, b);
    assert.ok(diff.sitesChanged >= 3);
    assert.deepEqual(diff.teethChanged >= 1, true);
});

test('diff entre snapshots: snapshots idénticos → sin cambios', () => {
    const a = snapshotCon({ '16': { pd_v: [3, 2, 1], bop_v: [true, false, false] } });
    const b = snapshotCon({ '16': { pd_v: [3, 2, 1], bop_v: [true, false, false] } });
    const diff = comparePerioSnapshots(a, b);
    assert.equal(diff.sitesChanged, 0);
    assert.equal(diff.changes.length, 0);
    assert.equal(summarizePerioSnapshotDiff(a, b), '');
});

// ============================================================================
// 7) RESTAURACIÓN DE ESTADO — navegación entre piezas (bug E1)
// ============================================================================
test('adjacentPerioTooth: orden FDI y límites de arcada', () => {
    assert.equal(adjacentPerioTooth('11', 1), '21');
    assert.equal(adjacentPerioTooth('11', -1), '12');
    assert.equal(adjacentPerioTooth('18', -1), null);
    assert.equal(adjacentPerioTooth('48', 1), null);
    assert.equal(adjacentPerioTooth('28', 1), '38');
    assert.equal(adjacentPerioTooth(16, -1), '17'); // acepta número, devuelve string FDI
});

test('restauración de estado: guardar la pieza origen vía adaptador no borra la pieza destino', () => {
    // Simula goToAdjacentTooth corregido: guarda la origen con updatePatientPerioTooth
    // y monta la destino con editablePerioTooth, nunca con {}.
    const paciente = pacienteBase();
    paciente.clinical.perio['11'] = { pd_v: [3, 2, 1], note: 'n1', campoFuturo: { v: 1 } };
    paciente.clinical.perio['21'] = { pd_v: [5, 4, 3], note: 'n2' };

    const conOrigenGuardada = updatePatientPerioTooth(paciente, '11', (d) => ({ ...d, pd_v: [4, 2, 1], note: 'n1 editada' }));
    const nextId = adjacentPerioTooth('11', 1);
    assert.equal(nextId, '21');
    const baseEdicion = editablePerioTooth(conOrigenGuardada.clinical.perio[nextId]);
    assert.deepEqual(baseEdicion.pd_v, [5, 4, 3]); // datos destino intactos
    assert.equal(baseEdicion.note, 'n2');
    // La pieza destino conservó claves desconocidas de la ORIGEN solo en la origen
    assert.equal(conOrigenGuardada.clinical.perio['11'].campoFuturo.v, 1);
    assert.equal(conOrigenGuardada.clinical.perio['21'].campoFuturo, undefined);
});

test('restauración de estado: goToAdjacentTooth monta perio normalizado (estático)', () => {
    const app = read('src/App.jsx');
    assert.match(app, /editablePerioTooth/); // la pieza destino entra como base de edición
    assert.match(app, /adjacentPerioTooth/);
    // La escritura de la pieza origen pasa por el adaptador (no reemplazo crudo del mapa)
    assert.match(app, /updatePatientPerioTooth\(fresca|updatePatientPerioTooth\(p, currentId/);
    // setSelectedToothId también normaliza
    assert.match(app, /perio: editablePerioTooth\(pData\)|perio: pData \? editablePerioTooth\(pData\) :/);
});

// ============================================================================
// 8) ESQUEMA — versión 3 aditiva, tolerante hacia atrás
// ============================================================================
test('PERIO_SCHEMA_VERSION sube a 3 y stamping nunca degrada versiones futuras', () => {
    assert.equal(PERIO_SCHEMA_VERSION, 3);
    const paciente = pacienteBase();
    paciente.clinical.perio['16'] = { schemaVersion: 9, pd_v: [3, 2, 1] };
    const siguiente = updatePatientPerioTooth(paciente, '16', (d) => ({ ...d, pd_v: [4, 2, 1] }));
    assert.equal(siguiente.clinical.perio['16'].schemaVersion, 9);
    const base = editablePerioTooth({ pd_v: ['3', '', ''] });
    assert.equal(base.schemaVersion, 3);
    assert.equal(base.pd_v[0], '3'); // crudo conservado
});

// ============================================================================
// 9) INTEGRACIÓN UI/PDF (estáticos)
// ============================================================================
test('PerioTab: examNote global, dencia de sitios sondados y Δ sitios en historial', () => {
    const tab = read('src/components/PerioTab.jsx');
    assert.match(tab, /examNote/);
    assert.match(tab, /savePerioSnapshot\(perioDentition, examNote/);
    assert.match(tab, /comparePerioSnapshots|summarizePerioSnapshotDiff/);
    assert.match(tab, /sitios sondados/);
});

test('PerioChart: cuadrantes SEPA, fila recesión derivada y furca con paleta Hamp', () => {
    const chart = read('src/components/PerioChart.jsx');
    assert.match(chart, /quadrants|Cuadrante/);
    assert.match(chart, /recesion/i);
    assert.match(chart, /furcationGradeColor/);
    assert.match(chart, /computeBopStats/);
});

test('PDF perio: examNote del examen y evolución con Δ sitios y dateISO', () => {
    const pdf = read('src/pdf/documents/perio.js');
    assert.match(pdf, /examNote/);
    assert.match(pdf, /dateISO/);
    assert.match(pdf, /comparePerioSnapshots|summarizePerioSnapshotDiff/);
});

test('package.json incluye tests/perio-e2.test.mjs en la suite', () => {
    const pkg = JSON.parse(read('package.json'));
    assert.ok(pkg.scripts.test.includes('tests/perio-e2.test.mjs'));
});
