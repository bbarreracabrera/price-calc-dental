import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    DSD_DEFAULT_INCISOR_HEIGHT_MM,
    DSD_CALIBRATION_UNCERTAINTY,
    DSD_CALIBRATION_METHODS,
    computeCalibration,
    buildFallbackCalibration,
    normalizeCalibration,
    pixelsToMm,
    mmToPixels,
    uncertaintyBandMm,
    formatMmWithUncertainty,
    lineLengthPx,
    describeCalibration,
} from '../src/utils/dsdCalibration.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('computeCalibration: px/mm desde una referencia de longitud conocida', () => {
    // Regla: 20 mm dibujados sobre 150 px → 7,5 px/mm.
    const cal = computeCalibration({ method: 'reference_line', knownLengthMm: 20, referencePixels: 150 });
    assert.ok(cal, 'computeCalibration debe devolver una calibración');
    near(cal.pixelsPerMM, 7.5);
    near(cal.mmPerPixel, 20 / 150);
    assert.equal(cal.method, 'reference_line');
    assert.equal(cal.knownLengthMm, 20);
    assert.equal(cal.referencePixels, 150);
    assert.equal(cal.uncertainty, DSD_CALIBRATION_UNCERTAINTY.reference_line);
    assert.ok(cal.id && cal.createdAt, 'lleva id y createdAt');
});

test('computeCalibration: método incisor y rechazo de entradas inválidas', () => {
    const cal = computeCalibration({ method: 'incisor', knownLengthMm: 10.5, referencePixels: 84, imageId: 'img_1' });
    assert.ok(cal);
    assert.equal(cal.method, 'incisor');
    assert.equal(cal.imageId, 'img_1');
    near(cal.pixelsPerMM, 84 / 10.5);
    assert.equal(cal.uncertainty, DSD_CALIBRATION_UNCERTAINTY.incisor);

    // método desconocido o fallback 'average' → null (el fallback se construye aparte)
    assert.equal(computeCalibration({ method: 'nope', knownLengthMm: 10, referencePixels: 100 }), null);
    assert.equal(computeCalibration({ method: 'average', knownLengthMm: 10.4, referencePixels: 100 }), null);
    // longitud fuera de rango plausible (1–120 mm), px no positivos, NaN
    assert.equal(computeCalibration({ method: 'reference_line', knownLengthMm: 0.5, referencePixels: 100 }), null);
    assert.equal(computeCalibration({ method: 'reference_line', knownLengthMm: 200, referencePixels: 100 }), null);
    assert.equal(computeCalibration({ method: 'reference_line', knownLengthMm: 20, referencePixels: 0 }), null);
    assert.equal(computeCalibration({ method: 'reference_line', knownLengthMm: NaN, referencePixels: 100 }), null);
    assert.equal(computeCalibration(), null);
});

test('fallback average: 10,4 mm y aviso de método no calibrado', () => {
    assert.equal(DSD_DEFAULT_INCISOR_HEIGHT_MM, 10.4);
    assert.equal(DSD_CALIBRATION_METHODS.average.fallback, true);
    assert.equal(DSD_CALIBRATION_METHODS.reference_line.fallback, false);
    assert.equal(DSD_CALIBRATION_METHODS.incisor.fallback, false);

    const cal = buildFallbackCalibration(104);
    assert.ok(cal);
    assert.equal(cal.method, 'average');
    near(cal.pixelsPerMM, 104 / 10.4);
    near(cal.mmPerPixel, 10.4 / 104);
    assert.equal(cal.uncertainty, DSD_CALIBRATION_UNCERTAINTY.average);
    assert.equal(buildFallbackCalibration(0), null);
    assert.equal(buildFallbackCalibration(NaN), null);

    // describeCalibration marca el fallback con aviso visible
    const desc = describeCalibration(cal);
    assert.equal(desc.active, true);
    assert.equal(desc.fallback, true);
    assert.ok(desc.warning && /estimaciones/.test(desc.warning));

    // sin calibración: describe en modo inactivo con aviso del 10,4 mm
    const none = describeCalibration(null);
    assert.equal(none.active, false);
    assert.equal(none.fallback, true);
    assert.ok(none.warning.includes('10,4'));
});

test('pixelsToMm y mmToPixels: conversión consistente con la escala', () => {
    const cal = computeCalibration({ method: 'reference_line', knownLengthMm: 20, referencePixels: 150 });
    near(pixelsToMm(150, cal), 20);
    near(pixelsToMm(75, cal), 10);
    near(mmToPixels(20, cal), 150);
    near(mmToPixels(10.5, cal), 78.75);
    // ida y vuelta
    near(pixelsToMm(mmToPixels(8.25, cal), cal), 8.25);
    // inválidos → null
    assert.equal(pixelsToMm(0, cal), null);
    assert.equal(pixelsToMm(-5, cal), null);
    assert.equal(pixelsToMm(100, null), null);
    assert.equal(pixelsToMm(100, {}), null);
    assert.equal(mmToPixels(0, cal), null);
    assert.equal(mmToPixels(100, null), null);
});

test('uncertaintyBandMm: banda ±u% según el método', () => {
    const calRef = computeCalibration({ method: 'reference_line', knownLengthMm: 20, referencePixels: 150 });
    const bandRef = uncertaintyBandMm(10, calRef);
    assert.equal(bandRef.mm, 10);
    assert.equal(bandRef.uncertainty, 0.03);
    assert.equal(bandRef.uncertaintyPct, 3);
    near(bandRef.lowMm, 10 * 0.97);
    near(bandRef.highMm, 10 * 1.03);

    // fallback average: ±9 %
    const calAvg = buildFallbackCalibration(104);
    const bandAvg = uncertaintyBandMm(10.4, calAvg);
    assert.equal(bandAvg.uncertaintyPct, 9);
    near(bandAvg.lowMm, 10.4 * 0.91);
    near(bandAvg.highMm, 10.4 * 1.09);

    // inválidos → null
    assert.equal(uncertaintyBandMm(0, calRef), null);
    assert.equal(uncertaintyBandMm(-1, calRef), null);
    assert.equal(uncertaintyBandMm(10, null), null);
    assert.equal(uncertaintyBandMm(10, {}), null);
});

test('formatMmWithUncertainty: texto con banda en formato es-CL', () => {
    const calRef = computeCalibration({ method: 'reference_line', knownLengthMm: 20, referencePixels: 150 });
    const text = formatMmWithUncertainty(10, calRef);
    assert.ok(text, 'debe devolver texto formateado');
    assert.match(text, /^10,0 mm \(±3%: 9,7–10,3\)$/);

    const calAvg = buildFallbackCalibration(104);
    const textAvg = formatMmWithUncertainty(10.4, calAvg);
    assert.match(textAvg, /^10,4 mm \(±9%: 9,5–11,3\)$/);

    assert.equal(formatMmWithUncertainty(10, null), null);
    assert.equal(formatMmWithUncertainty(NaN, calRef), null);
});

test('normalizeCalibration: forma nueva y legada (pixelPerMM suelto) sin pérdida', () => {
    // Forma nueva completa
    const fresh = computeCalibration({ method: 'reference_line', knownLengthMm: 20, referencePixels: 150 });
    const same = normalizeCalibration(fresh);
    assert.equal(same.method, 'reference_line');
    near(same.pixelsPerMM, 7.5);
    near(same.mmPerPixel, 20 / 150);
    assert.equal(same.knownLengthMm, 20);
    assert.equal(same.referencePixels, 150);
    assert.equal(same.id, fresh.id);

    // Legada: solo pixelPerMM (singular) del promedio de 10,4 mm
    const legacy = normalizeCalibration({ pixelPerMM: 10 });
    assert.ok(legacy);
    assert.equal(legacy.method, 'average');
    near(legacy.pixelsPerMM, 10);
    near(legacy.mmPerPixel, 0.1);
    assert.equal(legacy.knownLengthMm, 10.4);
    assert.equal(legacy.referencePixels, null);
    assert.equal(legacy.uncertainty, DSD_CALIBRATION_UNCERTAINTY.average);
    assert.ok(legacy.id.startsWith('cal_legacy_'));

    // Legada con pixelsPerMM plural y método desconocido → degrada a average
    const legacy2 = normalizeCalibration({ pixelsPerMM: 8, method: 'desconocido', createdAt: '2024-01-01T00:00:00.000Z' });
    assert.equal(legacy2.method, 'average');
    assert.equal(legacy2.createdAt, '2024-01-01T00:00:00.000Z');
    assert.equal(legacy2.uncertainty, DSD_CALIBRATION_UNCERTAINTY.average);

    // Escala inválida o vacío → null
    assert.equal(normalizeCalibration(null), null);
    assert.equal(normalizeCalibration('texto'), null);
    assert.equal(normalizeCalibration({ pixelsPerMM: -2 }), null);
    assert.equal(normalizeCalibration({}), null);
});

test('lineLengthPx: longitud de la línea de calibración (dos puntos)', () => {
    near(lineLengthPx({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
    near(lineLengthPx({ x: 10, y: 10 }, { x: 160, y: 10 }), 150);
    assert.equal(lineLengthPx(null, { x: 1, y: 1 }), null);
    assert.equal(lineLengthPx({ x: 1, y: 1 }, null), null);
    assert.equal(lineLengthPx({ x: NaN, y: 1 }, { x: 2, y: 2 }), null);
});
