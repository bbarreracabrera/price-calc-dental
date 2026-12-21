-- Migración: revisión mensual de retención de pacientes
-- =====================================================================
-- Ley 21.719 (limitación de la finalidad/plazo) + Decreto 41: los datos
-- no pueden conservarse indefinidamente sin revisión. La ficha clínica
-- se conserva >= 15 años contados desde el ÚLTIMO INGRESO DE INFORMACIÓN
-- (Decreto 41/2012 art. 11; Ley 20.584 art. 13), NO desde el egreso ni
-- desde la "última atención": la ficha es cronológica y acumulativa y
-- cada nuevo ingreso parte el conteo (corrección de premisa de la
-- GUIA-REVISION-ABOGADO §0.3/§2.4). patients.updated_at (tg_set_updated_at)
-- se usa como proxy del último ingreso. Hoy no existe ningún mecanismo
-- que detecte pacientes cuyo plazo cumplió.
--
-- DISEÑO DECIDIDO: el job NO borra y NO bloquea nada. Cuenta los
-- pacientes cuyo último movimiento (patients.updated_at, mantenido por
-- tg_set_updated_at) tiene más de 15 años y deja el conteo documentado
-- en audit_logs (action RETENTION_REVIEW) por clínica, con la decisión
-- marcada PENDIENTE_DUENO: la eliminación o el bloqueo del registro es
-- una decisión del dueño de la clínica (y puede chocar con sellos de
-- evoluciones o plazos distintos por tipo de dato; el borrado fino es
-- tema aparte y queda explícitamente NO implementado).
--
-- Minimización: el registro de auditoría guarda CONTEOS, nunca la lista
-- de pacientes.
--
-- Programación: pg_cron mensual 'retention-review' (día 2, 07:00 UTC,
-- después del cierre de mes). Patrón idempotente del proyecto
-- (unschedule + schedule dentro de guard, como 20261206120000).
-- =====================================================================

CREATE OR REPLACE FUNCTION public.retention_review()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_limite timestamptz := now() - interval '15 years';
    v_total integer;
    r record;
    v_por_clinica jsonb := '[]'::jsonb;
BEGIN
    SELECT count(*) INTO v_total
    FROM public.patients
    WHERE updated_at < v_limite;

    FOR r IN
        SELECT admin_email, count(*) AS n
        FROM public.patients
        WHERE updated_at < v_limite
        GROUP BY admin_email
    LOOP
        INSERT INTO public.audit_logs (user_email, action, patient_id, details, admin_email)
        VALUES (
            null,
            'RETENTION_REVIEW',
            null,
            jsonb_build_object(
                'pacientes_mayores_15_anios', r.n,
                'corte_referencia', to_char(v_limite, 'YYYY-MM-DD'),
                'criterio', 'ultimo movimiento (patients.updated_at) anterior a 15 anos',
                'decision', 'PENDIENTE_DUENO',
                'nota', 'Revision de retencion: no se elimino ni bloqueo ningun registro. La eliminacion o el bloqueo es decision documentada del dueno de la clinica (Ley 21.719; Decreto 41).',
                'ejecutado_por', 'pg_cron:retention-review'
            ),
            r.admin_email
        );
        v_por_clinica := v_por_clinica || jsonb_build_object(
            coalesce(r.admin_email, '(sin tenant)'), r.n
        );
    END LOOP;

    RETURN jsonb_build_object(
        'total', v_total,
        'por_clinica', v_por_clinica,
        'eliminados', 0,
        'bloqueados', 0
    );
END;
$$;

-- Solo el cron la invoca: ni anon ni authenticated ni PUBLIC.
REVOKE ALL ON FUNCTION public.retention_review() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.retention_review() IS
'Cuenta pacientes con ultimo movimiento > 15 anos y registra el conteo en audit_logs (RETENTION_REVIEW, decision PENDIENTE_DUENO). NO elimina ni bloquea nada. Programada mensualmente con pg_cron (retention-review).';

-- Schedule mensual idempotente (mismo patrón que expire-pending-bookings).
DO $outer$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            PERFORM cron.unschedule('retention-review');
        EXCEPTION WHEN others THEN
            NULL; -- el job aún no existía
        END;
        PERFORM cron.schedule(
            'retention-review',
            '0 7 2 * *',
            'SELECT public.retention_review()'
        );
    ELSE
        RAISE NOTICE 'pg_cron no está disponible: programar retention_review() manualmente cada mes';
    END IF;
END;
$outer$;
