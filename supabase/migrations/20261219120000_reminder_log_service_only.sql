-- =================================================================
-- ShiningCloud Dental — Migración 2026-12-19
-- reminder_log contiene patient_email y solo lo usa la Edge Function
-- send-reminders con service_role. La policy anterior permitía a
-- CUALQUIER usuario authenticated leer/escribir toda la tabla
-- (cross-tenant). Se elimina ese acceso directo y se deja solo
-- service_role, que ya bypassa RLS para la inserción del cron.
--
-- Idempotente: segura de re-ejecutar.
-- Aplicar con `supabase db push` o en SQL Editor antes de desplegar
-- una versión que dependa de este endurecimiento.
-- =================================================================

ALTER TABLE public.reminder_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.reminder_log;

-- No hay lectura de reminder_log desde el frontend: el único consumidor
-- es send-reminders (service_role). Revocar privilegios evita que un
-- JWT authenticated pueda saltarse la ausencia de policy vía PostgREST.
REVOKE ALL PRIVILEGES ON TABLE public.reminder_log FROM PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE public.reminder_log FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.reminder_log TO service_role;

COMMENT ON TABLE public.reminder_log IS
  'Registro interno de recordatorios enviados. Contiene patient_email: acceso directo solo service_role (send-reminders). No exponer a anon/authenticated.';
