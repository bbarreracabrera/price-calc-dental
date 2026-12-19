
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verifyMercadoPagoSignature } from "../_shared/mp-signature.ts";
import { sendBookingNotificationToAdmin } from "../_shared/notify.ts";

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    // Fallback legado: token global de la plataforma (preferencias
    // creadas antes de la migración a OAuth por clínica).
    const LEGACY_MP_ACCESS_TOKEN = Deno.env.get("MP_ACCESS_TOKEN");
    const SAAS_MONTHLY_FEE = 12990;

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    try {
        // Verificación de firma de MercadoPago (header x-signature) antes de procesar.
        // Las URLs de webhook deben estar registradas en el dashboard de MercadoPago
        // tras configurar MP_WEBHOOK_SECRET; sin el header firmado la petición se rechaza.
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

        // El manifest firmado incluye data.id, pero no el body ni ?clinic=.
        // Usamos el id firmado para consultar a MercadoPago y rechazamos un
        // body que intente apuntar a otro recurso.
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

        // --- Suscripciones SaaS de clínicas (preapproval) ---
        // MP permite una sola URL de webhook por app: este dispatcher
        // procesa pagos Y suscripciones en el mismo endpoint.
        if (type === "preapproval") {
            const preapprovalId = signedDataId;
            const MP_PLATFORM_ACCESS_TOKEN = Deno.env.get("MP_PLATFORM_ACCESS_TOKEN");
            if (!preapprovalId || !MP_PLATFORM_ACCESS_TOKEN) {
                return new Response(JSON.stringify({ error: "Missing preapproval_id or platform token" }), {
                    status: 400,
                    headers: { ...corsHeaders, "Content-Type": "application/json" }
                });
            }

            const mpRes = await fetch(`https://api.mercadopago.com/preapproval/${preapprovalId}`, {
                headers: { "Authorization": `Bearer ${MP_PLATFORM_ACCESS_TOKEN}` }
            });
            if (!mpRes.ok) {
                throw new Error(`MP API error: ${await mpRes.text()}`);
            }

            const preapproval = await mpRes.json();
            const externalRef = preapproval.external_reference || preapproval.payer_email;
            if (!externalRef) {
                return new Response(JSON.stringify({ error: "Preapproval sin email identificable" }), {
                    status: 400,
                    headers: { ...corsHeaders, "Content-Type": "application/json" }
                });
            }

            // -------------------------------------------------------------
            // TANDA 1 SHINING CLOUD LABS: dispatcher de preapproval del Lab Pro.
            // saas-subscribe crea las suscripciones de laboratorio con
            // external_reference 'lab:<admin_email>'. Si la referencia empieza
            // con 'lab:' se actualiza labs.data.subscription con MERGE PARCIAL
            // del JSONB (mismo patrón que appointments más abajo: nunca
            // reemplazar el data completo). NO se toca saas_subscriptions ni
            // clinic_config.
            // -------------------------------------------------------------
            if (externalRef.startsWith("lab:")) {
                const labEmail = externalRef.slice(4).trim().toLowerCase();
                if (!labEmail) {
                    return new Response(JSON.stringify({ error: "Preapproval lab: sin email identificable" }), {
                        status: 400,
                        headers: { ...corsHeaders, "Content-Type": "application/json" }
                    });
                }

                const { data: labRow, error: labError } = await supabase
                    .from("labs")
                    .select("id, data")
                    .eq("admin_email", labEmail)
                    .maybeSingle();
                if (labError) throw labError;
                if (!labRow) {
                    // Lab eliminado o nunca auto-registrado: responder 200 para
                    // que MP deje de reintentar (mismo criterio que appointments).
                    console.warn(`[mercadopago-webhook] lab ${labEmail} no encontrado, se ignora el evento`);
                    return new Response(
                        JSON.stringify({ success: true, kind: "lab_preapproval", lab_email: labEmail, skipped: "lab_not_found" }),
                        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
                    );
                }

                const statusMapLab: Record<string, string> = {
                    authorized: 'active',
                    paused: 'past_due',
                    cancelled: 'cancelled',
                };
                const internalStatusLab = statusMapLab[preapproval.status] || 'past_due';

                const currentLabData = (labRow.data ?? {}) as Record<string, unknown>;
                const currentSub = (currentLabData.subscription ?? {}) as Record<string, unknown>;
                const prevPeriodEnd = typeof currentSub.current_period_end === "string" ? currentSub.current_period_end : null;

                // Merge parcial: se conservan metadata previa de subscription y
                // el resto del JSONB (name, logo, rut, phone, catalog, settings...).
                // current_period_end alimenta el guard de bloqueo unificado
                // (src/utils/subscriptionGuard.js: current_period_end < now).
                const subscription = {
                    ...currentSub,
                    plan: "pro",
                    status: internalStatusLab,
                    mp_preapproval_id: preapprovalId,
                    current_period_end: preapproval.next_payment_date
                        ? new Date(preapproval.next_payment_date).toISOString()
                        : prevPeriodEnd,
                    cancelled_at: internalStatusLab === "cancelled" ? new Date().toISOString() : null,
                    updated_at: new Date().toISOString(),
                };

                const { error: updateError } = await supabase
                    .from("labs")
                    .update({ data: { ...currentLabData, subscription } })
                    .eq("id", labRow.id);
                if (updateError) throw updateError;

                return new Response(
                    JSON.stringify({ success: true, kind: "lab_preapproval", lab_email: labEmail, status: internalStatusLab }),
                    { headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }

            // --- Suscripciones SaaS de clínicas (preapproval, flujo de siempre) ---
            const clinicEmail = externalRef;

            const statusMap: Record<string, string> = {
                authorized: 'active',
                paused: 'past_due',
                cancelled: 'cancelled',
            };
            const internalStatus = statusMap[preapproval.status] || 'past_due';

            const { error: upsertError } = await supabase
                .from('saas_subscriptions')
                .upsert({
                    clinic_email: clinicEmail,
                    clinic_name: clinicEmail, // NOT NULL; el nombre real se completa al registrar
                    plan_type: 'pro',
                    monthly_fee: SAAS_MONTHLY_FEE,
                    status: internalStatus,
                    next_billing_date: preapproval.next_payment_date
                        ? new Date(preapproval.next_payment_date).toISOString().split('T')[0]
                        : null,
                    mp_preapproval_id: preapprovalId,
                }, { onConflict: 'clinic_email' });
            if (upsertError) throw upsertError;

            return new Response(
                JSON.stringify({ success: true, kind: 'preapproval', clinic_email: clinicEmail, status: internalStatus }),
                { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // Solo procesamos eventos de pago
        if (type !== "payment") {
            return new Response(JSON.stringify({ skipped: true, type }), {
                headers: { ...corsHeaders, "Content-Type": "application/json" }
            });
        }

        const paymentId = signedDataId;

        // Resolver el token de la clínica dueña del pago:
        // 1) Preferencias nuevas: create-payment / mp-proxy generan la
        //    notification_url con ?clinic=<admin_email>, así el webhook
        //    sabe de qué clínica leer el token.
        // 2) Preferencias legadas (sin query param): fallback al token
        //    global de la plataforma (MP_ACCESS_TOKEN) si existe.
        const url = new URL(req.url);
        const clinicEmail = url.searchParams.get("clinic");

        // FIX C1 (chequeo integral): secure_settings guarda cada fila con
        // id = admin_email (así lo escriben mp-oauth-exchange y la migración
        // 20261128130000). El lookup original '.eq("id", "general")' matcheaba
        // 0 filas: el webhook ignoraba el token OAuth de la clínica y caía
        // siempre al token de plataforma (que no puede leer pagos de cuentas
        // conectadas por OAuth). Se busca por admin_email (clave UNIQUE de la
        // tabla) y el fallback al token de plataforma aplica SOLO si la
        // clínica no tiene conexión OAuth guardada.
        let MP_ACCESS_TOKEN: string | undefined;
        if (clinicEmail) {
            const { data: secureRow, error: secureError } = await supabase
                .from("secure_settings")
                .select("data")
                .eq("admin_email", clinicEmail)
                .maybeSingle();
            if (secureError) {
                console.error("[mercadopago-webhook] error leyendo secure_settings:", secureError.message);
            }
            if (secureRow?.data?.mp_access_token) {
                MP_ACCESS_TOKEN = secureRow.data.mp_access_token as string;
            }
        }
        if (!MP_ACCESS_TOKEN) {
            MP_ACCESS_TOKEN = LEGACY_MP_ACCESS_TOKEN;
        }

        if (!paymentId || !MP_ACCESS_TOKEN) {
            return new Response(JSON.stringify({ error: "Missing payment_id or MP token" }), {
                status: 400,
                headers: { ...corsHeaders, "Content-Type": "application/json" }
            });
        }

        // Consultar detalles del pago en MercadoPago
        const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
            headers: { "Authorization": `Bearer ${MP_ACCESS_TOKEN}` }
        });

        if (!mpRes.ok) {
            throw new Error(`MP API error: ${await mpRes.text()}`);
        }

        const payment = await mpRes.json();
        const {
            status: mpStatus,          // approved | rejected | cancelled
            external_reference,
        } = payment;

        const appointmentId = external_reference;

        if (!appointmentId) {
            return new Response(JSON.stringify({ error: "Missing appointment_id in external_reference" }), {
                status: 400,
                headers: { ...corsHeaders, "Content-Type": "application/json" }
            });
        }

        let newApptStatus = "pending_payment"; // Default
        let newPaymentStatus = mpStatus;

        if (mpStatus === "approved") {
            newApptStatus = "agendado";
        } else if (mpStatus === "rejected" || mpStatus === "cancelled") {
            newApptStatus = "rechazado";
        }

        // -----------------------------------------------------------------
        // UPDATE CON MERGE PARCIAL (NUNCA sobreescribir data completo):
        // 1) Se lee el data actual de la cita.
        // 2) Se re-escribe con {...dataActual, status, payment_status,
        //    mp_payment_id, updated_at}: se CONSERVAN cancel_token, consent,
        //    teléfono, nombre, tratamiento y el resto del JSONB.
        // (El trigger tg_set_updated_at ya setea la columna updated_at; el
        // campo updated_at dentro del JSONB va para el state del cliente.)
        // -----------------------------------------------------------------
        const { data: currentAppt, error: fetchError } = await supabase
            .from("appointments")
            .select("data, admin_email")
            .eq("id", appointmentId)
            .maybeSingle();

        if (fetchError) throw fetchError;
        if (!currentAppt) {
            // Pago de una cita que ya no existe (p.ej. eliminada): nada que hacer.
            console.warn(`[mercadopago-webhook] cita ${appointmentId} no encontrada, se ignora el evento`);
            return new Response(
                JSON.stringify({ success: true, appointment_id: appointmentId, skipped: "appointment_not_found" }),
                { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        const currentData = (currentAppt.data ?? {}) as Record<string, unknown>;

        // -----------------------------------------------------------------
        // FIX C5: NO revivir citas canceladas/expiradas/agendadas.
        // El webhook solo puede avanzar una cita que esté esperando pago
        // (status 'pending_payment'). Si la cita ya está 'agendado' (pagada por
        // otro medio u otro pago), 'cancelado' o 'expirado' (el cron de
        // expiración ya corrió sobre ella), un evento tardío de MP NO debe
        // sobreescribir el estado actual: se responde 200 (para que MP deje de
        // reintentar) con log, sin tocar la fila.
        // -----------------------------------------------------------------
        const currentStatus = typeof currentData.status === "string" ? currentData.status : null;
        if (currentStatus !== "pending_payment") {
            console.warn(`[mercadopago-webhook] cita ${appointmentId} en estado '${currentStatus}' (no pending_payment): se ignora el evento ${mpStatus} del pago ${paymentId} y NO se revive`);
            return new Response(
                JSON.stringify({ success: true, appointment_id: appointmentId, skipped: "appointment_not_pending", current_status: currentStatus }),
                { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // Idempotencia: MP puede reintentar el mismo evento. Si la cita ya quedó
        // confirmada por ESTE mismo pago, no re-procesar (evita dobles emails).
        if (currentData.status === "agendado" && currentData.mp_payment_id === paymentId) {
            return new Response(
                JSON.stringify({ success: true, appointment_id: appointmentId, idempotent: true }),
                { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }
        const mergedData = {
            ...currentData,
            status: newApptStatus,
            payment_status: newPaymentStatus,
            mp_payment_id: paymentId,
            updated_at: new Date().toISOString(),
        };

        const { error: updateError } = await supabase
            .from("appointments")
            .update({ data: mergedData })
            .eq("id", appointmentId);

        if (updateError) throw updateError;

        // -----------------------------------------------------------------
        // Notificación al dentista SOLO cuando el pago fue aprobado: el flujo
        // de reserva pública con pago NO notifica desde el cliente (notify-booking
        // se envía solo en el flujo gratis); la confirmación sale de acá.
        // Si ya se había notificado para esta cita (reintentos del webhook de MP)
        // no se re-envía.
        // -----------------------------------------------------------------
        if (newApptStatus === "agendado" && currentData.notified !== true) {
            const d = currentData;
            const notifyResult = await sendBookingNotificationToAdmin({
                clinicEmail: currentAppt.admin_email,
                clinicName: typeof d.clinicName === "string" ? d.clinicName : null,
                clinicPhone: typeof d.clinicPhone === "string" ? d.clinicPhone : null,
                clinicAddress: typeof d.clinicAddress === "string" ? d.clinicAddress : null,
                patientName: typeof d.name === "string" ? d.name : (typeof d.patientName === "string" ? d.patientName : "Paciente"),
                patientEmail: typeof d.email === "string" ? d.email : null,
                patientPhone: typeof d.phone === "string" ? d.phone : null,
                date: typeof d.date === "string" ? d.date : null,
                time: typeof d.time === "string" ? d.time : null,
                treatment: typeof d.treatment === "string" ? d.treatment : null,
                paid: true,
            });
            if (notifyResult.sent) {
                // Marca de idempotencia: merge parcial de nuevo (nunca reemplazar el data).
                const { data: refreshed } = await supabase
                    .from("appointments")
                    .select("data")
                    .eq("id", appointmentId)
                    .maybeSingle();
                const refreshedData = (refreshed?.data ?? {}) as Record<string, unknown>;
                await supabase
                    .from("appointments")
                    .update({ data: { ...refreshedData, notified: true, updated_at: new Date().toISOString() } })
                    .eq("id", appointmentId);
            } else if (notifyResult.error) {
                console.error(`[mercadopago-webhook] notificación no enviada para cita ${appointmentId}: ${notifyResult.error}`);
            }
        }

        return new Response(
            JSON.stringify({ success: true, appointment_id: appointmentId, status: newApptStatus, payment_status: newPaymentStatus }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );

    } catch (e) {
        console.error("[mercadopago-webhook] Error:", e);
        return new Response(
            JSON.stringify({ error: "Error interno" }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }
});
