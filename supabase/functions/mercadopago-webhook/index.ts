
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verifyMercadoPagoSignature } from "../_shared/mp-signature.ts";
import { readMpToken, mpFetchWithRefresh } from "../_shared/mp-token.ts";
import { sendBookingNotificationToAdmin } from "../_shared/notify.ts";
import {
    buildMergedAppointmentData,
    resolveAppointmentPaymentAction,
    withAppointmentNotified,
    type AppointmentNextStatus,
} from "../_shared/appointment-payment-state.ts";
import {
    getClinicPlanIds,
    resolveClinicPlanForLedger,
} from "../_shared/saas-plans.ts";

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

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    // Reclama el envío de la notificación de forma atómica antes de mandarla.
    // Si el envío falla, libera el claim y el handler responde 500 para que
    // MercadoPago reintente; el siguiente intento entra por retry_notification.
    const notifyApprovedAppointment = async (
        appointmentId: string,
        paymentId: string,
    ): Promise<"sent" | "already" | "failed_retryable" | "failed_permanent"> => {
        const { data: freshAppt, error: readError } = await supabase
            .from("appointments")
            .select("data, admin_email")
            .eq("id", appointmentId)
            .maybeSingle();
        if (readError) throw readError;
        if (!freshAppt) return "failed_permanent";

        const freshData = (freshAppt.data ?? {}) as Record<string, unknown>;
        if (
            freshData.status !== "agendado" ||
            String(freshData.mp_payment_id ?? "") !== String(paymentId)
        ) {
            return "already";
        }
        // true = ya enviada o reclamada; ausente = fila legada, no reenviar.
        if (freshData.notified !== false) return "already";

        const claimData = withAppointmentNotified(freshData, true, new Date().toISOString());
        const { data: claimedRows, error: claimError } = await supabase
            .from("appointments")
            .update({ data: claimData })
            .eq("id", appointmentId)
            .eq("data->>status", "agendado")
            .eq("data->>mp_payment_id", paymentId)
            .eq("data->>notified", "false")
            .select("id");
        if (claimError) throw claimError;
        // Otra entrega reclamó el envío primero: no duplicar la notificación.
        if (!claimedRows || claimedRows.length === 0) return "already";

        let sent = false;
        let failureRetryable = true;
        try {
            const d = freshData;
            const notifyResult = await sendBookingNotificationToAdmin({
                clinicEmail: freshAppt.admin_email,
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
            sent = notifyResult.sent === true;
            if (!sent) {
                failureRetryable = notifyResult.retryable !== false;
                console.error(`[mercadopago-webhook] notificación no enviada para cita ${appointmentId}: ${notifyResult.error ?? "sin detalle"}`);
            }
        } catch (notifyError) {
            console.error(`[mercadopago-webhook] excepción enviando notificación de cita ${appointmentId}:`, notifyError);
        }

        if (sent) return "sent";

        // Liberar el claim para que un reintento de MP pueda volver a enviar.
        // Se relee la cita para no pisar ediciones hechas mientras Resend
        // respondía, y solo se revierte si sigue agendada y con este pago.
        const failedOutcome = failureRetryable ? "failed_retryable" : "failed_permanent";
        const { data: latestAppt, error: latestError } = await supabase
            .from("appointments")
            .select("data")
            .eq("id", appointmentId)
            .maybeSingle();
        if (latestError || !latestAppt) {
            console.error(`[mercadopago-webhook] no se pudo releer la cita ${appointmentId} para liberar el claim:`, latestError ?? "no encontrada");
            return "failed_permanent";
        }
        const latestData = (latestAppt.data ?? {}) as Record<string, unknown>;
        if (
            latestData.status !== "agendado" ||
            String(latestData.mp_payment_id ?? "") !== String(paymentId) ||
            latestData.notified !== true
        ) {
            console.warn(`[mercadopago-webhook] cita ${appointmentId}: cambió mientras se notificaba; no se revierte el claim`);
            return "failed_permanent";
        }

        const rollbackData = withAppointmentNotified(latestData, false, new Date().toISOString());
        const { data: rollbackRows, error: rollbackError } = await supabase
            .from("appointments")
            .update({ data: rollbackData })
            .eq("id", appointmentId)
            .eq("data->>status", "agendado")
            .eq("data->>notified", "true")
            .eq("data->>mp_payment_id", paymentId)
            .select("id");
        if (rollbackError) {
            console.error(`[mercadopago-webhook] no se pudo liberar el claim de notificación de ${appointmentId}:`, rollbackError);
            return "failed_permanent";
        }
        if (!rollbackRows || rollbackRows.length === 0) {
            console.warn(`[mercadopago-webhook] cita ${appointmentId}: el claim cambió antes del rollback; se conserva el estado actual`);
            return "failed_permanent";
        }
        return failedOutcome;
    };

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
        // MercadoPago documenta el tópico de suscripciones como
        // `subscription_preapproval`; se acepta también `preapproval` legado.
        if (type === "preapproval" || type === "subscription_preapproval") {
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

            // Plan/monto derivados de la respuesta REAL de MercadoPago; si no
            // alcanza, se preserva la fila existente (nunca se pisa con un
            // default). El fallback legacy Pro 12.990 es sólo de último recurso.
            const { data: existingSub, error: existingSubError } = await supabase
                .from('saas_subscriptions')
                .select('plan_type, monthly_fee, clinic_name, next_billing_date')
                .eq('clinic_email', clinicEmail)
                .maybeSingle();
            if (existingSubError) throw existingSubError;

            const pricing = resolveClinicPlanForLedger({
                preapproval,
                existing: existingSub || null,
                planIds: getClinicPlanIds({
                    MP_PLAN_SOLO_ID: Deno.env.get('MP_PLAN_SOLO_ID'),
                    MP_PLAN_PRO_ID: Deno.env.get('MP_PLAN_PRO_ID'),
                }),
            });
            if (pricing.warning) {
                console.warn(`[mercadopago-webhook] pricing ${pricing.source} (${pricing.planType} ${pricing.monthlyFee}): ${pricing.warning}`);
            }
            if (pricing.source === 'legacy_fallback') {
                console.warn('[mercadopago-webhook] sin datos de plan/monto en MP ni fila previa; se usa fallback legacy Pro 12.990');
            }

            const nextBillingDate = preapproval.next_payment_date
                ? new Date(preapproval.next_payment_date).toISOString().split('T')[0]
                : (existingSub?.next_billing_date ?? null);
            const clinicName = (typeof existingSub?.clinic_name === 'string' && existingSub.clinic_name.trim())
                ? existingSub.clinic_name
                : clinicEmail; // NOT NULL; el nombre real se completa al registrar

            const { error: upsertError } = await supabase
                .from('saas_subscriptions')
                .upsert({
                    clinic_email: clinicEmail,
                    clinic_name: clinicName,
                    plan_type: pricing.planType,
                    monthly_fee: pricing.monthlyFee,
                    status: internalStatus,
                    next_billing_date: nextBillingDate,
                    mp_preapproval_id: preapprovalId,
                }, { onConflict: 'clinic_email' });
            if (upsertError) throw upsertError;

            return new Response(
                JSON.stringify({
                    success: true,
                    kind: 'preapproval',
                    clinic_email: clinicEmail,
                    status: internalStatus,
                    plan_type: pricing.planType,
                    monthly_fee: pricing.monthlyFee,
                    pricing_source: pricing.source,
                }),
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
        let clinicTokenState: Awaited<ReturnType<typeof readMpToken>> = null;
        if (clinicEmail) {
            clinicTokenState = await readMpToken(supabase, clinicEmail);
            if (clinicTokenState?.accessToken) MP_ACCESS_TOKEN = clinicTokenState.accessToken;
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

        // Consultar detalles del pago en MercadoPago. Si el token OAuth de la
        // clínica venció, el helper intenta refresh una vez y reintenta.
        const mpPaymentUrl = `https://api.mercadopago.com/v1/payments/${paymentId}`;
        const mpRes = clinicEmail && clinicTokenState?.accessToken
            ? await mpFetchWithRefresh(mpPaymentUrl, { headers: {} }, supabase, clinicEmail, clinicTokenState)
            : await fetch(mpPaymentUrl, { headers: { "Authorization": `Bearer ${MP_ACCESS_TOKEN}` } });

        if (!mpRes.ok) {
            throw new Error(`MP API error: ${await mpRes.text()}`);
        }

        const payment = await mpRes.json();
        const {
            status: mpStatus,          // approved | rejected | cancelled
            external_reference,
        } = payment;

        // --- Cobro de cuentas por cobrar (CxC) con link/QR MercadoPago ---
        // Las preferencias CxC usan external_reference = "cxc:<financial_id>".
        // La firma del webhook ya se validó; el pago se consultó con el token
        // de la clínica indicada en ?clinic= y la RPC verifica que la cuenta
        // pertenezca a esa misma clínica antes de acreditar.
        if (typeof external_reference === "string" && external_reference.startsWith("cxc:")) {
            if (!clinicEmail) {
                return new Response(JSON.stringify({ error: "Missing clinic for cxc payment" }), {
                    status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" }
                });
            }
            const cxcFinancialId = external_reference.slice(4).trim();
            if (!cxcFinancialId || cxcFinancialId.length > 200) {
                return new Response(JSON.stringify({ error: "Invalid cxc financial_id" }), {
                    status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" }
                });
            }
            const { data: cxcAccount, error: cxcLookupError } = await supabase
                .from("financials")
                .select("admin_email")
                .eq("id", cxcFinancialId)
                .eq("admin_email", clinicEmail)
                .is("deleted_at", null)
                .maybeSingle();
            if (cxcLookupError) throw cxcLookupError;
            if (!cxcAccount) {
                console.warn(`[mercadopago-webhook] cxc ${cxcFinancialId} no pertenece a ${clinicEmail}; se ignora`);
                return new Response(JSON.stringify({ success: true, kind: "cxc", skipped: "account_mismatch" }), {
                    headers: { ...corsHeaders, "Content-Type": "application/json" }
                });
            }
            const cxcLinkId = payment?.metadata?.cxc_link_id ? String(payment.metadata.cxc_link_id) : null;
            const { data: cxcResult, error: cxcRpcError } = await supabase.rpc("cxc_register_mp_payment", {
                p_financial_id: cxcFinancialId,
                p_clinic_email: clinicEmail,
                p_mp_payment_id: String(payment.id ?? paymentId),
                p_status: String(mpStatus ?? ""),
                p_transaction_amount: Math.round(Number(payment.transaction_amount) || 0),
                p_refunded_amount: Math.round(Number(payment.transaction_amount_refunded) || 0),
                p_date_approved: payment.date_approved ? new Date(payment.date_approved).toISOString() : null,
                p_link_id: cxcLinkId,
                p_external_reference: external_reference,
            });
            if (cxcRpcError) throw cxcRpcError;
            if (!cxcResult?.ok) {
                console.warn("[mercadopago-webhook] cxc no aplicado:", cxcResult);
                return new Response(JSON.stringify({ success: true, kind: "cxc", skipped: cxcResult?.error ?? "not_applied" }), {
                    headers: { ...corsHeaders, "Content-Type": "application/json" }
                });
            }
            return new Response(JSON.stringify({ success: true, kind: "cxc", ...cxcResult }), {
                headers: { ...corsHeaders, "Content-Type": "application/json" }
            });
        }

        const appointmentId = external_reference;

        if (!appointmentId) {
            return new Response(JSON.stringify({ error: "Missing appointment_id in external_reference" }), {
                status: 400,
                headers: { ...corsHeaders, "Content-Type": "application/json" }
            });
        }

        let newApptStatus: AppointmentNextStatus = "pending_payment"; // Default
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

        const currentStatus = typeof currentData.status === "string" ? currentData.status : null;
        const action = resolveAppointmentPaymentAction({
            currentStatus,
            currentPaymentId: currentData.mp_payment_id,
            currentNotified: currentData.notified,
            nextStatus: newApptStatus,
            paymentId,
        });

        // FIX C5: NO revivir citas canceladas/expiradas/agendadas por otro pago.
        if (action === "skip") {
            console.warn(`[mercadopago-webhook] cita ${appointmentId} en estado '${currentStatus}' (no pending_payment): se ignora el evento ${mpStatus} del pago ${paymentId} y NO se revive`);
            return new Response(
                JSON.stringify({ success: true, appointment_id: appointmentId, skipped: "appointment_not_pending", current_status: currentStatus }),
                { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        if (action === "idempotent") {
            console.warn(`[mercadopago-webhook] cita ${appointmentId}: entrega duplicada del pago ${paymentId}, se ignora`);
            return new Response(
                JSON.stringify({ success: true, appointment_id: appointmentId, idempotent: true }),
                { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // El intento anterior sí confirmó la cita pero no pudo notificar:
        // reintentar solo el envío, sin tocar el estado de la cita.
        if (action === "retry_notification") {
            const outcome = await notifyApprovedAppointment(appointmentId, paymentId);
            if (outcome === "failed_retryable") {
                console.error(`[mercadopago-webhook] cita ${appointmentId}: falló el reintento de notificación (transitorio); se responde 500 para que MP vuelva a intentar`);
                return new Response(
                    JSON.stringify({ success: false, appointment_id: appointmentId, error: "notification_failed", retryable: true }),
                    { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }
            return new Response(
                JSON.stringify({
                    success: true,
                    appointment_id: appointmentId,
                    status: "agendado",
                    payment_status: mpStatus,
                    notified_retry: outcome === "sent",
                    ...(outcome === "failed_permanent" ? { notification: "failed_permanent" } : {}),
                }),
                { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // Transición atómica: si dos entregas concurrentes leyeron
        // pending_payment, solo una cumple la condición del UPDATE.
        const mergedData = buildMergedAppointmentData(currentData, {
            nextStatus: newApptStatus,
            paymentStatus: newPaymentStatus,
            paymentId,
            now: new Date().toISOString(),
        });
        const { data: transitionedRows, error: updateError } = await supabase
            .from("appointments")
            .update({ data: mergedData })
            .eq("id", appointmentId)
            .eq("data->>status", "pending_payment")
            .select("id");

        if (updateError) throw updateError;

        if (!transitionedRows || transitionedRows.length === 0) {
            // Otra entrega ganó la carrera o el cron cambió la cita entre la
            // lectura y el UPDATE. El ganador es responsable de notificar.
            console.warn(`[mercadopago-webhook] cita ${appointmentId}: transición concurrente perdida; se ignora este evento ${mpStatus}`);
            return new Response(
                JSON.stringify({ success: true, appointment_id: appointmentId, skipped: "concurrent_transition" }),
                { headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // Notificación al dentista solo cuando el pago fue aprobado.
        let notificationOutcome = "not_required";
        if (newApptStatus === "agendado") {
            const outcome = await notifyApprovedAppointment(appointmentId, paymentId);
            if (outcome === "failed_retryable") {
                console.error(`[mercadopago-webhook] cita ${appointmentId}: quedó agendada pero falló la notificación (transitorio); se responde 500 para que MP reintente`);
                return new Response(
                    JSON.stringify({ success: false, appointment_id: appointmentId, error: "notification_failed", retryable: true }),
                    { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
            }
            if (outcome === "failed_permanent") {
                // El pago sí quedó confirmado. No devolver 500: MP reintentaría
                // indefinidamente por un fallo de configuración (p. ej. Resend).
                console.error(`[mercadopago-webhook] cita ${appointmentId}: notificación no enviada por fallo permanente; la cita queda agendada y se responde 200`);
            }
            notificationOutcome = outcome;
        }

        return new Response(
            JSON.stringify({
                success: true,
                appointment_id: appointmentId,
                status: newApptStatus,
                payment_status: newPaymentStatus,
                notification: notificationOutcome,
            }),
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
