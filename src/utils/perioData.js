// src/utils/perioData.js
// ============================================================================
// E1 — ADAPTADOR DE DATOS DEL PERIODONTOGRAMA
// ----------------------------------------------------------------------------
// Fuente única para LEER formatos previos del periodontograma y ESCRIBIR sin
// perder información. Es un módulo puro: sin React, sin DOM, sin efectos, no
// muta las entradas y no persiste nada por sí mismo.
//
// Qué hace:
//   - Normaliza la forma de cada pieza (arrays de 3 sitios [Distal, Centro,
//     Mesial] para v/l, grados 0-3 y textos) para que la UI y el PDF lean sin
//     romperse ante datos viejos o incompletos.
//   - Acepta formatos previos:
//       a) Formato actual: pd_v/pd_l, mg_v/mg_l, bop_v/bop_l, pus_v/pus_l
//          como arrays de 3 posiciones (números, strings numéricos, '' o '-').
//       b) Formato muy anterior: pd/mg/bop como objetos con claves anatómicas
//          vd/v/vm (vestibular) y ld/l/lm (lingual/palatino). El antiguo
//          `pus` booleano por pieza no se reparte entre sitios: se conserva
//          tal cual y NO se inventa un valor por sitio.
//     Precedencia: si el campo actual existe para una cara (aunque sea un
//     array vacío), se usa el actual para ambas caras de ese campo; si no
//     existe ninguno de los dos, se usa el formato legado. No se mezclan
//     valores actuales y legados dentro del mismo campo.
//   - Conserva TODAS las claves desconocidas de la pieza (note, prognosis,
//     furcationSites, plaque_*, schemaVersion, futuras) y los campos legados
//     que no se tocan. No borra `pd`/`mg`/`bop` antiguos al normalizar.
//   - No decide clínica: no agrega placa, no toca O'Leary, furca, BOP ni
//     denominadores, no rellena valores (vacío / '-' / null / undefined no se
//     convierten en 0), no crea piezas que no existen y no aplica rangos
//     clínicos nuevos.
//
// Escritura:
//   - Las funciones de escritura parten de la pieza cruda existente y aplican
//     SOLO lo que cambió respecto de la base de edición. Los valores crudos de
//     los sitios no editados se conservan como estaban (p. ej. si un sitio
//     viejo guardaba "3" como string, sigue siendo "3"): no se hace una
//     conversión masiva de tipos al escribir, solo al leer para la vista.
//   - Conservan todas las claves desconocidas y los campos legados que no se
//     tocan. Al escribir una pieza se sella `schemaVersion` (aditivo, DENTRO
//     de la pieza; nunca como clave hermana de clinical.perio, para no
//     contaminar a PRATab ni a otros consumidores que iteran las claves del
//     mapa como dientes).
//   - Si una pieza solo tenía formato legado y se edita un campo actual (p.
//     ej. pd_v), se materializan AMBAS caras de ese campo (pd_v y pd_l) a
//     partir del legado para no perder la cara hermana; los campos legados
//     originales se conservan como respaldo, pero ya no se leen mientras
//     existan los arrays actuales (precedencia por campo).
//
// Esquema: PERIO_SCHEMA_VERSION = 3 (aditivo sobre el formato histórico de
// arrays planos). No hay migración SQL: todo vive en patients.data (JSONB).
// ============================================================================

export const PERIO_SCHEMA_VERSION = 3;
export const PERIO_SITE_COUNT = 3;
export const PERIO_FACES = ['v', 'l'];
export const PERIO_NUMERIC_FIELDS = ['pd', 'mg'];
export const PERIO_FLAG_FIELDS = ['bop', 'pus'];

// Orden anatómico almacenado en los arrays: [Distal, Centro, Mesial].
const SITE_SLOTS = ['d', 'c', 'm'];

// Claves del formato muy anterior (v. gr. commits iniciales del periodontograma):
// vd = vestibular distal, v = vestibular centro, vm = vestibular mesial;
// ld = lingual/palatino distal, l = centro, lm = mesial. Se aceptan también
// variantes con guion bajo por si existieran datos intermedios.
const LEGACY_KEYS = {
    v: { d: ['vd', 'v_d', 'dv'], c: ['v', 'vc', 'v_c', 'cv'], m: ['vm', 'v_m', 'mv'] },
    l: { d: ['ld', 'l_d', 'dl'], c: ['l', 'lc', 'l_c', 'cl'], m: ['lm', 'l_m', 'ml'] },
};

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const isSiteArrayLike = (value) => {
    if (Array.isArray(value)) return true;
    if (!isPlainObject(value)) return false;
    return ['0', '1', '2'].some((key) => hasOwn(value, key));
};

const asRawSites = (value) => {
    if (Array.isArray(value)) return value;
    if (isPlainObject(value)) return [value[0], value[1], value[2]];
    return [];
};

const isBlankValue = (value) => {
    if (value === null || value === undefined) return true;
    if (typeof value !== 'string') return false;
    const text = value.trim();
    return text === '' || text === '-' || text === '–' || text === '—';
};

/**
 * Interpreta un valor de sitio numérico (PD/MG) sin inventar ceros.
 * Devuelve número finito, o '' cuando no hay dato / no es interpretable.
 * Acepta números, strings numéricos (incluidos negativos de MG) y coma decimal.
 */
export function parsePerioNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : '';
    if (typeof value !== 'string') return '';
    const text = value.trim();
    if (isBlankValue(text)) return '';
    const normalized = text.replace(',', '.');
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(normalized)) return '';
    const number = Number(normalized);
    return Number.isFinite(number) ? number : '';
}

/**
 * Interpreta un sitio de tipo booleano (BOP/PUS) de forma tolerante.
 * Acepta booleanos, 0/1, strings numéricos, 'true'/'false', 'si'/'no'.
 * Cualquier valor dudoso se interpreta como false; nunca se inventa un true.
 */
export function parsePerioFlag(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value !== 0 : false;
    if (typeof value !== 'string') return false;
    const text = value.trim().toLowerCase();
    if (!text) return false;
    if (text === 'true' || text === 't' || text === 'si' || text === 'sí' || text === 's' || text === 'yes' || text === 'y') return true;
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text.replace(',', '.'))) {
        return Number(text.replace(',', '.')) !== 0;
    }
    return false;
}

/** Grado clínico 0-3 (movilidad / furca). Cualquier valor raro cae a 0. */
export function parsePerioGrade(value) {
    const number = parsePerioNumber(value);
    if (number === '' || !Number.isFinite(number)) return 0;
    return Math.min(3, Math.max(0, Math.trunc(number)));
}

const normalizeText = (value) => {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return '';
};

const readLegacyField = (source, field) => {
    const legacy = source[field];
    if (!isPlainObject(legacy)) return null;
    const result = {};
    let found = false;
    for (const face of PERIO_FACES) {
        const keysBySlot = LEGACY_KEYS[face];
        const hasFace = SITE_SLOTS.some((slot) => keysBySlot[slot].some((key) => hasOwn(legacy, key)));
        if (!hasFace) {
            result[face] = [];
            continue;
        }
        result[face] = SITE_SLOTS.map((slot) => {
            const key = keysBySlot[slot].find((candidate) => hasOwn(legacy, candidate));
            return key === undefined ? undefined : legacy[key];
        });
        found = true;
    }
    return found ? result : null;
};

const readCurrentField = (source, field) => {
    const current = [`${field}_v`, `${field}_l`];
    const hasCurrent = current.some((key) => isSiteArrayLike(source[key]));
    if (!hasCurrent) return null;
    return {
        v: asRawSites(source[`${field}_v`]),
        l: asRawSites(source[`${field}_l`]),
    };
};

// Precedencia por campo completo (no por sitio ni por cara): actual si existe
// para al menos una cara; legado solo si no existe ninguno de los dos arrays.
const resolveFieldSites = (source, field) => {
    const current = readCurrentField(source, field);
    if (current) return current;
    return readLegacyField(source, field) || { v: [], l: [] };
};

const normalizeSites = (values, field) => {
    const result = [];
    const numeric = PERIO_NUMERIC_FIELDS.includes(field);
    for (let index = 0; index < PERIO_SITE_COUNT; index += 1) {
        const raw = Array.isArray(values) ? values[index] : undefined;
        result.push(numeric ? parsePerioNumber(raw) : parsePerioFlag(raw));
    }
    return result;
};

/**
 * Devuelve una vista normalizada de una pieza, sin mutar `raw` y sin agregar
 * schemaVersion (leer no debe "migrar" ni persistir). Conserva todas las
 * claves desconocidas y los campos legados originales.
 */
export function normalizePerioTooth(raw) {
    const source = isPlainObject(raw) ? raw : {};
    const out = { ...source };
    for (const field of [...PERIO_NUMERIC_FIELDS, ...PERIO_FLAG_FIELDS]) {
        const sites = resolveFieldSites(source, field);
        for (const face of PERIO_FACES) {
            out[`${field}_${face}`] = normalizeSites(sites[face], field);
        }
    }
    out.mobility = parsePerioGrade(source.mobility);
    out.furcation = parsePerioGrade(source.furcation);
    out.note = normalizeText(source.note);
    out.prognosis = normalizeText(source.prognosis);
    return out;
}

/** Versión de esquema de una pieza (0 = legado/sin sello). */
export function getPerioSchemaVersion(tooth) {
    const version = Number(tooth?.schemaVersion);
    return Number.isInteger(version) && version > 0 ? version : 0;
}

/**
 * Sella la pieza con la versión actual. Si viniera de una versión futura más
 * alta, se respeta (no se degrada). Operación aditiva: conserva todo lo demás.
 */
export function stampPerioTooth(raw) {
    const source = isPlainObject(raw) ? raw : {};
    const existingVersion = getPerioSchemaVersion(source);
    return { ...source, schemaVersion: Math.max(PERIO_SCHEMA_VERSION, existingVersion) };
}

const valuesEqual = (a, b) => {
    if (Object.is(a, b)) return true;
    if (Array.isArray(a) && Array.isArray(b)) {
        return a.length === b.length && a.every((value, index) => valuesEqual(value, b[index]));
    }
    if (isPlainObject(a) && isPlainObject(b)) {
        const aKeys = Object.keys(a);
        const bKeys = Object.keys(b);
        if (aKeys.length !== bKeys.length) return false;
        return aKeys.every((key) => hasOwn(b, key) && valuesEqual(a[key], b[key]));
    }
    return false;
};

// Copia los sitios crudos actuales sin convertirlos: es la base de edición
// para no cambiar tipos de sitios no editados. Rellena solo slots ausentes.
const keepRawSites = (value, field) => {
    const rawSites = asRawSites(value);
    const blank = PERIO_NUMERIC_FIELDS.includes(field) ? '' : false;
    const result = [];
    for (let index = 0; index < PERIO_SITE_COUNT; index += 1) {
        result.push(rawSites[index] === undefined ? blank : rawSites[index]);
    }
    // Si un dato corrupto tuviera más de 3 posiciones, no las descartamos en
    // la base de edición: se conservan si el campo no se reemplaza.
    if (rawSites.length > PERIO_SITE_COUNT) result.push(...rawSites.slice(PERIO_SITE_COUNT));
    return result;
};

// Base de edición: parte de lo crudo y conserva tipos de los arrays actuales;
// solo materializa (normalizado) lo que únicamente existe en formato legado.
const buildEditablePerioTooth = (raw) => {
    const source = isPlainObject(raw) ? raw : {};
    const out = { ...source };
    for (const field of [...PERIO_NUMERIC_FIELDS, ...PERIO_FLAG_FIELDS]) {
        if (readCurrentField(source, field)) {
            out[`${field}_v`] = keepRawSites(source[`${field}_v`], field);
            out[`${field}_l`] = keepRawSites(source[`${field}_l`], field);
        } else {
            const legacy = readLegacyField(source, field) || { v: [], l: [] };
            out[`${field}_v`] = normalizeSites(legacy.v, field);
            out[`${field}_l`] = normalizeSites(legacy.l, field);
        }
    }
    out.mobility = parsePerioGrade(source.mobility);
    out.furcation = parsePerioGrade(source.furcation);
    out.note = normalizeText(source.note);
    out.prognosis = normalizeText(source.prognosis);
    return out;
};

/**
 * Pieza lista para editar en modal/voz: base normalizada, con schemaVersion y
 * copias propias. En arrays actuales conserva los valores crudos (para no
 * convertir tipos de sitios no editados); en campos solo-legados los
 * materializa normalizados.
 */
export function editablePerioTooth(raw) {
    return stampPerioTooth(buildEditablePerioTooth(raw));
}

/**
 * Aplica una edición a una pieza existente preservando todo lo no tocado.
 * `recipe` puede ser un objeto de parche o una función (base) => parche.
 *
 * Solo se persiste lo que difiere de la base de edición:
 *   - arrays actuales: se copia el array editado y el resto queda crudo;
 *   - campos solo-legados que se editan: se materializan ambas caras del
 *     campo (para no perder la cara hermana) y se conserva el legado;
 *   - claves desconocidas: se preservan; nunca se borran por no estar en la
 *     receta.
 * La pieza resultante incluye schemaVersion; la entrada no se muta.
 */
export function updatePerioTooth(existing, recipe) {
    const raw = isPlainObject(existing) ? existing : {};
    const base = buildEditablePerioTooth(raw);
    // Referencia separada: si una receta mutara `base` en sitio y devolviera
    // el mismo objeto, la comparación contra esta copia sigue detectando el
    // cambio (y no se pierde la edición).
    const reference = buildEditablePerioTooth(raw);
    const patch = typeof recipe === 'function' ? recipe(base) : recipe;
    if (!isPlainObject(patch)) return stampPerioTooth(raw);

    const withCurrentField = new Set(
        [...PERIO_NUMERIC_FIELDS, ...PERIO_FLAG_FIELDS].filter((field) => readCurrentField(raw, field)),
    );
    const next = { ...raw };
    for (const key of Object.keys(patch)) {
        if (valuesEqual(patch[key], reference[key])) continue;
        const siteField = /^(pd|mg|bop|pus)_(v|l)$/.exec(key);
        if (!siteField) {
            next[key] = patch[key];
            continue;
        }
        const field = siteField[1];
        if (withCurrentField.has(field)) {
            next[key] = patch[key];
        } else {
            // El campo venía solo en formato legado: materializamos ambas caras
            // para que la hermana no se pierda al activar la precedencia actual.
            next[`${field}_v`] = patch[`${field}_v`] !== undefined ? patch[`${field}_v`] : reference[`${field}_v`];
            next[`${field}_l`] = patch[`${field}_l`] !== undefined ? patch[`${field}_l`] : reference[`${field}_l`];
        }
    }
    return stampPerioTooth(next);
}

/**
 * Actualiza una pieza dentro del paciente completo. Preserva clinical,
 * perioHistory, hygiene, teeth, evaluaciones y cualquier otra clave; devuelve
 * un paciente nuevo sin mutar el original. No crea claves no-diente en perio.
 */
export function updatePatientPerioTooth(patient, toothId, recipe) {
    const sourcePatient = isPlainObject(patient) ? patient : {};
    const clinical = isPlainObject(sourcePatient.clinical) ? sourcePatient.clinical : {};
    const perio = isPlainObject(clinical.perio) ? clinical.perio : {};
    const key = String(toothId);
    const updated = updatePerioTooth(perio[key], recipe);
    return {
        ...sourcePatient,
        clinical: {
            ...clinical,
            perio: { ...perio, [key]: updated },
        },
    };
}

/** Lee una pieza por FDI desde el mapa `clinical.perio` (nunca crea la pieza). */
export function getToothPerio(perio, toothId) {
    const map = isPlainObject(perio) ? perio : {};
    return normalizePerioTooth(map[String(toothId)]);
}

/** Igual que getToothPerio, partiendo del paciente completo. */
export function readToothPerio(patient, toothId) {
    return getToothPerio(patient?.clinical?.perio, toothId);
}

/**
 * Vista normalizada del mapa completo. Solo transforma las piezas existentes:
 * conserva las mismas claves y no agrega piezas nuevas. Valores no-objeto se
 * preservan tal cual para no perder información desconocida.
 */
export function normalizePerioMap(perio) {
    if (!isPlainObject(perio)) return {};
    const out = {};
    for (const [key, value] of Object.entries(perio)) {
        out[key] = isPlainObject(value) ? normalizePerioTooth(value) : value;
    }
    return out;
}

/** Estado de pieza tolerante: status puede ser string, array, null o vacío. */
export function normalizeToothStatus(status) {
    const values = Array.isArray(status) ? status : (typeof status === 'string' ? [status] : []);
    const seen = new Set();
    const out = [];
    for (const item of values) {
        if (typeof item === 'string' && item && !seen.has(item)) {
            seen.add(item);
            out.push(item);
        }
    }
    return out;
}

/** Flags de pieza (ausente / implante) desde clinical.teeth. */
export function getToothStatusFlags(patient, toothId) {
    const rawStatus = patient?.clinical?.teeth?.[String(toothId)]?.status;
    const status = normalizeToothStatus(rawStatus);
    return { missing: status.includes('missing'), implant: status.includes('implant'), status };
}

/**
 * Alterna el estado `implant` de una pieza en clinical.teeth (no toca perio).
 * - Al agregar implant se elimina `missing` del array: nunca queda
 *   ['missing', 'implant'].
 * - Al quitar implant se conservan los demás estados; si no queda ninguno,
 *   status vuelve a null (igual que el comportamiento previo).
 * - Acepta status string, array, null o ausente; conserva el resto de la
 *   pieza y del paciente; no muta la entrada.
 */
export function toggleToothImplant(patient, toothId) {
    const sourcePatient = isPlainObject(patient) ? patient : {};
    const clinical = isPlainObject(sourcePatient.clinical) ? sourcePatient.clinical : {};
    const teeth = isPlainObject(clinical.teeth) ? clinical.teeth : {};
    const key = String(toothId);
    const existingTooth = isPlainObject(teeth[key]) ? teeth[key] : {};
    const status = normalizeToothStatus(existingTooth.status);
    const nextStatus = status.includes('implant')
        ? status.filter((item) => item !== 'implant')
        : [...status.filter((item) => item !== 'missing'), 'implant'];
    return {
        ...sourcePatient,
        clinical: {
            ...clinical,
            teeth: {
                ...teeth,
                [key]: { ...existingTooth, status: nextStatus.length ? nextStatus : null },
            },
        },
    };
}

/** Normaliza la copia `perio` de un snapshot sin tocar higiene, stats ni fechas. */
export function normalizeSnapshot(snapshot) {
    if (!isPlainObject(snapshot)) return snapshot;
    const out = { ...snapshot };
    if (hasOwn(snapshot, 'perio')) out.perio = normalizePerioMap(snapshot.perio);
    return out;
}

/** Normaliza el array histórico completo para lectura; no descarta snapshots. */
export function normalizePerioHistory(history) {
    if (!Array.isArray(history)) return [];
    return history.map((snapshot) => normalizeSnapshot(snapshot));
}

/**
 * Copia de lectura del paciente con perio e histórico normalizados. No muta
 * el original ni persiste; útil para PDF y para leer snapshots antiguos.
 * Conserva hygiene (O'Leary), teeth, evaluaciones, imágenes y todo lo demás.
 */
export function normalizePatientPerioForRead(patient) {
    if (!isPlainObject(patient)) return patient;
    if (!isPlainObject(patient.clinical)) return patient;
    const clinical = patient.clinical;
    const nextClinical = { ...clinical };
    if (hasOwn(clinical, 'perio')) nextClinical.perio = normalizePerioMap(clinical.perio);
    if (hasOwn(clinical, 'perioHistory')) nextClinical.perioHistory = normalizePerioHistory(clinical.perioHistory);
    return { ...patient, clinical: nextClinical };
}

/** Etiqueta FDI con punto (16 → 1.6; 51 → 5.1) para notas/PDF. */
export function formatFdiLabel(toothId) {
    const text = String(toothId ?? '').trim();
    if (!/^\d+$/.test(text)) return text || '—';
    const number = Number(text);
    return `${Math.floor(number / 10)}.${number % 10}`;
}

const compareToothIds = (a, b) => {
    const aText = String(a);
    const bText = String(b);
    const aNumeric = /^\d+$/.test(aText);
    const bNumeric = /^\d+$/.test(bText);
    if (aNumeric && bNumeric) return Number(aText) - Number(bText);
    return aText.localeCompare(bText, 'es');
};

/**
 * Lista las piezas con nota y/o pronóstico (para historial y PDF). Solo lee:
 * ordena por FDI ascendente y no modifica el mapa. Incluye piezas con solo
 * pronóstico (nota vacía) para no perder ese dato.
 */
export function listPerioNotes(perio) {
    if (!isPlainObject(perio)) return [];
    return Object.entries(perio)
        .filter(([, raw]) => isPlainObject(raw))
        .map(([toothId, raw]) => {
            const tooth = normalizePerioTooth(raw);
            const note = (tooth.note || '').trim();
            const prognosis = (tooth.prognosis || '').trim();
            if (!note && !prognosis) return null;
            return { toothId: String(toothId), toothLabel: formatFdiLabel(toothId), note, prognosis };
        })
        .filter(Boolean)
        .sort((a, b) => compareToothIds(a.toothId, b.toothId));
}

const truncateText = (text, maxChars) => {
    const limit = Number.isFinite(maxChars) && maxChars > 1 ? Math.floor(maxChars) : 280;
    if (text.length <= limit) return text;
    return `${text.slice(0, limit - 1).trimEnd()}…`;
};

/**
 * Nota legible de un snapshot histórico:
 *   1) examNote (nuevo) o notes (legado) si existen y no están vacíos;
 *   2) si no, resumen de las notas por pieza guardadas en snapshot.perio
 *      (las notas por pieza de Ola 1 sí viven dentro de la copia `perio`).
 * No inventa notas ni altera el snapshot; apto para tarjeta de historial y PDF.
 */
export function getSnapshotNoteSummary(snapshot, options = {}) {
    if (!isPlainObject(snapshot)) return '';
    const { maxNotes = 4, maxChars = 280 } = options || {};
    const direct = [snapshot.examNote, snapshot.notes]
        .find((value) => typeof value === 'string' && value.trim());
    if (direct) return truncateText(direct.trim(), maxChars);

    const withNotes = listPerioNotes(snapshot.perio).filter((item) => item.note);
    if (!withNotes.length) return '';
    const shown = withNotes
        .slice(0, maxNotes)
        .map((item) => `${item.toothLabel}: ${item.note}`)
        .join(' · ');
    const rest = withNotes.length - maxNotes;
    const suffix = rest > 0 ? ` · +${rest} ${rest === 1 ? 'pieza' : 'piezas'}` : '';
    return truncateText(`${shown}${suffix}`, maxChars);
}
