-- =================================================================
-- ShiningCloud Dental — Migración 2026-11-28 13:00
-- Aislamiento de tokens OAuth de MercadoPago (mp_access_token,
-- mp_refresh_token, mp_user_id) fuera del alcance del cliente.
--
-- Problema (audit): los tokens vivían en settings.data (fila
-- id='general'). La fila completa se descarga al cliente de cada
-- miembro del equipo: las políticas de settings
-- (master_settings_auth en base_schema.sql: admin_email =
-- get_my_email() con fallback de team) le dan SELECT al equipo,
-- y el "strip" de mp_* en NetworkMonitor/App.jsx solo lo oculta
-- en memoria, no en la base de datos.
--
-- Solución:
--   1) Tabla secure_settings con RLS: SOLO el admin dueño de la
--      conexión MP (admin_email = auth.email()) puede leerla.
--      Ni el equipo ni anon tienen acceso.
--   2) Migración de datos con guard: si settings.data ya contiene
--      mp_access_token, se copia a secure_settings (INSERT ... ON
--      CONFLICT DO UPDATE) y se borra de settings.data EN EL MISMO
--      UPDATE (la fuga se corta en un solo statement atómico).
--      El guard evita re-insertar sobre una fila ya migrada:
--      re-ejecutar la migración es seguro (idempotente).
--   3) Trigger de remoción en settings: cualquier INSERT/UPDATE
--      hecho por anon o authenticated intentando reintroducir
--      mp_* en settings.data lo elimina silenciosamente. El rol
--      service_role (Edge Functions, webhooks) NO pasa por el
--      trigger, así el mp-proxy puede escribir tokens si algún
--      día se necesita.
--   4) Limpieza de clinic_config.*: columnas heredadas de una
--      migración anterior; si el código antiguo dejó tokens ahí
--      (p. ej. filas cargadas antes del strip de App.jsx), se
--      anulan también.
--
-- Elección de diseño documentada (ver README-MPTOKENS.md):
--   - La política de settings NO se toca: master_settings_auth
--     sigue siendo la que gobierna el acceso del equipo a la fila.
--     Filtrar mp_* por política exigía duplicar el admin_email en
--     cada fila y reescribir 3 políticas; el trigger es más simple
--     y a prueba de regresiones del cliente.
--   - El borrado de mp_* en settings.data se hace en la MIGRACIÓN
--     (datos en reposo), no en la política: con settings.data ya
--     limpio, la fuga desaparece aunque la política siga igual.
-- =================================================================

-- -----------------------------------------------------------------
-- 1. Tabla secure_settings
-- -----------------------------------------------------------------
-- Estructura espejo de settings (id/admin_email/data) para que el
-- mp-proxy la lea con la misma clave. admin_email UNIQUE: una sola
-- conexión MP por clínica (igual que settings id='general').
CREATE TABLE IF NOT EXISTS public.secure_settings (
    id          text NOT NULL,
    admin_email text,
    data        jsonb,
    updated_at  timestamptz DEFAULT timezone('utc'::text, now()),
    -- id es el email del admin (estable y único por clínica).
    -- admin_email tiene UNIQUE además, como contrato explícito de
    -- una conexión MP por administrador. En settings la clave es
    -- 'general'; aquí el id se vuelve admin_email para que la PK
    -- no colisione entre clínicas.
    CONSTRAINT secure_settings_pkey PRIMARY KEY (id),
    CONSTRAINT secure_settings_admin_email_key UNIQUE (admin_email)
);

ALTER TABLE public.secure_settings ENABLE ROW LEVEL SECURITY;

-- Solo el admin dueño puede SELECT/INSERT/UPDATE. NO hay DELETE
-- (desconectar cuenta hace UPDATE con tokens null, ver mp-proxy).
-- Sin política FOR ALL compartida: se crean por operación para que
-- un descuido futuro no abra DELETE o TRUNCATE por accidente.
DROP POLICY IF EXISTS secure_settings_select_admin  ON public.secure_settings;
DROP POLICY IF EXISTS secure_settings_insert_admin  ON public.secure_settings;
DROP POLICY IF EXISTS secure_settings_update_admin  ON public.secure_settings;
DROP POLICY IF EXISTS secure_settings_all_non_admin ON public.secure_settings;

CREATE POLICY secure_settings_select_admin ON public.secure_settings
    FOR SELECT TO authenticated
    USING (admin_email = auth.email());

CREATE POLICY secure_settings_insert_admin ON public.secure_settings
    FOR INSERT TO authenticated
    WITH CHECK (admin_email = auth.email());

CREATE POLICY secure_settings_update_admin ON public.secure_settings
    FOR UPDATE TO authenticated
    USING (admin_email = auth.email())
    WITH CHECK (admin_email = auth.email());

-- El resto del team NO tiene ninguna política: PostgREST (anon y
-- authenticated sin match de política) ve 0 filas. Explicitado:
-- nada más que el admin autenticado toca esta tabla. anon no tiene
-- políticas en absoluto (sin GRANT de escritura).
REVOKE ALL ON public.secure_settings FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE ON public.secure_settings TO authenticated;
GRANT ALL ON public.secure_settings TO service_role;

-- updated_at automático
DROP TRIGGER IF EXISTS secure_settings_set_updated_at ON public.secure_settings;
DROP FUNCTION IF EXISTS public.secure_settings_touch();
CREATE OR REPLACE FUNCTION public.secure_settings_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  NEW.updated_at := timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

CREATE TRIGGER secure_settings_set_updated_at
BEFORE UPDATE ON public.secure_settings
FOR EACH ROW EXECUTE FUNCTION public.secure_settings_touch();

-- -----------------------------------------------------------------
-- 2. Migración de datos: settings.data -> secure_settings (con
--    guard) + borrado de mp_* de settings.data en el mismo UPDATE
-- -----------------------------------------------------------------
-- Guard: solo filas de settings que AÚN tienen mp_access_token en
-- data. Si ya se migró (data limpia), el WHERE no las toca:
-- re-ejecutar no reescribe tokens ni toca nada.
WITH to_migrate AS (
    SELECT id, admin_email, data
    FROM public.settings
    WHERE id = 'general'
      AND admin_email IS NOT NULL
      AND data ? 'mp_access_token'
      AND data->>'mp_access_token' IS NOT NULL
),
migrated AS (
    INSERT INTO public.secure_settings (id, admin_email, data, updated_at)
    SELECT
        s.admin_email,
        s.admin_email,
        -- jsonb_strip_nulls elimina las llaves cuyo valor sea SQL
        -- NULL (p. ej. clínicas sin mp_refresh_token guardado),
        -- así secure_settings.data queda sin basura "null".
        jsonb_strip_nulls(
            jsonb_build_object(
                'mp_access_token',   s.data->'mp_access_token',
                'mp_refresh_token',  s.data->'mp_refresh_token',
                'mp_user_id',        s.data->'mp_user_id',
                'mp_connected_at',   s.data->'mp_connected_at'
            )
        ),
        timezone('utc'::text, now())
    FROM to_migrate s
    ON CONFLICT (admin_email) DO UPDATE
        SET data       = EXCLUDED.data,
            updated_at = timezone('utc'::text, now())
    RETURNING id, admin_email, data
)
UPDATE public.settings st
SET data = st.data
         - 'mp_access_token'
         - 'mp_refresh_token'
         - 'mp_user_id'
         - 'mp_public_key'
         - 'mp_connected_at'
WHERE st.id = 'general'
  AND st.admin_email IN (SELECT admin_email FROM migrated)
  AND st.data ? 'mp_access_token';

-- Núcleo de la fuga: la CTE migrated SOLO incluye filas que
-- efectivamente se insertaron o actualizaron en secure_settings
-- (RETURNING). El UPDATE de settings solo corre para esas filas:
-- si el INSERT falla (p. ej. permisos), settings no se toca.
-- Si la migración ya corrió, ambas ramas quedan vacías: no-op.

-- Columnas heredadas en clinic_config (por si alguna fila antigua
-- quedó con tokens antes del strip del cliente):
-- clinic_config no tiene columnas mp_* en base_schema.sql
-- (App.jsx:399 las strippea al upsertear). No hay nada que
-- migrar. Si existieran en una BD real, este UPDATE las anularía
-- (DO block tolerante a columnas ausentes):
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public'
                 AND table_name = 'clinic_config'
                 AND column_name = 'mp_access_token') THEN
        UPDATE public.clinic_config SET mp_access_token = NULL;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public'
                 AND table_name = 'clinic_config'
                 AND column_name = 'mp_refresh_token') THEN
        UPDATE public.clinic_config SET mp_refresh_token = NULL;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public'
                 AND table_name = 'clinic_config'
                 AND column_name = 'mp_user_id') THEN
        UPDATE public.clinic_config SET mp_user_id = NULL;
    END IF;
END $$;

-- -----------------------------------------------------------------
-- 3. Vista pública: no exponer mp_user_id (legacy base_schema)
-- -----------------------------------------------------------------
-- base_schema.sql todavía incluye mp_user_id en public_clinic_info,
-- aunque la migración 20261124120000 ya la había quitado. Esta
-- definición explícita vuelve a cerrar el contrato sin depender del
-- estado de la instalación: mp_user_id es dato interno y no tiene
-- razón para llegar a la landing pública.
-- CASCADE: la vista sostiene la política de insert anónimo de
-- patients (public_insert_patients_v2), que este hardening elimina.
-- El CASCADE la dropea junto con la vista; la migración de booking
-- (20261128120000) además deja negaciones explícitas para anon.
DROP VIEW IF EXISTS public.public_clinic_info CASCADE;

-- Blindaje tras el CASCADE: recrear la vista necesita que ninguna
-- política dependa de ella; si existiera otra, avisarlo (no fallar)
DO $cleanup$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_policy pol
        WHERE pol.polqual::text LIKE '%public_clinic_info%'
           OR pol.polwithcheck::text LIKE '%public_clinic_info%'
    ) THEN
        RAISE NOTICE 'Quedan políticas que dependen de public_clinic_info; revisarlas a mano';
    END IF;
END
$cleanup$;
CREATE VIEW public.public_clinic_info WITH (security_invoker = false) AS
SELECT
    s.admin_email,
    jsonb_build_object(
        'name',                       s.data->>'name',
        'phone',                      s.data->>'phone',
        'address',                    s.data->>'address',
        'schedule',                   s.data->'schedule',
        'publicSlug',                 s.data->>'publicSlug',
        'require_payment_at_booking', s.data->'require_payment_at_booking',
        'appointment_price',          s.data->'appointment_price',
        'require_email_for_booking',  s.data->'require_email_for_booking'
    ) AS data
FROM public.settings s
WHERE s.id = 'general'
  AND s.data->>'publicSlug' IS NOT NULL
  AND s.data->>'publicSlug' <> '';
ALTER VIEW public.public_clinic_info SET (security_barrier = true);
ALTER VIEW public.public_clinic_info SET (security_invoker = false);
GRANT SELECT ON public.public_clinic_info TO anon, authenticated;

-- -----------------------------------------------------------------
-- 4. Trigger de remoción en settings: los clientes NO pueden
--    reintroducir mp_* en settings.data
-- -----------------------------------------------------------------
-- Elección documentada (tarea 3 del parche): en vez de una política
-- RLS extra en settings (que exigiría reescribir master_settings_auth
-- + settings_insert/update_admin_only y duplicar el admin_email en
-- cada fila), se usa UN trigger BEFORE INSERT/UPDATE que remueve las
-- llaves mp_* de NEW.data salvo que el rol sea service_role. Es
-- más simple y a prueba de regresiones: si el cliente (o un dev)
-- vuelve a mandar mp_access_token en el payload de settings, el
-- trigger lo quita ANTES de que llegue a la fila.
--
-- service_role BYPASSES el trigger (es el rol de las Edge Functions;
-- el mp-proxy y los webhooks pueden escribir tokens si se necesita).
DROP TRIGGER IF EXISTS settings_strip_mp_tokens ON public.settings;
DROP FUNCTION IF EXISTS public.settings_strip_mp_tokens_fn();

CREATE OR REPLACE FUNCTION public.settings_strip_mp_tokens_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
    -- current_user pasa a ser el owner de la función por SECURITY
    -- DEFINER. auth.role() conserva el rol JWT de la petición y
    -- permite distinguir service_role correctamente.
    IF COALESCE(auth.role(), '') <> 'service_role' THEN
        NEW.data := NEW.data
            - 'mp_access_token'
            - 'mp_refresh_token'
            - 'mp_user_id'
            - 'mp_public_key'
            - 'mp_connected_at';
    END IF;
    -- service_role (Edge Functions) NO pasa por el strip: puede
    -- escribir tokens en settings si un flujo server-side lo pide.
    RETURN NEW;
END;
$$;

CREATE TRIGGER settings_strip_mp_tokens
BEFORE INSERT OR UPDATE ON public.settings
FOR EACH ROW EXECUTE FUNCTION public.settings_strip_mp_tokens_fn();

-- -----------------------------------------------------------------
-- 5. Sanity check documental (no ejecuta nada)
-- -----------------------------------------------------------------
-- Tras aplicar la migración, esta query debe devolver 0 filas:
--   SELECT id, admin_email FROM public.settings
--    WHERE data ?| ARRAY['mp_access_token','mp_refresh_token','mp_user_id'];
--
-- Y secure_settings debe tener una fila por clínica conectada:
--   SELECT admin_email, data ? 'mp_access_token' AS tiene_token
--     FROM public.secure_settings;
-- (solo visible con service role o como admin de la clínica).
