/**
 * Chronoa Solutions — Edge Function: saas-subscribe
 * ====================================================
 * Crea una suscripción SaaS (preapproval) de MercadoPago para clínicas.
 * Endpoint anónimo (--no-verify-jwt): el usuario aún no tiene cuenta.
 *
 * SECRETS REQUERIDOS EN SUPABASE:
 * - MP_PLATFORM_ACCESS_TOKEN: token de la cuenta plataforma de MercadoPago
 * - SaaS_FRONTEND_URL: URL del frontend (default: https://chronoasolutions.cl)
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import {
    buildClinicSubscriptionPayload,
    isSaasBillingEnabled,
    resolveRequestedClinicPlan,
} from "../_shared/saas-plans.ts";

// Rate limit en memoria: 5 peticiones por hora por IP
const rateLimitMap = new Map<string, { count: number; windowStart: number }>();
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hora

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
}

function checkRateLimit(ip: string): boolean {
    const now = Date.now();
    const entry = rateLimitMap.get(ip);
    if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
        rateLimitMap.set(ip, { count: 1, windowStart: now });
        return true;
    }
    if (entry.count >= RATE_LIMIT_MAX) return false;
    entry.count += 1;
    return true;
}

serve(async (req) => {
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    try {
        if (req.method !== "POST") {
            return new Response(JSON.stringify({ error: "Método no permitido" }), {
                status: 405,
                headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
        }

        // Rate limit por IP (x-forwarded-for detrás del gateway de Supabase)
        const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
        if (!checkRateLimit(ip)) {
            return new Response(JSON.stringify({ error: "Demasiados intentos. Intenta de nuevo en una hora." }), {
                status: 429,
                headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
        }

        let body: any;
        try {
            body = await req.json();
        } catch {
            return new Response(JSON.stringify({ error: "Cuerpo inválido" }), {
                status: 400,
                headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
        }

        // Honeypot opcional: si el campo oculto viene lleno, es un bot.
        if (body?.website) {
            return new Response(JSON.stringify({ error: "Solicitud rechazada" }), {
                status: 400,
                headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
        }

        const email = String(body?.email ?? "").trim().toLowerCase();
        if (!email || !EMAIL_RE.test(email) || email.length > 254) {
            return new Response(JSON.stringify({ error: "Correo electrónico inválido" }), {
                status: 400,
                headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
        }

        const MP_PLATFORM_ACCESS_TOKEN = Deno.env.get("MP_PLATFORM_ACCESS_TOKEN");
const FRONTEND_URL = Deno.env.get("SaaS_FRONTEND_URL") || "https://chronoasolutions.cl";

        if (!MP_PLATFORM_ACCESS_TOKEN) {
            console.error("[saas-subscribe] MP_PLATFORM_ACCESS_TOKEN no configurada");
            return new Response(JSON.stringify({ error: "Configuración del servidor incompleta" }), {
                status: 500,
                headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
        }

        // TANDA 1 SHINING CLOUD LABS: entity_type='lab' crea la preapproval
        // del plan Lab Pro con external_reference 'lab:<admin_email>'. Ese
        // prefijo es lo que el dispatcher de preapproval de mercadopago-webhook
        // usa para actualizar labs.data.subscription (y NO saas_subscriptions).
        // Sin entity_type el flujo es el de clínicas.
        const entityType = body?.entity_type === "lab" ? "lab" : "clinic";

        let preapprovalBody: Record<string, unknown>;
        let clinicPlan: { planType: "solo" | "pro"; monthlyFee: number } | null = null;

        if (entityType === "lab") {
            // Lab Pro: se conserva EXACTAMENTE el payload legado (no tocar el
            // flujo de laboratorios; su webhook es mp-lab-webhook, fuera de
            // este cambio). No pasa por el catálogo de planes de clínica ni
            // por el guard SAAS_BILLING_ENABLED.
            preapprovalBody = {
                reason: "Chronoa Lab Pro",
                payer_email: email,
                external_reference: `lab:${email}`,
                auto_renewing: true,
                back_url: {
                    success: `${FRONTEND_URL}/?pago=exitoso&entity=lab&email=${encodeURIComponent(email)}`,
                    failure: `${FRONTEND_URL}/?pago=fallido&entity=lab`,
                },
            };
        } else {
            // ---- Clínicas: plan y monto SIEMPRE desde el servidor ----------
            // 1) Renovaciones legacy (App/SubscriptionBlocked) no mandan
            //    plan_type: se conserva el plan/monto de la fila existente.
            // 2) Altas nuevas: el modal manda 'solo' | 'pro'; cualquier otro
            //    valor se rechaza. El body nunca aporta el monto.
            const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
            const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
            if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
                console.error("[saas-subscribe] Faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
                return json({ error: "Configuración del servidor incompleta" }, 500);
            }

            const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
            const { data: existingSub, error: existingError } = await supabase
                .from("saas_subscriptions")
                .select("plan_type, monthly_fee")
                .eq("clinic_email", email)
                .maybeSingle();
            if (existingError) {
                console.error("[saas-subscribe] No se pudo leer la suscripción existente:", existingError.message);
                return json({ error: "No se pudo iniciar la suscripción. Intenta más tarde." }, 500);
            }

            const requested = resolveRequestedClinicPlan({
                planType: body?.plan_type,
                existing: existingSub || null,
            });
            if (!requested.ok) {
                const mensaje = requested.error === "plan_type_invalido"
                    ? "El plan seleccionado no es válido. Elige Solo o Pro."
                    : "Debes seleccionar un plan (Solo o Pro) antes de continuar.";
                return json({ error: requested.error, message: mensaje }, 400);
            }

            // Guard de cobro real: fail-closed. Mientras el dueño no confirme
            // el monto/plan real en MercadoPago, NO se llama a la API de MP.
            if (!isSaasBillingEnabled(Deno.env.get("SAAS_BILLING_ENABLED"))) {
                console.warn("[saas-subscribe] Cobro de clínicas deshabilitado (SAAS_BILLING_ENABLED != true)");
                return json({
                    error: "billing_not_enabled",
                    message: "El pago en línea de suscripciones aún no está habilitado. Estamos verificando los planes con MercadoPago; contáctanos para completar tu suscripción.",
                }, 503);
            }

            clinicPlan = {
                planType: requested.plan.planType,
                monthlyFee: requested.plan.monthlyFee,
            };
            preapprovalBody = buildClinicSubscriptionPayload({
                planType: requested.plan.planType,
                email,
                frontendUrl: FRONTEND_URL,
            });
        }

        // Crear preapproval (suscripción) en MercadoPago
        const mpRes = await fetch("https://api.mercadopago.com/preapproval", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${MP_PLATFORM_ACCESS_TOKEN}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(preapprovalBody),
        });

        if (!mpRes.ok) {
            console.error("[saas-subscribe] MP API error:", mpRes.status, await mpRes.text());
            return new Response(JSON.stringify({ error: "No se pudo iniciar la suscripción. Intenta más tarde." }), {
                status: 502,
                headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
        }

        const preapproval = await mpRes.json();
        const initPoint = preapproval?.init_point;

        if (!initPoint) {
            console.error("[saas-subscribe] Respuesta MP sin init_point");
            return new Response(JSON.stringify({ error: "No se pudo iniciar la suscripción. Intenta más tarde." }), {
                status: 502,
                headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
        }

        // Defensa: si MP devuelve el monto recurrente, debe coincidir con el
        // catálogo que enviamos. Si no coincide, no se entrega el link.
        if (clinicPlan) {
            const echoed = Number(preapproval?.auto_recurring?.transaction_amount);
            if (Number.isFinite(echoed) && echoed > 0 && echoed !== clinicPlan.monthlyFee) {
                console.error("[saas-subscribe] MP devolvió un monto distinto al catálogo:", {
                    expected: clinicPlan.monthlyFee,
                    got: echoed,
                    plan_type: clinicPlan.planType,
                });
                return json({ error: "No se pudo iniciar la suscripción. Intenta más tarde." }, 502);
            }
        }

        return new Response(JSON.stringify({
            init_point: initPoint,
            ...(clinicPlan ? {
                plan_type: clinicPlan.planType,
                monthly_fee: clinicPlan.monthlyFee,
                currency: "CLP",
            } : {}),
        }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
    } catch (e) {
        // Nunca filtrar detalles internos al cliente
        console.error("[saas-subscribe] Error:", e);
        return new Response(JSON.stringify({ error: "Error interno. Intenta más tarde." }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
    }
});
