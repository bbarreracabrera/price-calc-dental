// tests/arco-export.test.mjs — C3: export ARCO de datos del paciente
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const read = (p) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', p), 'utf8');

test('la Edge Function patient-data-export reúne todo el dato del paciente', () => {
    const src = read('supabase/functions/patient-data-export/index.ts');
    assert.match(src, /auth\.getUser/, 'JWT obligatorio');
    assert.match(src, /paciente fuera del tenant/, 'solo dueño del tenant o miembro del equipo');
    for (const tabla of ['patient_consents', 'appointments', 'financials', 'lab_works']) {
        assert.ok(src.includes(`"${tabla}"`) || src.includes(`'${tabla}'`) || src.includes(`from("${tabla}")`), `debe exportar ${tabla}`);
    }
    assert.match(src, /patients"/, 'debe incluir la ficha (patients.data)');
    assert.match(src, /\.list\(/, 'lista los archivos del bucket…');
    assert.doesNotMatch(src, /\.download\(/, '…sin descargar los objetos');
    assert.match(src, /ARCO_EXPORT/, 'registra el ejercicio del derecho en audit_logs');
    assert.match(src, /Content-Disposition/, 'respuesta descargable');
});

test('PatientPersonalTab expone el botón "Exportar datos (ARCO)"', () => {
    const src = read('src/components/PatientPersonalTab.jsx');
    assert.match(src, /Exportar datos \(ARCO\)/);
    assert.match(src, /patient-data-export/);
    assert.match(src, /arco_.*\.json|arco_\$\{/, 'descarga el JSON con nombre identificable');
});
