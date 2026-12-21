// tests/dsd-images.test.mjs
// Pruebas del flujo guiado de fotos DSD: slots, validación de archivo/encuadre/
// calidad, resultado de subida, metadata de proyecto, resolución de imágenes
// en bucket privado y garantías estáticas de "sin auto-guardar sin confirmar".
// Ejecutar: node tests/dsd-images.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
    DSD_SLOTS,
    DSD_SLOT_MAP,
    DSD_UPLOAD_FOLDER,
    DSD_DESIGN_FOLDER,
    DSD_CATEGORY,
    DSD_MAX_FILE_BYTES,
    DSD_MIN_SIDE,
    DSD_RECOMMENDED_SIDE,
    DSD_QUALITY_THRESHOLDS,
    getDsdSlot,
    getRequiredSlots,
    getRecommendedSlots,
    suggestSlotFromName,
    suggestSlotFromFile,
    resolveImageSlot,
    inspectDsdFileMeta,
    validateDsdPhoto,
    validateDsdFile,
    evaluateQuality,
    computeDsdQualityMetrics,
    computeAHash,
    hammingDistanceHex,
    describeUploadFailure,
    interpretUploadResult,
    prepareDsdEntry,
    applySlotToImage,
    mergeEntryIntoProject,
    assignSlotToProjectImage,
    slotCoverage,
    findUploadedImageEntry,
    describeSessionMismatch,
    findDuplicateByAHash,
    extractPatientImagesPath,
    resolveDsdImageSource,
    dataUrlToBlob,
    saveDsdDesignToGallery,
    formatBytes,
} from '../src/utils/dsdImages.js';
import { normalizeDsdProject, buildDsdProject } from '../src/utils/dsdProject.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const codes = (items) => items.map((item) => item.code);

// ---------------------------------------------------------------------------
// Catálogo de slots y compatibilidad con etiquetas existentes
// ---------------------------------------------------------------------------
test('slots: 3 obligatorios (sonrisa, reposo, close-up), 12 en punto recomendado y taxonomía completa', () => {
    const ids = DSD_SLOTS.map((slot) => slot.id);
    assert.equal(new Set(ids).size, ids.length, 'ids de slot únicos');
    assert.deepEqual(getRequiredSlots().map((s) => s.id), ['frontal_sonrisa', 'frontal_reposo', 'closeup_sonrisa']);
    const recommended = getRecommendedSlots();
    assert.deepEqual(recommended.map((s) => s.id), ['doce_en_punto']);
    assert.equal(recommended[0].strong, true);
    assert.match(recommended[0].pose, /arriba|coronal/i, '12 en punto debe explicar que es una vista desde arriba');
    assert.ok(DSD_SLOT_MAP.otra, 'slot comodín para fotos no estándar');
    for (const slot of DSD_SLOTS) {
        assert.ok(slot.label && slot.shortLabel, `${slot.id}: etiquetas`);
        assert.ok(slot.pose && slot.expression && slot.framing && slot.lighting, `${slot.id}: guía de captura`);
        assert.ok(slot.aspectHint, `${slot.id}: formato esperado`);
        assert.ok(Array.isArray(slot.manualChecks) && slot.manualChecks.length > 0, `${slot.id}: checklist manual`);
        assert.ok(['required', 'recommended', 'optional'].includes(slot.requirement));
        if (slot.aspectRange) {
            assert.equal(slot.aspectRange.length, 2);
            assert.ok(slot.aspectRange[0] < slot.aspectRange[1]);
        }
    }
});

test('compatibilidad: las etiquetas antiguas se mapean al slot estándar correcto', () => {
    const expected = {
        'Frontal Sonrisa': 'frontal_sonrisa',
        'Frontal Labios Reposo': 'frontal_reposo',
        'Perfil': 'perfil_reposo',
        "12 O'Clock": 'doce_en_punto',
        'Oclusal Superior': 'oclusal_superior',
        'Oclusal Inferior': 'oclusal_inferior',
        'Otros': 'otra',
    };
    for (const [label, slotId] of Object.entries(expected)) {
        assert.equal(resolveImageSlot({ id: 'x', url: 'https://x/x.jpg', label }), slotId, `${label} -> ${slotId}`);
    }
    // Metadato explícito gana sobre etiqueta/nombre.
    assert.equal(resolveImageSlot({ label: 'Otros', dsdSlot: 'oclusal_superior' }), 'oclusal_superior');
    // Imagen sin pistas cae en 'otra' (no se etiqueta todo como "Frontal Sonrisa").
    assert.equal(resolveImageSlot({ label: 'Antes', name: 'IMG_1234.jpg' }), 'otra');
    assert.equal(resolveImageSlot(null), 'otra');
});

test('sugerencia de slot por nombre de archivo (sin acentos ni mayúsculas)', () => {
    const cases = {
        'frontal_sonrisa.jpg': 'frontal_sonrisa',
        'SONRISA-FRONTAL.JPG': 'frontal_sonrisa',
        'reposo frontal.jpg': 'frontal_reposo',
        'closeup_sonrisa.png': 'closeup_sonrisa',
        'primer plano sonrisa.webp': 'closeup_sonrisa',
        '12 oclock.jpg': 'doce_en_punto',
        'doce_en_punto.jpg': 'doce_en_punto',
        'perfil derecho.jpg': 'perfil_reposo',
        'perfil_sonrisa.jpg': 'perfil_sonrisa',
        'oblicua 45.jpg': 'oblicua_sonrisa',
        'retraida frontal.jpg': 'retraida_frontal',
        'oclusal superior.jpg': 'oclusal_superior',
        'oclusal_inferior.jpg': 'oclusal_inferior',
        'sonrisa espontanea frame.jpg': 'sonrisa_espontanea',
    };
    for (const [name, slotId] of Object.entries(cases)) {
        assert.equal(suggestSlotFromName(name), slotId, name);
        assert.equal(suggestSlotFromFile({ name }), slotId, name);
    }
    assert.equal(suggestSlotFromName('IMG_4821.jpg'), null);
    assert.equal(suggestSlotFromFile(null), null);
});

// ---------------------------------------------------------------------------
// Validación de archivo: tipo, tamaño, HEIC, firma, resolución y encuadre
// ---------------------------------------------------------------------------
const jpegFile = (name = 'foto.jpg', size = 2 * 1024 * 1024) => ({ name, type: 'image/jpeg', size });
const goodDims = { width: 1600, height: 2000 };
const goodQuality = { brightness: 128, contrast: 40, sharpness: 120 };

test('metadatos: JPG/PNG/WEBP sí; HEIC/HEIF, PDF, AVIF y SVG no', () => {
    assert.equal(inspectDsdFileMeta(jpegFile()).isAllowed, true);
    assert.equal(inspectDsdFileMeta({ name: 'foto.png', type: 'image/png', size: 1000 }).isAllowed, true);
    assert.equal(inspectDsdFileMeta({ name: 'foto.webp', type: 'image/webp', size: 1000 }).isAllowed, true);
    assert.equal(inspectDsdFileMeta({ name: 'foto.webp', type: '', size: 1000 }).isAllowed, true, 'extensión conocida sin MIME');
    assert.equal(inspectDsdFileMeta({ name: 'IMG_0001.HEIC', type: '', size: 1000 }).isAllowed, false);
    assert.equal(inspectDsdFileMeta({ name: 'IMG_0001.HEIC', type: 'image/heic', size: 1000 }).isHeic, true);
    assert.equal(inspectDsdFileMeta({ name: 'foto.jpg', type: 'image/heic', size: 1000 }).isAllowed, false, 'HEIC con extensión .jpg');
    assert.equal(inspectDsdFileMeta({ name: 'foto.heif', type: 'image/heif', size: 1000 }).isAllowed, false);
    assert.equal(inspectDsdFileMeta({ name: 'doc.pdf', type: 'application/pdf', size: 1000 }).isAllowed, false);
    assert.equal(inspectDsdFileMeta({ name: 'foto.avif', type: 'image/avif', size: 1000 }).isAllowed, false);
    assert.equal(inspectDsdFileMeta({ name: 'foto.svg', type: 'image/svg+xml', size: 1000 }).isAllowed, false);
    assert.equal(inspectDsdFileMeta({ name: 'foto.gif', type: 'image/gif', size: 1000 }).isAllowed, false);
});

test('validación pura: archivo ausente, vacío, HEIC y tipo no permitido bloquean con mensaje claro', () => {
    const missing = validateDsdPhoto({ file: null });
    assert.equal(missing.ok, false);
    assert.deepEqual(codes(missing.errors), ['missing_file']);

    const empty = validateDsdPhoto({ file: jpegFile('vacia.jpg', 0) });
    assert.equal(empty.ok, false);
    assert.ok(codes(empty.errors).includes('empty_file'));

    const heic = validateDsdPhoto({ file: { name: 'IMG_0001.HEIC', type: 'image/heic', size: 3_000_000 }, slotId: 'frontal_sonrisa' });
    assert.equal(heic.ok, false);
    assert.ok(codes(heic.errors).includes('heic_unsupported'));
    const heicMessage = heic.errors.find((e) => e.code === 'heic_unsupported').message;
    assert.match(heicMessage, /Ajustes/);
    assert.match(heicMessage, /JPG/);

    const pdf = validateDsdPhoto({ file: { name: 'receta.pdf', type: 'application/pdf', size: 1000 }, slotId: 'frontal_sonrisa' });
    assert.equal(pdf.ok, false);
    assert.ok(codes(pdf.errors).includes('unsupported_type'));

    const huge = validateDsdPhoto({ file: jpegFile('grande.jpg', DSD_MAX_FILE_BYTES + 1) });
    assert.equal(huge.ok, false);
    assert.ok(codes(huge.errors).includes('too_large'));
});

test('resolución: bloquea < 800 px lado corto o < 0,7 MP; advierte < 1200 px o < 2 MP', () => {
    // 700x900: lado corto 700 < 800 => error.
    const tiny = validateDsdPhoto({ file: jpegFile(), slotId: 'frontal_sonrisa', dimensions: { width: 700, height: 900 } });
    assert.equal(tiny.ok, false);
    assert.ok(codes(tiny.errors).includes('resolution_too_low'));

    // 800x800: lado corto ok pero 0,64 MP < 0,7 MP => error.
    const lowMp = validateDsdPhoto({ file: jpegFile(), slotId: 'closeup_sonrisa', dimensions: { width: 800, height: 800 } });
    assert.equal(lowMp.ok, false);
    assert.ok(codes(lowMp.errors).includes('resolution_too_low'));

    // 1000x1400 (1,4 MP): pasa con advertencia.
    const lowRes = validateDsdPhoto({ file: jpegFile(), slotId: 'frontal_sonrisa', dimensions: { width: 1000, height: 1400 } });
    assert.equal(lowRes.ok, true);
    assert.ok(codes(lowRes.warnings).includes('resolution_low'));
    assert.ok(!codes(lowRes.errors).includes('resolution_too_low'));

    // 1600x2000 (3,2 MP): sin advertencia de resolución.
    const good = validateDsdPhoto({ file: jpegFile(), slotId: 'frontal_sonrisa', dimensions: goodDims });
    assert.equal(good.ok, true);
    assert.ok(!codes(good.warnings).includes('resolution_low'));
    assert.ok(!codes(good.errors).includes('resolution_too_low'));
    assert.ok(DSD_MIN_SIDE === 800 && DSD_RECOMMENDED_SIDE === 1200);
});

test('encuadre: frontal vertical OK; horizontal advierte; panorámica extrema se rechaza; close-up horizontal OK', () => {
    const vertical = validateDsdPhoto({ file: jpegFile(), slotId: 'frontal_sonrisa', dimensions: { width: 1600, height: 2000 }, quality: goodQuality });
    assert.equal(vertical.ok, true);
    assert.ok(!codes(vertical.warnings).includes('aspect_off'));

    const horizontal = validateDsdPhoto({ file: jpegFile(), slotId: 'frontal_sonrisa', dimensions: { width: 2000, height: 1100 }, quality: goodQuality });
    assert.equal(horizontal.ok, true);
    assert.ok(codes(horizontal.warnings).includes('aspect_off'), 'frontal horizontal solo advierte');

    const extreme = validateDsdPhoto({ file: jpegFile(), slotId: 'frontal_sonrisa', dimensions: { width: 4000, height: 800 }, quality: goodQuality });
    assert.equal(extreme.ok, false);
    assert.ok(codes(extreme.errors).includes('aspect_unsupported'));

    const closeup = validateDsdPhoto({ file: jpegFile(), slotId: 'closeup_sonrisa', dimensions: { width: 1800, height: 1300 }, quality: goodQuality });
    assert.equal(closeup.ok, true);
    assert.ok(!codes(closeup.warnings).includes('aspect_off'));

    const closeupVertical = validateDsdPhoto({ file: jpegFile(), slotId: 'closeup_sonrisa', dimensions: { width: 1200, height: 2000 }, quality: goodQuality });
    assert.equal(closeupVertical.ok, true);
    assert.ok(codes(closeupVertical.warnings).includes('aspect_off'), 'close-up vertical extrema advierte');

    // 'otra' no impone relación de aspecto.
    const free = validateDsdPhoto({ file: jpegFile(), slotId: 'otra', dimensions: { width: 2000, height: 1100 }, quality: goodQuality });
    assert.equal(free.ok, true);
    assert.ok(!codes(free.warnings).includes('aspect_off'));
});

test('calidad: exposición extrema bloquea; exposición dudosa, contraste bajo y desenfoque advierten', () => {
    const dark = validateDsdPhoto({ file: jpegFile(), dimensions: goodDims, quality: { ...goodQuality, brightness: 20 } });
    assert.equal(dark.ok, false);
    assert.ok(codes(dark.errors).includes('too_dark'));

    const bright = validateDsdPhoto({ file: jpegFile(), dimensions: goodDims, quality: { ...goodQuality, brightness: 250 } });
    assert.equal(bright.ok, false);
    assert.ok(codes(bright.errors).includes('too_bright'));

    const dim = validateDsdPhoto({ file: jpegFile(), dimensions: goodDims, quality: { ...goodQuality, brightness: 40 } });
    assert.equal(dim.ok, true);
    assert.ok(codes(dim.warnings).includes('dark_photo'));

    const washed = validateDsdPhoto({ file: jpegFile(), dimensions: goodDims, quality: { ...goodQuality, brightness: 230 } });
    assert.equal(washed.ok, true);
    assert.ok(codes(washed.warnings).includes('bright_photo'));

    const lowContrast = validateDsdPhoto({ file: jpegFile(), dimensions: goodDims, quality: { ...goodQuality, contrast: 8 } });
    assert.equal(lowContrast.ok, true);
    assert.ok(codes(lowContrast.warnings).includes('low_contrast'));

    const blurry = validateDsdPhoto({ file: jpegFile(), dimensions: goodDims, quality: { ...goodQuality, sharpness: 10 } });
    assert.equal(blurry.ok, true, 'la nitidez nunca bloquea automáticamente');
    assert.ok(codes(blurry.warnings).includes('blurry_photo'));

    const mildBlur = validateDsdPhoto({ file: jpegFile(), dimensions: goodDims, quality: { ...goodQuality, sharpness: 40 } });
    assert.equal(mildBlur.ok, true);
    assert.ok(codes(mildBlur.warnings).includes('blurry_photo'));

    const sharp = validateDsdPhoto({ file: jpegFile(), dimensions: goodDims, quality: goodQuality });
    assert.equal(sharp.ok, true);
    assert.deepEqual(sharp.warnings, []);
    assert.equal(sharp.checks.find((c) => c.id === 'nitidez').status, 'ok');
});

test('firma, lectura y decodificación: fallos bloquean y se reflejan en checks', () => {
    const badMagic = validateDsdPhoto({ file: jpegFile(), dimensions: goodDims, quality: goodQuality, magicValid: false });
    assert.equal(badMagic.ok, false);
    assert.ok(codes(badMagic.errors).includes('invalid_signature'));
    assert.equal(badMagic.checks.find((c) => c.id === 'firma').status, 'error');

    const readError = validateDsdPhoto({ file: jpegFile(), magicError: true });
    assert.equal(readError.ok, false);
    assert.ok(codes(readError.errors).includes('read_error'));

    const decode = validateDsdPhoto({ file: jpegFile(), decodeError: true });
    assert.equal(decode.ok, false);
    assert.ok(codes(decode.errors).includes('decode_error'));

    // Sin datos de entorno (Node): las comprobaciones dependientes se marcan skipped, no rompen.
    const skipped = validateDsdPhoto({ file: jpegFile(), slotId: 'frontal_sonrisa' });
    assert.equal(skipped.ok, true);
    assert.equal(skipped.checks.find((c) => c.id === 'resolucion').status, 'skipped');
    assert.equal(skipped.checks.find((c) => c.id === 'firma').status, 'skipped');
});

test('validateDsdFile (async) verifica la firma real del archivo en Node', async () => {
    const jpegBytes = new Uint8Array(2048);
    jpegBytes.set([0xFF, 0xD8, 0xFF, 0xE0], 0);
    const valid = await validateDsdFile(new File([jpegBytes], 'frontal_sonrisa.jpg', { type: 'image/jpeg' }), 'frontal_sonrisa');
    assert.equal(valid.ok, true, 'JPEG con firma válida pasa (sin DOM, checks de calidad skipped)');
    assert.equal(valid.checks.find((c) => c.id === 'firma').status, 'ok');

    const pngBytes = new Uint8Array(2048);
    pngBytes.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], 0);
    const png = await validateDsdFile(new File([pngBytes], 'closeup_sonrisa.png', { type: 'image/png' }), 'closeup_sonrisa');
    assert.equal(png.ok, true);
    assert.equal(png.checks.find((c) => c.id === 'firma').status, 'ok');

    const fake = await validateDsdFile(new File([new TextEncoder().encode('no soy una imagen')], 'falsa.jpg', { type: 'image/jpeg' }), 'frontal_sonrisa');
    assert.equal(fake.ok, false);
    assert.ok(codes(fake.errors).includes('invalid_signature'));

    const heic = await validateDsdFile({ name: 'IMG_1.HEIC', type: 'image/heic', size: 5000 }, 'frontal_sonrisa');
    assert.equal(heic.ok, false);
    assert.ok(codes(heic.errors).includes('heic_unsupported'));

    const missing = await validateDsdFile(null, 'frontal_sonrisa');
    assert.equal(missing.ok, false);
    assert.ok(codes(missing.errors).includes('missing_file'));
});

// ---------------------------------------------------------------------------
// Métricas de calidad / aHash (datos sintéticos)
// ---------------------------------------------------------------------------
const makeRgba = (width, height, pixel) => {
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const [r, g, b] = pixel(x, y);
            const i = (y * width + x) * 4;
            data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
        }
    }
    return data;
};

test('métricas: uniforme (contraste/nitidez 0), tablero (contraste y nitidez altos), medias correctas', () => {
    const gray = computeDsdQualityMetrics(makeRgba(24, 24, () => [128, 128, 128]), 24, 24);
    assert.ok(Math.abs(gray.brightness - 128) < 0.5);
    assert.ok(gray.contrast < 0.1);
    assert.ok(gray.sharpness < 0.1);

    const checker = computeDsdQualityMetrics(makeRgba(32, 32, (x, y) => ((x + y) % 2 === 0 ? [255, 255, 255] : [0, 0, 0])), 32, 32);
    assert.ok(Math.abs(checker.brightness - 127.5) < 0.6);
    assert.ok(checker.contrast > 100, 'contraste alto');
    assert.ok(checker.sharpness > 500, 'bordes fuertes => nitidez alta');

    assert.equal(computeDsdQualityMetrics(null, 10, 10), null);
    assert.equal(computeDsdQualityMetrics(new Uint8Array(4), 2, 2), null);
});

test('evaluateQuality: umbrales de exposición, contraste y nitidez', () => {
    assert.equal(evaluateQuality(null).available, false);
    assert.deepEqual(codes(evaluateQuality({ brightness: 20, contrast: 40, sharpness: 100 }).errors), ['too_dark']);
    assert.deepEqual(codes(evaluateQuality({ brightness: 250, contrast: 40, sharpness: 100 }).errors), ['too_bright']);
    assert.deepEqual(codes(evaluateQuality({ brightness: 45, contrast: 40, sharpness: 100 }).warnings), ['dark_photo']);
    assert.deepEqual(codes(evaluateQuality({ brightness: 230, contrast: 40, sharpness: 100 }).warnings), ['bright_photo']);
    assert.deepEqual(codes(evaluateQuality({ brightness: 128, contrast: 8, sharpness: 100 }).warnings), ['low_contrast']);
    assert.deepEqual(codes(evaluateQuality({ brightness: 128, contrast: 40, sharpness: 24 }).warnings), ['blurry_photo']);
    assert.deepEqual(codes(evaluateQuality({ brightness: 128, contrast: 40, sharpness: 59 }).warnings), ['blurry_photo']);
    assert.deepEqual(codes(evaluateQuality({ brightness: 128, contrast: 40, sharpness: 60 }).warnings), []);
    assert.equal(DSD_QUALITY_THRESHOLDS.sampleSide, 512);
});

test('aHash 8x8: mitad negra/izquierda y blanca/derecha genera huella estable y distancia de Hamming correcta', () => {
    const half = makeRgba(16, 16, (x) => (x < 8 ? [0, 0, 0] : [255, 255, 255]));
    const hash = computeAHash(half, 16, 16);
    assert.equal(hash, '0f0f0f0f0f0f0f0f');
    assert.equal(computeAHash(half, 16, 16), hash, 'determinista');
    assert.equal(hammingDistanceHex(hash, hash), 0);
    assert.equal(hammingDistanceHex(hash, '0000000000000000'), 32);
    assert.equal(hammingDistanceHex('zz', '00'), Infinity);
    assert.equal(hammingDistanceHex('ab', 'abcd'), Infinity);

    const inverse = makeRgba(16, 16, (x) => (x < 8 ? [255, 255, 255] : [0, 0, 0]));
    assert.equal(hammingDistanceHex(hash, computeAHash(inverse, 16, 16)), 64);
    assert.equal(computeAHash(new Uint8Array(4), 2, 2), null);
});

test('duplicados y misma sesión: avisos no bloqueantes que dependen del proyecto', () => {
    const project = [
        { id: 'a', url: 'u', ahash: '0f0f0f0f0f0f0f0f', lastModified: 1_000_000 },
        { id: 'b', url: 'u', ahash: 'ffffffffffffffff', lastModified: 1_000_000 + 60 * 60 * 1000 },
    ];
    const dup = findDuplicateByAHash(project, '0f0f0f0f0f0f0f0f');
    assert.equal(dup.image.id, 'a');
    assert.equal(dup.distance, 0);
    assert.equal(findDuplicateByAHash(project, '0000000000000000'), null, 'huella lejana no es duplicado');
    assert.equal(findDuplicateByAHash(project, null), null);
    assert.equal(findDuplicateByAHash([{ id: 'legacy', url: 'u' }], '0f0f0f0f0f0f0f0f'), null, 'fotos antiguas sin hash no bloquean');

    assert.equal(describeSessionMismatch(project, 1_000_000 + 3 * 60 * 60 * 1000), null, 'misma sesión (±24 h)');
    const old = describeSessionMismatch(project, 1_000_000 + 48 * 60 * 60 * 1000);
    assert.equal(old.code, 'session_mismatch');
    assert.equal(describeSessionMismatch(project, undefined), null);
    assert.equal(describeSessionMismatch([], 123), null);
});

// ---------------------------------------------------------------------------
// Resultado de la subida
// ---------------------------------------------------------------------------
test('interpretUploadResult: éxito real con entry; fallo con consentimiento/cuota/red/tipo; sin resultado', () => {
    const entry = { id: 'e1', path: 'p/e1.jpg', url: 'https://u/e1.jpg' };
    const ok = interpretUploadResult({ ok: true, entry });
    assert.equal(ok.ok, true);
    assert.equal(ok.entry, entry);

    const consent = interpretUploadResult({ ok: false, entry: null, error: 'Falta el consentimiento de imágenes clínicas', code: 'consent_required' });
    assert.equal(consent.ok, false);
    assert.equal(consent.code, 'consent');
    assert.match(consent.message, /consentimiento/i);
    assert.match(consent.hint, /Consentimientos/);

    const quota = interpretUploadResult({ ok: false, error: 'La ficha alcanzó el cupo de almacenamiento', code: 'quota_exceeded' });
    assert.equal(quota.code, 'quota');

    const blocked = interpretUploadResult({ ok: false, error: 'Tipo de archivo no permitido por seguridad.', code: 'blocked_type' });
    assert.equal(blocked.code, 'file_rejected');

    const network = interpretUploadResult({ ok: false, error: 'Failed to fetch', code: 'network_error' });
    assert.equal(network.code, 'network');

    // `storage_error` NO es cupo agotado (RLS/red/413): no debe clasificarse como quota.
    const storageError = interpretUploadResult({ ok: false, error: 'fallo simulado #1', code: 'storage_error' });
    assert.equal(storageError.code, 'storage_error');
    assert.doesNotMatch(storageError.message, /cupo de almacenamiento/);
    const rlsBlocked = describeUploadFailure({ ok: false, code: 'storage_error', error: 'new row violates row-level security policy' });
    assert.notEqual(rlsBlocked.code, 'quota');

    const generic = interpretUploadResult({ ok: false, error: 'Algo inesperado', code: 'storage_error' });
    assert.equal(generic.ok, false);
    assert.equal(generic.message, 'Algo inesperado');
    assert.ok(generic.hint.length > 0);

    const noResult = interpretUploadResult(undefined);
    assert.equal(noResult.ok, false);
    assert.equal(noResult.code, 'no_result', 'un wrapper que no devuelve nada ya no se interpreta como éxito');

    const direct = interpretUploadResult({ id: 'legacy', url: 'https://u/x.jpg' });
    assert.equal(direct.ok, true, 'compatibilidad: una entrada directa cuenta como éxito');
    assert.equal(describeUploadFailure({ error: 'Falta el consentimiento de imágenes clínicas' }).code, 'consent');
});

// ---------------------------------------------------------------------------
// Metadata del proyecto: slots, reemplazos y compatibilidad
// ---------------------------------------------------------------------------
test('prepareDsdEntry: la foto fuente va a Fotos Clínicas / DSD/Estética con slot y etiqueta estándar', () => {
    const entry = { id: 'e1', path: 'paciente/e1.jpg', url: 'https://u/e1.jpg', name: 'reposo.jpg', folder: 'Radiografías', category: 'Fotos Clínicas', kind: 'image' };
    const prepared = prepareDsdEntry(entry, 'frontal_reposo');
    assert.equal(prepared.folder, DSD_UPLOAD_FOLDER);
    assert.equal(prepared.folder, 'Fotos Clínicas');
    assert.equal(prepared.category, DSD_CATEGORY);
    assert.equal(prepared.dsdSlot, 'frontal_reposo');
    assert.equal(prepared.slot, 'frontal_reposo');
    assert.equal(prepared.label, 'Frontal en reposo');
    assert.equal(prepared.source, 'dsd');
    assert.equal(prepared.id, 'e1');
    assert.equal(prepared.path, 'paciente/e1.jpg');
    assert.equal(prepared.url, 'https://u/e1.jpg');
    assert.notEqual(prepared.is_dsd, true, 'una foto fuente no es un diseño guardado');
    assert.equal(entry.folder, 'Radiografías', 'no muta la entrada original');
    // Una segunda aplicación conserva una etiqueta libre en 'otra'.
    const custom = applySlotToImage({ ...entry, label: 'Antes' }, 'otra');
    assert.equal(custom.label, 'Antes');
    assert.equal(custom.dsdSlot, 'otra');
});

test('mergeEntryIntoProject: agrega, actualiza por id/path y reemplaza solo la referencia del mismo slot', () => {
    const a = { id: 'a', url: 'u/a', path: 'p/a', dsdSlot: 'frontal_sonrisa', label: 'Frontal con sonrisa social' };
    const b = { id: 'b', url: 'u/b', path: 'p/b', dsdSlot: 'closeup_sonrisa', label: 'Close-up de sonrisa' };
    const existing = [a, b];

    // Agregar una foto nueva a un slot libre: no toca las existentes.
    const added = mergeEntryIntoProject(existing, { id: 'c', url: 'u/c', path: 'p/c' }, 'frontal_reposo');
    assert.deepEqual(added.map((i) => i.id), ['a', 'b', 'c']);
    assert.equal(added[2].dsdSlot, 'frontal_reposo');
    assert.equal(existing.length, 2, 'no muta la lista original');

    // Subir otra foto al mismo slot reemplaza la referencia anterior (no se duplica).
    const replaced = mergeEntryIntoProject(existing, { id: 'd', url: 'u/d', path: 'p/d' }, 'frontal_sonrisa');
    assert.deepEqual(replaced.map((i) => i.id), ['b', 'd']);
    assert.equal(replaced[1].label, 'Frontal con sonrisa social');
    assert.equal(existing.some((i) => i.id === 'a'), true, 'la lista original sigue intacta');

    // Mismo id => se actualiza en su lugar, sin duplicar.
    const updated = mergeEntryIntoProject(existing, { id: 'b', url: 'u/b2', path: 'p/b2' }, 'closeup_sonrisa');
    assert.equal(updated.length, 2);
    assert.equal(updated.find((i) => i.id === 'b').url, 'u/b2');

    // 'otra' admite varias fotos y no desplaza a nadie.
    const extras = mergeEntryIntoProject(existing, { id: 'e', url: 'u/e', path: 'p/e' }, 'otra');
    assert.deepEqual(extras.map((i) => i.id), ['a', 'b', 'e']);
    const extras2 = mergeEntryIntoProject(extras, { id: 'f', url: 'u/f', path: 'p/f' }, 'otra');
    assert.deepEqual(extras2.map((i) => i.id), ['a', 'b', 'e', 'f']);
});

test('assignSlotToProjectImage: reasigna el slot y mueve al ocupante anterior a Otra foto sin borrarlo', () => {
    const list = [
        { id: 'a', url: 'u/a', dsdSlot: 'frontal_sonrisa', label: 'Frontal con sonrisa social' },
        { id: 'b', url: 'u/b', dsdSlot: 'closeup_sonrisa', label: 'Close-up de sonrisa' },
    ];
    const next = assignSlotToProjectImage(list, 'b', 'frontal_sonrisa');
    assert.equal(next.length, 2, 'nadie se borra del proyecto');
    const moved = next.find((i) => i.id === 'a');
    const target = next.find((i) => i.id === 'b');
    assert.equal(target.dsdSlot, 'frontal_sonrisa');
    assert.equal(target.label, 'Frontal con sonrisa social');
    assert.equal(moved.dsdSlot, 'otra');
    assert.equal(moved.label, 'Otra foto');
    assert.equal(next.find((i) => i.id === 'a').url, 'u/a', 'se conserva la foto desplazada');
    assert.equal(list[0].dsdSlot, 'frontal_sonrisa', 'no muta la lista original');
    assert.equal(assignSlotToProjectImage(list, 'no-existe', 'perfil_reposo').length, 2);
});

test('slotCoverage: progreso por secciones, faltantes y compatibilidad con etiquetas antiguas', () => {
    const legacy = [
        { id: 1, url: 'u/1', label: 'Frontal Sonrisa' },
        { id: 2, url: 'u/2', label: 'Frontal Labios Reposo' },
        { id: 3, url: 'u/3', label: 'Perfil' },
        { id: 4, url: 'u/4', label: 'Otros' },
        { id: 5, label: 'sin url ni path' },
    ];
    const coverage = slotCoverage(legacy);
    assert.equal(coverage.total, 4, 'ignora referencias sin url/path');
    assert.equal(coverage.required.total, 3);
    assert.equal(coverage.required.filled, 2);
    assert.deepEqual(coverage.required.missing.map((s) => s.id), ['closeup_sonrisa']);
    assert.equal(coverage.recommended.total, 1);
    assert.equal(coverage.recommended.filled, 0);
    assert.equal(coverage.bySlot.frontal_sonrisa.length, 1);
    assert.equal(coverage.bySlot.frontal_reposo.length, 1);
    assert.equal(coverage.bySlot.perfil_reposo.length, 1);
    assert.equal(coverage.bySlot.otra.length, 1);

    const complete = slotCoverage([
        { id: 'a', url: 'u/a', dsdSlot: 'frontal_sonrisa' },
        { id: 'b', url: 'u/b', dsdSlot: 'frontal_reposo' },
        { id: 'c', url: 'u/c', dsdSlot: 'closeup_sonrisa' },
        { id: 'd', url: 'u/d', dsdSlot: 'doce_en_punto' },
    ]);
    assert.equal(complete.required.filled, 3);
    assert.deepEqual(complete.required.missing, []);
    assert.equal(complete.recommended.filled, 1);
    assert.deepEqual(slotCoverage([]).required.missing.length, 3);
});

test('dsdProject: normaliza proyectos antiguos sin perder campos y persiste slots', () => {
    const legacy = {
        projectImages: [
            { id: 'a', url: 'https://x/a.jpg', label: 'Frontal Sonrisa', custom: 'conservar', size: 123 },
            { id: 'b', url: 'https://x/b.jpg', label: 'Antes' },
            { id: 'sin-url', label: 'Otros' },
        ],
        currentImageId: 'b',
        labels: ['Frontal Sonrisa', 'Antes'],
        updatedAt: '2026-12-19T20:00:00.000Z',
    };
    const normalized = normalizeDsdProject(legacy, ['Default']);
    assert.equal(normalized.projectImages.length, 2);
    assert.equal(normalized.projectImages[0].dsdSlot, 'frontal_sonrisa');
    assert.equal(normalized.projectImages[0].slot, 'frontal_sonrisa');
    assert.equal(normalized.projectImages[0].custom, 'conservar');
    assert.equal(normalized.projectImages[0].size, 123);
    assert.equal(normalized.projectImages[0].label, 'Frontal Sonrisa');
    assert.equal(normalized.projectImages[1].dsdSlot, 'otra');
    assert.equal(normalized.currentImageId, 'b');
    assert.deepEqual(normalized.labels, ['Frontal Sonrisa', 'Antes']);

    // Un proyecto ya guiado conserva su slot explícito aunque la etiqueta cambie.
    const explicit = normalizeDsdProject({ projectImages: [{ id: 'z', path: 'p/z.jpg', label: 'Otros', dsdSlot: 'oclusal_superior' }] });
    assert.equal(explicit.projectImages[0].dsdSlot, 'oclusal_superior');
    assert.equal(explicit.projectImages[0].slot, 'oclusal_superior');

    const saved = buildDsdProject({
        projectImages: normalized.projectImages,
        currentImageId: 'a',
        labels: normalized.labels,
        updatedAt: '2026-12-20T01:00:00.000Z',
    });
    assert.equal(saved.updatedAt, '2026-12-20T01:00:00.000Z');
    assert.equal(saved.currentImageId, 'a');
    const roundTrip = normalizeDsdProject(saved, []);
    assert.equal(roundTrip.projectImages[0].dsdSlot, 'frontal_sonrisa');
    assert.equal(roundTrip.projectImages[1].dsdSlot, 'otra');
    assert.equal(roundTrip.currentImageId, 'a');
});

test('findUploadedImageEntry: fallback por nombre base si el wrapper no devolviera entry', () => {
    const images = [
        { id: 'old', name: 'frontal_sonrisa.jpg', url: 'u/old' },
        { id: 'new', name: 'frontal_sonrisa.jpg', url: 'u/new', date: '2026-12-20' },
    ];
    assert.equal(findUploadedImageEntry(images, { name: 'frontal_sonrisa.jpg' }).id, 'new');
    assert.equal(findUploadedImageEntry(images, { name: 'otra.jpg' }), null);
    assert.equal(findUploadedImageEntry([{ id: 'd', name: 'x.jpg', is_dsd: true }], { name: 'x.jpg' }), null);
});

// ---------------------------------------------------------------------------
// Resolución de la foto en bucket privado (bug del basename)
// ---------------------------------------------------------------------------
test('extractPatientImagesPath: conserva patientId/ y quita query/firma', () => {
    assert.equal(
        extractPatientImagesPath('https://abc.supabase.co/storage/v1/object/public/patient-images/paciente-1/DSD_123.png'),
        'paciente-1/DSD_123.png'
    );
    assert.equal(
        extractPatientImagesPath('https://abc.supabase.co/storage/v1/object/sign/patient-images/paciente-1/DSD_123.png?token=abc&expires=1'),
        'paciente-1/DSD_123.png'
    );
    assert.equal(extractPatientImagesPath('https://abc.supabase.co/storage/v1/object/public/patient-images/paciente%201/foto.jpg?x=1'), 'paciente 1/foto.jpg');
    assert.equal(extractPatientImagesPath('https://otro.example/foto.jpg'), null);
    assert.equal(extractPatientImagesPath(null), null);
});

test('resolveDsdImageSource: firma el path completo (patientId/archivo), no solo el basename', async () => {
    const calls = [];
    const fakeSupabase = {
        storage: {
            from(bucket) {
                return {
                    async createSignedUrl(path, expires) {
                        calls.push({ bucket, path, expires });
                        return { data: { signedUrl: `https://firmado.example/${encodeURIComponent(path)}?token=t` }, error: null };
                    },
                };
            },
        },
    };
    // URL pública sin imagePath: deduce patientId/archivo desde la URL.
    const fromUrl = await resolveDsdImageSource({
        imageUrl: 'https://abc.supabase.co/storage/v1/object/public/patient-images/paciente-7/DSD_456.png',
        supabase: fakeSupabase,
    });
    assert.equal(calls[0].bucket, 'patient-images');
    assert.equal(calls[0].path, 'paciente-7/DSD_456.png');
    assert.equal(calls[0].expires, 300);
    assert.equal(fromUrl.usedStorage, true);
    assert.match(fromUrl.url, /^https:\/\/firmado\.example\//);
    assert.notEqual(fromUrl.url, 'https://abc.supabase.co/storage/v1/object/public/patient-images/paciente-7/DSD_456.png', 'no depende de URL pública en bucket privado');

    // imagePath explícito (subcarpetas incluidas) gana.
    const fromPath = await resolveDsdImageSource({
        imageUrl: 'https://abc.supabase.co/storage/v1/object/public/patient-images/viejo.png',
        imagePath: 'paciente-7/subcarpeta/DSD_789.png',
        supabase: fakeSupabase,
    });
    assert.equal(calls[1].path, 'paciente-7/subcarpeta/DSD_789.png');
    assert.equal(fromPath.storagePath, 'paciente-7/subcarpeta/DSD_789.png');

    // Sin Supabase (o URL local) se usa la URL tal cual.
    const plain = await resolveDsdImageSource({ imageUrl: 'blob:http://localhost/abc' });
    assert.equal(plain.url, 'blob:http://localhost/abc');
    assert.equal(plain.usedStorage, false);

    // Error de firma => error claro; sin url => error.
    const failing = { storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: { message: 'denied' } }) }) } };
    await assert.rejects(
        () => resolveDsdImageSource({ imageUrl: 'https://abc.supabase.co/storage/v1/object/public/patient-images/p/x.png', supabase: failing }),
        /firmar/i
    );
    await assert.rejects(() => resolveDsdImageSource({ imageUrl: '', imagePath: null }), /ruta o URL válida/);
});

test('formatBytes', () => {
    assert.equal(formatBytes(0), '0 B');
    assert.equal(formatBytes(2048), '2.0 KB');
    assert.equal(formatBytes(2 * 1024 * 1024), '2.0 MB');
});

// ---------------------------------------------------------------------------
// Guardado real del diseño final (helper compartido)
// ---------------------------------------------------------------------------
test('dataUrlToBlob convierte un PNG data URL (base64) en Blob image/png', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]).toString('base64');
    const blob = dataUrlToBlob(`data:image/png;base64,${png}`);
    assert.equal(blob.type, 'image/png');
    assert.equal(blob.size, 8);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    assert.deepEqual(Array.from(bytes.slice(0, 4)), [0x89, 0x50, 0x4E, 0x47]);
    assert.throws(() => dataUrlToBlob('no-es-un-data-url'), /formato de imagen válido/);
    assert.throws(() => dataUrlToBlob(null), /formato de imagen válido/);
});

test('saveDsdDesignToGallery: sube PNG a Diseños Sonrisa, conserva fotos y proyecto, y solo guarda tras llamarse', async () => {
    const calls = { upload: [], save: [] };
    const fakeSupabase = {
        storage: {
            from(bucket) {
                return {
                    async upload(path, blob, options) {
                        calls.upload.push({ bucket, path, size: blob.size, type: blob.type, options });
                        return { error: null };
                    },
                    getPublicUrl(path) {
                        return { data: { publicUrl: `https://abc.supabase.co/storage/v1/object/public/${bucket}/${path}` } };
                    },
                };
            },
        },
    };
    const png = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]).toString('base64');
    const dataUrl = `data:image/png;base64,${png}`;
    const patient = {
        name: 'Paciente Prueba',
        images: [{ id: 'foto1', path: 'p1/foto1.jpg', folder: 'Fotos Clínicas' }],
        files: [{ id: 'foto1', path: 'p1/foto1.jpg' }, { id: 'pdf1', path: 'p1/receta.pdf' }],
        consents: [{ type: 'Consentimiento de imágenes', signed_at: '2026-12-01' }],
    };
    const projectImages = [{ id: 'foto1', path: 'p1/foto1.jpg', dsdSlot: 'frontal_sonrisa' }];
    const result = await saveDsdDesignToGallery({
        supabase: fakeSupabase,
        selectedPatientId: 'p1',
        patient,
        savePatientData: async (id, next) => { calls.save.push({ id, next }); },
        dataUrl,
        projectImages,
        currentImageId: 'foto1',
        labels: ['Frontal con sonrisa social'],
        now: 1_700_000_000_000,
    });
    assert.equal(result.ok, true);
    assert.equal(calls.upload.length, 1);
    assert.equal(calls.upload[0].bucket, 'patient-images');
    assert.equal(calls.upload[0].path, 'p1/DSD_1700000000000.png');
    assert.equal(calls.upload[0].type, 'image/png');
    assert.equal(calls.upload[0].options.contentType, 'image/png');
    assert.equal(calls.upload[0].options.upsert, false);
    assert.equal(result.entry.folder, 'Diseños Sonrisa');
    assert.equal(result.entry.category, 'DSD/Estética');
    assert.equal(result.entry.is_dsd, true);
    assert.equal(result.entry.path, 'p1/DSD_1700000000000.png');
    assert.equal(result.entry.size, 8);
    assert.equal(calls.save.length, 1);
    const saved = calls.save[0].next;
    assert.equal(calls.save[0].id, 'p1');
    assert.equal(saved.images[0].id, result.entry.id, 'el diseño se agrega primero a la galería');
    assert.equal(saved.images.length, 2);
    assert.equal(saved.images[1].id, 'foto1', 'las fotos existentes se conservan');
    assert.equal(saved.files.length, 3);
    assert.equal(saved.files[0].id, result.entry.id);
    assert.equal(saved.files.some((f) => f.id === 'pdf1'), true, 'otros archivos se conservan');
    assert.equal(saved.consents[0].signed_at, '2026-12-01', 'el resto de la ficha se preserva');
    assert.deepEqual(saved.dsdProject.projectImages, projectImages);
    assert.equal(saved.dsdProject.currentImageId, 'foto1');
    assert.deepEqual(saved.dsdProject.labels, ['Frontal con sonrisa social']);
    assert.equal(saved.dsdProject.updatedAt, new Date(1_700_000_000_000).toISOString());
    assert.equal(patient.images.length, 1, 'no muta el paciente original');

    // Errores: nunca lanza y no guarda la ficha si Storage falla.
    const failing = { storage: { from: () => ({ upload: async () => ({ error: { message: 'bucket caído' } }) }) } };
    const failed = await saveDsdDesignToGallery({
        supabase: failing, selectedPatientId: 'p1', patient, savePatientData: async () => { throw new Error('no debe llamarse'); }, dataUrl,
    });
    assert.equal(failed.ok, false);
    assert.match(failed.error, /bucket caído/);
    assert.equal((await saveDsdDesignToGallery({ supabase: null, dataUrl })).code, 'no_storage');
    assert.equal((await saveDsdDesignToGallery({ supabase: fakeSupabase, selectedPatientId: 'p1', savePatientData: async () => {}, dataUrl: '' })).code, 'empty_design');
});

// ---------------------------------------------------------------------------
// Garantías estáticas: subida real, sin toast optimista, sin auto-guardado
// ---------------------------------------------------------------------------
test('DSDTab: espera handleImageUpload, usa el resultado real y no muestra éxito antes de tiempo', () => {
    const tab = read('src/components/DSDTab.jsx');
    assert.match(tab, /await handleImageUpload\(file, \{ folder: DSD_UPLOAD_FOLDER, category: DSD_CATEGORY \}\)/);
    assert.match(tab, /const outcome = interpretUploadResult\(result\);/);
    assert.match(tab, /if \(!outcome\.ok\) \{/);
    assert.match(tab, /pendingUpload\.uploadError/);
    assert.match(tab, /uploadingSlot/);
    assert.doesNotMatch(tab, /Imagen subida\. Agrégala al proyecto/, 'ya no hay toast optimista');
    assert.doesNotMatch(tab, /activeFolder/, 'la galería DSD ya no depende de la carpeta activa global');
    assert.equal(DSD_UPLOAD_FOLDER, 'Fotos Clínicas');
    assert.match(tab, /DSD_UPLOAD_FOLDER, DSD_DESIGN_FOLDER, DSD_CATEGORY/);
    assert.match(tab, /accept=\{DSD_ACCEPT_ATTR\}/, 'input restringido a JPG/PNG/WEBP');
    assert.match(tab, /validateDsdFile\(file, slot\.id\)/);
});

test('DSDTab: elegir archivo solo prepara la revisión; subir/guardar exige confirmación explícita', () => {
    const tab = read('src/components/DSDTab.jsx');
    const selectStart = tab.indexOf('const handleFileSelected = async');
    const confirmStart = tab.indexOf('const confirmPendingUpload = async');
    assert.ok(selectStart > 0 && confirmStart > selectStart, 'ambas funciones existen');
    const selectBlock = tab.slice(selectStart, confirmStart);
    assert.doesNotMatch(selectBlock, /handleImageUpload|savePatientData|supabase\.storage/,
        'seleccionar una foto no sube ni guarda nada en la ficha');
    assert.match(selectBlock, /setPendingUpload\(/);
    assert.match(selectBlock, /validateDsdFile\(/);

    const confirmBlock = tab.slice(confirmStart, tab.indexOf('const cancelPendingUpload ='));
    assert.match(confirmBlock, /await handleImageUpload\(/);
    assert.match(confirmBlock, /await savePatientData\(selectedPatientId, nextPatient\)/);
    assert.match(confirmBlock, /prepareDsdEntry\(entry, slot\.id\)/);
    assert.match(confirmBlock, /files: updatedFiles/);
    assert.match(confirmBlock, /dsdProject: project/);
    assert.match(confirmBlock, /setActiveFolder\?\.\(DSD_UPLOAD_FOLDER\)/);
    assert.match(tab, /Confirmar y subir/);
    assert.match(tab, /Reintentar subida/);
});

test('DSDTab: guardar el diseño final pide confirmación y no usa auto-guardado optimista', () => {
    const tab = read('src/components/DSDTab.jsx');
    const requestStart = tab.indexOf('const requestSaveDesign = (dataUrl) =>');
    const confirmStart = tab.indexOf('const confirmSaveDesign = async');
    assert.ok(requestStart > 0 && confirmStart > requestStart, 'ambas funciones existen');
    const requestBlock = tab.slice(requestStart, confirmStart);
    assert.doesNotMatch(requestBlock, /savePatientData|supabase\.storage|fetch\(/,
        'requestSaveDesign solo abre la confirmación; no guarda');
    assert.match(requestBlock, /setSaveConfirm\(dataUrl\)/);

    const confirmBlock = tab.slice(confirmStart, tab.indexOf('const handleDownload = (dataUrl)'));
    assert.match(confirmBlock, /saveDsdDesignToGallery\(\{/);
    assert.match(confirmBlock, /bucket: STORAGE_BUCKET/);
    assert.match(confirmBlock, /folder: DSD_DESIGN_FOLDER/);
    assert.match(confirmBlock, /dataUrl: saveConfirm/);
    assert.match(confirmBlock, /if \(!result\.ok\) throw new Error/);
    assert.match(confirmBlock, /setActiveFolder\?\.\(DSD_DESIGN_FOLDER\)/);
    // El helper compartido hace la subida real y conserva el resto de la ficha.
    const util = read('src/utils/dsdImages.js');
    const helperBlock = util.slice(util.indexOf('export async function saveDsdDesignToGallery'));
    assert.match(helperBlock, /path: filePath/);
    assert.match(helperBlock, /is_dsd: true/);
    assert.match(helperBlock, /dsdProject: dsdProject && typeof dsdProject === 'object'/);
    assert.match(helperBlock, /images: \[newImage, \.\.\.\(Array\.isArray\(base\.images\)/);
    assert.match(helperBlock, /files: \[newImage, \.\.\.\(Array\.isArray\(base\.files\)/);
    assert.match(tab, /Confirmar y guardar/);
    assert.match(tab, /Aún no se ha guardado nada/);
    assert.match(tab, /Las fotos originales y el proyecto DSD no se modifican|fotos originales y el proyecto DSD no se modifican/);
});

test('DSDTab: quitar del proyecto no borra la foto clínica ni toca p.images/files', () => {
    const tab = read('src/components/DSDTab.jsx');
    const removeStart = tab.indexOf('const handleRemoveFromProject = async');
    const selectStart = tab.indexOf('const handleSelectImage = async');
    assert.ok(removeStart > 0 && selectStart > removeStart);
    const block = tab.slice(removeStart, selectStart);
    assert.match(block, /prevImages\.filter\(\(img\) => !sameId\(img\.id, imgId\)\)/);
    assert.doesNotMatch(block, /p\.images|base\.images|supabase\.storage/);
    assert.match(tab, /no borra la foto de la galería/);
});

test('DSDStudio: loader compartido con path firmado, reintento y sin revocar la URL remota', () => {
    const studio = read('src/components/DSDStudio.jsx');
    assert.match(studio, /import \{ loadDsdImage \} from '\.\.\/utils\/dsdImages'/);
    assert.match(studio, /loadDsdImage\(\{[\s\S]{0,220}imagePath[\s\S]{0,120}supabase: storageClient/);
    assert.doesNotMatch(studio, /revokeObjectURL\(urlToLoad\)/, 'bug: revocaba la URL remota/firmada en vez del objectURL');
    assert.match(studio, /supabase as defaultSupabase/, 'puede firmar aunque se abra desde la galería sin prop supabase');
    assert.match(studio, /setImageRetryKey\(\(key\) => key \+ 1\)/);
    assert.match(studio, /Reintentar carga/);
    assert.match(studio, /imagePath=\{imagePath\}/, 'pasa el path al asistente');
    assert.match(studio, /photoSlotLabel/);
    assert.match(studio, /Toda descarga debe llevar la banda de simulación/);
});

test('DSDAssistant: firma el path completo en vez de descargar solo el basename', () => {
    const assistant = read('src/components/DSDAssistant.jsx');
    assert.match(assistant, /import \{ loadDsdImage \} from '\.\.\/utils\/dsdImages'/);
    assert.match(assistant, /imagePath = null/);
    assert.match(assistant, /loadDsdImage\(\{[\s\S]{0,180}imagePath/);
    assert.doesNotMatch(assistant, /imageUrl\.split\('\/'\)\.pop\(\)/, 'bug: perdía el prefijo patientId/');
    assert.doesNotMatch(assistant, /\.download\(fileName\)/, 'bug: download por basename fallaba en bucket privado');
});

test('dsdImages: loadDsdImage revoca su objectURL y NO envía credentials include (CORS con ACAO *)', () => {
    const util = read('src/utils/dsdImages.js');
    const loadStart = util.indexOf('export async function loadDsdImage');
    assert.ok(loadStart > 0);
    const block = util.slice(loadStart, util.indexOf('export function formatBytes'));
    assert.match(block, /fetch\(url, \{ signal \}\)/);
    assert.doesNotMatch(util, /credentials:\s*'include'/, 'Storage responde ACAO:*; credentials include rompe la carga por CORS en Chrome');
    assert.match(block, /URL\.revokeObjectURL\(objectURL\)/);
    assert.doesNotMatch(block, /revokeObjectURL\(url\)/);
    // El helper de firma nunca usa download() ni el basename de la URL.
    const resolveBlock = util.slice(util.indexOf('export async function resolveDsdImageSource'), loadStart);
    assert.match(resolveBlock, /createSignedUrl\(storagePath, 300\)/);
    assert.doesNotMatch(resolveBlock, /\.download\(/);
});

test('integración: App devuelve la promesa de uploadPatientImage y uploadHandlers respeta folder/category', () => {
    const app = read('src/App.jsx');
    assert.match(app, /return uploadPatientImage\(file, \{[\s\S]{0,400}folder: options\.folder, category, savePatientData/,
        'el wrapper de App debe devolver el resultado y pasar folder/category');
    const upload = read('src/utils/uploadHandlers.js');
    assert.match(upload, /context\.folder \|\| activeFolder/, 'uploadPatientImage usa context.folder');
    assert.match(upload, /entry: single \? newEntries\[0\] : null/, 'devuelve entry para una foto única');
    assert.match(upload, /ok: true,/);
});
