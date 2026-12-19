/**
 * ShiningCloud Dental — Edge Function: saas-webhook
 * ====================================================
 * Webhook de MercadoPago para gestionar suscripciones SaaS de clínicas.
 * Igual que mp-lab-webhook (laboratorios) pero escribe en saas_subscriptions.
 * No toca lab_subscriptions.
 *
 * CONFIGURACIÓN EN MERCADOPAGO DASHBOARD:
 * - URL del webhook: https://[SUPABASE_PROJECT_REF].supabase.co/functions/v1/saas-webhook
 * - Eventos a escuchar: preapproval (suscripciones)
 *
 * SECRETS REQUERIDOS EN SUPABASE:
 * - MP_PLATFORM_ACCESS_TOKEN: token de la cuenta plataforma de MercadoPago
 * - MP_WEBHOOK_SECRET: secret de firma de webhooks de MercadoPago (valida el header x-signature)
 * - SUPABASE_URL
 * - SUPABASE_SERVICE_ROLE_KEY
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verifyMercadoPagoSignature } from "../_shared/mp-signature.ts";
import { corsHeaders } from "../_shared/cors.ts";

const SAAS_MONTHLY_FEE = 12990; // CLP

serve(async (req) => {
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const MP_PLATFORM_ACCESS_TOKEN = Deno.env.get("MP_PLATFORM_ACCESS_TOKEN");

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    try {
        // Verificación de firma de MercadoPago (header x-signature) antes de procesar.
        const rawBody = await req.text();
        const signature = await verifyMercadoPagoSignature(req);
        if (!signature.ok) {
            return new Response(
                JSON.stringify({ error: "Firma inválida" }),
                { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }
        const body = JSON.parse(rawBody);
        const { type } = body;

        // El data.id firmado es la fuente de verdad; el body no está firmado.
        const signedDataId = String(signature.dataId || "").trim();
        const bodyDataId = body?.data?.id != null ? String(body.data.id).trim() : "";
        if (!signedDataId) {
            return new Response(JSON.stringify({ error: "Notificación sin data.id firmado" }), {
                status: 400,
                headers: { ...corsHeaders, "Content-Type": "application/json" }
            });
        }
        if (bodyDataId && bodyDataId.toLowerCase() !== signedDataId.toLowerCase()) {
            return new Response(JSON.stringify({ error: "data.id no coincide con la firma" }), {
                status: 400,
                headers: { ...corsHeaders, "Content-Type": "application/json" }
            });
        }

        // Solo procesamos eventos de preapproval (suscripciones)
        if (type !== "preapproval") {
            return new Response(JSON.stringify({ skipped: true, type }), {
                headers: { ...corsHeaders, "Content-Type": "application/json" }
            });
        }

        const preapprovalId = signedDataId;
        if (!preapprovalId || !MP_PLATFORM_ACCESS_TOKEN) {
            return new Response(JSON.stringify({ error: "Missing preapproval_id or MP token" }), {
                status: 400,
                headers: { ...corsHeaders, "Content-Type": "application/json" }
            });
        }

        // Consultar detalles de la suscripción en MercadoPago (fuente de verdad)
        const mpRes = await fetch(`https://api.mercadopago.com/preapproval/${preapprovalId}`, {
            headers: { "Authorization": `Bearer ${MP_PLATFORM_ACCESS_TOKEN}` }
        });

        if (!mpRes.ok) {
            throw new Error(`MP API error: ${await mpRes.text()}`);
        }

        const preapproval = await mpRes.json();
        const {
            status: mpStatus,          // authorized | paused | cancelled
            payer_email,
            external_reference,        // clinic_email de la clínica
            next_payment_date,
        } = preapproval;

        const clinicEmail = external_reference || payer_email;
        if (!clinicEmail) {
            return new Response(JSON.stringify({ error: "Preapproval sin email identificable" }), {
                status: 400,
                headers: { ...corsHeaders, "Content-Type": "application/json" }
            });
        }

        // Mapear estado MP → estado interno (status='active' es el valor que consume el gate)
        const statusMap: Record<string, string> = {
            authorized: 'active',
            paused: 'past_due',
            cancelled: 'cancelled',
        };
        const internalStatus = statusMap[mpStatus] || 'past_due';

        // Upsert en saas_subscriptions (columnas exactas de base_schema.sql)
        const { error: upsertError } = await supabase
            .from('saas_subscriptions')
            .upsert({
                clinic_email: clinicEmail,
                clinic_name: clinicEmail, // NOT NULL; el nombre real se completa al registrar la clínica
                plan_type: 'pro',
                monthly_fee: SAAS_MONTHLY_FEE,
                status: internalStatus,
                next_billing_date: next_payment_date ? new Date(next_payment_date).toISOString().split('T')[0] : null,
                mp_preapproval_id: preapprovalId,
            }, { onConflict: 'clinic_email' });

        if (upsertError) throw upsertError;

        return new Response(
            JSON.stringify({ success: true, clinic_email: clinicEmail, status: internalStatus }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );

    } catch (e) {
        console.error("[saas-webhook] Error:", e);
        return new Response(
            JSON.stringify({ error: "Error interno" }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }
});
