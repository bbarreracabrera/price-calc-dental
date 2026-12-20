-- Fix: un registro sin abonos en payments[] (pago legacy en `paid` o monto
-- sin abonos) debe poder marcarse como boleta emitida a nivel de registro.
-- Reemplaza solo cxc_mark_abonos_boleta; no cambia datos existentes.

CREATE OR REPLACE FUNCTION public.cxc_mark_abonos_boleta(
    p_financial_id text,
    p_abono_ids text[] DEFAULT ARRAY[]::text[],
    p_abono_idx integer[] DEFAULT ARRAY[]::integer[],
    p_fecha timestamptz DEFAULT now()
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_email text := public.my_clinic_admin();
    v_data jsonb;
    v_payments jsonb;
    v_new jsonb := '[]'::jsonb;
    v_p jsonb;
    v_i integer;
    v_all boolean;
BEGIN
    IF v_email IS NULL OR v_email = '' THEN
        RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
    END IF;
    SELECT data INTO v_data
    FROM public.financials
    WHERE id = p_financial_id AND admin_email = v_email AND deleted_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cuenta por cobrar no encontrada' USING ERRCODE = 'P0002';
    END IF;

    v_payments := coalesce(v_data->'payments', '[]'::jsonb);
    IF jsonb_array_length(v_payments) > 0 THEN
        FOR v_i IN 0..jsonb_array_length(v_payments) - 1 LOOP
            v_p := v_payments->v_i;
            IF (coalesce(v_p->>'id', '') = ANY(coalesce(p_abono_ids, ARRAY[]::text[])))
               OR (v_i = ANY(coalesce(p_abono_idx, ARRAY[]::integer[]))) THEN
                IF NOT coalesce((v_p->>'boleta_emitida')::boolean, false) THEN
                    v_p := jsonb_set(v_p, '{boleta_emitida}', 'true', true);
                    v_p := jsonb_set(v_p, '{boleta_fecha}', to_jsonb(p_fecha), true);
                END IF;
            END IF;
            v_new := v_new || jsonb_build_array(v_p);
        END LOOP;
    END IF;

    v_all := (jsonb_array_length(v_new) = 0) OR NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_new) e
        WHERE NOT coalesce((e->>'boleta_emitida')::boolean, false)
    );
    v_data := jsonb_set(v_data, '{payments}', v_new, true);

    UPDATE public.financials
    SET data = v_data,
        boleta_emitida = coalesce(boleta_emitida, false) OR v_all,
        boleta_fecha = CASE WHEN v_all THEN coalesce(boleta_fecha, p_fecha) ELSE boleta_fecha END
    WHERE id = p_financial_id;

    RETURN jsonb_build_object('ok', true, 'all_emitted', v_all, 'financial', v_data);
END;
$$;

REVOKE ALL ON FUNCTION public.cxc_mark_abonos_boleta(text, text[], integer[], timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cxc_mark_abonos_boleta(text, text[], integer[], timestamptz) TO authenticated, service_role;
