-- Migración: expiración de citas públicas que quedaron pendientes de pago
-- ========================================================================
-- Las citas creadas por create-booking nacen con data.status = 'pending_payment'
-- y solo el webhook de MercadoPago las mueve a 'agendado' (pago aprobado) o
-- 'rechazado'. Si el paciente nunca completa el pago, la cita queda reteniendo
-- el horario para siempre: este job la cancela 2 horas después de su última
-- actualización (data.updated_at; también cubre el caso de un reintento de pago
-- que actualizó la cita más tarde, porque el webhook escribe updated_at).
--
-- Diseño:
-- - SECURITY DEFINER: el UPDATE debe pasar aunque ninguna política RLS cubra
--   al rol del cron. La función NO expone datos (solo retorna conteos) y solo
--   toca el subconjunto exacto de filas pendientes vencidas.
-- - Idempotente: puede ejecutarse cualquier cantidad de veces en el mismo
--   minuto sin efectos adicionales (el UPDATE es condicional; si pg_cron
--   encadena dos corridas, la segunda simplemente cancela 0 filas).
-- - El schedule usa el patrón IF NOT EXISTS para poder re-ejecutar la
--   migración sin duplicar el job.
--
-- NOTIFICACIÓN AL ADMIN DE LA CITA EXPIRADA: pendiente a propósito. Invocar
-- la Edge Function send-email desde una función SQL no es posible sin pg_net
-- y expondría la complejidad del envío al cron; lo más simple (registrar en
-- reminder_log) también requiere extender el esquema de esa tabla. Se deja
-- documentado en README-PAGO-FLUJO.md y NO bloquea este job.

-- 1) Función que expira las citas pendientes vencidas -----------------------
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
      AND (data->>'updated_at')::timestamptz < now() - interval '2 hours';

    GET DIAGNOSTICS expired_count = ROW_COUNT;
    RETURN expired_count;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_pending_appointments() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.expire_pending_appointments() IS
'Cancela (status cancelado) las citas públicas pendientes de pago hace más de 2 horas. Idempotente, programada cada 15 min con pg_cron.';

-- 2) Schedule pg_cron: cada 15 minutos --------------------------------------
-- El proyecto usa pg_cron para send-reminders (ver PENDIENTES.md); la
-- extensión ya está disponible en el proyecto. Se desprograma y reprograma
-- el job con el mismo nombre dentro de un bloque con guard de excepción:
-- re-ejecutar la migración NUNCA deja jobs duplicados (patrón IF NOT EXISTS).
-- El SQL Editor consume los bloques $$ anidados: el comando del job
-- se construye como texto con comillas simples dobladas, sin $$.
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
