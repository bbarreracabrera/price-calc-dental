/**
 * Guardas estáticas de regresiones de seguridad y esquema.
 * No sustituyen pruebas contra Supabase; evitan que el código vuelva a
 * apuntar a tablas eliminadas o que reaparezca la policy permisiva.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const read = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), 'utf8');
const repoRoot = fileURLToPath(new URL('..', import.meta.url));

function walk(relativeDir) {
    const absoluteDir = path.join(repoRoot, relativeDir);
    const files = [];
    for (const entry of readdirSync(absoluteDir)) {
        const absolute = path.join(absoluteDir, entry);
        if (statSync(absolute).isDirectory()) files.push(...walk(path.join(relativeDir, entry)));
        else files.push(absolute);
    }
    return files;
}

test('los tabs clínicos consultan las tablas *_tracking vigentes, no las *_records eliminadas', () => {
    const cases = [
        ['EndodonticsTrackingTab.jsx', 'endodontics_tracking'],
        ['OrthodonticsTrackingTab.jsx', 'orthodontics_tracking'],
        ['ImplantologyTrackingTab.jsx', 'implantology_tracking'],
    ];
    for (const [file, table] of cases) {
        const src = read(`../src/components/${file}`);
        assert.match(src, new RegExp(`\\.from\\(['"]${table}['"]\\)`), `${file} debe consultar ${table}`);
        assert.doesNotMatch(src, /_(?:records)['"]/, `${file} no debe consultar *_records`);
    }
    const cleanup = read('../supabase/migrations/20261124120000_cleanup_and_public.sql');
    assert.match(cleanup, /DROP TABLE IF EXISTS public\.endodontics_records/);
    assert.match(cleanup, /DROP TABLE IF EXISTS public\.orthodontics_records/);
    assert.match(cleanup, /DROP TABLE IF EXISTS public\.implantology_records/);
});

test('los tabs clínicos normalizan fechas vacías a null antes de escribir columnas DATE', () => {
    for (const [file, field] of [
        ['OrthodonticsTrackingTab.jsx', 'archwire_change_date'],
        ['ImplantologyTrackingTab.jsx', 'placement_date'],
    ]) {
        const src = read(`../src/components/${file}`);
        assert.match(src, new RegExp(`${field}:\\s*record\\.${field}\\s*\\|\\|\\s*null`));
    }
});

test('la migración de reminder_log elimina la policy abierta y revoca acceso de anon/authenticated', () => {
    const migration = read('../supabase/migrations/20261219120000_reminder_log_service_only.sql');
    assert.match(migration, /DROP POLICY IF EXISTS "Allow all for authenticated users" ON public\.reminder_log/);
    assert.match(migration, /REVOKE ALL PRIVILEGES ON TABLE public\.reminder_log FROM anon, authenticated/);
    assert.match(migration, /GRANT ALL PRIVILEGES ON TABLE public\.reminder_log TO service_role/);
});

test('reminder_log solo es referenciado por send-reminders en el código de la app', () => {
    const codeFiles = [
        ...walk('src'),
        ...walk('supabase/functions'),
    ].filter((file) => /\.(?:js|jsx|ts|tsx)$/.test(file));
    const hits = codeFiles
        .filter((file) => readFileSync(file, 'utf8').includes('reminder_log'))
        .map((file) => path.relative(repoRoot, file).split(path.sep).join('/'))
        .sort();
    assert.deepEqual(hits, ['supabase/functions/send-reminders/index.ts']);

    const sender = read('../supabase/functions/send-reminders/index.ts');
    assert.match(sender, /from\('reminder_log'\)/);
    assert.match(sender, /SUPABASE_SERVICE_ROLE_KEY/);
});

test('los tres webhooks usan el data.id firmado y no confían solo en el body', () => {
    for (const handler of ['mercadopago-webhook', 'mp-lab-webhook', 'saas-webhook']) {
        const src = read(`../supabase/functions/${handler}/index.ts`);
        assert.match(src, /verifyMercadoPagoSignature\(req\)/, `${handler} debe verificar con req`);
        assert.doesNotMatch(src, /verifyMercadoPagoSignature\(req\s*,/, `${handler} no debe pasar el body al verificador`);
        assert.match(src, /signedDataId/, `${handler} debe usar el data.id firmado`);
        assert.match(src, /bodyDataId\.toLowerCase\(\) !== signedDataId\.toLowerCase\(\)/, `${handler} debe rechazar un body con otro id`);
    }
});

test('el webhook de pagos usa transición condicional y claim atómico de notificación', () => {
    const src = read('../supabase/functions/mercadopago-webhook/index.ts');
    assert.match(src, /\.eq\("data->>status", "pending_payment"\)/);
    assert.match(src, /\.eq\("data->>status", "agendado"\)/);
    assert.match(src, /\.eq\("data->>notified", "false"\)/);
    assert.match(src, /\.eq\("data->>mp_payment_id", paymentId\)/);
    assert.match(src, /retry_notification/);
    assert.match(src, /notifyApprovedAppointment/);
    assert.match(src, /failed_retryable/);
    assert.match(src, /failed_permanent/);
});

test('las subidas son fail-closed para imágenes/PDF y el logo del lab valida firma real', () => {
    const upload = read('../src/utils/uploadHandlers.js');
    assert.doesNotMatch(upload, /procediendo con precauci/);
    assert.match(upload, /MAGIC_CHECK_MIME_TYPES\.includes\(file\.type\)/);
    assert.match(upload, /Fallo validando magic bytes; se rechaza el archivo/);
    assert.match(upload, /export async function validateMagicBytes/);

    const lab = read('../src/components/lab/LabShell.jsx');
    assert.match(lab, /validateMagicBytes\(file\)/);
});

test('la migración de Storage limita los buckets usados por la app', () => {
    const migration = read('../supabase/migrations/20261219130000_storage_bucket_limits.sql');
    for (const bucket of ['clinic-logos', 'lab-work-files', 'lab_works', 'patient-images']) {
        assert.match(migration, new RegExp(`WHERE id = '${bucket}'`), `falta el bucket ${bucket}`);
    }
    assert.match(migration, /allowed_mime_types = ARRAY\['image\/jpeg', 'image\/png', 'image\/webp', 'image\/gif'\]/);
    assert.match(migration, /file_size_limit = LEAST\(COALESCE\(NULLIF\(file_size_limit, 0\), 209715200\), 209715200\)/);
});

test('la policy de lectura de lab_reviews oculta las reseñas soft-deleted', () => {
    const migration = read('../supabase/migrations/20261219130001_lab_reviews_hide_soft_deleted.sql');
    assert.match(migration, /DROP POLICY IF EXISTS "Resenas legibles por autenticados" ON public\.lab_reviews/);
    assert.match(migration, /CREATE POLICY "Resenas legibles por autenticados" ON public\.lab_reviews/);
    assert.match(migration, /USING \(deleted_at IS NULL\)/);
});

test('advisor hardening: vistas solo con SELECT, helpers no expuestos y search_path fijo', () => {
    const migration = read('../supabase/migrations/20261219223000_advisor_hardening.sql');
    for (const view of ['lab_directory', 'public_clinic_info', 'public_appointments_availability']) {
        assert.match(migration, new RegExp(`REVOKE ALL ON public\\.${view} FROM PUBLIC, anon, authenticated;`));
    }
    assert.match(migration, /GRANT SELECT ON public\.lab_directory TO authenticated;/);
    assert.match(migration, /GRANT SELECT ON public\.public_clinic_info TO anon, authenticated;/);
    assert.match(migration, /GRANT SELECT ON public\.public_appointments_availability TO anon, authenticated;/);
    assert.match(migration, /REVOKE ALL ON FUNCTION public\.settings_strip_mp_tokens_fn\(\) FROM PUBLIC, anon, authenticated;/);
    assert.match(migration, /REVOKE ALL ON FUNCTION public\.get_my_clinic_admin\(\) FROM PUBLIC, anon, authenticated;/);
    assert.match(migration, /ALTER FUNCTION public\.set_updated_at\(\) SET search_path = public, pg_temp;/);
    assert.match(migration, /ALTER FUNCTION public\.get_lab_work_file_signed_url\(text, integer\) SET search_path = public, pg_temp;/);
    assert.match(migration, /DROP INDEX IF EXISTS public\.idx_lab_works_admin_email;/);
});

test('DICOM/CBCT: cliente y bucket patient-images permiten 400 MB', () => {
    const migration = read('../supabase/migrations/20261219233000_patient_dicom_400mb.sql');
    assert.match(migration, /UPDATE storage\.buckets/);
    assert.match(migration, /WHERE id = 'patient-images'/);
    assert.match(migration, /419430400/);
    const uploadHandlers = read('../src/utils/uploadHandlers.js');
    assert.match(uploadHandlers, /const MAX_DICOM_SIZE = 400 \* 1024 \* 1024;/);
});
