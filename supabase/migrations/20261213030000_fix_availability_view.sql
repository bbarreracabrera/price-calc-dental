-- Migración: fix C6 — la vista pública de disponibilidad ignora citas
-- canceladas/rechazadas y soft-deleted
-- =====================================================================
-- PROBLEMA (chequeo integral, hallazgo C6): public_appointments_availability
-- (20261124120000) solo filtraba deleted_at IS NULL: una cita CANCELADA o
-- RECHAZADA seguía apareciendo como "ocupada" en la landing, y el slot
-- quedaba bloqueado para siempre hasta que alguien la eliminara de verdad
-- (hard delete). Con el fix C4 (create-booking bloquea slots contra el mismo
-- criterio server-side) la desincronía era visible: el slot se liberaba en
-- la base pero la vista pública seguía mostrándolo ocupado.
--
-- CAMBIO: DROP VIEW + CREATE VIEW replicando la definición vigente de
-- 20261124120000 (columnas admin_email/date/time/duration, filtro de
-- clínicas con publicSlug activo, security_barrier, security_invoker=false)
-- y agregando al WHERE:
--     AND COALESCE(a.data->>'status', 'agendado') NOT IN ('cancelado', 'rechazado')
-- El COALESCE replica el criterio de create-booking y del índice único
-- parcial (20261213020000): una fila sin status explícito se asume activa.
--
-- NOTA: no es CREATE OR REPLACE porque no cambian tipos de columnas sino el
-- WHERE; igualmente se hace DROP para el caso patológico en que la vista de
-- producción aún tuviera la definición antigua de base_schema.sql
-- (security_invoker='true', columnas distintas): DROP + CREATE normaliza.
--
-- DEPENDENCIAS: no hay vistas dependientes ni políticas sobre la vista
-- (RLS no aplica: security_invoker=false). El único privilegio dependiente
-- es el GRANT SELECT a anon, que se pierde con el DROP y se re-crea acá.
-- =====================================================================

DROP VIEW IF EXISTS public.public_appointments_availability;

CREATE VIEW public.public_appointments_availability AS
SELECT
    a.admin_email,
    a.data->>'date'                          AS date,
    a.data->>'time'                          AS "time",
    a.data->>'duration'                      AS duration
FROM public.appointments a
WHERE a.deleted_at IS NULL
  AND COALESCE(a.data->>'status', 'agendado') NOT IN ('cancelado', 'rechazado')
  AND a.admin_email IN (
        SELECT s.admin_email
        FROM public.settings s
        WHERE s.id = 'general'
          AND s.data->>'publicSlug' IS NOT NULL
          AND s.data->>'publicSlug' <> ''
  );

ALTER VIEW public.public_appointments_availability SET (security_barrier = true);
ALTER VIEW public.public_appointments_availability SET (security_invoker = false);

-- La landing llama con el rol anon. No se otorga más (sin INSERT/
-- UPDATE/DELETE: la vista es de solo lectura por diseño).
GRANT SELECT ON public.public_appointments_availability TO anon;

COMMENT ON VIEW public.public_appointments_availability IS
'Vista pública de franjas ocupadas para la landing de reservas. Solo admin_email/date/time/duration de citas NO eliminadas y NO canceladas/rechazadas de clínicas con publicSlug. Sin datos de pacientes. Consultada por PublicBooking.jsx (SELECT anon). Fix C6: alineada con el criterio de bloqueo de create-booking y del índice uq_appointments_slot_activo.';
