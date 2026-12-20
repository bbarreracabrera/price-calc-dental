import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
    calculateREDProportion,
    calculateGoldenProportion,
    calculatePDI,
    calculateSmileCurve,
    calculateToothBoxes,
    generateProportionReport,
} from '../src/utils/dsdProportions.js';
import { getToothShapeType } from '../src/utils/dsdFdi.js';
import { getAllSmileStyles, generateStylePresentation } from '../src/utils/smileStyles.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const near = (a, b, eps = 0.001) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('RED: razón recurrente real y sin factor 6 (central 8 mm -> lateral 5,76 mm)', () => {
    const red = calculateREDProportion(8);
    assert.equal(red.central.width, 8);
    near(red.lateral.width, 5.76);
    near(red.canine.width, 4.1472);
    assert.ok(red.central.width < 18.24);
    assert.equal(red.molar2.width > 0 && red.molar2.width < red.molar1.width, true);
});

test('Golden: central:lateral y lateral:canino usan 1,618', () => {
    const g = calculateGoldenProportion(8);
    near(g.central.width / g.lateral.width, 1.618, 0.002);
    near(g.lateral.width / g.canine.width, 1.618, 0.002);
    assert.ok(g.canine.width < g.lateral.width);
});

test('PDI y cajas: usan el ancho del central sin multiplicar por 6', () => {
    near(calculatePDI(8, 0.8).height, 10);
    const boxes = calculateToothBoxes({
        midlineX: 300, toothStartY: 200, toothHeight: 180,
        proportionTheory: 'PDI', referenceWidth: 8, pixelPerMM: 10, pdiRatio: 0.8,
    });
    const central = boxes.find(b => b.id === 11);
    const lateral = boxes.find(b => b.id === 12);
    assert.ok(central);
    near(central.width, 80);
    near(central.height, 100);
    near(lateral.width, 57.6);
    assert.ok(central.width < 100, 'el central no debe medir 182,4 px');
});

test('RED cajas: central 8 mm a 10 px/mm = 80 px (no 182,4 px)', () => {
    const boxes = calculateToothBoxes({
        midlineX: 300, toothStartY: 200, toothHeight: 180,
        proportionTheory: 'RED', referenceWidth: 8, pixelPerMM: 10,
    });
    near(boxes.find(b => b.id === 11).width, 80);
    near(boxes.find(b => b.id === 22).width, 57.6);
});

test('curva de sonrisa: el centro queda más abajo que las comisuras (no invertida)', () => {
    const pts = calculateSmileCurve(1000, 600, 0.5, 0.65);
    const mid = pts[Math.floor(pts.length / 2)];
    assert.ok(mid.y > pts[0].y);
    assert.ok(mid.y > pts[pts.length - 1].y);
});

test('mapeo FDI explícito de formas dentales', () => {
    assert.equal(getToothShapeType(11), 'central');
    assert.equal(getToothShapeType(21), 'central');
    assert.equal(getToothShapeType(12), 'lateral');
    assert.equal(getToothShapeType(22), 'lateral');
    assert.equal(getToothShapeType(13), 'canine');
    assert.equal(getToothShapeType(23), 'canine');
    assert.equal(getToothShapeType(14), 'premolar');
    assert.equal(getToothShapeType(15), 'premolar');
    assert.equal(getToothShapeType(24), 'premolar');
    assert.equal(getToothShapeType(16), 'molar');
    assert.equal(getToothShapeType(18), 'molar');
    assert.equal(getToothShapeType(28), 'molar');
});

test('reporte de proporciones usa lenguaje neutral y sin claims universales', () => {
    for (const theory of ['RED', 'GOLDEN', 'CHU', 'PDI']) {
        const report = generateProportionReport({ proportionTheory: theory });
        const text = [report.description, ...(report.advantages || []), report.clinical_use].join(' ');
        assert.doesNotMatch(text, /Universalmente reconocida|Ideal para|femenino|juvenil|Basada en datos clínicos reales|Recomendada para la mayoría de casos/);
    }
});

test('presentación DSD: sin personalidad/beneficios, con disclaimer y sin descripciones de marketing', () => {
    const styles = getAllSmileStyles();
    assert.ok(styles.length > 0);
    for (const style of styles) {
        const p = generateStylePresentation(style.id);
        assert.ok(p);
        assert.equal(p.personality, null);
        assert.deepEqual(p.benefits, []);
        assert.equal(p.idealFor, '');
        assert.match(p.disclaimer, /Simulación 2D/);
        assert.doesNotMatch(p.description, /personalidad|ideal|juvenil|femenin|beneficio|universal/i);
    }
    const ui = readFileSync(join(root, 'src/components/DSDPresentationMode.jsx'), 'utf8');
    assert.match(ui, /presentation\.disclaimer/);
    assert.doesNotMatch(ui, /Personalidad Asociada|Beneficios de Este Diseño|Ideal Para/);
    const studio = readFileSync(join(root, 'src/components/DSDStudio.jsx'), 'utf8');
    assert.match(studio, /SIMULACIÓN 2D · Guía editable · No predice el resultado clínico/);
    assert.match(studio, /getExportDataUrl/);
    assert.match(studio, /onSave\(getExportDataUrl\(\)\)/);
});
