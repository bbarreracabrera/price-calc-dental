// src/utils/perioE2.js
// ============================================================================
// PERIO E2/SEPA — HELPERS PUROS (sin React, sin DOM, sin persistencia)
// ----------------------------------------------------------------------------
// Decisiones clínicas documentadas con fuentes en docs/RESEARCH-PERIO-E2.md:
//   - Furca POR GRADO (Hamp 1975, 0–3) por pieza: decisión del dueño. El valor
//     0 significa "sin compromiso de furca" (estado propio de la app, no es un
//     grado de la escala de Hamp).
//   - BOP: denominador = SITIOS SONDADOS (sitios con dato de PD, MG o marca
//     BOP) sobre piezas presentes de la dentición activa. Bandas de riesgo
//     <10% bajo / 10–25% moderado / >25% alto (Lang & Tonetti 2003).
//   - O'Leary: 4 superficies por pieza presente; ≤10% excelente, ≤20%
//     aceptable (objetivo terapéutico), >25% deficiente (O'Leary 1972).
//   - Snapshot v2: schemaVersion, dateISO y examNote, con diff real sitio a
//     sitio entre snapshots (patrón de diffSnapshots.js).
//   - Restauración de estado al navegar entre piezas: lógica pura testeable
//     (adjacentPerioTooth) para no perder el periodontograma de la pieza
//     destino (bug del informe E1).
//
// Este módulo NO muta entradas, NO persiste, NO decide clínica nueva más allá
// de las decisiones documentadas, y conserva la regla de E1: vacío ≠ 0.
// ============================================================================

import {
    TEETH_UPPER,
    TEETH_LOWER,
    TEETH_UPPER_PED,
    TEETH_LOWER_PED,
} from '../constants.js';
import {
    PERIO_SITE_COUNT,
    getToothStatusFlags,
    normalizePerioTooth,
    parsePerioFlag,
    parsePerioNumber,
} from './perioData.js';

// --- Versión de esquema del SNAPSHOT (independiente de la versión por pieza)
export const PERIO_SNAPSHOT_SCHEMA_VERSION = 2;

// --- Umbrales con fuente (docs/RESEARCH-PERIO-E2.md §2 y §3) ---------------
export const BOP_LOW_PCT = 10;   // <10% riesgo bajo (Lang & Tonetti 2003)
export const BOP_HIGH_PCT = 25;  // >25% riesgo alto (Lang & Tonetti 2003)
export const OLEARY_EXCELLENT_PCT = 10; // ≤10% excelente (O'Leary 1972)
export const OLEARY_GOAL_PCT = 20;      // ≤20% aceptable / objetivo terapéutico

const FACES = ['v', 'l'];
const SITE_FIELDS = ['pd', 'mg', 'bop', 'pus'];

const isBlankNumber = (v) => v === '' || v === undefined || v === null || v === '-' || v === '–' || v === '—';

// ---------------------------------------------------------------------------
// LAYOUT SEPA — cuadrantes por arcada
// ---------------------------------------------------------------------------
// Orden FDI por arcada (los arrays de constants.js ya van en orden vestibular
// de derecha a izquierda). El cuadrante se lee de la decena del FDI:
// 1/2 superior adulto, 4/3 inferior adulto, 5/6 superior temporal, 8/7
// inferior temporal. 6 sitios por pieza = 3 vestibulares + 3 linguales/
// palatinos (PERIO_SITE_COUNT por cara, 2 caras).

function splitQuadrants(teeth) {
    const groups = [];
    for (const n of teeth) {
        const quadrant = Math.floor(Number(n) / 10);
        const last = groups[groups.length - 1];
        if (last && last.quadrant === quadrant) last.teeth.push(n);
        else groups.push({ quadrant, teeth: [n] });
    }
    return groups;
}

/**
 * Layout SEPA de la dentición activa. Devuelve las arcadas con sus cuadrantes
 * (etiqueta FDI del cuadrante) y la lista plana de piezas de cada arcada.
 * adulto/mixto usan las arcadas permanentes; pediatrico/mixto agregan las
 * temporales. Cada pieza tiene 6 sitios (3 por cara × 2 caras).
 */
export function buildSepaLayout(dentition = 'adulto') {
    const wantAdult = dentition === 'adulto' || dentition === 'mixto';
    const wantPed = dentition === 'pediatrico' || dentition === 'mixto';
    const arches = [];
    if (wantAdult) {
        arches.push({
            id: 'superior',
            label: 'Superior',
            teeth: [...TEETH_UPPER],
            quadrants: splitQuadrants(TEETH_UPPER),
            sitesPerTooth: PERIO_SITE_COUNT * FACES.length,
        });
    }
    if (wantPed) {
        arches.push({
            id: 'superiorPed',
            label: 'Superior (temporal)',
            teeth: [...TEETH_UPPER_PED],
            quadrants: splitQuadrants(TEETH_UPPER_PED),
            sitesPerTooth: PERIO_SITE_COUNT * FACES.length,
        });
        arches.push({
            id: 'inferiorPed',
            label: 'Inferior (temporal)',
            teeth: [...TEETH_LOWER_PED],
            quadrants: splitQuadrants(TEETH_LOWER_PED),
            sitesPerTooth: PERIO_SITE_COUNT * FACES.length,
        });
    }
    if (wantAdult) {
        arches.push({
            id: 'inferior',
            label: 'Inferior',
            teeth: [...TEETH_LOWER],
            quadrants: splitQuadrants(TEETH_LOWER),
            sitesPerTooth: PERIO_SITE_COUNT * FACES.length,
        });
    }
    return { dentition, arches, sitesPerTooth: PERIO_SITE_COUNT * FACES.length };
}

// ---------------------------------------------------------------------------
// FURCA POR GRADO (Hamp 1975) — paleta boutique
// ---------------------------------------------------------------------------
export const FURCATION_GRADES = [
    { grade: 0, label: 'Sin compromiso', color: '#D9D2C7' }, // hairline
    { grade: 1, label: 'Grado I (Hamp)', color: '#5F7A61' },  // oliva/verde
    { grade: 2, label: 'Grado II (Hamp)', color: '#9A6E2C' }, // ámbar
    { grade: 3, label: 'Grado III (Hamp)', color: '#B92323' }, // rojo
];

/** Color de la paleta boutique para el grado de furca (0–3). */
export function furcationGradeColor(grade) {
    const index = Math.min(3, Math.max(0, Math.trunc(Number(grade) || 0)));
    return FURCATION_GRADES[index].color;
}

export function furcationGradeLabel(grade) {
    const index = Math.min(3, Math.max(0, Math.trunc(Number(grade) || 0)));
    return FURCATION_GRADES[index].label;
}

// ---------------------------------------------------------------------------
// BOP — denominador = sitios sondados (Lang & Tonetti 2003)
// ---------------------------------------------------------------------------
/**
 * Estadísticas de BOP sobre la dentición indicada.
 * - Piezas ausentes (clinical.teeth status 'missing') quedan fuera.
 * - Un sitio cuenta como SONDADO si tiene dato real de PD, de MG o marca BOP
 *   positiva (no se cuentan sitios jamás explorados en el denominador).
 * - Vacío ≠ 0: '' / '-' / null no inflan ni el numerador ni el denominador.
 * Devuelve { bleeding, probed, pct, teethPresent, teethExcluded }.
 */
export function computeBopStats(patient, teeth) {
    const perioMap = patient?.clinical?.perio || {};
    let bleeding = 0;
    let probed = 0;
    let teethPresent = 0;
    let teethExcluded = 0;
    for (const toothId of teeth || []) {
        const flags = getToothStatusFlags(patient, toothId);
        if (flags.missing) { teethExcluded += 1; continue; }
        teethPresent += 1;
        const tooth = normalizePerioTooth(perioMap[String(toothId)]);
        for (const face of FACES) {
            const pd = tooth[`pd_${face}`] || [];
            const mg = tooth[`mg_${face}`] || [];
            const bop = tooth[`bop_${face}`] || [];
            for (let i = 0; i < PERIO_SITE_COUNT; i += 1) {
                const pdVal = pd[i];
                const mgVal = mg[i];
                const bopVal = parsePerioFlag(bop[i]);
                const probedHere = !isBlankNumber(pdVal) || !isBlankNumber(mgVal) || bopVal;
                if (!probedHere) continue;
                probed += 1;
                if (bopVal) bleeding += 1;
            }
        }
    }
    return {
        bleeding,
        probed,
        pct: probed > 0 ? Math.round((bleeding / probed) * 100) : 0,
        teethPresent,
        teethExcluded,
    };
}

/** Banda de riesgo BOP según Lang & Tonetti 2003: bajo / moderado / alto. */
export function bopRiskBand(pct) {
    const value = Number(pct) || 0;
    if (value < BOP_LOW_PCT) return 'bajo';
    if (value <= BOP_HIGH_PCT) return 'moderado';
    return 'alto';
}

// ---------------------------------------------------------------------------
// O'LEARY (Plaque Control Record, O'Leary 1972)
// ---------------------------------------------------------------------------
const OLEARY_FACES = ['v', 'm', 'd', 'l']; // 4 superficies por pieza

/**
 * % de superficies con placa (O'Leary) sobre piezas presentes de la dentición
 * activa: 4 superficies por pieza (vestibular, mesial, distal, lingual).
 * Devuelve { plaqueSurfaces, totalSurfaces, pct, teethPresent, teethExcluded }.
 */
export function computeOlearyStats(patient, teeth) {
    const hygieneMap = patient?.clinical?.hygiene || {};
    let plaqueSurfaces = 0;
    let totalSurfaces = 0;
    let teethPresent = 0;
    let teethExcluded = 0;
    for (const toothId of teeth || []) {
        const flags = getToothStatusFlags(patient, toothId);
        if (flags.missing) { teethExcluded += 1; continue; }
        teethPresent += 1;
        const surfaces = hygieneMap[String(toothId)] || {};
        for (const face of OLEARY_FACES) {
            totalSurfaces += 1;
            if (surfaces[face]) plaqueSurfaces += 1;
        }
    }
    return {
        plaqueSurfaces,
        totalSurfaces,
        pct: totalSurfaces > 0 ? Math.round((plaqueSurfaces / totalSurfaces) * 100) : 0,
        teethPresent,
        teethExcluded,
    };
}

/**
 * Banda O'Leary: 'excelente' (≤10%), 'aceptable' (≤20%), 'deficiente' (>20%).
 * El umbral de re-educación estricto (>25%) se muestra en la leyenda del PDF.
 */
export function olearyRiskBand(pct) {
    const value = Number(pct) || 0;
    if (value <= OLEARY_EXCELLENT_PCT) return 'excelente';
    if (value <= OLEARY_GOAL_PCT) return 'aceptable';
    return 'deficiente';
}

// ---------------------------------------------------------------------------
// SNAPSHOT v2 — schemaVersion + dateISO + examNote
// ---------------------------------------------------------------------------
const cloneJson = (value) => (value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value);

const formatDisplayDate = (date) => {
    try {
        return `${date.toLocaleDateString('es-CL')} a las ${date.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}`;
    } catch {
        return date.toISOString();
    }
};

/**
 * Snapshot v2 del examen periodontal. Aditivo sobre el formato previo:
 * conserva `date` (visual es-CL) y agrega `dateISO`, `examNote` y
 * `schemaVersion: 2`. Los snapshots v1 sin esos campos siguen leyéndose.
 */
export function buildPerioSnapshot({
    patient,
    dentition = 'adulto',
    stats = {},
    examNote = '',
    now = new Date(),
}) {
    const clinical = patient?.clinical || {};
    return {
        id: String(now.getTime()),
        date: formatDisplayDate(now),
        dateISO: now.toISOString(),
        schemaVersion: PERIO_SNAPSHOT_SCHEMA_VERSION,
        examNote: typeof examNote === 'string' ? examNote.trim() : '',
        perio: cloneJson(clinical.perio || {}),
        hygiene: cloneJson(clinical.hygiene || {}),
        stats: cloneJson(stats),
        perioDentition: dentition,
    };
}

// ---------------------------------------------------------------------------
// DIFF REAL ENTRE SNAPSHOTS — sitio a sitio (patrón de diffSnapshots.js)
// ---------------------------------------------------------------------------
/**
 * Compara dos snapshots (o snapshot vs. estado clínico actual) sitio a sitio.
 * Compara: pd/mg por cara e índice, bop/pus por sitio, mobility, furcation y
 * note por pieza. Devuelve:
 *   changes: [{ toothId, kind: 'site'|'grade'|'note', face?, field, index?, from, to }]
 *   sitesChanged: número de sitios (PD/MG/BOP/PUS) que cambiaron
 *   teethChanged: número de piezas con al menos un cambio
 */
export function comparePerioSnapshots(a, b) {
    const mapA = (a && typeof a === 'object' ? a.perio : null) || {};
    const mapB = (b && typeof b === 'object' ? b.perio : null) || {};
    const toothIds = [...new Set([...Object.keys(mapA), ...Object.keys(mapB)])];
    const changes = [];
    for (const toothId of toothIds) {
        const toothA = isPlainTooth(mapA[toothId]);
        const toothB = isPlainTooth(mapB[toothId]);
        if (!toothA && !toothB) continue;
        for (const field of SITE_FIELDS) {
            for (const face of FACES) {
                const key = `${field}_${face}`;
                const arrA = Array.isArray(toothA?.[key]) ? toothA[key] : [];
                const arrB = Array.isArray(toothB?.[key]) ? toothB[key] : [];
                for (let i = 0; i < Math.max(arrA.length, arrB.length, PERIO_SITE_COUNT); i += 1) {
                    const from = arrA[i];
                    const to = arrB[i];
                    if (!siteValueEqual(from, to)) {
                        changes.push({
                            toothId, kind: 'site', face, field, index: i,
                            from: from ?? '', to: to ?? '',
                        });
                    }
                }
            }
        }
        for (const gradeField of ['mobility', 'furcation']) {
            const from = Math.trunc(Number(toothA?.[gradeField]) || 0);
            const to = Math.trunc(Number(toothB?.[gradeField]) || 0);
            if (from !== to) {
                changes.push({ toothId, kind: 'grade', field: gradeField, from, to });
            }
        }
        const noteA = String(toothA?.note ?? '');
        const noteB = String(toothB?.note ?? '');
        if (noteA !== noteB) {
            changes.push({ toothId, kind: 'note', field: 'note', from: noteA, to: noteB });
        }
    }
    const siteChanges = changes.filter((c) => c.kind === 'site');
    return {
        changes,
        sitesChanged: siteChanges.length,
        teethChanged: new Set(changes.map((c) => c.toothId)).size,
    };
}

const isPlainTooth = (raw) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null);

const siteValueEqual = (from, to) => {
    if (typeof from === 'boolean' || typeof to === 'boolean') {
        return parsePerioFlag(from) === parsePerioFlag(to);
    }
    const numA = parsePerioNumber(from);
    const numB = parsePerioNumber(to);
    if (numA !== '' || numB !== '') return numA === numB;
    return String(from ?? '') === String(to ?? '');
};

/** Texto resumen del diff entre snapshots, para tarjetas de historial. */
export function summarizePerioSnapshotDiff(prev, next) {
    const { sitesChanged, changes } = comparePerioSnapshots(prev, next);
    if (!changes.length) return '';
    const grades = changes.filter((c) => c.kind === 'grade');
    const notes = changes.filter((c) => c.kind === 'note');
    const parts = [`Δ ${sitesChanged} ${sitesChanged === 1 ? 'sitio' : 'sitios'}`];
    if (grades.length) parts.push(`${grades.length} ${grades.length === 1 ? 'grado' : 'grados'}`);
    if (notes.length) parts.push(`${notes.length} ${notes.length === 1 ? 'nota' : 'notas'}`);
    return parts.join(' · ');
}

// ---------------------------------------------------------------------------
// RESTAURACIÓN DE ESTADO — navegación entre piezas sin perder datos (bug E1)
// ---------------------------------------------------------------------------
// Orden de sondaje por arcadas (el mismo que usaba goToAdjacentTooth).
export const PERIO_TOOTH_ORDER = [
    '18', '17', '16', '15', '14', '13', '12', '11',
    '21', '22', '23', '24', '25', '26', '27', '28',
    '38', '37', '36', '35', '34', '33', '32', '31',
    '41', '42', '43', '44', '45', '46', '47', '48',
];

/**
 * Pieza vecina en el orden de sondaje (para navegar el modal sin perder el
 * periodontograma de la pieza destino, bug del informe E1). Devuelve el FDI
 * de la pieza siguiente/anterior o null si no hay vecina en esa dirección.
 * El llamador SIEMPRE monta la pieza destino con editablePerioTooth (base de
 * edición normalizada; vacío ≠ 0) y nunca la guarda vacía por defecto.
 */
export function adjacentPerioTooth(currentId, direction, teethOrder = PERIO_TOOTH_ORDER) {
    const index = teethOrder.indexOf(String(currentId));
    if (index === -1) return null;
    const nextIndex = index + (Number(direction) >= 0 ? 1 : -1);
    if (nextIndex < 0 || nextIndex >= teethOrder.length) return null;
    return teethOrder[nextIndex];
}
