import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveRaoTemplate } from '../src/features/odontogram/anatomy/rao/mapping.js';

test('RAO: permanentes por cuadrante, espejo y oclusal', () => {
    assert.deepEqual(resolveRaoTemplate(11), { fdi: 11, template: '11', occlusalTemplate: null, mirror: false, dentition: 'permanente' });
    assert.equal(resolveRaoTemplate(21).template, '11');
    assert.equal(resolveRaoTemplate(21).mirror, true);
    assert.equal(resolveRaoTemplate(31).template, '31');
    assert.equal(resolveRaoTemplate(41).template, '31');
    assert.equal(resolveRaoTemplate(41).mirror, true);
    assert.equal(resolveRaoTemplate(16).occlusalTemplate, '16_occl');
    assert.equal(resolveRaoTemplate(26).occlusalTemplate, '16_occl');
    assert.equal(resolveRaoTemplate(26).mirror, true);
    assert.equal(resolveRaoTemplate(36).occlusalTemplate, '36_occl');
    assert.equal(resolveRaoTemplate(46).occlusalTemplate, '36_occl');
    assert.equal(resolveRaoTemplate(46).mirror, true);
    assert.equal(resolveRaoTemplate(14).occlusalTemplate, '14_occl');
    assert.equal(resolveRaoTemplate(11).occlusalTemplate, null);
});

test('RAO: temporales y piezas inválidas', () => {
    assert.equal(resolveRaoTemplate(51).template, '51');
    assert.equal(resolveRaoTemplate(61).template, '51');
    assert.equal(resolveRaoTemplate(61).mirror, true);
    assert.equal(resolveRaoTemplate(71).template, '71');
    assert.equal(resolveRaoTemplate(81).template, '71');
    assert.equal(resolveRaoTemplate(55).occlusalTemplate, '55_occl');
    assert.equal(resolveRaoTemplate(65).occlusalTemplate, '55_occl');
    assert.equal(resolveRaoTemplate(84).template, '74');
    assert.equal(resolveRaoTemplate(84).occlusalTemplate, '74_occl');
    for (const bad of [19, 20, 29, 39, 40, 56, 60, 86, 99, 'x', null]) {
        assert.equal(resolveRaoTemplate(bad), null, String(bad));
    }
});
