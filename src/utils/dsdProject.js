// Estado persistente del proyecto DSD 2D dentro de patient.dsdProject.
// projectImages son referencias a imágenes de la ficha con su etiqueta y slot
// guiado; currentImageId y labels permiten retomar el trabajo en otra sesión.
//
// Versionado (E4): el proyecto lleva `schemaVersion` y `versions[]` con
// instantáneas fechadas de landmarks/medidas/escala; `diffDsdVersions` calcula
// un diff simple entre dos versiones. Los landmarks se normalizan a una lista
// con IDs ESTABLES (landmark.midline, ...) y coordenadas 0–1 para que el diff
// compare siempre el mismo punto aunque el canvas cambie de tamaño.
//
// Compatibilidad: los proyectos antiguos (sin `dsdSlot`/`slot` ni
// `schemaVersion`/`versions`) se adaptan sin pérdida: `normalizeDsdProject`
// propaga TODAS las claves desconocidas del objeto original (preservar
// claves) y solo agrega/normaliza las nuevas. `labels` sigue existiendo para
// las etiquetas libres.

import { resolveImageSlot } from './dsdImages.js';
import { normalizeCalibration } from './dsdCalibration.js';

// v1: proyecto original (projectImages/currentImageId/labels sin slots
// normalizados). v2: agrega schemaVersion, calibrations por foto,
// landmarks[] con ids estables y versions[] fechadas.
export const DSD_PROJECT_SCHEMA_VERSION = 2;

// Máximo de versiones guardadas por proyecto (las más viejas se podan).
export const DSD_MAX_VERSIONS = 20;

// IDs estables de landmarks del smile (ver docs/RESEARCH-DSD-CALIBRACION.md §3):
// líneas de referencia DSD (interpapilar/intercomisural/línea media) y curva
// incisal/sonrisa. Los ids no dependen del canvas: permiten diff entre versiones.
export const DSD_LANDMARK_IDS = {
    midline: 'landmark.midline',
    interpupillary: 'landmark.interpupillary',
    commissural: 'landmark.commissural',
    smile_curve: 'landmark.smile_curve',
    incisal_edge: 'landmark.incisal_edge',
};

const stableId = (prefix) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

/**
 * Normaliza landmarks a una lista canónica: [{ id, type, points:[{x,y}], updatedAt? }]
 * Acepta: array ya normalizado; objeto { midline: [...], ... }; o coordenadas
 * absolutas (se dejan tal cual: el consumidor decide si normaliza por tamaño).
 */
export function normalizeLandmarks(raw) {
    if (!raw) return [];
    const toPoint = (p) => ({ x: Number(p?.x), y: Number(p?.y) });
    const validPoint = (p) => Number.isFinite(p.x) && Number.isFinite(p.y);
    let entries = [];
    if (Array.isArray(raw)) {
        entries = raw
            .filter((lm) => lm && (lm.id || lm.type))
            .map((lm) => ({ id: lm.id, type: lm.type, points: Array.isArray(lm.points) ? lm.points.map(toPoint).filter(validPoint) : [] }));
    } else if (typeof raw === 'object') {
        entries = Object.entries(raw)
            .filter(([, points]) => Array.isArray(points))
            .map(([key, points]) => ({ id: DSD_LANDMARK_IDS[key] || `landmark.${key}`, type: key, points: points.map(toPoint).filter(validPoint) }));
    }
    // Id estable: conserva el id entrante si existe; si no, deriva del tipo.
    return entries
        .map((lm, index) => ({
            id: typeof lm.id === 'string' && lm.id ? lm.id : (DSD_LANDMARK_IDS[lm.type] || `landmark.${index}`),
            type: lm.type || (lm.id || '').replace(/^landmark\./, ''),
            points: lm.points,
            updatedAt: raw?.updatedAt || null,
        }))
        .sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

/**
 * Crea una instantánea fechada del estado del proyecto (versionado E4).
 * La instantánea guarda landmarks normalizados, medidas/escala y el índice de
 * imágenes del proyecto; los PNG/referencias de Storage viven en projectImages
 * y no se duplican aquí.
 */
export function createProjectVersion(project, { label = '', now = new Date() } = {}) {
    const base = project && typeof project === 'object' ? project : {};
    return {
        id: stableId('v'),
        createdAt: now instanceof Date ? now.toISOString() : String(now),
        schemaVersion: DSD_PROJECT_SCHEMA_VERSION,
        label: String(label || ''),
        state: {
            landmarks: normalizeLandmarks(base.landmarks),
            measurements: {
                referenceWidth: Number.isFinite(Number(base.referenceWidth)) ? Number(base.referenceWidth) : null,
                proportionTheory: base.proportionTheory || null,
                pixelPerMM: Number.isFinite(Number(base.pixelPerMM)) ? Number(base.pixelPerMM) : null,
            },
            images: (Array.isArray(base.projectImages) ? base.projectImages : []).map((img) => ({
                id: String(img?.id ?? ''),
                dsdSlot: img?.dsdSlot || img?.slot || null,
                calibration: normalizeCalibration(img?.calibration)
                    ? { method: img.calibration.method, pixelsPerMM: img.calibration.pixelsPerMM, uncertainty: img.calibration.uncertainty }
                    : null,
            })),
            labelsCount: Array.isArray(base.labels) ? base.labels.length : 0,
        },
    };
}

/**
 * Agrega una versión al proyecto (más nuevo al final) y poda las antiguas
 * sobre DSD_MAX_VERSIONS. Devuelve el proyecto nuevo (no muta).
 */
export function pushProjectVersion(project, options = {}) {
    const base = project && typeof project === 'object' ? project : {};
    const versions = Array.isArray(base.versions) ? base.versions.slice() : [];
    versions.push(createProjectVersion(base, options));
    while (versions.length > DSD_MAX_VERSIONS) versions.shift();
    return { ...base, versions };
}

// --- Diff simple entre versiones -------------------------------------------
// Compara hojas por ruta estable: landmarks por su id, imágenes por id de foto
// y el resto por clave. Devuelve { added, removed, changed } con { path, from, to }.
const flatten = (value, prefix, out) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        if (value !== undefined) out.push({ path: prefix, value });
        return out;
    }
    for (const [key, child] of Object.entries(value)) {
        flatten(child, prefix ? `${prefix}.${key}` : key, out);
    }
    return out;
};

export function diffDsdVersions(versionA, versionB) {
    const stateOf = (v) => (v && typeof v === 'object' ? (v.state || v) : {});
    const a = stateOf(versionA);
    const b = stateOf(versionB);
    // Índice por clave estable dentro de landmarks/images para no depender del orden.
    const indexStable = (state, key, idField) => {
        const map = new Map();
        for (const item of Array.isArray(state[key]) ? state[key] : []) {
            map.set(String(item?.[idField] ?? ''), item);
        }
        return map;
    };
    const result = { added: [], removed: [], changed: [] };
    const compareScalarMap = (mapA, mapB) => {
        const flatA = new Map(mapA.map((entry) => [entry.path, entry.value]));
        const flatB = new Map(mapB.map((entry) => [entry.path, entry.value]));
        for (const [path, value] of flatB) {
            if (!flatA.has(path)) result.added.push({ path, to: value });
            else if (JSON.stringify(flatA.get(path)) !== JSON.stringify(value)) result.changed.push({ path, from: flatA.get(path), to: value });
        }
        for (const [path, value] of flatA) {
            if (!flatB.has(path)) result.removed.push({ path, from: value });
        }
    };
    for (const key of ['measurements']) {
        compareScalarMap(flatten(a[key], key, []), flatten(b[key], key, []));
    }
    // Landmarks e imágenes se comparan por id estable (orden-independiente).
    for (const [key, idField] of [['landmarks', 'id'], ['images', 'id']]) {
        const mapA = indexStable(a, key, idField);
        const mapB = indexStable(b, key, idField);
        for (const [id, item] of mapB) {
            if (!mapA.has(id)) result.added.push({ path: `${key}[${id}]`, to: item });
            else if (JSON.stringify(mapA.get(id)) !== JSON.stringify(item)) result.changed.push({ path: `${key}[${id}]`, from: mapA.get(id), to: item });
        }
        for (const [id, item] of mapA) {
            if (!mapB.has(id)) result.removed.push({ path: `${key}[${id}]`, from: item });
        }
    }
    return result;
}

/**
 * Normaliza el proyecto guardado (adaptador). PRESERVA claves legadas
 * desconocidas (spread del original) y normaliza las nuevas:
 * - projectImages: slot deducido + calibration normalizada si existe.
 * - schemaVersion: 2 en proyectos normalizados; el original legado se
 *   considera v1 aunque no traiga el campo (no se reescribe historia).
 * - versions: normalizadas si existen; nunca se descartan.
 */
export function normalizeDsdProject(raw, defaultLabels = []) {
    const rest = raw && typeof raw === 'object' ? { ...raw } : {};
    delete rest.projectImages;
    delete rest.currentImageId;
    delete rest.labels;
    const projectImages = Array.isArray(raw?.projectImages)
        ? raw.projectImages
            .filter(img => img && (img.url || img.path))
            .map(img => {
                const slotId = resolveImageSlot(img);
                const withSlot = (img.dsdSlot === slotId && img.slot === slotId) ? img : { ...img, dsdSlot: slotId, slot: slotId };
                const calibration = normalizeCalibration(img.calibration);
                if (img.calibration && calibration && img.calibration !== calibration) {
                    return { ...withSlot, calibration };
                }
                return withSlot;
            })
        : [];
    const labels = Array.isArray(raw?.labels) && raw.labels.length
        ? raw.labels
        : [...defaultLabels];
    const rawCurrent = raw?.currentImageId;
    const currentImageId = projectImages.some(img => String(img.id) === String(rawCurrent))
        ? rawCurrent
        : (projectImages[0]?.id ?? null);
    return {
        // Claves legadas/desconocidas preservadas tal cual (compat v1).
        ...rest,
        schemaVersion: DSD_PROJECT_SCHEMA_VERSION,
        projectImages,
        currentImageId,
        labels,
        landmarks: normalizeLandmarks(raw?.landmarks),
        versions: Array.isArray(raw?.versions) ? raw.versions : [],
    };
}

export function buildDsdProject({
    projectImages = [],
    currentImageId = null,
    labels = [],
    updatedAt,
    ...extra
} = {}) {
    return {
        // Campos extra (schemaVersion, versions, landmarks, calibrations,
        // claves legadas) se propagan sin pérdida.
        ...extra,
        schemaVersion: Number.isFinite(Number(extra.schemaVersion)) ? Number(extra.schemaVersion) : DSD_PROJECT_SCHEMA_VERSION,
        projectImages: Array.isArray(projectImages) ? projectImages : [],
        currentImageId: currentImageId ?? null,
        labels: Array.isArray(labels) ? labels : [],
        landmarks: normalizeLandmarks(extra.landmarks ?? extra.referencePoints),
        versions: Array.isArray(extra.versions) ? extra.versions : [],
        updatedAt: updatedAt || new Date().toISOString(),
    };
}
