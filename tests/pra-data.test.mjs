import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('PRA lee dientes perdidos desde clinical.teeth (status string o array) y mantiene fallback legado', () => {
    const t = read('src/components/PRATab.jsx');
    assert.match(t, /const teethSource = clinical\.teeth \|\| clinical\.odontogram \|\| \{\}/);
    assert.match(t, /status === 'missing'/);
    assert.match(t, /Array\.isArray\(status\) && status\.includes\('missing'\)/);
});
