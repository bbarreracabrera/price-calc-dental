// tests/retention-cron.test.mjs — C5: retención mensual (Ley 21.719 + Decreto 41)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const read = (p) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', p), 'utf8');

test('retention_review solo cuenta y registra; el cron mensual queda programado', () => {
    const m = read('supabase/migrations/20261221220000_retention_review.sql');
    assert.match(m, /SECURITY DEFINER/);
    assert.match(m, /RETENTION_REVIEW/);
    assert.match(m, /PENDIENTE_DUENO/, 'la decisión de eliminar/bloquear queda pendiente del dueño');
    assert.doesNotMatch(m, /DELETE FROM public\.patients/, 'el job NUNCA borra pacientes');
    assert.doesNotMatch(m, /UPDATE public\.patients/, 'ni siquiera toca filas de patients (solo SELECT)');
    assert.match(m, /cron\.schedule\(\s*'retention-review'/);
    assert.match(m, /'0 7 2 \* \*'/, 'programación mensual (día 2, 07:00 UTC)');
    assert.match(m, /REVOKE ALL ON FUNCTION public\.retention_review\(\) FROM PUBLIC, anon, authenticated/);
});
