-- Migración: audit_logs inmutable (append-only) para el tenant
-- =====================================================================
-- docs/legal §5.11 señalaba que audit_logs "no es un log inmutable
-- append-only (no hay trigger)". El Decreto 41 (arts. 8-9, registro de
-- accesos del dato personal) y la trazabilidad que exige la revisión
-- legal requieren que la pista de auditoría no pueda editarse ni
-- borrarse desde el cliente.
--
-- FIX: patrón del sello de evoluciones (20261213140000): trigger que
-- rechaza UPDATE y DELETE de audit_logs para todo caller que NO sea
-- service_role (edge functions, jobs) ni el master (God Mode). También
-- se bloquea TRUNCATE a nivel de statement y se revocan UPDATE/DELETE
-- directos de anon/authenticated (defensa en profundidad: sin trigger
-- RLS que los cubra, no deben siquiera tener el privilegio).
--
-- INSERT sigue abierto para las RPC (SECURITY DEFINER) y service_role:
-- la inmutabilidad protege el registro existente, no impide crear uno.
-- La corrección de emergencia de un registro equivocado queda como
-- operación documentada del service_role/master.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.tg_audit_logs_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    -- Escritores con poder de corrección documentada: service_role
    -- (edge functions, cron, mantenimiento) y el master (God Mode).
    IF (auth.role() = 'service_role')
       OR ((auth.jwt() ->> 'email') = 'b.barreracabrera.dent@gmail.com') THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    RAISE EXCEPTION 'AUDIT_LOG_INMUTABLE: audit_logs es append-only; no se permite % (Decreto 41 arts. 8-9: registro de accesos). La corrección de emergencia es operación del service_role, documentada.',
        TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON public.audit_logs
    FOR EACH ROW EXECUTE FUNCTION public.tg_audit_logs_immutable();

DROP TRIGGER IF EXISTS trg_audit_logs_no_truncate ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_no_truncate
    BEFORE TRUNCATE ON public.audit_logs
    FOR EACH STATEMENT EXECUTE FUNCTION public.tg_audit_logs_immutable();

-- Defensa en profundidad: sin grants, ni siquiera un caller authenticated
-- puede intentar la operación por API antes del trigger.
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.audit_logs FROM anon, authenticated;

COMMENT ON TABLE public.audit_logs IS
'Pista de auditoría append-only (Decreto 41 arts. 8-9): trigger rechaza UPDATE/DELETE/TRUNCATE salvo service_role y master. La inserción es operada por RPC/edge functions.';
