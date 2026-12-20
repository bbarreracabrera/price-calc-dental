import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('CxC atómico: ledger, RLS, RPC con FOR UPDATE y grants mínimos', () => {
    const sql = read('supabase/migrations/20261220003000_cxc_atomic_ledger.sql');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.cxc_payment_links/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.cxc_mp_payments/);
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
    assert.match(sql, /FOR SELECT TO authenticated/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.cxc_append_manual_abono/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.cxc_mark_abonos_boleta/);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.cxc_register_mp_payment/);
    // Toda mutación debe bloquear la fila de la cuenta antes de escribir.
    assert.equal((sql.match(/FOR UPDATE;/g) || []).length >= 3, true);
    assert.match(sql, /REVOKE ALL ON FUNCTION public\.cxc_register_mp_payment[\s\S]*?authenticated/);
    assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.cxc_register_mp_payment[\s\S]*?TO service_role/);
    assert.match(sql, /mp_payment_id text PRIMARY KEY/);
    assert.match(sql, /'mp_' \|\| p_mp_payment_id/);
});

test('Abono manual y boleta usan RPC atómica, no upsert del JSONB completo', () => {
    const abono = read('src/components/AbonoModal.jsx');
    assert.match(abono, /supabase\.rpc\('cxc_append_manual_abono'/);
    assert.doesNotMatch(abono, /saveToSupabase\('financials'/);

    const boleta = read('src/components/BoletaAssistantModal.jsx');
    assert.match(boleta, /supabase\.rpc\('cxc_mark_abonos_boleta'/);
    assert.doesNotMatch(boleta, /\.from\('financials'\)[\s\S]{0,120}\.update\(/);

    const finance = read('src/components/FinanceCenter.jsx');
    assert.match(finance, /abonoIds: pendientes\[0\]\.p\.id/);
    assert.match(finance, /abonoIds: pendientes\.map\(x => x\.p\.id\)/);
});

test('fix legacy: registro sin abonos en payments puede marcarse boleta emitida', () => {
    const fix = read('supabase/migrations/20261220004500_cxc_boleta_legacy_fix.sql');
    assert.match(fix, /jsonb_array_length\(v_new\) = 0\) OR NOT EXISTS/);
    assert.match(fix, /CREATE OR REPLACE FUNCTION public\.cxc_mark_abonos_boleta/);
});
