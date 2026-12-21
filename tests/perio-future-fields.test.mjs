import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { normalizePerioTooth, updatePatientPerioTooth } from '../src/utils/perioData.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

// E1: las aserciones estáticas originales apuntaban a la reconstrucción manual
// de `base` dentro de updatePerio. Ahora la escritura pasa por el adaptador
// puro (src/utils/perioData.js); se conserva la cobertura con contrato +
// comportamiento (los casos completos viven en tests/perio-e1.test.mjs).
test('updatePerio delega en el adaptador y preserva note/prognosis y claves desconocidas', () => {
    const chart = read('src/components/PerioChart.jsx');
    assert.match(chart, /from '\.\.\/utils\/perioData'/);
    const fn = chart.slice(chart.indexOf('function updatePerio('), chart.indexOf('function toggleImplant('));
    assert.match(fn, /updatePatientPerioTooth\(patient, n, updateFn\)/);
    assert.match(fn, /savePatientData\(selectedPatientId, nextPatient\)/);
    assert.doesNotMatch(fn, /const base = \{/);

    const paciente = {
        clinical: {
            perio: {
                '16': {
                    pd_v: ['3', '2', '1'],
                    note: 'nota previa',
                    prognosis: 'favorable',
                    furcationSites: { v: 2 },
                    campoFuturo: { version: 9 },
                },
            },
            perioHistory: [{ id: 's1', perio: { '16': { note: 'nota histórica' } } }],
        },
    };
    const next = updatePatientPerioTooth(paciente, '16', (d) => ({
        ...d,
        pd_v: ['4', d.pd_v[1], d.pd_v[2]],
    }));
    assert.equal(next.clinical.perio['16'].note, 'nota previa');
    assert.equal(next.clinical.perio['16'].prognosis, 'favorable');
    assert.deepEqual(next.clinical.perio['16'].furcationSites, { v: 2 });
    assert.deepEqual(next.clinical.perio['16'].campoFuturo, { version: 9 });
    // La escritura conserva los strings crudos de los sitios no editados; la
    // vista normalizada los interpreta como números sin persistir la conversión.
    assert.deepEqual(next.clinical.perio['16'].pd_v, ['4', '2', '1']);
    assert.deepEqual(normalizePerioTooth(next.clinical.perio['16']).pd_v, [4, 2, 1]);
    // E2: el sello sube a 3 (aditivo; las versiones futuras nunca degradan).
    assert.equal(next.clinical.perio['16'].schemaVersion, 3);
    assert.deepEqual(next.clinical.perioHistory, paciente.clinical.perioHistory);
    assert.equal(paciente.clinical.perio['16'].pd_v[0], '3'); // no muta el original
});

test('PerioTab permite editar nota y pronóstico por pieza y los persiste vía adaptador', () => {
    const tab = read('src/components/PerioTab.jsx');
    assert.match(tab, /useState\(TEETH_UPPER\[0\]\)/);
    assert.match(tab, /const freshPatient = getPatient\(selectedPatientId\)/);
    assert.match(tab, /updatePatientPerioTooth\(freshPatient, activeNoteTooth/);
    assert.match(tab, /note: perioNote\.trim\(\),/);
    assert.match(tab, /prognosis: perioPrognosis/);
    assert.match(tab, /PERIO_NOTE_SAVE/);
    assert.match(tab, /Nota y pronóstico por pieza/);
    assert.match(tab, /<option value="favorable">Favorable<\/option>/);
    assert.match(tab, /<option value="reservado">Reservado<\/option>/);
    assert.match(tab, /<option value="desfavorable">Desfavorable<\/option>/);
    assert.match(tab, /no se agrega fila de placa/);
    // La nota por pieza del snapshot se lee con el adaptador (no se pierde en historial).
    assert.match(tab, /getSnapshotNoteSummary\(snap\)/);
});
