import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('índice de citas distingue profesional y conserva anti doble-booking', () => {
    const mig = read('supabase/migrations/20261220120000_appointment_slot_by_dentist.sql');
    assert.match(mig, /DROP INDEX IF EXISTS public\.uq_appointments_slot_activo/);
    assert.match(mig, /CREATE UNIQUE INDEX uq_appointments_slot_activo/);
    assert.match(mig, /\(data->>'dentist_email'\)|data->>'dentist_email'/);
    assert.match(mig, /NULLIF\(data->>'dentist_name', ''\)/);
    assert.match(mig, /COALESCE\(data->>'status', 'agendado'\) NOT IN \('cancelado', 'rechazado'\)/);
    assert.match(mig, /HAVING count\(\*\) > 1/);
    assert.match(mig, /RAISE EXCEPTION/);
    assert.match(mig, /CREATE OR REPLACE VIEW public\.public_appointments_availability AS\s+SELECT DISTINCT/);
    assert.match(mig, /GRANT SELECT ON public\.public_appointments_availability TO anon/);
});

test('el conflicto de cliente ya compara por profesional y solapamiento', () => {
    const auto = read('src/utils/appointmentAutomation.js');
    assert.match(auto, /a\.dentist_email === newAppt\.dentist_email/);
    assert.match(auto, /start < toMin\(a\.time\) \+ \(Number\(a\.duration\) \|\| 60\)/);
});

test('RPC server-side de conflictos: profesional, solapamiento parcial y acceso solo service_role', () => {
    const mig = read('supabase/migrations/20261220140000_appointment_conflict_rpc.sql');
    assert.match(mig, /create or replace function public\.find_appointment_conflicts/);
    assert.match(mig, /p_match_all_dentists boolean default false/);
    assert.match(mig, /coalesce\(a\.data->>'dentist_email', ''\) = coalesce\(p_dentist_email, ''\)/);
    assert.match(mig, /public\.appointment_minutes\(p_time\)\s*< public\.appointment_minutes\(a\.data->>'time'\)/);
    assert.match(mig, /greatest\(coalesce\(p_duration, 60\), 1\)/);
    assert.match(mig, /revoke all on function public\.find_appointment_conflicts[\s\S]{0,300}from anon, authenticated/);
    assert.match(mig, /grant execute on function public\.find_appointment_conflicts[\s\S]{0,200}to service_role/);
});

test('create-booking usa la RPC de conflictos como reserva pública (todos los profesionales)', () => {
    const fn = read('supabase/functions/create-booking/index.ts');
    assert.match(fn, /supabase\.rpc\('find_appointment_conflicts'/);
    assert.match(fn, /p_match_all_dentists:\s*true/);
    assert.match(fn, /p_dentist_email:\s*null/);
    assert.match(fn, /Array\.isArray\(collisions\) && collisions\.length > 0/);
    assert.doesNotMatch(fn, /\.eq\('data->>date', date\)[\s\S]{0,200}limit\(2000\)/);
});
