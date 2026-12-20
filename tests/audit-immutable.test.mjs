// tests/audit-immutable.test.mjs — C2: audit_logs append-only (Decreto 41 arts. 8-9)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const read = (p) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', p), 'utf8');

test('audit_logs es append-only: trigger rechaza UPDATE/DELETE/TRUNCATE salvo service_role', () => {
    const m = read('supabase/migrations/20261221200000_audit_logs_immutable.sql');
    assert.match(m, /BEFORE UPDATE OR DELETE ON public\.audit_logs/);
    assert.match(m, /BEFORE TRUNCATE ON public\.audit_logs/);
    assert.match(m, /AUDIT_LOG_INMUTABLE/);
    assert.match(m, /auth\.role\(\) = 'service_role'/, 'service_role y master quedan exceptuados (corrección documentada)');
    assert.match(m, /REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public\.audit_logs FROM anon, authenticated/);
    assert.doesNotMatch(m, /BEFORE INSERT/, 'la inserción debe seguir operativa (RPC/edge)');
});
