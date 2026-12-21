// tests/representative-minor.test.mjs — C4: representante legal de menores
// (Ley 20.584; 19.628 art. 16 quáter)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const read = (p) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', p), 'utf8');

test('patient_consents guarda al representante legal y la RPC lo acepta', () => {
    const m = read('supabase/migrations/20261221210000_patient_consents_representative.sql');
    assert.match(m, /ADD COLUMN IF NOT EXISTS representative jsonb/);
    assert.match(m, /p_representative jsonb default null/, 'parámetro nuevo al final: firma compatible');
    assert.match(m, /representante_incompleto/, 'RPC rechaza representante a medias');
    assert.match(m, /'verificado'\)::boolean is not true/, 'la RPC exige verificado=true');
    assert.match(m, /DROP FUNCTION IF EXISTS public\.record_patient_consent\(text, text, text, text, text, timestamptz, text, text\)/,
        'la firma antigua de 8 args se elimina: no puede quedar una vía sin representante');
    assert.match(m, /grant execute on function public\.record_patient_consent\(text, text, text, text, text, timestamptz, text, text, jsonb\) to authenticated/);
});

test('PatientConsentTab exige representante si el paciente es menor de edad', () => {
    const src = read('src/components/PatientConsentTab.jsx');
    assert.match(src, /calcularEdad|requiresRepresentative|esMenor/i, 'debe detectar minoría de edad (o flag manual)');
    assert.match(src, /representante/i);
    assert.match(src, /representative:\s*\{/, 'envía representative al registro server-side');
    assert.match(src, /verificado/, 'exige la verificación del parentesco antes de firmar');
});

test('la Edge Function consent-register reenvía el representante a la RPC', () => {
    const src = read('supabase/functions/consent-register/index.ts');
    assert.match(src, /p_representative/);
});
