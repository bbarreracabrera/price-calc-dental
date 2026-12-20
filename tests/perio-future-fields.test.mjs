import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('updatePerio preserva campos desconocidos y agrega note/prognosis', () => {
    const chart = read('src/components/PerioChart.jsx');
    const fn = chart.slice(chart.indexOf('function updatePerio('), chart.indexOf('function toggleImplant('));
    assert.match(fn, /const base = \{\s*\.\.\.existing,/);
    assert.match(fn, /note: existing\.note \|\| ''/);
    assert.match(fn, /prognosis: existing\.prognosis \|\| ''/);
    assert.match(fn, /\[n\]: updated/);
});

test('PerioTab permite editar nota y pronóstico por pieza y los persiste', () => {
    const tab = read('src/components/PerioTab.jsx');
    assert.match(tab, /useState\(TEETH_UPPER\[0\]\)/);
    assert.match(tab, /\[perioNoteTooth\]: \{ \.\.\.existing, note: perioNote\.trim\(\), prognosis: perioPrognosis \}/);
    assert.match(tab, /PERIO_NOTE_SAVE/);
    assert.match(tab, /Nota y pronóstico por pieza/);
    assert.match(tab, /<option value="favorable">Favorable<\/option>/);
    assert.match(tab, /no se agrega fila de placa/);
});
