-- Migración: sello server-side de evoluciones bloqueadas (legal, F-C)
-- =====================================================================
-- CONTEXTO: el bloqueo permanente de evoluciones (requisito legal,
-- Ley 20.584 — ficha clínica) hoy es SOLO CLIENTE: PatientEvolutionTab
-- escribe locked/locked_at/locked_by dentro de patients.data JSONB
-- (commit 5a303f1, ya en main). Un UPDATE directo por API puede editar
-- o borrar una evolución sellada sin que nada lo impida.
--
-- POLÍTICA DECIDIDA POR EL USUARIO: una vez bloqueada, NUNCA se
-- desbloquea. Las erratas futuras se registran como ENTRADA NUEVA tipo
-- folio (se añade una evolución nueva que refiere la corrección); el
-- registro original NO se toca, NO se edita y NO se elimina.
--
-- FIX: trigger BEFORE UPDATE OR DELETE sobre public.patients que, para
-- todo caller que NO sea service_role (edge functions / webhooks / jobs)
-- ni el master (God Mode), compara por id cada evolución con
-- locked:true de la fila VIEJA contra la fila NUEVA y RECHAZA
-- (RAISE EXCEPTION 'EVOLUCION_SELLADA') si:
--   (a) desaparece una evolución sellada,
--   (b) se le quita o cambia locked (desbloqueo),
--   (c) se cambia su content (edición del original).
--
-- Se PERMITE sin restricción:
--   · añadir evoluciones nuevas (así funciona la errata tipo folio),
--   · editar evoluciones NO bloqueadas (locked false/null),
--   · tocar todo el resto del JSONB de patients (personal, agenda, etc.).
--
-- DETALLES DE COMPATIBILIDAD (verificados contra el cliente):
--   · locked_by lo escribe el cliente como session?.user?.email
--     (PatientEvolutionTab.lockEvolution); el trigger NO valida ese
--     campo, solo inmutabilidad: el sello aplica igual quién sea.
--   · Las evoluciones del demo/legacy con locked:null o sin locked se
--     tratan como NO selladas (COALESCE a false): el flujo actual de
--     guardar/editar no se rompe.
--   · id de evolución es numérico (Date.now()); la comparación se hace
--     por representación de texto (e->>'id'), inmune al tipo jsonb.
--   · La clave legacy 'clinical.evolution' (singular) la migra el
--     cliente a 'evolutions' al primer guardado (PatientEvolutionTab);
--     el sello vigila 'evolutions', que es donde el cliente escribe hoy.
--
-- NOTA SOBRE el bloque de supresión (DELETE): el paciente completo no
-- puede eliminarse por API mientras tenga evoluciones selladas (el
-- borrado de la fila destruiría el sello). La eliminación lógica del
-- cliente (deleted_at) no pasa por aquí.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.tg_guard_evolutions_seal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    e_vieja jsonb;
    e_nueva jsonb;
BEGIN
    -- Escritores con poder de sellar/desellar: service_role (edge
    -- functions, webhooks, mantenimiento) y el master (God Mode).
    -- Todo lo demás (clínica autenticada, lab, anon) pasa por el sello.
    IF (auth.role() = 'service_role')
       OR ((auth.jwt() ->> 'email') = 'b.barreracabrera.dent@gmail.com') THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    -- DELETE: no puede eliminarse la fila del paciente si porta sellos.
    IF (TG_OP = 'DELETE') THEN
        IF EXISTS (
            SELECT 1
            FROM jsonb_array_elements(COALESCE(OLD.data #> '{clinical,evolutions}', '[]'::jsonb)) AS t(ev)
            WHERE COALESCE((ev ->> 'locked')::boolean, false)
        ) THEN
            RAISE EXCEPTION 'EVOLUCION_SELLADA: el paciente tiene evoluciones selladas y su ficha no puede eliminarse (política de erratas: entrada nueva tipo folio)';
        END IF;
        RETURN OLD;
    END IF;

    -- UPDATE: cada evolución locked:true de la fila vieja debe existir en
    -- la fila nueva, seguir locked y conservar su content byte a byte.
    FOR e_vieja IN
        SELECT ev
        FROM jsonb_array_elements(COALESCE(OLD.data #> '{clinical,evolutions}', '[]'::jsonb)) AS t(ev)
        WHERE COALESCE((ev ->> 'locked')::boolean, false)
    LOOP
        SELECT ev INTO e_nueva
        FROM jsonb_array_elements(COALESCE(NEW.data #> '{clinical,evolutions}', '[]'::jsonb)) AS t(ev)
        WHERE (ev ->> 'id') = (e_vieja ->> 'id');

        -- (a) la sellada desaparece
        IF e_nueva IS NULL THEN
            RAISE EXCEPTION 'EVOLUCION_SELLADA: la evolución % está sellada y no puede eliminarse de la ficha', (e_vieja ->> 'id');
        END IF;

        -- (b) quitar / apagar el sello
        IF COALESCE((e_nueva ->> 'locked')::boolean, false) IS DISTINCT FROM true THEN
            RAISE EXCEPTION 'EVOLUCION_SELLADA: la evolución % está sellada y no puede desbloquearse', (e_vieja ->> 'id');
        END IF;

        -- (c) editar el contenido del original (la errata va como folio nuevo)
        IF (e_nueva ->> 'content') IS DISTINCT FROM (e_vieja ->> 'content') THEN
            RAISE EXCEPTION 'EVOLUCION_SELLADA: la evolución % está sellada y su contenido es inmutable (política de erratas: registrar una entrada nueva tipo folio)', (e_vieja ->> 'id');
        END IF;
    END LOOP;

    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.tg_guard_evolutions_seal() IS
'F-C sello legal de evoluciones: para callers que no son service_role ni master, rechaza cualquier UPDATE/DELETE de patients que (a) elimine una evolución locked:true, (b) le quite el sello o (c) cambie su content. Permite añadir evoluciones nuevas (erratas = entrada nueva tipo folio) y editar las no bloqueadas. locked/locked_at/locked_by los escribe el cliente (PatientEvolutionTab).';

DROP TRIGGER IF EXISTS patients_evolution_seal ON public.patients;
CREATE TRIGGER patients_evolution_seal
    BEFORE UPDATE OR DELETE ON public.patients
    FOR EACH ROW
    EXECUTE FUNCTION public.tg_guard_evolutions_seal();

COMMENT ON TRIGGER patients_evolution_seal ON public.patients IS
'Política de erratas (decisión del usuario): una evolución sellada (locked:true) NUNCA se desbloquea, no se edita y no se elimina; la corrección se registra como entrada nueva tipo folio. Service_role y el master quedan fuera del sello para mantenimiento y portabilidad de datos.';
