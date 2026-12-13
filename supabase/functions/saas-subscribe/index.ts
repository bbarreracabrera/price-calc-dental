/**
 * ShiningCloud Dental — Edge Function: saas-subscribe
 * ====================================================
 * Crea una suscripción SaaS (preapproval) de MercadoPago para clínicas.
 * Endpoint anónimo (--no-verify-jwt): el usuario aún no tiene cuenta.
 *
 * SECRETS REQUERIDOS EN SUPABASE:
 * - MP_PLATFORM_ACCESS_TOKEN: token de la cuenta plataforma de MercadoPago
 * - SaaS_FRONTEND_URL: URL del frontend (default: https://shiningclouddental.vercel.app)
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { corsHeaders } from "../_shared/cors.ts";

// Rate limit en memoria: 5 peticiones por hora por IP
const rateLimitMap = new Map<string, { count: number; windowStart: number }>();
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hora

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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
        const FRONTEND_URL = Deno.env.get("SaaS_FRONTEND_URL") || "https://shiningclouddental.vercel.app";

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
        // Sin entity_type el flujo es el de clínicas, byte a byte el de siempre.
        const entityType = body?.entity_type === "lab" ? "lab" : "clinic";

        // Crear preapproval (suscripción) en MercadoPago
        const mpRes = await fetch("https://api.mercadopago.com/preapproval", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${MP_PLATFORM_ACCESS_TOKEN}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                reason: entityType === "lab" ? "Shining Cloud Lab Pro" : "ShiningCloud Dental",
                payer_email: email,
                external_reference: entityType === "lab" ? `lab:${email}` : email,
                auto_renewing: true,
                back_url: {
                    success: `${FRONTEND_URL}/?pago=exitoso&entity=${entityType}&email=${encodeURIComponent(email)}`,
                    failure: `${FRONTEND_URL}/?pago=fallido&entity=${entityType}`,
                },
            }),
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

        return new Response(JSON.stringify({ init_point: initPoint }), {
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
