/**
 * Helpers PUROS (sin DOM, sin Supabase) para la subida de imágenes clínicas:
 * clasificación por tipo, rutas relativas de carpeta, lectura de cabeceras
 * DICOM para detectar series, agrupación de lotes (varios STL = un caso) y
 * normalización compatible con archivos antiguos que no traen metadata nueva.
 *
 * Contrato de metadata (ver uploadHandlers.js):
 *   files[i] = {
 *     id, path, url, name, date, folder, category, type, size, mimeType, // ya existían
 *     kind: 'image' | 'pdf' | 'dicom' | 'stl' | 'other',
 *     group: string,              // id del lote/caso (mismo para todos los archivos de una carga)
 *     relativePath?: string,      // ruta relativa normalizada con '/'
 *     series?: string,            // etiqueta legible de la serie (solo DICOM)
 *     seriesUid?: string,         // solo si se leyó un UID con formato válido
 *     seriesDescription?, modality?, seriesNumber?, instanceNumber?,
 *     arch?: 'upper' | 'lower',   // solo STL con pista evidente; si no, se omite
 *   }
 * `type` sigue siendo el fileType histórico ('clinical' | 'lab'); no se reutiliza.
 */

import { detectArch } from './stlCore.js';
import { isBlockedUpload } from './fileSignatures.js';

// La detección de arcada es la MISMA que usa el visor STL (stlCore.detectArch):
// no duplicamos heurísticas para que la metadata `arch` y el visor coincidan.
// Firma: detectArch(string) o detectArch({ name, relativePath, ... }) →
// 'upper' | 'lower' | null. Se reexporta para comodidad de tests/consumidores.
export { detectArch };

export const IMAGING_KINDS = ['image', 'pdf', 'dicom', 'stl', 'other'];
export const DICOM_EXTENSIONS = ['dcm', 'dicom', 'ima'];
export const STL_EXTENSIONS = ['stl'];
export const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];
export const DICOM_HEADER_BYTES = 262144; // 256 KB: suficiente para la cabecera de serie

const STL_MIME_TYPES = [
    'model/stl',
    'model/x.stl-binary',
    'model/x.stl-ascii',
    'application/sla',
    'application/vnd.ms-pki.stl',
];

/** Extensión en minúsculas, sin query/hash. '' si el nombre no tiene extensión real. */
export function fileExtension(name) {
    const base = String(name || '').split(/[?#]/)[0].trim();
    const slash = Math.max(base.lastIndexOf('/'), base.lastIndexOf('\\'));
    const leaf = slash >= 0 ? base.slice(slash + 1) : base;
    const dot = leaf.lastIndexOf('.');
    if (dot <= 0 || dot === leaf.length - 1) return '';
    return leaf.slice(dot + 1).toLowerCase();
}

export function isDicomExtension(name) {
    return DICOM_EXTENSIONS.includes(fileExtension(name));
}

export function isStlExtension(name) {
    return STL_EXTENSIONS.includes(fileExtension(name));
}

export function isImageExtension(name) {
    return IMAGE_EXTENSIONS.includes(fileExtension(name));
}

/**
 * Clasifica un archivo (File/objeto {name,type} o string de nombre + MIME opcional).
 * Prioriza MIME cuando es explícito y cae a la extensión para DICOM/STL, que los
 * navegadores suelen entregar como application/octet-stream o string vacío.
 */
export function classifyImagingFile(fileOrName, mimeType) {
    const name = typeof fileOrName === 'string' ? fileOrName : (fileOrName?.name || '');
    const mime = String((typeof fileOrName === 'string' ? mimeType : (fileOrName?.type || fileOrName?.mimeType)) || '')
        .toLowerCase()
        .split(';')[0]
        .trim();
    const ext = fileExtension(name);

    // HTML/SVG/JS y demás tipos activos/bloqueados nunca son un "kind" clínico,
    // aunque el MIME declarado mienta (p.ej. logo.svg con image/png).
    if (isBlockedUpload(name, mime)) return 'other';

    if (ext === 'dcm' || ext === 'dicom' || ext === 'ima' || mime === 'application/dicom' || mime.includes('dicom')) {
        return 'dicom';
    }
    if (STL_EXTENSIONS.includes(ext) || STL_MIME_TYPES.includes(mime)) return 'stl';
    if (mime.startsWith('image/') && mime !== 'image/svg+xml') return 'image';
    if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
    if (IMAGE_EXTENSIONS.includes(ext)) return 'image';
    return 'other';
}

/**
 * Tipo de una entrada de `patient.files` / `patient.images`.
 * Respeta `kind` persistido (solo valores del contrato) y, para archivos
 * antiguos sin `kind`, lo deriva de MIME/extensión sin modificar el objeto.
 */
export function inferEntryKind(entry) {
    if (!entry || typeof entry !== 'object') return 'other';
    if (IMAGING_KINDS.includes(entry.kind)) return entry.kind;
    return classifyImagingFile(
        { name: entry.name || entry.path || entry.url || '', type: entry.mimeType || entry.mime_type || '' },
    );
}

/** Devuelve una copia de la entrada con `kind` explícito (migración no destructiva). */
export function normalizeFileEntry(entry) {
    if (!entry || typeof entry !== 'object') return entry;
    const kind = inferEntryKind(entry);
    if (entry.kind === kind) return entry;
    return { ...entry, kind };
}

/** Quita (o reemplaza) caracteres de control sin usar regex de control. */
function stripControlChars(value, replacement = '') {
    let out = '';
    for (let i = 0; i < value.length; i += 1) {
        const code = value.charCodeAt(i);
        if (code < 0x20 || code === 0x7f) {
            if (replacement) out += replacement;
        } else {
            out += value[i];
        }
    }
    return out;
}

/**
 * Normaliza una ruta relativa de carpeta: separador '/', sin '.' ni '..',
 * sin barras duplicadas ni caracteres de control. No se usa para construir
 * rutas de Storage; es metadata para mostrar/agrupar.
 */
export function normalizeRelativePath(input) {
    const raw = typeof input === 'string'
        ? input
        : (input?.relativePath || input?.webkitRelativePath || '');
    const parts = [];
    for (const segment of String(raw || '').replace(/\\/g, '/').split('/')) {
        const clean = stripControlChars(segment).trim();
        if (!clean || clean === '.') continue;
        if (clean === '..') {
            parts.pop();
            continue;
        }
        parts.push(clean);
    }
    return parts.join('/');
}

/** Carpeta padre de una ruta relativa normalizada ('' si el archivo está en la raíz). */
export function parentFolder(relativePath) {
    const normalized = normalizeRelativePath(relativePath);
    const idx = normalized.lastIndexOf('/');
    return idx > 0 ? normalized.slice(0, idx) : '';
}

/** true si los primeros 132 bytes corresponden a un DICOM Part 10 ("DICM" en offset 128). */
export function hasDicomSignature(bytes) {
    if (!bytes || typeof bytes.length !== 'number' || bytes.length < 132) return false;
    return bytes[128] === 0x44 && bytes[129] === 0x49 && bytes[130] === 0x43 && bytes[131] === 0x4d;
}

function readUint16(bytes, offset, littleEndian) {
    return littleEndian
        ? bytes[offset] | (bytes[offset + 1] << 8)
        : (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32(bytes, offset, littleEndian) {
    return littleEndian
        ? (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0
        : ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

/**
 * Decodifica un valor de texto DICOM: UTF-8 si es válido (Specific Character
 * Set común) y si no Latin-1 (ISO_IR 100), que es lo habitual en equipos
 * dentales con descripciones en español ("Panorámica", "Corte axial").
 * Los UIDs/IS se validan luego con regex ASCII estricta.
 */
function decodeText(bytes, start, length) {
    const end = Math.min(bytes.length, start + length);
    if (end <= start) return '';
    const slice = bytes.subarray(start, end);
    let decoded;
    try {
        decoded = new TextDecoder('utf-8', { fatal: true }).decode(slice);
    } catch {
        try {
            decoded = new TextDecoder('iso-8859-1').decode(slice);
        } catch {
            decoded = '';
        }
    }
    // Padding DICOM: NUL o espacio; se recortan controles de borde.
    return stripControlChars(decoded, ' ').trim();
}

function isValidTagValue(value, vr) {
    if (!value) return false;
    if (vr === 'UI') return /^[0-9]+(\.[0-9]+)*$/.test(value) && value.length <= 64;
    if (vr === 'IS') return /^-?\d+$/.test(value);
    return value.length <= 128 && stripControlChars(value) === value;
}

/**
 * Busca un tag DICOM en una cabecera y devuelve su valor ASCII.
 * Soporta VR explícito (little/big endian) y VR implícito little endian; en
 * ambos el valor empieza en tag+8 (UI/IS/SH/CS/LO usan longitud corta de 2
 * bytes en VR explícito, o longitud de 4 bytes en implícito).
 * Para UI el offset de valor también es tag+8 en VR implícito/explícito.
 * Es una lectura heurística de cabecera, no un parser DICOM completo.
 */
export function readDicomTagValue(bytes, group, element, expectedVR) {
    if (!bytes || bytes.length < 8) return '';
    const groupLo = group & 0xff;
    const groupHi = (group >> 8) & 0xff;
    const elemLo = element & 0xff;
    const elemHi = (element >> 8) & 0xff;
    const limit = Math.min(bytes.length - 8, DICOM_HEADER_BYTES);

    for (let i = 0; i <= limit; i += 1) {
        let littleEndian;
        if (bytes[i] === groupLo && bytes[i + 1] === groupHi && bytes[i + 2] === elemLo && bytes[i + 3] === elemHi) {
            littleEndian = true;
        } else if (bytes[i] === groupHi && bytes[i + 1] === groupLo && bytes[i + 2] === elemHi && bytes[i + 3] === elemLo) {
            littleEndian = false;
        } else {
            continue;
        }
        const valueStart = i + 8;
        const vr = String.fromCharCode(bytes[i + 4], bytes[i + 5]);

        // VR explícito: los tags que leemos usan longitud corta (2 bytes).
        if (vr === expectedVR) {
            const length = readUint16(bytes, i + 6, littleEndian);
            if (length > 0 && valueStart + length <= bytes.length) {
                const value = decodeText(bytes, valueStart, length);
                if (isValidTagValue(value, expectedVR)) return value;
            }
        }
        // VR implícito: longitud de 4 bytes en i+4; el valor sigue en i+8.
        const implicitLength = readUint32(bytes, i + 4, littleEndian);
        if (implicitLength > 0 && implicitLength <= 256) {
            const valueStartImplicit = i + 8;
            if (valueStartImplicit + implicitLength <= bytes.length) {
                const value = decodeText(bytes, valueStartImplicit, implicitLength);
                if (isValidTagValue(value, expectedVR)) return value;
            }
        }
    }
    return '';
}

/**
 * Extrae de una cabecera DICOM los campos útiles para agrupar series.
 * Devuelve strings vacíos / null cuando el tag no está o no es válido.
 */
export function extractDicomSeriesInfo(bytes) {
    if (!bytes || typeof bytes.length !== 'number' || bytes.length < 8) {
        return { seriesUid: '', studyUid: '', seriesDescription: '', modality: '', seriesNumber: null, instanceNumber: null };
    }
    const seriesUid = readDicomTagValue(bytes, 0x0020, 0x000e, 'UI');
    const studyUid = readDicomTagValue(bytes, 0x0020, 0x000d, 'UI');
    const seriesNumberText = readDicomTagValue(bytes, 0x0020, 0x0011, 'IS');
    const instanceNumberText = readDicomTagValue(bytes, 0x0020, 0x0013, 'IS');
    const seriesDescription = readDicomTagValue(bytes, 0x0008, 0x103e, 'LO');
    const modality = readDicomTagValue(bytes, 0x0008, 0x0060, 'CS');
    return {
        seriesUid,
        studyUid,
        seriesDescription,
        modality,
        seriesNumber: /^-?\d+$/.test(seriesNumberText) ? Number(seriesNumberText) : null,
        instanceNumber: /^-?\d+$/.test(instanceNumberText) ? Number(instanceNumberText) : null,
    };
}

/** Lee hasta `maxBytes` del inicio de un File/Blob; null si no se puede. */
export async function readFileHeadBytes(file, maxBytes = DICOM_HEADER_BYTES) {
    if (!file || typeof file.slice !== 'function') return null;
    try {
        const size = Number(file.size);
        const end = Number.isFinite(size) && size > 0 ? Math.min(size, maxBytes) : maxBytes;
        const head = file.slice(0, end);
        if (typeof head.arrayBuffer === 'function') {
            return new Uint8Array(await head.arrayBuffer());
        }
        if (typeof FileReader !== 'undefined') {
            return await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(new Uint8Array(reader.result));
                reader.onerror = () => reject(reader.error || new Error('No se pudo leer la cabecera'));
                reader.readAsArrayBuffer(head);
            });
        }
        return null;
    } catch {
        return null;
    }
}

/**
 * Lee la cabecera de un archivo DICOM y devuelve la info de serie.
 * Nunca lanza: ante error devuelve la info vacía (la subida sigue y la serie
 * cae al respaldo por carpeta/lote).
 */
export async function readDicomInfoFromFile(file, maxBytes = DICOM_HEADER_BYTES) {
    const bytes = await readFileHeadBytes(file, maxBytes);
    if (!bytes) return null;
    return extractDicomSeriesInfo(bytes);
}

/**
 * Sondea si un archivo sin extensión conocida es DICOM: lee 132 bytes y
 * comprueba la firma "DICM"; solo entonces lee la cabecera completa.
 */
export async function sniffDicomFile(file) {
    if (!file || Number(file.size) < 132) return null;
    const head = await readFileHeadBytes(file, 132);
    if (!hasDicomSignature(head)) return null;
    const bytes = await readFileHeadBytes(file, DICOM_HEADER_BYTES);
    return extractDicomSeriesInfo(bytes || head);
}

/**
 * Resuelve la etiqueta legible de serie y los campos que se persisten.
 * Prioridad de etiqueta: descripción DICOM > carpeta padre de la ruta relativa
 * > modalidad+número > "Serie N". `seriesUid` solo se conserva si es un UID
 * con formato válido (nunca se inventa).
 */
export function resolveDicomSeries({ info = {}, relativePath = '', fallbackIndex = 1 } = {}) {
    const seriesUid = /^[0-9]+(\.[0-9]+)*$/.test(String(info.seriesUid || '')) ? String(info.seriesUid) : '';
    const seriesDescription = String(info.seriesDescription || '').trim();
    const modality = String(info.modality || '').trim().toUpperCase();
    const parent = parentFolder(relativePath);
    const folderLabel = parent ? parent.split('/').filter(Boolean).pop() || '' : '';
    const hasNumber = Number.isFinite(Number(info.seriesNumber)) && info.seriesNumber !== null && info.seriesNumber !== '';
    const modalityLabel = modality
        ? `${modality}${hasNumber ? ` ${info.seriesNumber}` : ''}`
        : '';
    const label = seriesDescription || folderLabel || modalityLabel || `Serie ${Math.max(1, Number(fallbackIndex) || 1)}`;

    const resolved = { series: label };
    if (seriesUid) resolved.seriesUid = seriesUid;
    if (seriesDescription) resolved.seriesDescription = seriesDescription;
    if (modality) resolved.modality = modality;
    if (hasNumber) resolved.seriesNumber = Number(info.seriesNumber);
    if (Number.isFinite(Number(info.instanceNumber)) && info.instanceNumber !== null && info.instanceNumber !== '') {
        resolved.instanceNumber = Number(info.instanceNumber);
    }
    return resolved;
}

/** Clave estable para agrupar cortes de una misma serie (UID si existe; si no, etiqueta). */
export function seriesKeyOf(entry) {
    const uid = String(entry?.seriesUid || '').trim();
    if (uid) return `uid:${uid}`;
    const label = String(entry?.series || entry?.seriesDescription || '').trim();
    if (label) return `label:${label}`;
    return '';
}

function randomToken(length = 8) {
    try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            return crypto.randomUUID().replace(/-/g, '').slice(0, length);
        }
    } catch {
        // crypto no disponible: cae al respaldo Math.random
    }
    return Math.random().toString(36).slice(2, 2 + length).padEnd(length, '0');
}

/** Id único de lote/caso (string). `prefix` ayuda a leerlo en logs (dcm/stl/batch). */
export function createGroupId(prefix = 'batch') {
    const safePrefix = String(prefix || 'batch').replace(/[^a-z0-9_-]/gi, '').slice(0, 12) || 'batch';
    const stamp = Date.now().toString(36);
    return `${safePrefix}_${stamp}_${randomToken(8)}`;
}

/** Id único de entrada (string); no usar Date.now() a secas: colisiona en lote. */
export function createEntryId(index = 0, now = Date.now()) {
    return `${now}-${Math.max(0, Number(index) || 0)}-${randomToken(8)}`;
}

/**
 * Fusiona `patient.images` + `patient.files` deduplicando el espejo histórico.
 * - Empieza por `images` (orden de galería actual) y agrega entradas que solo
 *   viven en `files` (lotes DICOM/STL nuevos y archivos legacy).
 * - Considera duplicado si coincide `id` o `path`; completa campos faltantes
 *   del duplicado sin pisar los ya presentes.
 * - No muta las entradas originales.
 * - Garantiza `kind` calculado (sin modificar el JSON guardado).
 */
export function mergeClinicalEntries(patient) {
    const out = [];
    const byId = new Map();
    const byPath = new Map();
    for (const entry of [...(patient?.images || []), ...(patient?.files || [])]) {
        if (!entry || typeof entry !== 'object') continue;
        const id = entry.id !== undefined && entry.id !== null ? String(entry.id) : '';
        const path = entry.path ? String(entry.path) : '';
        const existing = (id && byId.get(id)) || (path && byPath.get(path)) || null;
        if (existing) {
            for (const [key, value] of Object.entries(entry)) {
                if (value !== undefined && existing[key] === undefined) existing[key] = value;
            }
            if (id) byId.set(id, existing);
            if (path) byPath.set(path, existing);
            continue;
        }
        const copy = { ...entry };
        if (!IMAGING_KINDS.includes(copy.kind)) copy.kind = inferEntryKind(copy);
        out.push(copy);
        if (id) byId.set(id, copy);
        if (path) byPath.set(path, copy);
    }
    return out;
}

/** Agrupa cortes DICOM por serie para mostrarlos dentro de un lote. */
export function groupDicomSeries(dicomFiles = []) {
    const map = new Map();
    for (const entry of dicomFiles) {
        const key = seriesKeyOf(entry) || `group:${entry?.group || 'sin-grupo'}`;
        if (!map.has(key)) {
            map.set(key, {
                key,
                files: [],
                label: String(entry?.series || entry?.seriesDescription || 'Serie DICOM'),
                seriesUid: String(entry?.seriesUid || ''),
            });
        }
        map.get(key).files.push(entry);
    }
    const list = [...map.values()];
    const labelCounts = new Map();
    for (const series of list) labelCounts.set(series.label, (labelCounts.get(series.label) || 0) + 1);
    for (const series of list) {
        const duplicated = (labelCounts.get(series.label) || 0) > 1;
        series.displayLabel = duplicated && series.seriesUid
            ? `${series.label} (${series.seriesUid.slice(-6)})`
            : series.label;
    }
    return list;
}

/** Etiqueta legible de un conjunto de archivos de un mismo lote. */
export function describeUploadUnit(files = [], kind, series = []) {
    const count = files.length;
    if (kind === 'stl') return count === 1 ? 'Modelo STL' : `Caso STL · ${count} modelos`;
    if (kind === 'dicom') {
        if (count === 1) return 'Radiografía DICOM';
        if (series.length > 1) return `Estudio DICOM · ${series.length} series · ${count} cortes`;
        const label = series[0]?.displayLabel || series[0]?.label || '';
        return `Serie DICOM · ${count} cortes${label ? ` · ${label}` : ''}`;
    }
    if (kind === 'mixed') return `Lote de archivos · ${count}`;
    return count === 1 ? 'Archivo' : `Archivos · ${count}`;
}

/**
 * Unidades de visualización para la galería:
 * - Lotes (`group`) con archivos DICOM/STL se muestran como conjunto/caso; los
 *   DICOM se subagrupan por serie dentro del lote.
 * - Los demás archivos (imágenes, PDF, legacy sin group) quedan individuales,
 *   igual que antes; comparten el mismo `group` pero no se colapsan en tarjeta.
 * Devuelve unidades en orden de primera aparición:
 *   { type:'set', key, groupId, kind:'dicom'|'stl'|'mixed', files, dicomFiles,
 *     stlFiles, series:[{key,label,displayLabel,files,seriesUid}], label, caseLabel }
 *   { type:'single', key, entry, files:[entry], kind, series:[], label, caseLabel }
 */
export function buildDisplayGroups(entries = []) {
    const units = [];
    const setsByGroup = new Map();

    const ensureSet = (groupId) => {
        let unit = setsByGroup.get(groupId);
        if (!unit) {
            unit = {
                type: 'set',
                key: `set:${groupId}`,
                groupId,
                files: [],
                dicomFiles: [],
                stlFiles: [],
            };
            setsByGroup.set(groupId, unit);
            units.push(unit);
        }
        return unit;
    };

    entries.forEach((entry, index) => {
        if (!entry || typeof entry !== 'object') return;
        const kind = inferEntryKind(entry);
        if ((kind === 'dicom' || kind === 'stl') && entry.group) {
            const unit = ensureSet(String(entry.group));
            unit.files.push(entry);
            if (kind === 'dicom') unit.dicomFiles.push(entry);
            else unit.stlFiles.push(entry);
            return;
        }
        units.push({
            type: 'single',
            key: `single:${entry.id ?? entry.path ?? index}`,
            entry,
            files: [entry],
            kind,
        });
    });

    return units.map((unit) => {
        if (unit.type === 'single') {
            const entry = unit.entry;
            return {
                ...unit,
                label: describeUploadUnit([entry], unit.kind, []),
                caseLabel: String(entry.series || entry.group || ''),
            };
        }
        const kinds = new Set(unit.files.map(inferEntryKind));
        const kind = kinds.size === 1 ? [...kinds][0] : 'mixed';
        const series = groupDicomSeries(unit.dicomFiles);
        const label = describeUploadUnit(unit.files, kind, series);
        const caseLabel = kind === 'stl'
            ? 'Caso STL'
            : series.length === 1
                ? (series[0].displayLabel || 'Serie DICOM')
                : (kind === 'dicom' ? 'Estudio DICOM' : 'Lote de archivos');
        return { ...unit, kind, series, label, caseLabel };
    });
}

/** Cuenta archivos por `kind` (útil para resúmenes y tests). */
export function countByKind(entries = []) {
    const counts = { image: 0, pdf: 0, dicom: 0, stl: 0, other: 0 };
    for (const entry of entries) {
        const kind = inferEntryKind(entry);
        counts[kind] = (counts[kind] || 0) + 1;
    }
    return counts;
}

/**
 * Entradas que deben eliminarse al pulsar "eliminar" sobre `target`:
 * - DICOM/STL con `group`: se elimina el lote completo (todos los DICOM/STL
 *   del mismo `group`) para no dejar series/casos incompletos ni huérfanos.
 * - Imágenes/PDF (aunque compartan `group` en una subida mixta) y archivos
 *   legacy sin `group`: solo esa entrada.
 * Devuelve `[target]` si no está en `entries` o no hay grupo.
 */
export function removalTargetsFor(entries = [], target) {
    if (!target || typeof target !== 'object') return [];
    const kind = inferEntryKind(target);
    if (!target.group || (kind !== 'dicom' && kind !== 'stl')) return [target];
    const members = (Array.isArray(entries) ? entries : []).filter((entry) => {
        if (!entry || entry.group !== target.group) return false;
        const memberKind = inferEntryKind(entry);
        return memberKind === 'dicom' || memberKind === 'stl';
    });
    return members.length > 0 ? members : [target];
}

/**
 * Limpia referencias del proyecto DSD (`dsdProject.projectImages` y
 * `currentImageId`) a imágenes eliminadas de la ficha. No toca `labels` ni el
 * resto de campos. Si nada cambia devuelve el MISMO objeto (para no guardar de
 * más); si cambia, devuelve una copia con `currentImageId` reparado al primer
 * archivo restante (o null si no queda ninguno).
 *
 * @param {object|null|undefined} dsdProject
 * @param {Array<string|{id?:any,path?:string|null}>} removed ids y/o entradas/paths borrados
 */
export function pruneDsdProject(dsdProject, removed = []) {
    if (!dsdProject || typeof dsdProject !== 'object') return dsdProject;
    const ids = new Set();
    const paths = new Set();
    for (const item of Array.isArray(removed) ? removed : [removed]) {
        if (item === undefined || item === null) continue;
        if (typeof item === 'string') {
            ids.add(item);
            paths.add(item);
            continue;
        }
        if (item.id !== undefined && item.id !== null) ids.add(String(item.id));
        if (item.path) paths.add(String(item.path));
    }
    if (ids.size === 0 && paths.size === 0) return dsdProject;

    const isRemoved = (img) => Boolean(img) && (
        (img.id !== undefined && img.id !== null && ids.has(String(img.id)))
        || (img.path && paths.has(String(img.path)))
    );
    const projectImages = Array.isArray(dsdProject.projectImages) ? dsdProject.projectImages : [];
    const remaining = projectImages.filter((img) => !isRemoved(img));
    const currentId = dsdProject.currentImageId;
    const hasCurrent = currentId !== undefined && currentId !== null;
    const currentRef = hasCurrent
        ? projectImages.find((img) => String(img?.id) === String(currentId))
        : null;
    const currentRemoved = (hasCurrent && ids.has(String(currentId))) || (currentRef ? isRemoved(currentRef) : false);
    const imagesChanged = remaining.length !== projectImages.length;
    if (!imagesChanged && !currentRemoved) return dsdProject;
    return {
        ...dsdProject,
        projectImages: remaining,
        currentImageId: currentRemoved ? (remaining[0]?.id ?? null) : (hasCurrent ? currentId : null),
    };
}
