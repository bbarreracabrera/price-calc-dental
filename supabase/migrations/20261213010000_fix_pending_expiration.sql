-- Migración: fix de la expiración de citas pendientes de pago (C2)
-- =====================================================================
-- PROBLEMA (chequeo integral, hallazgo C2):
--   La función expire_pending_appointments() (20261206120000) comparaba
--   (data->>'updated_at')::timestamptz < now() - interval '2 hours', pero
--   create-booking escribía la cita con created_at y SIN updated_at en el
--   JSONB: para esas filas la comparación era NULL y la cita NUNCA expiraba,
--   reteniendo la franja para siempre.
--
-- CORRECCIÓN (doble):
--   a) create-booking ahora escribe data.updated_at = created_at (commit de
--      código de esta misma tanda). Cubre las citas nuevas.
--   b) Esta migración reemplaza la función para usar
--      COALESCE(data->>'updated_at', data->>'created_at')::timestamptz:
--      las filas históricas (sin updated_at pero con created_at) también
--      expiran. Filas sin ninguno de los dos campos (no deberían existir:
--      create-booking siempre escribió created_at) quedan sin expirar;
--      verificarlas con el SELECT del README-FIXES-CHEQUEO.md.
--
-- El cron job pg_cron 'expire-pending-bookings' NO se duplica: se usa el
-- mismo patrón de 20261206120000 (unschedule + schedule con guard), que es
-- idempotente al re-ejecutar la migración.

-- 1) Función reemplazada (CREATE OR REPLACE: misma firma/retorno) ---------
CREATE OR REPLACE FUNCTION public.expire_pending_appointments()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    expired_count integer;
BEGIN
    UPDATE public.appointments
    SET data = data || jsonb_build_object(
        'status', 'cancelado',
        'canceled_reason', 'Pago no completado',
        'updated_at', now()
    )
    WHERE data->>'status' = 'pending_payment'
      AND COALESCE(data->>'updated_at', data->>'created_at')::timestamptz
            < now() - interval '2 hours';

    GET DIAGNOSTICS expired_count = ROW_COUNT;
    RETURN expired_count;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_pending_appointments() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.expire_pending_appointments() IS
'Cancela (status cancelado) las citas públicas pendientes de pago hace más de 2 horas. Referencia de antigüedad: COALESCE(data.updated_at, data.created_at) (fix C2: cubre filas históricas sin updated_at). Idempotente, cada 15 min con pg_cron.';

-- 2) Re-programar el job pg_cron sin duplicar (mismo patrón que 20261206120000)
DO $outer$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            PERFORM cron.unschedule('expire-pending-bookings');
        EXCEPTION WHEN others THEN
            NULL; -- el job aún no existía
        END;
        PERFORM cron.schedule(
            'expire-pending-bookings',
            '*/15 * * * *',
            'SELECT public.expire_pending_appointments()'
        );
    ELSE
        RAISE NOTICE 'pg_cron no está disponible: programar expire_pending_appointments() manualmente cada 15 min';
    END IF;
END;
$outer$;
