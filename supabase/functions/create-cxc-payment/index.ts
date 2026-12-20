// ShiningCloud Dental — create-cxc-payment
// Crea un link/QR de Checkout Pro (MercadoPago) para cobrar una cuenta por
// cobrar (financials income). El token es el OAuth del admin dueño de la
// clínica; nunca el del miembro del equipo ni uno recibido del body.
// El pago se acredita cuando el webhook (rama cxc:) llama a la RPC atómica.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { readMpToken, mpFetchWithRefresh } from "../_shared/mp-token.ts";

const MP_API = "https://api.mercadopago.com";
const DEFAULT_FRONTEND_URL = "https://shiningclouddental.vercel.app";
const LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
}

async function canCharge(
    supabase: ReturnType<typeof createClient>,
    adminEmail: string,
    userEmail: string,
): Promise<boolean> {
    if (adminEmail === userEmail) return true;
    const { data: member, error } = await supabase
        .from("team")
        .select("data")
        .eq("admin_email", adminEmail)
        .eq("data->>email", userEmail)
        .is("deleted_at", null)
        .maybeSingle();
    if (error) {
        console.error("[create-cxc-payment] error leyendo team:", error.message);
        return false;
    }
    const role = member?.data?.role;
    return role === "admin" || role === "assistant";
}

serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "No autorizado" }, 401);

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    const user = authData?.user;
    if (authError || !user?.email) return json({ error: "No autorizado" }, 401);

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    try {
        const body = await req.json().catch(() => null);
        if (!body || typeof body !== "object") return json({ error: "datos_invalidos" }, 400);
        const financialId = typeof body.financial_id === "string" ? body.financial_id.trim() : "";
        const idempotencyKey = typeof body.idempotency_key === "string" ? body.idempotency_key.trim() : "";
        if (!financialId || !idempotencyKey || idempotencyKey.length > 160) {
            return json({ error: "datos_invalidos" }, 400);
        }

        const { data: fin, error: finError } = await supabase
            .from("financials")
            .select("id, admin_email, data, deleted_at")
            .eq("id", financialId)
            .maybeSingle();
        if (finError) {
            console.error("[create-cxc-payment] error leyendo financials:", finError.message);
            return json({ error: "error_interno" }, 500);
        }
        if (!fin || fin.deleted_at || fin.data?.type !== "income") {
            return json({ error: "cuenta_no_encontrada" }, 404);
        }
        const adminEmail = String(fin.admin_email || "");
        if (!adminEmail || !(await canCharge(supabase, adminEmail, user.email))) {
            return json({ error: "No autorizado" }, 403);
        }

        const payments = Array.isArray(fin.data?.payments) ? fin.data.payments : [];
        const legacyPaid = payments.length === 0 ? Number(fin.data?.paid) || 0 : 0;
        const paid = payments.reduce((s: number, p: { amount?: unknown }) => s + (Number(p.amount) || 0), 0) + legacyPaid;
        const total = Number(fin.data?.total ?? fin.data?.amount ?? 0);
        const balance = Math.max(0, Math.round(total - paid));
        if (balance <= 0) return json({ error: "sin_saldo" }, 409);

        let amount: number;
        if (body.amount === undefined || body.amount === null || body.amount === "") {
            amount = balance;
        } else {
            amount = Number(body.amount);
        }
        if (!Number.isInteger(amount) || amount <= 0 || amount > balance) {
            return json({ error: "monto_invalido", balance }, 422);
        }

        let cuota: { n: number; total: number } | null = null;
        if (body.cuota != null) {
            const n = Number(body.cuota?.n);
            const totalCuotas = Number(body.cuota?.total);
            if (!Number.isInteger(n) || !Number.isInteger(totalCuotas) || n < 1 || totalCuotas < 1 || totalCuotas > 36 || n > totalCuotas) {
                return json({ error: "cuota_invalida" }, 422);
            }
            cuota = { n, total: totalCuotas };
        }

        // Idempotencia propia: Preferences no documenta X-Idempotency-Key.
        const { data: existing, error: existingError } = await supabase
            .from("cxc_payment_links")
            .select("id, financial_id, amount, init_point, preference_id, expires_at, cuota_n, cuota_total, link_token, status")
            .eq("admin_email", adminEmail)
            .eq("idempotency_key", idempotencyKey)
            .maybeSingle();
        if (existingError) {
            console.error("[create-cxc-payment] error buscando idempotencia:", existingError.message);
            return json({ error: "error_interno" }, 500);
        }
        if (existing) {
            if (existing.financial_id !== financialId || Number(existing.amount) !== amount) {
                return json({ error: "idempotency_conflict" }, 409);
            }
            if (!existing.init_point) return json({ error: "creating" }, 409);
            return json({
                link_id: existing.id, preference_id: existing.preference_id,
                init_point: existing.init_point, amount: existing.amount,
                expires_at: existing.expires_at, cuota: existing.cuota_n ? { n: existing.cuota_n, total: existing.cuota_total } : null,
                link_token: existing.link_token, reused: true,
            });
        }

        const tokenState = await readMpToken(supabase, adminEmail);
        if (!tokenState?.accessToken) return json({ error: "mp_not_connected" }, 409);

        const linkId = `cxc_${crypto.randomUUID()}`;
        const linkToken = crypto.randomUUID().replace(/-/g, "");
        const expiresAt = new Date(Date.now() + LINK_TTL_MS);
        const { error: insertError } = await supabase.from("cxc_payment_links").insert({
            id: linkId,
            admin_email: adminEmail,
            financial_id: financialId,
            idempotency_key: idempotencyKey,
            amount,
            link_token: linkToken,
            cuota_n: cuota?.n ?? null,
            cuota_total: cuota?.total ?? null,
            expires_at: expiresAt.toISOString(),
        });
        if (insertError) {
            if (insertError.code === "23505") return json({ error: "creating" }, 409);
            console.error("[create-cxc-payment] error creando link:", insertError.message);
            return json({ error: "error_interno" }, 500);
        }

        const patientName = String(fin.data?.patientName || fin.data?.name || "Paciente").slice(0, 100);
        const base = (Deno.env.get("SaaS_FRONTEND_URL") || DEFAULT_FRONTEND_URL).replace(/\/+$/, "");
        const back = `${base}/?cxc=${encodeURIComponent(linkToken)}&result=`;
        const metadata: Record<string, string | number> = {
            cxc_financial_id: financialId,
            cxc_link_id: linkId,
        };
        if (cuota) {
            metadata.cxc_cuota_n = cuota.n;
            metadata.cxc_cuota_total = cuota.total;
        }
        const preferenceBody: Record<string, unknown> = {
            items: [{
                id: `cxc:${financialId}`,
                title: `Cobro saldo · ${patientName}`,
                quantity: 1,
                currency_id: "CLP",
                unit_price: amount,
            }],
            payer: { name: patientName },
            external_reference: `cxc:${financialId}`,
            metadata,
            notification_url: `${SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/mercadopago-webhook?clinic=${encodeURIComponent(adminEmail)}`,
            back_urls: { success: `${back}success`, pending: `${back}pending`, failure: `${back}failure` },
            auto_return: "approved",
            expires: true,
            expiration_date_from: new Date().toISOString(),
            expiration_date_to: expiresAt.toISOString(),
        };

        const mpRes = await mpFetchWithRefresh(
            `${MP_API}/checkout/preferences`,
            { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(preferenceBody) },
            supabase,
            adminEmail,
            tokenState,
        );
        if (!mpRes.ok) {
            console.error("[create-cxc-payment] MP preferencia falló:", mpRes.status, await mpRes.text());
            await supabase.from("cxc_payment_links").delete().eq("id", linkId);
            return json({ error: "mp_error" }, 502);
        }
        const preference = await mpRes.json();
        const initPoint = typeof preference.init_point === "string" ? preference.init_point : "";
        if (!initPoint) {
            await supabase.from("cxc_payment_links").delete().eq("id", linkId);
            return json({ error: "mp_sin_link" }, 502);
        }
        const { error: updateError } = await supabase.from("cxc_payment_links")
            .update({ preference_id: preference.id ? String(preference.id) : null, init_point: initPoint })
            .eq("id", linkId);
        if (updateError) console.error("[create-cxc-payment] no se guardó init_point:", updateError.message);

        return json({
            link_id: linkId,
            preference_id: preference.id ?? null,
            init_point: initPoint,
            amount,
            expires_at: expiresAt.toISOString(),
            cuota,
            link_token: linkToken,
        });
    } catch (err) {
        console.error("[create-cxc-payment] excepción:", err);
        return json({ error: "error_interno" }, 500);
    }
});
