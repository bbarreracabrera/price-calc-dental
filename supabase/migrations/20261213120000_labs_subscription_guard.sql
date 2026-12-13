-- Migración: guard de suscripción en public.labs (chequeo 2, C1/F1)
-- =====================================================================
-- HALLAZGO (crítico): la policy UPDATE "Labs actualizan su perfil"
-- (20261213100000_labs_tenant.sql:78-81) solo ancla admin_email (USING y
-- WITH CHECK contra get_my_email()). Cualquier lab autenticado puede
-- escribir data COMPLETO por API y auto-concederse Lab Pro:
--
--   supabase.from('labs').update({
--     data: { ...perfil, subscription: { status: 'active', plan: 'pro',
--             current_period_end: '2099-12-31' } }
--   }).eq('admin_email', auth.email())   -- pasa la policy
--
-- El valor de subscription lo escribe EXCLUSIVAMENTE el dispatcher de
-- preapproval de mercadopago-webhook (service role, external_reference
-- 'lab:<admin_email>') y el master. El cliente solo lo LEE.
--
-- FIX: trigger BEFORE UPDATE que, para TODO caller que no sea service_role
-- ni el master, fuerza NEW.data a conservar el valor de subscription de la
-- fila vieja (byte a byte). Si la fila vieja no tenía subscription, se
-- ELIMINA la clave de NEW.data (un jsonb_set contra SQL NULL no haría
-- nada y dejaría pasar una subscription inyectada).
--
-- El resto de data (perfil, catálogo, settings) sigue editable por el
-- dueño del lab: el guard es quirúrgico (una clave del JSONB).
--
-- Policy UPDATE: NO requiere cambios. "Labs actualizan su perfil" ya
-- hace admin_email inmutable (USING = WITH CHECK contra get_my_email());
-- el trigger cubre exactamente lo que la policy no puede expresar
-- (preservación de una clave dentro del JSONB).

CREATE OR REPLACE FUNCTION public.tg_guard_labs_subscription()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    -- Escritores legítimos de subscription: service_role (webhooks MP /
    -- edge functions) y el master (God Mode). Todo lo demás es cliente
    -- autenticado (el lab dueño) o anónimo: subscription se preserva.
    IF (auth.role() IS DISTINCT FROM 'service_role')
       AND (auth.jwt() ->> 'email' IS DISTINCT FROM 'b.barreracabrera.dent@gmail.com') THEN
        IF OLD.data IS NOT NULL AND OLD.data ? 'subscription' THEN
            NEW.data := jsonb_set(NEW.data, '{subscription}', OLD.data #> '{subscription}');
        ELSE
            -- La fila no tenía subscription: se elimina cualquier clave
            -- inyectada por el cliente (jsonb_set con NULL no tocaría nada).
            NEW.data := NEW.data - 'subscription';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.tg_guard_labs_subscription() IS
'Chequeo 2 (C1/F1): preserva labs.data.subscription en UPDATEs de clientes. Solo service_role (mercadopago-webhook) y el master pueden escribir subscription. El lab dueño edita el resto del JSONB sin tocarla.';

DROP TRIGGER IF EXISTS labs_guard_subscription ON public.labs;
CREATE TRIGGER labs_guard_subscription BEFORE UPDATE ON public.labs
    FOR EACH ROW EXECUTE FUNCTION public.tg_guard_labs_subscription();

-- Flujo de renovación resultante (documentación):
-- ---------------------------------------------------------------------
--   1. El lab pulsa "Suscribirse/Renovar Lab Pro" → saas-subscribe
--      (edge, service role) crea el preapproval con back_url
--      FRONTEND_URL/?pago=exitoso&entity=lab.
--   2. mercadopago-webhook recibe el evento preapproval, resuelve
--      external_reference 'lab:<admin_email>' y hace UPDATE de labs.data
--      con MERGE PARCIAL como service_role → auth.role() = 'service_role'
--      → el trigger NO interviene (escritura legítima).
--   3. Cualquier UPDATE del lab dueño (perfil, catálogo, settings) pasa
--      por el trigger: subscription se conserva intacta aunque el
--      cliente envíe un data completo con snapshot stale (ver F3:
--      LabShell ahora además hace merge fresco en cliente).
--   4. El cliente LEE subscription desde labs.data / la app la evalúa
--      con isVencida() (subscriptionGuard.js) para el bloqueo unificado.
