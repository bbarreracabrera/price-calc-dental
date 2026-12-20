import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { FACE_COLOR_LEGEND } from '../src/utils/toothLegend.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('odontograma: dientes más grandes y caras con bordes visibles', () => {
    const tab = read('src/components/OdontogramTab.jsx');
    assert.match(tab, /size=\{52\}/);
    assert.match(tab, /flex shrink-0 flex-col items-center/);
    assert.match(tab, /opacity-70 group-hover:opacity-100/);
    const tooth = read('src/components/ToothSystem.jsx');
    assert.match(tooth, /stroke="#8A7F74"[\s\S]{0,80}strokeWidth=\{2\}/);
    assert.match(tooth, /#D3A9A066/);
});

test('leyenda de colores y orientación de caras visible en odontograma', () => {
    assert.ok(FACE_COLOR_LEGEND.length >= 4);
    assert.deepEqual(FACE_COLOR_LEGEND.map(f => f.key), ['caries', 'filled', 'sealant', 'veneer']);
    for (const f of FACE_COLOR_LEGEND) {
        assert.match(f.label, /\w/);
        assert.match(f.color, /^#[0-9a-f]{6}$/i);
    }
    const tab = read('src/components/OdontogramTab.jsx');
    assert.match(tab, /FACE_COLOR_LEGEND\.map/);
    assert.match(tab, /Superior: V = vestibular, P = palatino/);
});
