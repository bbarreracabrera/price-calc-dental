-- Migración: el slot único de agenda debe distinguir al profesional.
-- =====================================================================
-- El índice anterior uq_appointments_slot_activo era único por
-- (admin_email, fecha, hora) SIN profesional. Eso bloqueaba que dos
-- dentistas de la misma clínica atendieran a la misma hora.
--
-- Nuevo criterio: (clínica, fecha, hora, profesional). El profesional se
-- identifica por dentist_email; si una cita manual solo tiene nombre, se
-- usa dentist_name; las citas públicas sin profesional comparten '' y
-- siguen sin poder duplicarse entre sí.
--
-- Se conserva el predicado de citas activas (no soft-deleted, no
-- cancelado/rechazado). Antes de soltar el índice anterior se pre-chequea
-- que no existan duplicados con la clave nueva; si existieran, la
-- migración aborta sin cambiar nada.

DO $outer$
DECLARE
    dup_count integer;
BEGIN
    SELECT count(*) INTO dup_count
    FROM (
        SELECT
            admin_email,
            data->>'date' AS fecha,
            data->>'time' AS hora,
            COALESCE(NULLIF(data->>'dentist_email', ''), NULLIF(data->>'dentist_name', ''), '') AS profesional
        FROM public.appointments
        WHERE deleted_at IS NULL
          AND data->>'date' IS NOT NULL
          AND data->>'time' IS NOT NULL
          AND COALESCE(data->>'status', 'agendado') NOT IN ('cancelado', 'rechazado')
        GROUP BY admin_email, data->>'date', data->>'time',
            COALESCE(NULLIF(data->>'dentist_email', ''), NULLIF(data->>'dentist_name', ''), '')
        HAVING count(*) > 1
    ) d;

    IF dup_count > 0 THEN
        RAISE EXCEPTION 'Hay % combinaciones (clínica, fecha, hora, profesional) duplicadas; limpiar antes de crear el índice nuevo.', dup_count;
    END IF;
END;
$outer$;

DROP INDEX IF EXISTS public.uq_appointments_slot_activo;

CREATE UNIQUE INDEX uq_appointments_slot_activo
    ON public.appointments (
        admin_email,
        (data->>'date'),
        (data->>'time'),
        (COALESCE(NULLIF(data->>'dentist_email', ''), NULLIF(data->>'dentist_name', ''), ''))
    )
    WHERE deleted_at IS NULL
      AND COALESCE(data->>'status', 'agendado') NOT IN ('cancelado', 'rechazado');

COMMENT ON INDEX public.uq_appointments_slot_activo IS
'Anti doble-booking por profesional: un único appointment activo por (admin_email, fecha, hora, profesional). Dos profesionales pueden atender a la misma hora. Citas canceladas/rechazadas o soft-deleted liberan el slot.';

-- La vista pública es clinic-wide (no elige profesional). Con dos citas
-- simultáneas de distintos profesionales, DISTINCT evita filas repetidas.
CREATE OR REPLACE VIEW public.public_appointments_availability AS
SELECT DISTINCT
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
GRANT SELECT ON public.public_appointments_availability TO anon;

COMMENT ON VIEW public.public_appointments_availability IS
'Vista pública de franjas ocupadas para la landing de reservas. Solo admin_email/date/time/duration de citas NO eliminadas y NO canceladas/rechazadas de clínicas con publicSlug. Sin datos de pacientes. Consultada por PublicBooking.jsx (SELECT anon). DISTINCT para no duplicar franjas cuando hay varios profesionales en paralelo.';
