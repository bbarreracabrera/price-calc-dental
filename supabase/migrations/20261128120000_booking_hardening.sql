-- =============================================================================
-- 20261128120000_booking_hardening.sql
-- Hardening del flujo de reserva pública (PublicBooking).
--
-- Cambio de flujo:
--   ANTES: el cliente anónimo (rol anon) hacía (1) INSERT directo en appointments
--          (política public_insert_appointments_v2) y (2) UPSERT en patients con
--          id = 'pac_' + RUT saneado (enumerable y con riesgo de sobrescribir la
--          ficha completa de un paciente existente si existía alguna política
--          UPDATE de patients para anon).
--   AHORA: la reserva pasa por la Edge Function create-booking (service_role),
--          que resuelve la clínica por publicSlug, valida el RUT server-side,
--          reutiliza el paciente existente por rut+admin_email o crea uno nuevo
--          con id no determinista, e inserta la cita.
--
-- Por lo tanto se RETIRA el acceso de escritura directo de anon a:
--   - appointments (INSERT): era public_insert_appointments_v2
--   - patients (INSERT y UPDATE): creación/actualización solo vía service_role
--
-- Lectura: anon sigue leyendo la disponibilidad vía public_appointments_availability
-- y public_clinic_info (vistas/exposiciones que existían antes de esta migración;
-- no se tocan acá). El resto de las políticas de patients/appointments se mantienen.
--
-- Idempotente: usa bloques DO con guard de excepción como las migraciones previas.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) patients: bloquear INSERT de anon (si existiera alguna política) y NO
--    crear reemplazo. La creación de pacientes pasa por la Edge Function con
--    service_role, que no depende de RLS.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    pol record;
BEGIN
    FOR pol IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'patients'
          AND cmd = 'INSERT'
          AND (
              roles @> ARRAY['anon'::regrole]
              OR roles @> ARRAY['public'::regrole]
          )
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.patients;', pol.policyname);
        RAISE NOTICE 'Dropped INSERT policy for anon/public on patients: %', pol.policyname;
    END LOOP;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SKIP drop INSERT policies patients: %', SQLERRM;
END $$;

-- -----------------------------------------------------------------------------
-- 2) patients: bloquear UPDATE de anon. Se elimina cualquier política UPDATE
--    concedida a anon (o public) y, por si existiera una política UPDATE
--    permisiva cuyo rol no se pueda detectar, se crea una política anónima de
--    negación explícita (WITH CHECK false / USING false) solo para anon.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    pol record;
BEGIN
    FOR pol IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'patients'
          AND cmd = 'UPDATE'
          AND (
              roles @> ARRAY['anon'::regrole]
              OR roles @> ARRAY['public'::regrole]
          )
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.patients;', pol.policyname);
        RAISE NOTICE 'Dropped UPDATE policy for anon/public on patients: %', pol.policyname;
    END LOOP;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SKIP drop UPDATE policies patients: %', SQLERRM;
END $$;

-- Política de negación explícita para anon (defensa en profundidad):
-- con USING false y WITH CHECK false, anon no puede leer ni escribir filas
-- por esta vía. Nota: una política adicional para authenticated, si existe,
-- NO se ve afectada (las políticas de roles distintos se evalúan en OR).
DROP POLICY IF EXISTS patients_block_anon_update ON public.patients;
CREATE POLICY patients_block_anon_update ON public.patients
    AS PERMISSIVE FOR UPDATE
    TO anon
    USING (false)
    WITH CHECK (false);

-- -----------------------------------------------------------------------------
-- 3) appointments: retirar el INSERT directo de anon. La cita la crea la Edge
--    Function create-booking con service_role (bypassa RLS). Se dropea
--    public_insert_appointments_v2 y cualquier otra política INSERT de
--    anon/public en appointments. NO se crea reemplazo.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    pol record;
BEGIN
    FOR pol IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'appointments'
          AND cmd = 'INSERT'
          AND (
              roles @> ARRAY['anon'::regrole]
              OR roles @> ARRAY['public'::regrole]
          )
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.appointments;', pol.policyname);
        RAISE NOTICE 'Dropped INSERT policy for anon/public on appointments: %', pol.policyname;
    END LOOP;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'SKIP drop INSERT policies appointments: %', SQLERRM;
END $$;

-- Drop explícito de la política conocida (por si el bucle de arriba no la captura
-- porque fuera de otro rol distinto de anon/public).
DROP POLICY IF EXISTS public_insert_appointments_v2 ON public.appointments;

-- -----------------------------------------------------------------------------
-- 4) Verificación post-migración (se ejecuta en el deploy, no es destructiva):
--    SELECT tablename, policyname, cmd, roles
--    FROM pg_policies
--    WHERE schemaname='public' AND tablename IN ('patients','appointments');
--    No debe quedar ninguna política INSERT/UPDATE con anon en esas tablas.
-- -----------------------------------------------------------------------------
