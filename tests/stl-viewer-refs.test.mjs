import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

// Regresión P0: ocultar/mostrar/comparar modelos STL dispara clearAnnotations
// y el efecto de marcadores necesita estas refs en threeRef.current.
test('StlViewerModal expone measureGroup/markerGeo/markerMat/lineMat y el efecto tiene guarda', () => {
    const t = read('src/components/StlViewerModal.jsx');
    const block = t.match(/threeRef\.current = \{([\s\S]*?)\n\s*\};/);
    assert.ok(block, 'no se encontró el bloque threeRef.current');
    for (const name of ['measureGroup', 'markerGeo', 'markerMat', 'lineMat']) {
        assert.match(block[1], new RegExp('\\b' + name + '\\b'), `threeRef.current debe exponer ${name}`);
    }
    assert.match(t, /if \(!s \|\| !THREE \|\| !s\.measureGroup \|\| !s\.markerGeo \|\| !s\.markerMat \|\| !s\.lineMat\) return;/);
    // Las refs se crean antes de asignar threeRef.current y se limpian con dispose.
    assert.match(t, /const measureGroup = new THREE\.Group\(\)/);
    assert.match(t, /for \(const child of \[\.\.\.s\.measureGroup\.children\]\)/);
});
