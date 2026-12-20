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
