/**
 * Pruebas de subida de imágenes clínicas (task-36):
 *  - Clasificación DICOM/STL/imagen/PDF y metadata compatible con archivos legacy.
 *  - Detección de series DICOM desde la cabecera (UID/descripción/modalidad).
 *  - Varios STL = un caso (`group`), carpeta DICOM = `relativePath` + series.
 *  - Validación: tipo bloqueado, tamaño por tipo, cuota por suma del lote,
 *    consentimiento, fallo parcial, limpieza si falla el guardado.
 *
 * `uploadHandlers.js` importa `../supabase` (Vite); aquí se intercepta con un
 * `supabase` en memoria usando `registerHooks` de Node 24. No hay red ni
 * Storage real: se verifica qué archivos se suben, con qué nombre y qué se
 * persiste en `patient.files` / `patient.images`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { registerHooks } from 'node:module';
import {
    classifyImagingFile,
    inferEntryKind,
    normalizeFileEntry,
    normalizeRelativePath,
    parentFolder,
    hasDicomSignature,
    extractDicomSeriesInfo,
    resolveDicomSeries,
    seriesKeyOf,
    detectArch,
    createGroupId,
    createEntryId,
    mergeClinicalEntries,
    groupDicomSeries,
    describeUploadUnit,
    buildDisplayGroups,
    countByKind,
    removalTargetsFor,
    pruneDsdProject,
} from '../src/utils/imagingFiles.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const MB = 1024 * 1024;

// --- Polyfill mínimo de FileReader para validateMagicBytes en Node ---
if (typeof globalThis.FileReader === 'undefined') {
    globalThis.FileReader = class {
        readAsArrayBuffer(blob) {
            blob.arrayBuffer().then((buffer) => {
                this.result = buffer;
                if (typeof this.onload === 'function') this.onload({ target: { result: buffer } });
            }).catch((error) => {
                if (typeof this.onerror === 'function') this.onerror(error);
            });
        }
    };
}

// --- Mock de Supabase: intercepta `../supabase` solo desde uploadHandlers ---
const MOCK_SUPABASE_URL = 'data:text/javascript,' + encodeURIComponent(
    'export const supabase = { get storage() { return globalThis.__TEST_SUPABASE__.storage; } };',
);
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === '../supabase'
            && context.parentURL
            && context.parentURL.includes('/src/utils/uploadHandlers.js')) {
            return { url: MOCK_SUPABASE_URL, shortCircuit: true };
        }
        // Los imports relativos sin extensión del código Vite (./imagingFiles)
        // se resuelven a .js para poder ejecutar el handler real en Node.
        if (context.parentURL
            && context.parentURL.includes('/src/')
            && (specifier.startsWith('./') || specifier.startsWith('../'))
            && !/\.[a-z0-9]+$/i.test(specifier)) {
            try {
                return nextResolve(`${specifier}.js`, context);
            } catch {
                // Deja que el resolver normal reporte el error.
            }
        }
        return nextResolve(specifier, context);
    },
});
globalThis.__TEST_SUPABASE__ = { storage: {} };

const {
    uploadPatientFiles,
    uploadPatientImage,
    uploadDicomFolder,
    uploadStlSet,
} = await import('../src/utils/uploadHandlers.js');

// ---------------------------------------------------------------------------
// Utilidades de prueba
// ---------------------------------------------------------------------------
const encoder = new TextEncoder();

function installSupabaseMock({ failUploadAt = [], failRemove = false } = {}) {
    const state = {
        uploads: [],
        attempts: 0,
        removed: [],
    };
    state.storage = {
        from(bucket) {
            return {
                async upload(name, file) {
                    state.attempts += 1;
                    if (failUploadAt.includes(state.attempts)) {
                        return { error: { message: `fallo simulado #${state.attempts}` } };
                    }
                    state.uploads.push({ bucket, name, file });
                    return { error: null };
                },
                getPublicUrl(name) {
                    return { data: { publicUrl: `https://storage.test/${bucket}/${name}` } };
                },
                async remove(paths) {
                    if (failRemove) return { error: { message: 'remove simulado falló' } };
                    state.removed.push({ bucket, paths });
                    return { error: null };
                },
            };
        },
    };
    globalThis.__TEST_SUPABASE__ = state;
    return state;
}

function makePatient(overrides = {}) {
    return {
        id: 'pac-1',
        name: 'Paciente Prueba',
        consents: [{
            type: 'Consentimiento para Imágenes Clínicas y Faciales',
            signed_at: '2026-12-20T10:00:00.000Z',
        }],
        images: [],
        files: [],
        ...overrides,
    };
}

function makeContext({ patient = makePatient(), activeFolder = 'Radiografías', getPatient, extra = {} } = {}) {
    let current = patient;
    const saved = [];
    const notifications = [];
    const actions = [];
    const ctx = {
        selectedPatientId: 'pac-1',
        activeFolder,
        getPatient: getPatient || ((id) => (id === 'pac-1' ? current : undefined)),
        savePatientData: async (id, data) => {
            saved.push({ id, data: structuredClone(data) });
            current = data;
        },
        notify: (message, level) => notifications.push({ message, level }),
        logAction: (...args) => actions.push(args),
        setUploading: () => {},
        ...extra,
    };
    return {
        ctx,
        saved,
        notifications,
        actions,
        getPatient: () => current,
        setPatient: (next) => { current = next; },
    };
}

/** Construye una cabecera DICOM mínima (128 bytes de preámbulo + DICM + tags). */
function dicomBytes({
    seriesUid = '1.2.3.4.5',
    studyUid = '1.2.840.10008.1',
    description = 'Corte axial',
    modality = 'CT',
    seriesNumber = 1,
    instanceNumber = 1,
    explicit = true,
} = {}) {
    const parts = [new Uint8Array(128), encoder.encode('DICM')];
    const pushTag = (group, element, vr, value) => {
        const bytes = encoder.encode(value);
        const header = [
            group & 0xff, (group >> 8) & 0xff,
            element & 0xff, (element >> 8) & 0xff,
        ];
        if (explicit) {
            parts.push(new Uint8Array([
                ...header,
                vr.charCodeAt(0), vr.charCodeAt(1),
                bytes.length & 0xff, (bytes.length >> 8) & 0xff,
            ]));
        } else {
            parts.push(new Uint8Array([
                ...header,
                bytes.length & 0xff, (bytes.length >> 8) & 0xff, 0, 0,
            ]));
        }
        parts.push(bytes);
    };
    pushTag(0x0008, 0x0060, 'CS', modality);
    pushTag(0x0008, 0x103e, 'LO', description);
    pushTag(0x0020, 0x000d, 'UI', studyUid);
    pushTag(0x0020, 0x000e, 'UI', seriesUid);
    pushTag(0x0020, 0x0011, 'IS', String(seriesNumber));
    pushTag(0x0020, 0x0013, 'IS', String(instanceNumber));
    return concat(parts);
}

function concat(parts) {
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}

function dicomFile(name, options = {}) {
    return new File([dicomBytes(options)], name, { type: 'application/dicom' });
}

function withRelativePath(file, relativePath) {
    Object.defineProperty(file, 'webkitRelativePath', {
        value: relativePath,
        configurable: true,
        enumerable: true,
    });
    return file;
}

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PDF_BYTES = encoder.encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
const pngFile = (name = 'foto.png') => new File([PNG_BYTES], name, { type: 'image/png' });
const pdfFile = (name = 'informe.pdf') => new File([PDF_BYTES], name, { type: 'application/pdf' });
const stlFile = (name, content = 'solid modelo\nendsolid modelo\n') => new File([content], name, { type: 'model/stl' });
// Archivo "grande" sin reservar memoria: solo declara size y cabecera vacía.
const fakeFile = (name, type, size) => ({
    name,
    type,
    size,
    slice: () => ({ arrayBuffer: async () => new ArrayBuffer(0) }),
});

// ---------------------------------------------------------------------------
// 1. Helpers puros: clasificación, rutas, metadata legacy
// ---------------------------------------------------------------------------
test('clasifica DICOM/STL/imagen/PDF/otro por extensión y MIME', () => {
    assert.equal(classifyImagingFile({ name: 'CBCT.DCM', type: '' }), 'dicom');
    assert.equal(classifyImagingFile({ name: 'estudio.dicom', type: 'application/octet-stream' }), 'dicom');
    assert.equal(classifyImagingFile({ name: 'slices.IMA', type: '' }), 'dicom');
    assert.equal(classifyImagingFile({ name: 'sin-extension', type: 'application/dicom' }), 'dicom');
    assert.equal(classifyImagingFile({ name: 'arcada.stl', type: 'application/octet-stream' }), 'stl');
    assert.equal(classifyImagingFile({ name: 'arcada.STL', type: '' }), 'stl');
    assert.equal(classifyImagingFile({ name: 'modelo.bin', type: 'model/stl' }), 'stl');
    assert.equal(classifyImagingFile({ name: 'foto.jpg', type: 'image/jpeg' }), 'image');
    assert.equal(classifyImagingFile({ name: 'foto.jpeg', type: '' }), 'image');
    assert.equal(classifyImagingFile({ name: 'informe.pdf', type: 'application/pdf' }), 'pdf');
    assert.equal(classifyImagingFile({ name: 'nota.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), 'other');
    assert.equal(classifyImagingFile({ name: 'dibujo.svg', type: 'image/svg+xml' }), 'other');
    assert.equal(classifyImagingFile({ name: 'pagina.html', type: 'text/html' }), 'other');
});

test('inferEntryKind respeta kind persistido y migra archivos legacy sin mutarlos', () => {
    const legacyDicom = { id: 1, name: 'viejo.dcm', url: 'https://x/patient-images/viejo.dcm', size: 5 };
    assert.equal(inferEntryKind(legacyDicom), 'dicom');
    assert.equal('kind' in legacyDicom, false, 'no debe mutar la entrada legacy');
    assert.equal(inferEntryKind({ name: 'viejo.stl', mimeType: '' }), 'stl');
    assert.equal(inferEntryKind({ name: 'foto', mimeType: 'image/png' }), 'image');
    assert.equal(inferEntryKind({ name: 'raro.bin', mimeType: 'text/plain' }), 'other');
    assert.equal(inferEntryKind({ kind: 'stl', name: 'foto.png', mimeType: 'image/png' }), 'stl');
    assert.equal(inferEntryKind(null), 'other');

    const migrated = normalizeFileEntry(legacyDicom);
    assert.equal(migrated.kind, 'dicom');
    assert.equal(migrated.name, 'viejo.dcm');
    assert.equal('kind' in legacyDicom, false);
    assert.equal(normalizeFileEntry(migrated), migrated, 'si ya tiene kind no crea otra copia');
});

test('normaliza relativePath de carpeta: separadores, . y .., sin escapar', () => {
    assert.equal(normalizeRelativePath('CBCT\\Paciente\\Serie 1\\IMG0001.dcm'), 'CBCT/Paciente/Serie 1/IMG0001.dcm');
    assert.equal(normalizeRelativePath('./CBCT//Serie1/./corte.dcm'), 'CBCT/Serie1/corte.dcm');
    assert.equal(normalizeRelativePath('../../etc/passwd'), 'etc/passwd');
    assert.equal(normalizeRelativePath('CBCT/Serie1/../corte.dcm'), 'CBCT/corte.dcm');
    assert.equal(normalizeRelativePath(''), '');
    assert.equal(normalizeRelativePath(null), '');
    assert.equal(normalizeRelativePath({ webkitRelativePath: 'Carpeta/Sub/archivo.stl' }), 'Carpeta/Sub/archivo.stl');
    assert.equal(parentFolder('CBCT/Serie 1/IMG0001.dcm'), 'CBCT/Serie 1');
    assert.equal(parentFolder('archivo.dcm'), '');
});

// ---------------------------------------------------------------------------
// 2. Detección de serie DICOM desde cabecera
// ---------------------------------------------------------------------------
test('firma DICM y extracción de serie en VR explícito e implícito', () => {
    const explicit = dicomBytes();
    assert.equal(hasDicomSignature(explicit), true);
    assert.equal(hasDicomSignature(explicit.slice(0, 131)), false);
    assert.equal(hasDicomSignature(encoder.encode('no es dicom')), false);
    assert.equal(hasDicomSignature(null), false);

    const info = extractDicomSeriesInfo(explicit);
    assert.equal(info.seriesUid, '1.2.3.4.5');
    assert.equal(info.studyUid, '1.2.840.10008.1');
    assert.equal(info.seriesDescription, 'Corte axial');
    assert.equal(info.modality, 'CT');
    assert.equal(info.seriesNumber, 1);
    assert.equal(info.instanceNumber, 1);

    const implicit = extractDicomSeriesInfo(dicomBytes({ explicit: false, seriesUid: '9.8.7.6', instanceNumber: 42 }));
    assert.equal(implicit.seriesUid, '9.8.7.6');
    assert.equal(implicit.seriesDescription, 'Corte axial');
    assert.equal(implicit.instanceNumber, 42);
});

test('cabeceras basura o truncadas no rompen la detección (devuelve campos vacíos)', () => {
    const garbage = new Uint8Array(400).fill(0x41);
    const info = extractDicomSeriesInfo(garbage);
    assert.deepEqual(info, {
        seriesUid: '', studyUid: '', seriesDescription: '', modality: '', seriesNumber: null, instanceNumber: null,
    });
    assert.equal(extractDicomSeriesInfo(null).seriesUid, '');
    assert.equal(extractDicomSeriesInfo(new Uint8Array(0)).seriesUid, '');
});

test('resolveDicomSeries prioriza descripción > carpeta > modalidad y no inventa UIDs', () => {
    assert.deepEqual(
        resolveDicomSeries({ info: { seriesUid: '1.2.3', seriesDescription: 'Corte axial', modality: 'CT', seriesNumber: 2 }, relativePath: 'CBCT/Serie A/x.dcm' }),
        { series: 'Corte axial', seriesUid: '1.2.3', seriesDescription: 'Corte axial', modality: 'CT', seriesNumber: 2 },
    );
    assert.deepEqual(
        resolveDicomSeries({ info: { seriesUid: 'no-es-uid' }, relativePath: 'CBCT/Serie B/IMG0001.dcm', fallbackIndex: 4 }),
        { series: 'Serie B' },
    );
    assert.deepEqual(
        resolveDicomSeries({ info: { modality: 'MR', seriesNumber: 7 }, relativePath: '', fallbackIndex: 9 }),
        { series: 'MR 7', modality: 'MR', seriesNumber: 7 },
    );
    assert.deepEqual(resolveDicomSeries({ info: {}, relativePath: '', fallbackIndex: 3 }), { series: 'Serie 3' });
    assert.equal(seriesKeyOf({ seriesUid: '1.2.3', series: 'A' }), 'uid:1.2.3');
    assert.equal(seriesKeyOf({ series: 'Serie A' }), 'label:Serie A');
    assert.equal(seriesKeyOf({}), '');
});

test('detectArch solo infiere con pista evidente y no adivina si es ambiguo', () => {
    assert.equal(detectArch('Maxilar_Superior.stl'), 'upper');
    assert.equal(detectArch('ARCADA SUPERIOR 3D.STL'), 'upper');
    assert.equal(detectArch('modelo-upper-jaw.stl'), 'upper');
    assert.equal(detectArch('Mandibula_Inferior.stl'), 'lower');
    assert.equal(detectArch('lower_arch.stl'), 'lower');
    assert.equal(detectArch('arcada_inf.stl'), 'lower');
    assert.equal(detectArch('modelo.stl'), null);
    assert.equal(detectArch('maxilar_vs_mandibular.stl'), null);
    assert.equal(detectArch(''), null);
    // No confundir subcadenas: 'sup' dentro de support, 'inf' dentro de informe/info_scan/infantil.
    assert.equal(detectArch('info_scan.stl'), null);
    assert.equal(detectArch('informe.stl'), null);
    assert.equal(detectArch('maximo_informe.stl'), null);
    assert.equal(detectArch('support.stl'), null);
    assert.equal(detectArch('infantil.stl'), null);
    // camelCase evidente sí se reconoce.
    assert.equal(detectArch('MaxilarSuperior.stl'), 'upper');
    assert.equal(detectArch('MandibulaInferior.stl'), 'lower');
});

// ---------------------------------------------------------------------------
// 3. Agrupación / migración de archivos existentes
// ---------------------------------------------------------------------------
test('mergeClinicalEntries deduplica el espejo images+files y suma lotes solo-files', () => {
    const legacyImage = { id: 10, path: 'a.jpg', url: 'u', name: 'a.jpg', folder: 'Fotos Clínicas' };
    const legacyMirror = { ...legacyImage };
    const dicom = { id: 'd1', path: 'd.dcm', kind: 'dicom', group: 'g1', series: 'S1', folder: 'Radiografías' };
    const stl = { id: 's1', path: 's.stl', kind: 'stl', group: 'g2', folder: 'Otros' };
    const patient = {
        images: [legacyImage],
        files: [legacyMirror, dicom, stl],
    };
    const merged = mergeClinicalEntries(patient);
    assert.equal(merged.length, 3);
    assert.equal(merged[0].name, 'a.jpg');
    assert.equal(merged[0].kind, 'image', 'legacy sin kind se resuelve al listar');
    assert.equal(merged[1].id, 'd1');
    assert.equal(merged[2].id, 's1');
    assert.equal(patient.images[0].kind, undefined, 'no muta el patient original');
    assert.deepEqual(countByKind(merged), { image: 1, pdf: 0, dicom: 1, stl: 1, other: 0 });
    assert.equal(mergeClinicalEntries(null).length, 0);

    // Duplicado por path aunque cambie el id: una sola entrada, sin perder campos.
    const mergedByPath = mergeClinicalEntries({
        images: [{ id: 1, path: 'x.png', name: 'x.png' }],
        files: [{ id: 2, path: 'x.png', kind: 'image', group: 'g9' }],
    });
    assert.equal(mergedByPath.length, 1);
    assert.equal(mergedByPath[0].group, 'g9');
});

test('buildDisplayGroups: varios STL = un caso; DICOM agrupado por group y serie; imágenes quedan individuales', () => {
    const stlA = { id: 's1', name: 'maxilar.stl', kind: 'stl', group: 'g-stl', arch: 'upper' };
    const stlB = { id: 's2', name: 'mandibula.stl', kind: 'stl', group: 'g-stl', arch: 'lower' };
    const dcm1 = { id: 'd1', name: '1.dcm', kind: 'dicom', group: 'g-dcm', series: 'Corte axial', seriesUid: '1.1', seriesDescription: 'Corte axial' };
    const dcm2 = { id: 'd2', name: '2.dcm', kind: 'dicom', group: 'g-dcm', series: 'Corte axial', seriesUid: '1.1', seriesDescription: 'Corte axial' };
    const dcm3 = { id: 'd3', name: '3.dcm', kind: 'dicom', group: 'g-dcm', series: 'Panorámica', seriesUid: '1.2', seriesDescription: 'Panorámica' };
    const foto = { id: 'i1', name: 'foto.png', kind: 'image', group: 'g-fotos' };
    const foto2 = { id: 'i2', name: 'foto2.png', kind: 'image', group: 'g-fotos' };
    const legacy = { id: 99, name: 'legacy.dcm', path: 'legacy.dcm' };

    const units = buildDisplayGroups([stlA, stlB, dcm1, dcm2, dcm3, foto, foto2, legacy]);
    assert.equal(units.length, 5);

    const stlSet = units[0];
    assert.equal(stlSet.type, 'set');
    assert.equal(stlSet.kind, 'stl');
    assert.equal(stlSet.files.length, 2);
    assert.equal(stlSet.label, 'Caso STL · 2 modelos');
    assert.equal(stlSet.caseLabel, 'Caso STL');

    const dicomSet = units[1];
    assert.equal(dicomSet.type, 'set');
    assert.equal(dicomSet.kind, 'dicom');
    assert.equal(dicomSet.files.length, 3);
    assert.equal(dicomSet.series.length, 2);
    assert.deepEqual(dicomSet.series.map(s => s.files.length), [2, 1]);
    assert.equal(dicomSet.series[0].displayLabel, 'Corte axial');
    assert.match(dicomSet.label, /Estudio DICOM · 2 series · 3 cortes/);
    assert.equal(dicomSet.caseLabel, 'Estudio DICOM');

    // Dos fotos del mismo lote NO se colapsan en tarjeta de caso.
    assert.equal(units[2].type, 'single');
    assert.equal(units[2].kind, 'image');
    assert.equal(units[3].type, 'single');
    assert.equal(units[3].kind, 'image');
    // Legacy sin group: individual y con kind inferido, sin tocarlo.
    assert.equal(units[4].type, 'single');
    assert.equal(units[4].kind, 'dicom');
    assert.equal('kind' in legacy, false);
});

test('buildDisplayGroups desambigua series con la misma etiqueta y usa el UID', () => {
    const files = [
        { id: 'a', kind: 'dicom', group: 'g', series: 'Serie 1', seriesUid: '1.2.3.111111' },
        { id: 'b', kind: 'dicom', group: 'g', series: 'Serie 1', seriesUid: '1.2.3.222222' },
    ];
    const [unit] = buildDisplayGroups(files);
    assert.equal(unit.series.length, 2);
    assert.equal(unit.series[0].displayLabel, 'Serie 1 (111111)');
    assert.equal(unit.series[1].displayLabel, 'Serie 1 (222222)');
    const grouped = groupDicomSeries(files);
    assert.deepEqual(grouped.map(s => s.files.length), [1, 1]);
});

test('ids y grupos únicos para lotes (sin colisiones de Date.now())', () => {
    const now = 1700000000000;
    const ids = new Set(Array.from({ length: 50 }, (_, i) => createEntryId(i % 3, now)));
    assert.equal(ids.size, 50);
    const groups = new Set(Array.from({ length: 20 }, () => createGroupId('stl')));
    assert.equal(groups.size, 20);
    assert.match(createGroupId('dcm'), /^dcm_/);
    assert.notEqual(createGroupId(''), '');
});

test('removalTargetsFor: borrar un DICOM/STL de lote elimina el grupo completo; fotos/PDF y legacy, solo esa entrada', () => {
    const dcmA = { id: 'd1', kind: 'dicom', group: 'g-dcm' };
    const dcmB = { id: 'd2', kind: 'dicom', group: 'g-dcm' };
    const dcmOther = { id: 'd3', kind: 'dicom', group: 'g-otro' };
    const stlA = { id: 's1', kind: 'stl', group: 'g-mix' };
    const stlB = { id: 's2', kind: 'stl', group: 'g-mix' };
    const fotoMix = { id: 'i1', kind: 'image', group: 'g-mix' };
    const fotoSuelta = { id: 'i2', kind: 'image', group: 'g-fotos' };
    const legacy = { id: 77, name: 'viejo.dcm', path: 'viejo.dcm' };
    const entries = [dcmA, dcmB, dcmOther, stlA, stlB, fotoMix, fotoSuelta, legacy];

    // DICOM de un grupo → todos los DICOM/STL de ese group (no otros grupos).
    assert.deepEqual(removalTargetsFor(entries, dcmA).map(e => e.id), ['d1', 'd2']);
    assert.deepEqual(removalTargetsFor(entries, dcmB).map(e => e.id), ['d1', 'd2']);
    // STL de un lote mixto → STL del group; la foto del mismo lote NO se borra.
    assert.deepEqual(removalTargetsFor(entries, stlA).map(e => e.id), ['s1', 's2']);
    // Foto/PDF de lote mixto → solo esa foto.
    assert.deepEqual(removalTargetsFor(entries, fotoMix).map(e => e.id), ['i1']);
    // Foto de un upload individual (group de 1) → solo esa foto.
    assert.deepEqual(removalTargetsFor(entries, fotoSuelta).map(e => e.id), ['i2']);
    // Legacy sin kind/group → inferido dicom pero sin group → solo esa entrada.
    const legacyTarget = { ...legacy, kind: 'dicom' };
    assert.deepEqual(removalTargetsFor(entries, legacyTarget).map(e => e.id), [77]);
    assert.deepEqual(removalTargetsFor(entries, null), []);
    assert.deepEqual(removalTargetsFor(entries, { id: 'fantasma', kind: 'stl', group: 'g-x' }).map(e => e.id), ['fantasma']);
});

test('pruneDsdProject: quita referencias borradas (id o path) y repara currentImageId', () => {
    const a = { id: 'a', path: 'p/a.png' };
    const b = { id: 'b', path: 'p/b.png' };
    const c = { id: 'c', path: 'p/c.png' };
    const project = { projectImages: [a, b, c], currentImageId: 'b', labels: ['Frontal'] };

    // Se borra la imagen actual 'b': pasa a la primera restante.
    const afterB = pruneDsdProject(project, [{ id: 'b', path: 'p/b.png' }]);
    assert.deepEqual(afterB.projectImages.map(i => i.id), ['a', 'c']);
    assert.equal(afterB.currentImageId, 'a');
    assert.deepEqual(afterB.labels, ['Frontal'], 'conserva labels');
    assert.equal(project.projectImages.length, 3, 'no muta el proyecto original');

    // Se borra una imagen que NO es la actual: currentImageId se conserva.
    const afterA = pruneDsdProject(project, [{ id: 'a' }]);
    assert.deepEqual(afterA.projectImages.map(i => i.id), ['b', 'c']);
    assert.equal(afterA.currentImageId, 'b');

    // Borrado por path (aunque el id no coincida, p.ej. copia espejo).
    const afterPath = pruneDsdProject(project, [{ path: 'p/c.png' }]);
    assert.deepEqual(afterPath.projectImages.map(i => i.id), ['a', 'b']);
    assert.equal(afterPath.currentImageId, 'b');

    // Se borra la actual y no quedan imágenes → currentImageId null.
    const only = { projectImages: [a], currentImageId: 'a', labels: [] };
    const empty = pruneDsdProject(only, [{ id: 'a' }]);
    assert.deepEqual(empty.projectImages, []);
    assert.equal(empty.currentImageId, null);

    // Sin coincidencias: devuelve exactamente el mismo objeto (no guarda de más).
    assert.equal(pruneDsdProject(project, [{ id: 'zzz', path: 'p/zzz.png' }]), project);
    assert.equal(pruneDsdProject(null, [{ id: 'a' }]), null);
    assert.equal(pruneDsdProject(project, []), project);
    // Proyecto sin currentImageId: si no se borra nada relevante, intacto.
    const noCurrent = { projectImages: [a], labels: [] };
    assert.equal(pruneDsdProject(noCurrent, [{ id: 'a' }]).currentImageId, null);
});

// ---------------------------------------------------------------------------
// 4. Handler real con Supabase en memoria
// ---------------------------------------------------------------------------
test('varios STL se suben como un caso: mismo group, arch, solo en files y un solo guardado', async () => {
    const mock = installSupabaseMock();
    const { ctx, saved, notifications } = makeContext({ activeFolder: 'Otros' });
    const upper = stlFile('Maxilar_Superior.stl');
    const lower = stlFile('Mandibula_Inferior.stl');

    const res = await uploadPatientFiles([upper, lower], ctx);
    assert.equal(res.ok, true);
    assert.equal(res.entry, null, 'en lote, entry es null; las entradas van en entries');
    assert.equal(res.entries.length, 2);
    assert.equal(mock.uploads.length, 2);
    assert.equal(mock.uploads.every(u => u.bucket === 'patient-images'), true);
    assert.equal(saved.length, 1, 'un único savePatientData al final');

    const [a, b] = res.entries;
    assert.equal(a.kind, 'stl');
    assert.equal(b.kind, 'stl');
    assert.equal(a.group, b.group);
    assert.ok(a.group);
    assert.equal(a.arch, 'upper');
    assert.equal(b.arch, 'lower');
    assert.equal(a.name, 'Maxilar_Superior.stl');
    assert.equal(b.name, 'Mandibula_Inferior.stl');
    assert.equal(a.folder, 'Otros');
    assert.equal(a.category, 'Otros');
    assert.equal(a.type, 'clinical');
    assert.notEqual(a.path, b.path, 'nombres en Storage únicos dentro del lote');
    assert.notEqual(a.id, b.id);
    assert.equal('series' in a, false);
    assert.equal(a.mimeType, 'model/stl');

    const persisted = saved[0].data;
    assert.equal(persisted.files.length, 2);
    assert.equal(persisted.images.length, 0, 'STL no se duplica en images');
    assert.equal(persisted.files.every(f => f.kind === 'stl' && f.group === a.group), true);
    assert.equal(mock.uploads.some(u => u.name === a.path), true);
    assert.match(notifications.at(-1).message, /Se subieron 2 archivo\(s\) a Otros/);
});

test('carpeta DICOM: conserva relativePath, detecta series y DICOMDIR sin extensión; omite lo que no es DICOM', async () => {
    const mock = installSupabaseMock();
    const { ctx, saved, notifications } = makeContext({ activeFolder: 'Radiografías' });
    const files = [
        withRelativePath(dicomFile('IMG0001.dcm', { seriesUid: '1.2.3.1', description: 'Corte axial', seriesNumber: 1, instanceNumber: 1 }), 'CBCT/Estudio/Serie A/IMG0001.dcm'),
        withRelativePath(dicomFile('IMG0002.dcm', { seriesUid: '1.2.3.1', description: 'Corte axial', seriesNumber: 1, instanceNumber: 2 }), 'CBCT/Estudio/Serie A/IMG0002.dcm'),
        withRelativePath(dicomFile('IMG0001.dcm', { seriesUid: '1.2.3.2', description: 'Panorámica', seriesNumber: 2, instanceNumber: 1 }), 'CBCT/Estudio/Serie B/IMG0001.dcm'),
        withRelativePath(new File([dicomBytes({ seriesUid: '1.2.3.9', description: 'Localizador', modality: 'OT' })], 'DICOMDIR', { type: '' }), 'CBCT/Estudio/DICOMDIR'),
        withRelativePath(new File(['notas'], 'LEEME.txt', { type: 'text/plain' }), 'CBCT/Estudio/LEEME.txt'),
    ];

    const res = await uploadDicomFolder(files, ctx);
    assert.equal(res.ok, true);
    assert.equal(res.entries.length, 4);
    assert.deepEqual(res.omitted, ['LEEME.txt']);
    assert.equal(mock.uploads.length, 4);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].data.files.length, 4);
    assert.equal(saved[0].data.images.length, 0, 'DICOM no se duplica en images');
    assert.equal(notifications.some(n => /Se omitieron 1 archivo\(s\) que no son DICOM/.test(n.message)), true);

    const entries = res.entries;
    assert.equal(new Set(entries.map(e => e.group)).size, 1);
    assert.equal(entries.every(e => e.kind === 'dicom'), true);
    assert.equal(entries.every(e => e.folder === 'Radiografías' && e.category === 'Radiografías'), true);
    assert.deepEqual(entries.map(e => e.relativePath), [
        'CBCT/Estudio/Serie A/IMG0001.dcm',
        'CBCT/Estudio/Serie A/IMG0002.dcm',
        'CBCT/Estudio/Serie B/IMG0001.dcm',
        'CBCT/Estudio/DICOMDIR',
    ]);
    assert.equal(new Set(entries.map(e => e.name)).size, 3, 'nombres originales repetidos entre series se conservan');
    assert.equal(new Set(entries.map(e => e.path)).size, 4, 'paths en Storage únicos');
    assert.equal(entries[0].seriesUid, '1.2.3.1');
    assert.equal(entries[0].series, 'Corte axial');
    assert.equal(entries[0].seriesDescription, 'Corte axial');
    assert.equal(entries[0].seriesNumber, 1);
    assert.deepEqual(entries.slice(0, 2).map(e => e.instanceNumber), [1, 2]);
    assert.equal(entries[2].series, 'Panorámica');
    assert.equal(entries[2].seriesUid, '1.2.3.2');
    assert.equal(entries[3].series, 'Localizador', 'DICOMDIR sin extensión se detectó por firma DICM');
    assert.equal(entries[3].seriesUid, '1.2.3.9');
    assert.equal(entries[3].modality, 'OT');

    // Al listar: un solo estudio con 3 series.
    const [unit] = buildDisplayGroups(saved[0].data.files);
    assert.equal(unit.type, 'set');
    assert.equal(unit.kind, 'dicom');
    assert.equal(unit.series.length, 3);
    assert.match(unit.label, /Estudio DICOM · 3 series · 4 cortes/);
});

test('subida múltiple mixta: fotos/PDF se espejan en images; STL solo en files; valida firma real', async () => {
    const mock = installSupabaseMock();
    const { ctx, saved } = makeContext({ activeFolder: 'Otros' });
    const files = [
        pngFile('foto.png'),
        pdfFile('informe.pdf'),
        stlFile('modelo_a.stl'),
        stlFile('modelo_b.stl'),
    ];

    const res = await uploadPatientFiles(files, ctx);
    assert.equal(res.ok, true);
    assert.equal(res.entries.length, 4);
    assert.equal(mock.uploads.length, 4);
    assert.equal(saved.length, 1);

    const [foto, pdf, ,] = res.entries;
    assert.equal(foto.kind, 'image');
    assert.equal(foto.category, 'Fotos Clínicas');
    assert.equal(pdf.kind, 'pdf');
    assert.equal(pdf.category, 'Documentos');
    assert.equal(res.entries[2].kind, 'stl');
    assert.equal(new Set(res.entries.map(e => e.group)).size, 1, 'todo el lote comparte group');

    const persisted = saved[0].data;
    assert.equal(persisted.files.length, 4);
    assert.equal(persisted.images.length, 2, 'solo image/pdf simples en el espejo images');
    assert.deepEqual(persisted.images.map(e => e.kind), ['image', 'pdf']);

    // La firma real de PNG/PDF pasó por validateMagicBytes (polyfill FileReader);
    // el archivo que llegó a Storage es el mismo contenido procesado.
    const uploadedPng = mock.uploads.find(u => u.name === foto.path);
    assert.ok(uploadedPng);
    assert.equal(uploadedPng.file.size, PNG_BYTES.length);

    // Listado: foto/pdf individuales y los dos STL como un caso.
    const units = buildDisplayGroups(persisted.images.concat(persisted.files.filter(e => e.kind === 'stl')));
    assert.deepEqual(units.map(u => u.type), ['single', 'single', 'set']);
    assert.equal(units[2].files.length, 2);
});

test('cuota: se valida la SUMA del lote antes de subir y se rechaza completo si no cabe', async () => {
    const mock = installSupabaseMock();
    const patient = makePatient({
        images: [{ id: 1, path: 'previo.dcm', kind: 'dicom', size: 1000 * MB }],
        files: [{ id: 1, path: 'previo.dcm', kind: 'dicom', size: 1000 * MB }],
    });
    const { ctx, saved, notifications } = makeContext({ patient });
    const files = [
        new File([new Uint8Array(10 * MB)], 'a.png', { type: 'image/png' }),
        new File([new Uint8Array(20 * MB)], 'b.pdf', { type: 'application/pdf' }),
    ];
    const res = await uploadPatientFiles(files, ctx);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'quota_exceeded');
    assert.equal(res.entries.length, 0);
    assert.equal(mock.uploads.length, 0, 'no debe subir nada si el lote no cabe');
    assert.equal(mock.attempts, 0);
    assert.equal(saved.length, 0);
    assert.match(notifications[0].message, /cupo de almacenamiento/);
    assert.match(notifications[0].message, /1 GB/);
});

test('límites por tipo: DICOM permite 30MB (hasta 400MB); imagen >25MB se rechaza; >400MB DICOM se rechaza', async () => {
    const mock = installSupabaseMock();
    // DICOM de 30MB: supera el límite de imagen (25MB) pero no el de DICOM (400MB).
    const { ctx: ctxDicom, saved: savedDicom } = makeContext({ activeFolder: 'Radiografías' });
    const bigDicom = fakeFile('grande.dcm', 'application/dicom', 30 * MB);
    const resDicom = await uploadPatientImage(bigDicom, ctxDicom);
    assert.equal(resDicom.ok, true);
    assert.equal(mock.uploads.length, 1);
    assert.equal(resDicom.entry.kind, 'dicom');
    assert.equal(resDicom.entry.size, 30 * MB);
    assert.equal(savedDicom[0].data.files[0].kind, 'dicom');

    // Imagen de 26MB: se rechaza con el mensaje histórico de 25MB.
    const { ctx: ctxImg, saved: savedImg, notifications } = makeContext({ activeFolder: 'Fotos Clínicas' });
    const resImg = await uploadPatientImage(fakeFile('grande.jpg', 'image/jpeg', 26 * MB), ctxImg);
    assert.equal(resImg.ok, false);
    assert.equal(resImg.code, 'too_large');
    assert.match(resImg.error, /máximo 25MB/);
    assert.equal(mock.uploads.length, 1);
    assert.equal(savedImg.length, 0);
    assert.equal(notifications.length, 1);

    // DICOM de 401MB: supera el tope del bucket.
    const { ctx: ctxHuge, saved: savedHuge } = makeContext({ activeFolder: 'Radiografías' });
    const resHuge = await uploadPatientImage(fakeFile('enorme.dcm', 'application/dicom', 401 * MB), ctxHuge);
    assert.equal(resHuge.ok, false);
    assert.equal(resHuge.code, 'too_large');
    assert.match(resHuge.error, /máximo 400MB/);
    assert.equal(savedHuge.length, 0);
});

test('consentimiento fail-closed, tipo bloqueado y rechazo de archivos inválidos', async () => {
    const mock = installSupabaseMock();

    // Sin consentimiento de imágenes: no se sube nada.
    const noConsent = makePatient({ consents: [{ type: 'Consentimiento General', signed_at: '2026-12-20' }] });
    const { ctx: ctxNoConsent, saved: savedNoConsent, notifications } = makeContext({ patient: noConsent });
    const resConsent = await uploadPatientImage(pngFile(), ctxNoConsent);
    assert.equal(resConsent.ok, false);
    assert.equal(resConsent.code, 'consent_required');
    assert.equal(resConsent.entry, null);
    assert.equal(mock.attempts, 0);
    assert.equal(savedNoConsent.length, 0);
    assert.match(notifications[0].message, /Falta el consentimiento de imágenes clínicas/);

    // Tipo bloqueado (HTML): se rechaza por seguridad antes de leer/subir.
    const { ctx: ctxBlocked, saved: savedBlocked } = makeContext();
    const resBlocked = await uploadPatientImage(new File(['<html></html>'], 'pagina.html', { type: 'text/html' }), ctxBlocked);
    assert.equal(resBlocked.ok, false);
    assert.equal(resBlocked.code, 'blocked_type');
    assert.equal(resBlocked.failed[0].name, 'pagina.html');
    assert.equal(mock.attempts, 0);
    assert.equal(savedBlocked.length, 0);

    // SVG disfrazado de imagen: firma inválida → no llega a Storage.
    const { ctx: ctxSvg, saved: savedSvg } = makeContext();
    const svgDisguised = new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], 'logo.png', { type: 'image/png' });
    const resSvg = await uploadPatientImage(svgDisguised, ctxSvg);
    assert.equal(resSvg.ok, false);
    assert.equal(resSvg.code, 'invalid_signature');
    assert.match(resSvg.error, /no parece ser válido/);
    assert.equal(mock.attempts, 0);
    assert.equal(savedSvg.length, 0);
});

test('lote con un archivo inválido: se rechaza ese y se suben los válidos; se informa el nombre', async () => {
    const mock = installSupabaseMock();
    const { ctx, saved, notifications } = makeContext({ activeFolder: 'Radiografías' });
    const files = [
        stlFile('maxilar.stl'),
        new File(['<script>alert(1)</script>'], 'malo.html', { type: 'text/html' }),
        stlFile('mandibula.stl'),
    ];
    const res = await uploadPatientFiles(files, ctx);
    assert.equal(res.ok, true);
    assert.equal(res.partial, true);
    assert.equal(res.entries.length, 2);
    assert.equal(res.failed.length, 1);
    assert.equal(res.failed[0].name, 'malo.html');
    assert.equal(res.failed[0].code, 'blocked_type');
    assert.equal(mock.uploads.length, 2);
    assert.equal(saved[0].data.files.length, 2);
    assert.equal(notifications.at(-1).message.includes('malo.html'), true);
});

test('fallo de Storage en un archivo: se guardan los exitosos y se reporta el fallido', async () => {
    const mock = installSupabaseMock({ failUploadAt: [2] });
    const { ctx, saved, notifications } = makeContext({ activeFolder: 'Otros' });
    const files = [stlFile('a.stl'), stlFile('b.stl'), stlFile('c.stl')];
    const res = await uploadPatientFiles(files, ctx);
    assert.equal(res.ok, true);
    assert.equal(res.partial, true);
    assert.equal(res.entries.length, 2);
    assert.equal(res.failed.length, 1);
    assert.equal(res.failed[0].name, 'b.stl');
    assert.equal(res.failed[0].code, 'storage_error');
    assert.equal(mock.attempts, 3);
    assert.equal(mock.uploads.length, 2);
    assert.equal(saved[0].data.files.length, 2);
    assert.equal(notifications.some(n => /No se pudo subir b\.stl/.test(n.message)), true);
    assert.match(notifications.at(-1).message, /2 de 3/);
});

test('si TODOS los archivos fallan no se guarda la ficha y se devuelve ok:false', async () => {
    installSupabaseMock({ failUploadAt: [1] });
    const { ctx, saved, notifications } = makeContext({ activeFolder: 'Otros' });
    const res = await uploadPatientImage(stlFile('unico.stl'), ctx);
    assert.equal(res.ok, false);
    assert.equal(res.entry, null);
    assert.equal(res.code, 'storage_error');
    assert.equal(saved.length, 0);
    assert.match(notifications.at(-1).message, /Error al subir: fallo simulado #1/);
});

test('si savePatientData falla: se limpia Storage (sin huérfanos) y se devuelve save_failed', async () => {
    const mock = installSupabaseMock();
    const { ctx, saved, notifications } = makeContext({
        activeFolder: 'Otros',
        extra: { savePatientData: async () => { throw new Error('db caída'); } },
    });
    const res = await uploadPatientFiles([stlFile('a.stl'), stlFile('b.stl')], ctx);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'save_failed');
    assert.equal(res.entries.length, 0);
    assert.equal(saved.length, 0);
    assert.equal(mock.uploads.length, 2);
    assert.equal(mock.removed.length, 1, 'debe intentar borrar los objetos subidos');
    assert.deepEqual(mock.removed[0].paths.sort(), mock.uploads.map(u => u.name).sort());
    assert.match(notifications.at(-1).message, /No se pudo guardar la ficha/);
});

test('uploadStlSet filtra a STL y omite el resto; si no hay STL no sube nada', async () => {
    const mock = installSupabaseMock();
    const { ctx, notifications } = makeContext({ activeFolder: 'Otros' });
    const res = await uploadStlSet([stlFile('a.stl'), pngFile('foto.png'), stlFile('b.stl')], ctx);
    assert.equal(res.ok, true);
    assert.equal(res.entries.length, 2);
    assert.deepEqual(res.omitted, ['foto.png']);
    assert.equal(mock.uploads.length, 2);
    assert.equal(notifications.some(n => /Se omitieron 1 archivo\(s\) que no son STL/.test(n.message)), true);

    const { ctx: ctx2, saved: saved2 } = makeContext({ activeFolder: 'Otros' });
    const res2 = await uploadStlSet([pngFile('solo.png')], ctx2);
    assert.equal(res2.ok, false);
    assert.equal(res2.code, 'no_valid_files');
    assert.equal(saved2.length, 0);
    assert.equal(mock.uploads.length, 2);
});

test('uploadDicomFolder sin DICOM no sube nada y avisa', async () => {
    const mock = installSupabaseMock();
    const { ctx, notifications, saved } = makeContext({ activeFolder: 'Radiografías' });
    const res = await uploadDicomFolder([pngFile('foto.png')], ctx);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'no_valid_files');
    assert.deepEqual(res.omitted, ['foto.png']);
    assert.equal(mock.attempts, 0);
    assert.equal(saved.length, 0);
    assert.equal(notifications.some(n => /No se encontraron archivos DICOM/.test(n.message)), true);
});

test('uploadPatientImage (DSD/individual) respeta folder y category por llamada y devuelve entry', async () => {
    const mock = installSupabaseMock();
    const { ctx, saved, actions } = makeContext({ activeFolder: 'Radiografías' });

    const res = await uploadPatientImage(pngFile('sonrisa.png'), ctx, undefined);
    assert.equal(res.ok, true);
    assert.ok(res.entry);
    assert.equal(res.entries.length, 1);
    assert.equal(res.entry.kind, 'image');
    assert.equal(res.entry.folder, 'Radiografías');

    // Llamada estilo DSD: folder/category explícitos ganan sobre activeFolder.
    const resDsd = await uploadPatientImage(pngFile('dsd.png'), {
        ...ctx,
        folder: 'Fotos Clínicas',
        category: 'DSD/Estética',
    });
    assert.equal(resDsd.ok, true);
    assert.equal(resDsd.entry.folder, 'Fotos Clínicas');
    assert.equal(resDsd.entry.category, 'DSD/Estética');
    assert.equal(resDsd.entry.kind, 'image');
    assert.match(resDsd.entry.group, /^batch_/);
    assert.notEqual(resDsd.entry.group, res.entry.group, 'cada llamada es su propio lote');
    // Las fotos DSD son image simples: se espejan en images para DSDTab.
    const persisted = saved.at(-1).data;
    assert.equal(persisted.images.length, 2);
    assert.equal(persisted.files.length, 2);
    assert.equal(persisted.images[1].category, 'DSD/Estética');
    assert.equal(persisted.images[1].folder, 'Fotos Clínicas');
    assert.equal(mock.uploads.length, 2);
    // Auditoría con carpeta real y tipo.
    const lastAction = actions.at(-1);
    assert.equal(lastAction[0], 'UPLOAD_FILE');
    assert.equal(lastAction[1].folder, 'Fotos Clínicas');
    assert.equal(lastAction[1].kind, 'image');
});

test('uploadPatientImage DICOM individual: solo files, devuelve entry con serie y no duplica en images', async () => {
    const mock = installSupabaseMock();
    const { ctx, saved } = makeContext({ activeFolder: 'Radiografías' });
    const file = withRelativePath(dicomFile('CORTE001.dcm', { seriesUid: '5.6.7', description: 'CBCT', instanceNumber: 9 }), 'CBCT/Serie 1/CORTE001.dcm');

    const res = await uploadPatientImage(file, ctx);
    assert.equal(res.ok, true);
    assert.equal(res.entry.kind, 'dicom');
    assert.equal(res.entry.series, 'CBCT');
    assert.equal(res.entry.seriesUid, '5.6.7');
    assert.equal(res.entry.instanceNumber, 9);
    assert.equal(res.entry.relativePath, 'CBCT/Serie 1/CORTE001.dcm');
    assert.equal(res.entry.name, 'CORTE001.dcm');
    assert.equal(res.entry.folder, 'Radiografías');
    assert.equal(res.entry.category, 'Radiografías');
    assert.equal(mock.uploads.length, 1);
    const persisted = saved[0].data;
    assert.equal(persisted.files.length, 1);
    assert.equal(persisted.images.length, 0, 'DICOM nuevo no va a images');
});

test('relee el paciente fresco antes de guardar: no pisa archivos agregados en paralelo', async () => {
    installSupabaseMock();
    const base = makePatient();
    const concurrent = { id: 'conc', path: 'concurrente.png', name: 'concurrente.png', kind: 'image', folder: 'Fotos Clínicas' };
    let calls = 0;
    const consumed = [];
    const ctx = {
        selectedPatientId: 'pac-1',
        activeFolder: 'Otros',
        getPatient: (id) => {
            if (id !== 'pac-1') return undefined;
            calls += 1;
            return calls === 1 ? base : { ...base, images: [concurrent], files: [concurrent] };
        },
        savePatientData: async (id, data) => { consumed.push(structuredClone(data)); },
        notify: () => {},
        logAction: () => {},
        setUploading: () => {},
    };
    const res = await uploadPatientImage(stlFile('modelo.stl'), ctx);
    assert.equal(res.ok, true);
    assert.equal(calls, 2, 'getPatient se llama al planificar y de nuevo al guardar');
    assert.equal(consumed.length, 1);
    assert.equal(consumed[0].files.some(f => f.id === 'conc'), true, 'conserva lo agregado en paralelo');
    assert.equal(consumed[0].images.some(f => f.id === 'conc'), true);
    assert.equal(consumed[0].files.length, 2);
});

// ---------------------------------------------------------------------------
// 5. Cableado estático de UI y validación (evita regresiones de integración)
// ---------------------------------------------------------------------------
test('uploadHandlers conserva las garantías de privacidad/seguridad existentes', () => {
    const upload = read('src/utils/uploadHandlers.js');
    assert.match(upload, /import \{ hasImageConsent \} from '\.\/consent'/);
    assert.match(upload, /if \(!hasImageConsent\(p\)\)/);
    assert.match(upload, /MAGIC_CHECK_MIME_TYPES\.includes\(file\.type\)/);
    assert.match(upload, /Fallo validando magic bytes; se rechaza el archivo/);
    assert.match(upload, /uploadFile = await stripImageMetadata\(file\)/);
    assert.match(upload, /\.upload\(fileName, uploadFile\)/);
    assert.match(upload, /const MAX_DICOM_SIZE = 400 \* 1024 \* 1024;/);
    assert.match(upload, /kind,\s*\n\s*group: groupId/);
    assert.match(upload, /if \(relativePath\) newFileEntry\.relativePath = relativePath/);
    assert.match(upload, /e\.kind !== 'dicom' && e\.kind !== 'stl'/);
    assert.match(upload, /uploadDicomFolder/);
    assert.match(upload, /uploadStlSet/);
    assert.doesNotMatch(upload, /createSignedUrl/, 'no se persisten URLs firmadas');
});

test('PatientImagesTab usa webkitdirectory + multiple, lista files+images y agrupa lotes', () => {
    const tab = read('src/components/PatientImagesTab.jsx');
    assert.match(tab, /webkitdirectory/);
    assert.match(tab, /multiple/);
    assert.match(tab, /uploadPatientFiles/);
    assert.match(tab, /uploadDicomFolder/);
    assert.match(tab, /mergeClinicalEntries/);
    assert.match(tab, /buildDisplayGroups/);
    assert.match(tab, /relativePath/);
    assert.match(tab, /removalTargetsFor/);
    assert.match(tab, /pruneDsdProject/);
    // Conserva borrado real de Storage y filtros/categorías existentes.
    assert.match(tab, /supabase\.storage\.from\(bucket\)\.remove\(paths\)/);
    assert.match(tab, /const updatedFiles = \(patient\.files \|\| \[\]\)\.filter/);
    assert.match(tab, /logAction\?\.\('DELETE_PATIENT_IMAGE'/);
    assert.match(tab, /IMAGE_CATEGORIES/);
    assert.match(tab, /categoryFilter/);
});

test('PrivateImage pasa dicomFiles/stlFiles/activeFileId/caseLabel a los visores (sin tocar viewers)', () => {
    const modals = read('src/components/SystemModals.jsx');
    assert.match(modals, /dicomFiles/);
    assert.match(modals, /stlFiles/);
    assert.match(modals, /activeFileId/);
    assert.match(modals, /caseLabel/);
    // P0: el tipo persistido manda (cortes DICOM sin extensión / .ima);
    // la extensión queda como fallback para entradas legacy.
    assert.match(modals, /img\.kind === 'dicom' \|\| \['dcm', 'dicom', 'ima'\]\.includes\(ext\)/);
    assert.match(modals, /img\.kind === 'stl' \|\| ext === 'stl'/);
    assert.match(modals, /dicomFiles=\{img\.group \? dicomFiles : undefined\}/);
    assert.match(modals, /stlFiles=\{img\.group \? stlFiles : undefined\}/);
    assert.match(modals, /activeFileId=\{img\.group \? img\.id : undefined\}/);
    const tab = read('src/components/PatientImagesTab.jsx');
    assert.match(tab, /dicomFiles=\{/);
    assert.match(tab, /stlFiles=\{/);
    assert.match(tab, /caseLabel=\{/);
});

test('DSD desde la galería: onSave real con saveDsdDesignToGallery, imagePath/supabase y limpieza de dsdProject al borrar', () => {
    const tab = read('src/components/PatientImagesTab.jsx');
    assert.match(tab, /import \{ saveDsdDesignToGallery, DSD_DESIGN_FOLDER \} from '\.\.\/utils\/dsdImages'/);
    assert.match(tab, /const handleSaveDsdFromGallery = async \(designImage\)/);
    assert.match(tab, /onSave=\{handleSaveDsdFromGallery\}/);
    assert.match(tab, /imagePath=\{dsdImage\.path \|\| null\}/);
    assert.match(tab, /<DSDStudio[\s\S]{0,260}supabase=\{supabase\}/);
    assert.match(tab, /saveDsdDesignToGallery\(\{/);
    assert.match(tab, /dataUrl: designImage/);
    assert.match(tab, /folder: DSD_DESIGN_FOLDER/);
    assert.match(tab, /category: 'DSD\/Estética'/);
    assert.doesNotMatch(tab, /Integrando con perfil del paciente/);
    // Borrado de lote: grupo completo DICOM/STL + referencias dsdProject.
    assert.match(tab, /removalTargetsFor\(allEntries, target\)/);
    assert.match(tab, /pruneDsdProject\(patient\.dsdProject, removedRefs\)/);
    assert.match(tab, /nextPatient\.dsdProject = nextDsdProject/);
    assert.match(tab, /Eliminar lote completo/);
});

test('los viewers conservan el fallback por storagePath para archivos únicos/legacy', () => {
    const dicomViewer = read('src/components/DicomViewerModal.jsx');
    const stlViewer = read('src/components/StlViewerModal.jsx');
    // La integración depende de que cada agente agregue sus props en el viewer;
    // este test solo protege el flujo actual de un solo archivo.
    assert.match(dicomViewer, /storagePath/);
    assert.match(stlViewer, /storagePath/);
    assert.match(dicomViewer, /getSecureUrl\(/);
    assert.match(stlViewer, /getSecureUrl\(/);
});
