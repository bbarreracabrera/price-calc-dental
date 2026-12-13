/**
 * ShiningCloud Dental — Edge Function: mp-proxy
 * ==============================================
 * Proxy server-side para llamadas a la API de MercadoPago usando el
 * token OAuth de la clínica, que ya NO vive en settings.data (visible
 * para todo el equipo) sino en public.secure_settings (RLS: solo el
 * admin dueño de la conexión).
 *
 * Entrada (JSON):
 *   { action: 'create-preference' | 'get-payment' | 'refund',
 *     payload: { ...parámetros de la acción } }
 *
 * Acciones soportadas:
 *   - create-preference: crea preferencia de checkout.
 *     payload: { appointment_id, description?, patient_name?, patient_email? }
 *     (El monto SIEMPRE sale de settings.data.appointment_price del
 *      lado servidor; nunca del cliente.)
 *   - get-payment: consulta un pago (usado por el webhook).
 *     payload: { payment_id }
 *   - refund: reembolso total de un pago.
 *     payload: { payment_id }
 *
 * Seguridad:
 *   - Exige JWT de Supabase (auth.getUser). Con verificación JWT por
 *     defecto de la plataforma NO se necesita --no-verify-jwt.
 *   - El token MP se lee de secure_settings con service role y
 *     NUNCA se devuelve al cliente. La respuesta solo contiene lo
 *     que la app necesita (init_point, status, etc.).
 *   - En 'create-preference' se valida que la cita exista y
 *     pertenezca al llamador (mismo check IDOR que create-payment).
 *
 * Refresh de token:
 *   - Si MP responde 401 al llamar con el access_token, se intenta
 *     refresh server-side (grant refresh_token contra
 *     api.mercadopago.com/oauth/token) usando MP_CLIENT_ID y
 *     MP_CLIENT_SECRET (secrets del servidor). Si el refresh es
 *     exitoso, secure_settings se actualiza con el nuevo par de
 *     tokens y la petición original se reintenta UNA vez.
 *   - MP_CLIENT_SECRET no existía como secret del proyecto: debe
 *     configurarse con `supabase secrets set MP_CLIENT_SECRET=...`
 *     para que el refresh funcione (ver README-MPTOKENS.md).
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

const MP_API = "https://api.mercadopago.com";
const APP_BASE_URL = "https://shiningclouddental.vercel.app";

interface SecureSettingsData {
    mp_access_token?: string;
    mp_refresh_token?: string;
    mp_user_id?: string;
    mp_connected_at?: string;
}

serve(async (req) => {
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

    // --- 1. Autenticación del llamador (JWT obligatorio) ------------
    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !ANON_KEY) {
        return new Response(
            JSON.stringify({ error: "No autorizado" }),
            { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }

    const supabaseUser = createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !user?.email) {
        return new Response(
            JSON.stringify({ error: "No autorizado" }),
            { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }

    // Cliente service role: lee secure_settings y settings (bypass RLS
    // controlado; el único dato sensible que toca es el token, que no
    // sale de esta función).
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    try {
        const { action, payload } = await req.json().catch(() => ({ action: null, payload: {} }));

        if (!action || typeof action !== "string") {
            return new Response(
                JSON.stringify({ error: "Acción requerida" }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // --- 2. Leer el token de secure_settings (NO de settings) ----
        const { data: secureRow } = await supabase
            .from("secure_settings")
            .select("data")
            .eq("id", user.email)
            .eq("admin_email", user.email)
            .maybeSingle();

        let mpToken = secureRow?.data?.mp_access_token as string | undefined;
        const refreshToken = secureRow?.data?.mp_refresh_token as string | undefined;

        if (!mpToken) {
            return new Response(
                JSON.stringify({ error: "MercadoPago no está conectado para esta clínica" }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // Helper de refresh server-side (solo si hay refresh_token y
        // MP_CLIENT_SECRET configurado).
        const tryRefresh = async (): Promise<string | null> => {
            if (!refreshToken) return null;
            const clientId = Deno.env.get("MP_CLIENT_ID");
            const clientSecret = Deno.env.get("MP_CLIENT_SECRET");
            if (!clientId || !clientSecret) {
                console.error("[mp-proxy] Refresh imposible: faltan MP_CLIENT_ID / MP_CLIENT_SECRET");
                return null;
            }
            const refreshRes = await fetch(`${MP_API}/oauth/token`, {
                method: "POST",
                headers: { "Content-Type": "application/x-www-form-urlencoded" },
                body: new URLSearchParams({
                    grant_type: "refresh_token",
                    refresh_token: refreshToken,
                    client_id: clientId,
                    client_secret: clientSecret,
                }),
            });
            if (!refreshRes.ok) {
                console.error("[mp-proxy] Refresh falló:", await refreshRes.text());
                return null;
            }
            const refreshed = await refreshRes.json();
            const newAccess: string | undefined = refreshed.access_token;
            const newRefresh: string | undefined = refreshed.refresh_token;
            if (!newAccess) return null;

            // Persistir el nuevo par de tokens en secure_settings.
            // FIX A1: el update usaba .eq("id", "general") pero en esta tabla
            // la PK id ES el admin_email (ver 20261128130000:57-61; settings
            // usa 'general', secure_settings NO). Con "general" el update no
            // matcheaba ninguna fila y el token refrescado nunca se
            // persistía: cada 401 re-fresheaba y MP rota el refresh_token,
            // así que el anterior guardado dejaba de servir. Se unifica al
            // id real de la fila, igual que el SELECT de arriba.
            const { error: upErr } = await supabase
                .from("secure_settings")
                .update({
                    data: {
                        ...secureRow!.data,
                        mp_access_token: newAccess,
                        mp_refresh_token: newRefresh || refreshToken,
                    },
                })
                .eq("id", user.email)
                .eq("admin_email", user.email);
            if (upErr) console.error("[mp-proxy] No se pudo guardar el token refrescado:", upErr);

            return newAccess;
        };

        const mpFetch = async (url: string, init: RequestInit, retried = false): Promise<Response> => {
            const res = await fetch(url, init);
            // 401: token expirado o revocado -> un intento de refresh y reintento.
            if (res.status === 401 && !retried) {
                const fresh = await tryRefresh();
                if (fresh) {
                    const retryInit: RequestInit = {
                        ...init,
                        headers: {
                            ...(init.headers as Record<string, string>),
                            "Authorization": `Bearer ${fresh}`,
                        },
                    };
                    return mpFetch(url, retryInit, true);
                }
            }
            return res;
        };

        // --- 3. Acciones ---------------------------------------------
        if (action === "create-preference") {
            const { appointment_id, description, patient_name, patient_email } = payload || {};

            if (!appointment_id) {
                return new Response(
                    JSON.stringify({ error: "Faltan datos requeridos" }),
                    { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }

            // IDOR: la cita debe existir y pertenecer al llamador
            const { data: appointment, error: apptError } = await supabase
                .from("appointments")
                .select("id, admin_email")
                .eq("id", appointment_id)
                .maybeSingle();

            if (apptError) throw apptError;
            if (!appointment || appointment.admin_email !== user.email) {
                return new Response(
                    JSON.stringify({ error: "Cita no encontrada" }),
                    { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }

            // El monto NUNCA viene del cliente: se lee del lado servidor
            // desde settings (id = 'general', data.appointment_price)
            const { data: settings } = await supabase
                .from("settings")
                .select("data")
                .eq("id", "general")
                .eq("admin_email", user.email)
                .maybeSingle();

            const amount = Number(settings?.data?.appointment_price);
            if (!Number.isFinite(amount) || amount <= 0) {
                return new Response(
                    JSON.stringify({ error: "La clínica no tiene precio de cita configurado" }),
                    { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }

            const mpResponse = await mpFetch(`${MP_API}/checkout/preferences`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${mpToken}`,
                },
                body: JSON.stringify({
                    items: [
                        {
                            title: description || "Reserva de cita",
                            quantity: 1,
                            unit_price: amount,
                        },
                    ],
                    payer: {
                        name: patient_name,
                        email: patient_email,
                    },
                    external_reference: appointment_id,
                    back_urls: {
                        success: `${APP_BASE_URL}/payment-success`,
                        pending: `${APP_BASE_URL}/payment-pending`,
                        failure: `${APP_BASE_URL}/payment-failure`,
                    },
                    auto_return: "approved",
                    notification_url: `${SUPABASE_URL}/functions/v1/mercadopago-webhook`,
                }),
            });

            if (!mpResponse.ok) {
                throw new Error(`MercadoPago API error: ${await mpResponse.text()}`);
            }

            const preference = await mpResponse.json();

            return new Response(
                JSON.stringify({ init_point: preference.init_point }),
                { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        if (action === "get-payment") {
            const paymentId = payload?.payment_id;
            if (!paymentId) {
                return new Response(
                    JSON.stringify({ error: "payment_id requerido" }),
                    { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }

            const mpRes = await mpFetch(`${MP_API}/v1/payments/${paymentId}`, {
                headers: { "Authorization": `Bearer ${mpToken}` },
            });

            if (!mpRes.ok) {
                throw new Error(`MP API error: ${await mpRes.text()}`);
            }

            const payment = await mpRes.json();

            // Solo los campos que la app necesita; nunca el token.
            return new Response(
                JSON.stringify({
                    id: payment.id,
                    status: payment.status,
                    status_detail: payment.status_detail,
                    external_reference: payment.external_reference,
                    transaction_amount: payment.transaction_amount,
                }),
                { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        if (action === "refund") {
            const paymentId = payload?.payment_id;
            if (!paymentId) {
                return new Response(
                    JSON.stringify({ error: "payment_id requerido" }),
                    { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }

            // Verificar que el pago pertenezca a esta clínica (via
            // external_reference -> appointment del llamador) antes
            // de reembolsar.
            const getRes = await mpFetch(`${MP_API}/v1/payments/${paymentId}`, {
                headers: { "Authorization": `Bearer ${mpToken}` },
            });
            if (!getRes.ok) {
                throw new Error(`MP API error: ${await getRes.text()}`);
            }
            const payment = await getRes.json();
            const apptId = payment.external_reference;
            if (!apptId) {
                return new Response(
                    JSON.stringify({ error: "Pago sin referencia de cita" }),
                    { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }
            const { data: appointment } = await supabase
                .from("appointments")
                .select("id, admin_email")
                .eq("id", apptId)
                .maybeSingle();
            if (!appointment || appointment.admin_email !== user.email) {
                return new Response(
                    JSON.stringify({ error: "Pago no pertenece a esta clínica" }),
                    { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }

            const refundRes = await mpFetch(`${MP_API}/v1/payments/${paymentId}/refunds`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${mpToken}`,
                },
                body: JSON.stringify({}),
            });

            if (!refundRes.ok) {
                throw new Error(`MP API error: ${await refundRes.text()}`);
            }

            const refund = await refundRes.json();

            return new Response(
                JSON.stringify({ id: refund.id, status: refund.status }),
                { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        return new Response(
            JSON.stringify({ error: "Acción no soportada" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );

    } catch (e) {
        console.error("[mp-proxy] Error:", e);
        // Nunca exponer el detalle del error (puede incluir datos de MP)
        return new Response(
            JSON.stringify({ error: "Error interno" }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }
});
