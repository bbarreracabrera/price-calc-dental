-- =====================================================================
-- Base atómica para cobros CxC (MercadoPago link/QR + abonos manuales).
-- Motivo: AbonoModal y BoletaAssistantModal hacían upsert del JSONB
-- completo de financials; un webhook MP y un abono manual concurrentes
-- podían pisarse. Aquí se centraliza toda mutación en RPC con FOR UPDATE.
-- Idempotencia de dinero: PK mp_payment_id en el ledger.
-- =====================================================================

-- 1. Tablas -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cxc_payment_links (
    id text PRIMARY KEY,
    admin_email text NOT NULL,
    financial_id text NOT NULL REFERENCES public.financials(id) ON DELETE CASCADE,
    idempotency_key text NOT NULL,
    amount bigint NOT NULL CHECK (amount > 0),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'paid', 'expired', 'cancelled')),
    preference_id text,
    init_point text,
    link_token text NOT NULL,
    cuota_n integer,
    cuota_total integer,
    expires_at timestamptz,
    paid_payment_id text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT cxc_links_idem_uniq UNIQUE (admin_email, idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.cxc_mp_payments (
    mp_payment_id text PRIMARY KEY,
    admin_email text NOT NULL,
    financial_id text NOT NULL REFERENCES public.financials(id) ON DELETE CASCADE,
    link_id text,
    status text NOT NULL,
    transaction_amount bigint NOT NULL DEFAULT 0,
    refunded_amount bigint NOT NULL DEFAULT 0,
    applied_amount bigint NOT NULL DEFAULT 0,
    date_approved timestamptz,
    external_reference text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cxc_links_financial ON public.cxc_payment_links (financial_id);
CREATE INDEX IF NOT EXISTS idx_cxc_payments_financial ON public.cxc_mp_payments (financial_id);
CREATE INDEX IF NOT EXISTS idx_cxc_payments_link ON public.cxc_mp_payments (link_id);

ALTER TABLE public.cxc_payment_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cxc_mp_payments ENABLE ROW LEVEL SECURITY;

-- El equipo de la clínica puede LEER los links/ledger de su clínica.
-- Toda escritura ocurre por RPC SECURITY DEFINER (abajo).
DROP POLICY IF EXISTS "Clinica lee links de cobro" ON public.cxc_payment_links;
CREATE POLICY "Clinica lee links de cobro" ON public.cxc_payment_links
    FOR SELECT TO authenticated
    USING (admin_email = public.my_clinic_admin());

DROP POLICY IF EXISTS "Clinica lee pagos MP de cobro" ON public.cxc_mp_payments;
CREATE POLICY "Clinica lee pagos MP de cobro" ON public.cxc_mp_payments
    FOR SELECT TO authenticated
    USING (admin_email = public.my_clinic_admin());

REVOKE ALL ON public.cxc_payment_links FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.cxc_mp_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.cxc_payment_links TO authenticated;
GRANT SELECT ON public.cxc_mp_payments TO authenticated;
GRANT ALL ON public.cxc_payment_links TO service_role;
GRANT ALL ON public.cxc_mp_payments TO service_role;

-- 2. Abono manual atómico -------------------------------------------------
CREATE OR REPLACE FUNCTION public.cxc_append_manual_abono(
    p_financial_id text,
    p_abono jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_email text := public.my_clinic_admin();
    v_data jsonb;
    v_payments jsonb;
    v_abono jsonb;
    v_paid numeric;
    v_id text;
BEGIN
    IF v_email IS NULL OR v_email = '' THEN
        RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
    END IF;
    IF p_abono IS NULL OR coalesce(nullif(p_abono->>'amount', '')::numeric, 0) <= 0 THEN
        RAISE EXCEPTION 'Monto de abono inválido' USING ERRCODE = '22023';
    END IF;

    SELECT data INTO v_data
    FROM public.financials
    WHERE id = p_financial_id AND admin_email = v_email AND deleted_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cuenta por cobrar no encontrada' USING ERRCODE = 'P0002';
    END IF;

    v_payments := coalesce(v_data->'payments', '[]'::jsonb);
    -- Migra el campo legacy paid a un pago "Histórico" antes del primer abono,
    -- igual que hacía AbonoModal, para no perder lo ya pagado.
    IF jsonb_array_length(v_payments) = 0 AND coalesce((v_data->>'paid')::numeric, 0) > 0 THEN
        v_payments := v_payments || jsonb_build_array(jsonb_build_object(
            'amount', (v_data->>'paid')::numeric,
            'method', 'Histórico',
            'date', coalesce(v_data->>'date', to_char(current_date, 'YYYY-MM-DD'))
        ));
    END IF;

    v_id := coalesce(nullif(p_abono->>'id', ''), 'ab_' || gen_random_uuid()::text);
    v_abono := jsonb_set(jsonb_set(p_abono, '{id}', to_jsonb(v_id), true), '{boleta_emitida}', 'false', true);
    v_payments := v_payments || jsonb_build_array(v_abono);
    v_paid := (SELECT coalesce(sum((x->>'amount')::numeric), 0) FROM jsonb_array_elements(v_payments) x);
    v_data := jsonb_set(coalesce(v_data, '{}'::jsonb), '{payments}', v_payments, true);
    v_data := jsonb_set(v_data, '{paid}', to_jsonb(v_paid), true);

    UPDATE public.financials
    SET data = v_data, boleta_emitida = false
    WHERE id = p_financial_id;

    RETURN jsonb_build_object('ok', true, 'abono', v_abono, 'paid', v_paid, 'financial', v_data);
END;
$$;

REVOKE ALL ON FUNCTION public.cxc_append_manual_abono(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cxc_append_manual_abono(text, jsonb) TO authenticated, service_role;

-- 3. Marcar abonos como boleta emitida (por id; índice solo legacy) ------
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

    v_all := jsonb_array_length(v_new) > 0 AND NOT EXISTS (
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

-- 4. Registro idempotente de pagos MP (solo service_role) -----------------
CREATE OR REPLACE FUNCTION public.cxc_register_mp_payment(
    p_financial_id text,
    p_clinic_email text,
    p_mp_payment_id text,
    p_status text,
    p_transaction_amount bigint,
    p_refunded_amount bigint,
    p_date_approved timestamptz DEFAULT NULL,
    p_link_id text DEFAULT NULL,
    p_external_reference text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_data jsonb;
    v_payments jsonb;
    v_new jsonb := '[]'::jsonb;
    v_p jsonb;
    v_i integer;
    v_abono_id text := 'mp_' || p_mp_payment_id;
    v_applied bigint;
    v_prev bigint;
    v_had boolean := false;
    v_paid numeric;
    v_link_total bigint;
BEGIN
    IF p_clinic_email IS NULL OR p_clinic_email = '' OR p_mp_payment_id IS NULL OR p_mp_payment_id = '' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'invalid_args');
    END IF;
    SELECT data INTO v_data
    FROM public.financials
    WHERE id = p_financial_id AND admin_email = p_clinic_email AND deleted_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', 'account_not_found');
    END IF;

    v_applied := CASE
        WHEN p_status IN ('approved', 'refunded', 'charged_back')
            THEN greatest(0, coalesce(p_transaction_amount, 0) - coalesce(p_refunded_amount, 0))
        ELSE 0
    END;

    IF p_link_id IS NOT NULL THEN
        SELECT amount INTO v_link_total
        FROM public.cxc_payment_links
        WHERE id = p_link_id AND financial_id = p_financial_id AND admin_email = p_clinic_email;
    END IF;

    SELECT applied_amount INTO v_prev FROM public.cxc_mp_payments WHERE mp_payment_id = p_mp_payment_id FOR UPDATE;
    v_had := FOUND;

    INSERT INTO public.cxc_mp_payments (
        mp_payment_id, admin_email, financial_id, link_id, status,
        transaction_amount, refunded_amount, applied_amount, date_approved, external_reference
    ) VALUES (
        p_mp_payment_id, p_clinic_email, p_financial_id, p_link_id, p_status,
        coalesce(p_transaction_amount, 0), coalesce(p_refunded_amount, 0), v_applied,
        p_date_approved, p_external_reference
    )
    ON CONFLICT (mp_payment_id) DO UPDATE SET
        status = EXCLUDED.status,
        transaction_amount = EXCLUDED.transaction_amount,
        refunded_amount = EXCLUDED.refunded_amount,
        applied_amount = EXCLUDED.applied_amount,
        date_approved = coalesce(EXCLUDED.date_approved, public.cxc_mp_payments.date_approved),
        link_id = coalesce(EXCLUDED.link_id, public.cxc_mp_payments.link_id),
        updated_at = now();

    v_payments := coalesce(v_data->'payments', '[]'::jsonb);
    IF jsonb_array_length(v_payments) > 0 THEN
        FOR v_i IN 0..jsonb_array_length(v_payments) - 1 LOOP
            v_p := v_payments->v_i;
            IF coalesce(v_p->>'id', '') = v_abono_id THEN
                IF v_applied > 0 THEN
                    v_p := jsonb_set(v_p, '{amount}', to_jsonb(v_applied), true);
                ELSE
                    v_p := jsonb_set(v_p, '{amount}', '0'::jsonb, true);
                END IF;
            END IF;
            v_new := v_new || jsonb_build_array(v_p);
        END LOOP;
    END IF;

    IF v_applied > 0 AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_payments) e WHERE coalesce(e->>'id', '') = v_abono_id
    ) THEN
        v_new := v_new || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
            'id', v_abono_id,
            'amount', v_applied,
            'method', 'Mercado Pago',
            'date', to_char(coalesce(p_date_approved, now()), 'YYYY-MM-DD'),
            'receiptNumber', 'MP-' || p_mp_payment_id,
            'mp_payment_id', p_mp_payment_id,
            'quote_id', v_data->>'quote_id',
            'boleta_emitida', false
        )));
    END IF;

    v_paid := (SELECT coalesce(sum((e->>'amount')::numeric), 0) FROM jsonb_array_elements(v_new) e);
    v_data := jsonb_set(v_data, '{payments}', v_new, true);
    v_data := jsonb_set(v_data, '{paid}', to_jsonb(v_paid), true);

    UPDATE public.financials SET data = v_data WHERE id = p_financial_id;

    IF p_link_id IS NOT NULL AND v_link_total IS NOT NULL THEN
        UPDATE public.cxc_payment_links
        SET status = CASE WHEN v_paid >= v_link_total THEN 'paid' ELSE 'partial' END,
            paid_payment_id = coalesce(paid_payment_id, p_mp_payment_id),
            updated_at = now()
        WHERE id = p_link_id AND financial_id = p_financial_id AND admin_email = p_clinic_email;
    END IF;

    RETURN jsonb_build_object(
        'ok', true, 'applied', v_applied, 'paid', v_paid,
        'duplicate', v_had, 'mp_payment_id', p_mp_payment_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.cxc_register_mp_payment(text, text, text, text, bigint, bigint, timestamptz, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cxc_register_mp_payment(text, text, text, text, bigint, bigint, timestamptz, text, text) TO service_role;
