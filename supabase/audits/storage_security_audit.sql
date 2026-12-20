-- =================================================================
-- Auditoría de solo lectura de Storage (ejecutar en Supabase SQL Editor).
-- Sirve para verificar en el proyecto real lo que no está versionado:
-- configuración de buckets, policies de storage.objects y volumen de objetos.
-- No modifica nada.
-- =================================================================

BEGIN TRANSACTION READ ONLY;

-- 1) Buckets usados por la app: visibilidad pública, límites y MIME permitidos.
SELECT id, name, public, file_size_limit, allowed_mime_types, created_at, updated_at
FROM storage.buckets
WHERE id IN ('clinic-logos', 'patient-images', 'lab-work-files', 'lab_works')
ORDER BY id;

-- 2) Policies actuales sobre storage.objects (deben revisarse por bucket y rol).
SELECT policyname, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
ORDER BY policyname;

-- 3) Volumen de objetos por bucket (solo metadatos; no descarga archivos).
SELECT bucket_id, COUNT(*) AS objetos
FROM storage.objects
GROUP BY bucket_id
ORDER BY objetos DESC;

-- 4) Policies de reminder_log. Debe quedar solo la de service_role (o ninguna
--    para authenticated); esta consulta es informativa, no una prueba de acceso.
SELECT policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'reminder_log';

-- 5) Grants efectivos y RLS de reminder_log (complementa las policies).
SELECT grantee, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND table_name = 'reminder_log'
ORDER BY grantee, privilege_type;

SELECT has_table_privilege('authenticated', 'public.reminder_log', 'SELECT') AS authenticated_select,
       has_table_privilege('anon', 'public.reminder_log', 'SELECT') AS anon_select;

SELECT c.relrowsecurity AS rls_habilitado, c.relforcerowsecurity AS rls_forzado
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'reminder_log';

-- 6) RLS de las tablas de Storage.
SELECT n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'storage' AND c.relname IN ('objects', 'buckets');

COMMIT;
