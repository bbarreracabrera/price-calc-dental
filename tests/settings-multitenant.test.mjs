/**
 * task-48 — settings multi-tenant (Ola 2).
 *
 * QA E2E: una clínica nueva no podía persistir `settings` porque la PK era
 * sólo `id` (fila 'general' única) y `saveToSupabase` hacía upsert sin
 * onConflict: PostgREST intentaba ON CONFLICT (id) => UPDATE de la fila de
 * otra clínica => RLS 403 => Modo Offline.
 *
 * Estos tests son estáticos (no requieren red, Deno ni Supabase):
 *  - Migración: PK (id, admin_email), validaciones NULL/duplicados, idempotencia,
 *    sin UPDATE/DELETE de datos, sin tocar RLS/policies/triggers/vistas.
 *  - Frontend: onConflict:'id,admin_email' SÓLO para settings en saveToSupabase
 *    y en el replay offline; markLabAsAccepted acotado por id+admin_email;
 *    MasterPanel filtra id='general'; useClinicData ya filtra por tenant.
 *  - Escritores de settings pasan por saveToSupabase (sin upserts directos).
 *
 * La prueba SQL real con rollback vive en
 * analysis/settings-multitenant-run-live.mjs (runner) +
 * analysis/settings-multitenant-live-test.sql; evidencia en
 * analysis/settings-multitenant-live-evidence.json. No se ejecuta aquí.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

function sliceBetween(src, startMarker, endMarker) {
    const start = src.indexOf(startMarker);
    assert.ok(start >= 0, `no se encontró el marcador: ${startMarker}`);
    const end = src.indexOf(endMarker, start + startMarker.length);
    assert.ok(end > start, `no se encontró el marcador final: ${endMarker}`);
    return src.slice(start, end);
}

function migrationFile() {
    const dir = join(root, 'supabase', 'migrations');
    const files = readdirSync(dir).filter((f) => /^20261220\d*_settings_multitenant\.sql$/.test(f));
    assert.equal(files.length, 1, 'debe existir exactamente una migración 20261220*_settings_multitenant.sql');
    return { name: files[0], path: join('supabase', 'migrations', files[0]), src: read(join('supabase', 'migrations', files[0])) };
}

// ---------------------------------------------------------------------------
// 1. Migración settings multi-tenant
// ---------------------------------------------------------------------------

test('migración: existe, cambia PK a (id, admin_email), agrega índice y es idempotente', () => {
    const { src } = migrationFile();
    assert.match(src, /PRIMARY KEY \(id, admin_email\)/);
    assert.match(src, /ALTER COLUMN admin_email SET NOT NULL/);
    assert.match(src, /DROP CONSTRAINT/);
    assert.match(src, /ADD CONSTRAINT settings_pkey PRIMARY KEY \(id, admin_email\)/);
    assert.match(src, /CREATE INDEX IF NOT EXISTS idx_settings_admin_email ON public\.settings \(admin_email\)/);
    // Idempotencia: detecta PK ya compuesta (en cualquier orden) y retorna sin DDL.
    assert.match(src, /pg_constraint/);
    assert.match(src, /array_length\(v_pk_cols, 1\) = 2/);
    assert.match(src, /ARRAY\['admin_email', 'id'\]|ARRAY\['id', 'admin_email'\]/);
    assert.match(src, /RETURN;/);
    assert.match(src, /ya tiene PK compuesta/);
    // Sólo migra desde la PK legada (id); otra PK aborta.
    assert.match(src, /v_pk_cols\[1\] <> 'id'/);
    assert.match(src, /PK inesperada/);
});

test('migración: valida NULL/vacío y duplicados antes del DDL y aborta con excepción clara', () => {
    const { src } = migrationFile();
    assert.match(src, /admin_email IS NULL OR btrim\(admin_email\) = ''/);
    assert.match(src, /HAVING count\(\*\) > 1/);
    assert.match(src, /RAISE EXCEPTION 'settings: % de % fila\(s\) tienen admin_email NULL o vacío/);
    assert.match(src, /RAISE EXCEPTION 'settings: % combinación\(es\) \(id, admin_email\) duplicada/);
    // Las validaciones (RAISE) van antes del primer ALTER TABLE.
    const firstAlter = src.indexOf('ALTER TABLE public.settings ALTER COLUMN admin_email SET NOT NULL');
    assert.ok(firstAlter > 0);
    assert.ok(src.indexOf('admin_email IS NULL OR btrim') < firstAlter);
    assert.ok(src.indexOf('HAVING count(*) > 1') < firstAlter);
    // No se inventa admin_email: no hay UPDATE de settings en la migración.
    assert.doesNotMatch(src, /^\s*UPDATE\s+public\.settings/im);
    assert.doesNotMatch(src, /^\s*DELETE\s+FROM\s+public\.settings/im);
});

test('migración: no toca datos, RLS, policies, triggers ni vistas', () => {
    const { src } = migrationFile();
    // No DML destructivo ni cambios de datos.
    assert.doesNotMatch(src, /^\s*(UPDATE|DELETE|TRUNCATE)\b/im);
    assert.doesNotMatch(src, /DROP TABLE|DROP SCHEMA/i);
    // No RLS/policies.
    assert.doesNotMatch(src, /(CREATE|ALTER|DROP)\s+POLICY/i);
    assert.doesNotMatch(src, /ROW LEVEL SECURITY/i);
    assert.doesNotMatch(src, /DISABLE\s+ROW LEVEL SECURITY/i);
    // No toca trigger/función de tokens MP ni las vistas dependientes.
    assert.doesNotMatch(src, /DROP\s+TRIGGER|DROP\s+FUNCTION|ALTER\s+TRIGGER/i);
    assert.doesNotMatch(src, /(DROP|CREATE|ALTER)\s+(OR\s+REPLACE\s+)?VIEW/i);
    // No transaction control (el runner/CLI envuelve la transacción).
    assert.doesNotMatch(src, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
});

// ---------------------------------------------------------------------------
// 2. saveToSupabase: onConflict sólo para settings
// ---------------------------------------------------------------------------

test('saveToSupabase: upsert de settings con onConflict id,admin_email; payload con admin_email; demás tablas igual', () => {
    const app = read('src/App.jsx');
    const block = sliceBetween(app, 'const saveToSupabase = useCallback', 'const getPatient = useCallback');

    // settings usa la PK compuesta; el resto no lleva opciones.
    assert.match(block, /tableName === 'settings'\s*\?\s*\{\s*onConflict: 'id,admin_email'\s*\}\s*:\s*undefined/);
    assert.match(block, /const upsertOptions = tableName === 'settings'/);
    assert.match(block, /supabase\.from\(tableName\)\.upsert\(\[payload\], upsertOptions\)/);
    // A la vez, settings NO cambia su forma de payload: data + admin_email.
    assert.match(block, /payload\.data = dataObj;/);
    assert.match(block, /payload\.admin_email = clinicOwner \|\| session\?\.user\?\.email;/);
    // Guard: sin admin_email no se intenta upsert (evita fila huérfana/otro tenant).
    assert.match(block, /if \(tableName === 'settings' && !payload\.admin_email\)/);
    assert.match(block, /settings requiere admin_email para el upsert multi-tenant/);
    // Sólo una opción de conflicto y sólo settings; clinic_config sigue sin onConflict.
    assert.equal((block.match(/onConflict:/g) || []).length, 1);
    assert.match(block, /tableName === 'clinic_config'/);
    assert.match(block, /payload = \{ id: id, \.\.\.safeData \};/);
    assert.doesNotMatch(block, /\.upsert\(\[payload\],\s*\{[^}]*onConflict:\s*'id,admin_email'[^}]*\}\);\s*\/\/\s*clinic/i);
    // Sigue habiendo fallback offline si algo falla.
    assert.match(block, /await saveToOfflineVault\(tableName, id, dataObj\)/);
});

// ---------------------------------------------------------------------------
// 3. markLabAsAccepted: scope id='general' + admin_email
// ---------------------------------------------------------------------------

test('markLabAsAccepted: resuelve la fila por el tenant del contexto (no primera fila)', () => {
    const app = read('src/App.jsx');
    const block = sliceBetween(app, 'const markLabAsAccepted = async', 'useEffect(() => {');
    // P1-7c: sin admin_email de contexto NO se escribe a ningún tenant.
    assert.match(block, /if \(!contextAdminEmail\)/);
    // Select acotado al contexto: id='general' + admin_email del tenant actual.
    assert.match(block, /\.eq\('id', 'general'\)\s*\n\s*\.eq\('admin_email', contextAdminEmail\)/);
    // Ya no se resuelve por "primera fila" (order + limit 1).
    assert.doesNotMatch(block, /\.order\('admin_email'/);
    assert.doesNotMatch(block, /\.limit\(1\)/);
    // Update acotado a la MISMA fila: id + admin_email (no un update por admin_email a secas).
    assert.match(block, /\.update\(\{ data: \{ \.\.\.settingsRow\.data, laboratories: labs \} \}\)\s*\n\s*\.eq\('id', 'general'\)\s*\n\s*\.eq\('admin_email', settingsRow\.admin_email\)/);
    assert.match(block, /if \(updateError\) throw updateError;/);
    // El efecto espera clinicOwner (contexto cargado) y lo pasa al resolver.
    const effect = sliceBetween(app, 'if (!session || !userRole || !clinicOwner) return;', 'TANDA 1 SHINING CLOUD LABS');
    assert.match(effect, /markLabAsAccepted\(session\.user\.email, clinicOwner\)/);
    assert.match(effect, /!clinicOwner/);
});

// ---------------------------------------------------------------------------
// 4. Replay offline y MasterPanel
// ---------------------------------------------------------------------------

test('NetworkMonitor: replay offline de settings usa onConflict id,admin_email (y sólo settings)', () => {
    const src = read('src/components/NetworkMonitor.jsx');
    assert.match(src, /item\.table === 'settings'\s*\?\s*\{\s*onConflict: 'id,admin_email'\s*\}\s*:\s*undefined/);
    assert.match(src, /const upsertOptions = item\.table === 'settings'/);
    assert.match(src, /supabase\.from\(item\.table\)\.upsert\(\[payload\], upsertOptions\)/);
    assert.equal((src.match(/onConflict:/g) || []).length, 1);
    // P1-7d: el replay usa el email del tenant estampado al encolar (no el
    // global de la sesión); fallback a la sesión sólo para colas legacy.
    assert.match(src, /const tenantEmail = item\.admin_email \|\| currentEmail;/);
    assert.match(src, /if \(tenantEmail\) payload\.admin_email = tenantEmail;/);
    const app = read('src/App.jsx');
    assert.match(app, /admin_email: clinicOwner \|\| session\?\.user\?\.email,\s*\n\s*timestamp:/);
});

test('MasterPanel: lectura de settings de suscriptores filtra id=general', () => {
    const src = read('src/components/MasterPanel.jsx');
    const block = sliceBetween(src, "const emails = [...new Set((subs || []).map(s => s.clinic_email)", 'const phoneMap = {};');
    assert.match(block, /\.from\('settings'\)/);
    assert.match(block, /\.eq\('id', 'general'\)/);
    assert.match(block, /\.in\('admin_email', emails\)/);
});

// ---------------------------------------------------------------------------
// 5. Lectores/escritores de settings
// ---------------------------------------------------------------------------

test('useClinicData: lectura de settings ya está acotada por id=general + admin_email + maybeSingle', () => {
    const src = read('src/hooks/useClinicData.js');
    const block = sliceBetween(src, ".from('settings')", ".from('clinic_config')");
    assert.match(block, /\.select\('\*'\)/);
    assert.match(block, /\.eq\('id', 'general'\)/);
    assert.match(block, /\.eq\('admin_email', myClinicAdmin\)/);
    assert.match(block, /\.maybeSingle\(\)/);
});

test('escritores de settings pasan por saveToSupabase; no hay upserts/inserts directos a settings', () => {
    const callers = [
        ['src/App.jsx', /saveToSupabase\('settings', 'general', newConfig\)/],
        ['src/components/SettingsView.jsx', /saveToSupabase\('settings', 'general'/],
        ['src/utils/uploadHandlers.js', /saveToSupabase\('settings', 'general', newConfig\)/],
        ['src/components/PrescriptionView.jsx', /saveToSupabase\?\.\('settings', 'general', newConfig\)/],
    ];
    for (const [file, re] of callers) {
        assert.match(read(file), re, `${file} debe escribir settings vía saveToSupabase`);
    }

    // Sólo hay 3 lugares con `.from('settings')` directo en src: el select de
    // markLabAsAccepted, el select de MasterPanel y el select de useClinicData.
    // Ninguno hace upsert/insert/delete directo.
    const srcDir = join(root, 'src');
    const files = [];
    const walk = (d) => {
        for (const entry of readdirSync(d, { withFileTypes: true })) {
            const p = join(d, entry.name);
            if (entry.isDirectory()) walk(p);
            else if (/\.(jsx?|mjs)$/.test(entry.name)) files.push(p);
        }
    };
    walk(srcDir);
    const direct = [];
    for (const f of files) {
        const src = readFileSync(f, 'utf8');
        if (/\.from\(['"]settings['"]\)/.test(src)) direct.push(f.slice(root.length + 1).replace(/\\/g, '/'));
    }
    assert.deepEqual(direct.sort(), [
        'src/App.jsx',
        'src/components/MasterPanel.jsx',
        'src/hooks/useClinicData.js',
    ]);
    for (const f of direct) {
        const src = read(f);
        assert.doesNotMatch(src, /\.from\(['"]settings['"]\)\s*\n?\s*\.(upsert|insert|delete)\(/, `${f} no debe tener upsert/insert/delete directo a settings`);
    }
});

test('migración y runner de prueba: rollback-only y evidencia esperada', () => {
    const { src } = migrationFile();
    // No debe haber COMMIT en la migración (la aplica el runner/CLI en transacción).
    assert.doesNotMatch(src, /^\s*COMMIT\s*;/im);
    // El runner/test SQL viven en el workspace del equipo, no en el repo.
    const analysisDir = join(root, '..', '..', '..', 'Documents', 'deepseek-harness', 'default-workspace', 'analysis');
    // No se exige que existan para correr el test en otro checkout: si están,
    // verificamos que el test SQL sea rollback-only.
    if (existsSync(join(analysisDir, 'settings-multitenant-run-live.mjs'))) {
        const runner = readFileSync(join(analysisDir, 'settings-multitenant-run-live.mjs'), 'utf8');
        const liveSql = readFileSync(join(analysisDir, 'settings-multitenant-live-test.sql'), 'utf8');
        assert.match(runner, /rollback;\\n/);
        assert.match(runner, /forbiddenCommit/);
        assert.doesNotMatch(liveSql, /^\s*COMMIT\s*;/im);
        const evidenceFile = join(analysisDir, 'settings-multitenant-live-evidence.json');
        if (existsSync(evidenceFile)) {
            const ev = JSON.parse(readFileSync(evidenceFile, 'utf8'));
            assert.equal(ev.verdict, 'PASS_ROLLBACK_ONLY');
            assert.equal(ev.main.ok, true);
            assert.equal(ev.main.state_unchanged, true);
            assert.equal(ev.baseline.pk_cols.length, 1);
            assert.equal(ev.baseline.pk_cols[0], 'id');
            assert.equal(ev.abort_null.got_expected_error, true);
            assert.equal(ev.abort_null.state_unchanged, true);
            assert.equal(ev.abort_empty.got_expected_error, true);
            assert.equal(ev.abort_empty.state_unchanged, true);
            assert.equal(ev.main.result.total, ev.main.result.passed);
            assert.ok(ev.main.result.total >= 15);
        }
    }
});

// ---------------------------------------------------------------------------
// P1-7a: slug público único entre clínicas (migración 20261221100000) y
// create-booking con respuesta clara ante slug duplicado (no PGRST116).
// ---------------------------------------------------------------------------

test('P1-7a: migración settings_publicslug_unique con pre-check de duplicados', () => {
    const sql = read('supabase/migrations/20261221100000_settings_publicslug_unique.sql');
    // Índice único parcial sobre la expresión exacta del slug (la misma que
    // usa create-booking en su lookup).
    assert.match(sql, /CREATE UNIQUE INDEX settings_publicslug_unique/);
    // data es TEXT en producción; el cast a JSONB es necesario antes de
    // extraer publicSlug y debe coincidir con el lookup de create-booking.
    assert.match(sql, /ON public\.settings \(\(\(data::jsonb\)->>'publicSlug'\)\)/);
    assert.match(sql, /WHERE \(data::jsonb\)->>'publicSlug' IS NOT NULL/);
    // Pre-check de duplicados antes del DDL (aborta listando conflictos).
    assert.match(sql, /HAVING count\(\*\) > 1/);
    assert.match(sql, /RAISE EXCEPTION 'settings: publicSlug duplicado/);
    // Aviso de near-duplicados y rollback documentado.
    assert.match(sql, /RAISE NOTICE/);
    assert.match(sql, /Rollback: DROP INDEX IF EXISTS/);
});

test('P1-7a: create-booking responde slug_conflict si el slug devuelve >1 fila', () => {
    const src = read('supabase/functions/create-booking/index.ts');
    // El lookup por slug ya no usa maybeSingle (evita PGRST116 opaco).
    const lookup = src.slice(src.indexOf("eq('data->>publicSlug'"), src.indexOf('if (!clinicRow?.admin_email)'));
    assert.ok(lookup.length > 0, 'lookup por slug debe existir');
    assert.doesNotMatch(lookup, /\.maybeSingle\(\)/);
    assert.match(lookup, /data\.length > 1/);
    assert.match(lookup, /slug_conflict/);
    assert.match(lookup, /409/);
});
