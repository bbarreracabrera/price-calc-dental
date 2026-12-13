// Edge Function: cancel-booking
//
// Endpoint PÚBLICO (rol anon) que CANCELA una cita pendiente de pago a partir
// de su cancel_token. Complementa el fix A9 (F12): si el pago no pudo
// iniciarse y el usuario desiste, la reserva no debe quedar reteniendo la
// franja hasta que el cron de expiración la libere (2 horas).
//
// SEGURIDAD (mismo patrón que payment-status):
// - Despliegue con verificación de JWT activada (el anon key la pasa a nivel
//   de gateway, igual que create-payment / payment-status).
// - Rate limit en memoria: 10 cancelaciones por hora por IP.
// - El cancel_token es un UUID opaco generado por create-booking. La cita se
//   busca por data->>cancel_token Y se re-verifica que coincida exactamente.
// - SOLO cancela citas en status 'pending_payment' o 'rechazado' (el estado
//   previo al pago confirmado): una cita ya 'agendado', 'cancelado' o
//   'expirado' NUNCA se toca. No devuelve PII, solo { cancelled: true }.
// - Cualquier fallo responde error genérico, sin filtrar detalles.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Rate limit (path anónimo, en memoria): 10 cancelaciones por hora por IP.
const RATE_LIMIT_MAX = 10;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
    const now = Date.now();
    const hits = (ipHits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
    if (hits.length >= RATE_LIMIT_MAX) {
        ipHits.set(ip, hits);
        return true;
    }
    hits.push(now);
    ipHits.set(ip, hits);
    return false;
}

setInterval(() => {
    const now = Date.now();
    for (const [ip, hits] of ipHits) {
        const alive = hits.filter((t) => now - t < RATE_WINDOW_MS);
        if (alive.length === 0) ipHits.delete(ip);
        else ipHits.set(ip, alive);
    }
}, 10 * 60 * 1000);

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
}

interface AppointmentData {
    status?: string;
    cancel_token?: string;
}

// Estados desde los cuales el paciente puede desistir: la reserva todavía no
// está confirmada. 'agendado' (ya pagado) y 'cancelado' quedan fuera.
const CANCELLABLE = new Set(["pending_payment", "rechazado"]);

serve(async (req) => {
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }
    if (req.method !== "POST") {
        return json({ error: "method_not_allowed" }, 405);
    }

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim() || "unknown";
    if (isRateLimited(ip)) {
        console.warn(`[cancel-booking] rate limit alcanzado para ip=${ip}`);
        return json({ error: "rate_limited" }, 429);
    }

    let cancelToken = "";
    try {
        const body = await req.json();
        if (body && typeof body === "object" && typeof (body as Record<string, unknown>).cancel_token === "string") {
            cancelToken = ((body as Record<string, unknown>).cancel_token as string).trim();
        }
    } catch {
        return json({ error: "bad_request" }, 400);
    }

    // Formato del token generado por create-booking (crypto.randomUUID): UUID v4.
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!cancelToken || !UUID_RE.test(cancelToken)) {
        return json({ error: "bad_request" }, 400);
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    try {
        // Merge parcial (NUNCA sobreescribir data completo), mismo patrón del
        // webhook de MP: se conserva el resto del JSONB de la cita.
        const { data: rows, error } = await supabase
            .from("appointments")
            .select("id, data")
            .eq("data->>cancel_token", cancelToken)
            .limit(1);

        if (error) {
            console.error("[cancel-booking] error consultando cita:", error.message);
            return json({ error: "internal_error" }, 500);
        }

        const row = rows?.[0] as { id: string; data?: AppointmentData } | undefined;
        // La cita debe existir Y el cancel_token debe coincidir exactamente
        // (defensa en profundidad junto al filtro del SELECT).
        if (!row?.data || row.data.cancel_token !== cancelToken) {
            return json({ error: "not_found" }, 404);
        }

        const currentStatus = typeof row.data.status === "string" ? row.data.status : "agendado";
        if (!CANCELLABLE.has(currentStatus)) {
            // Nada que cancelar (ya pagada, ya cancelada o flujo legacy):
            // respuesta idempotente para que la UI pueda proceder.
            console.warn(`[cancel-booking] cita ${row.id} en estado '${currentStatus}': no se cancela`);
            return json({ cancelled: false, status: currentStatus });
        }

        const { error: updateError } = await supabase
            .from("appointments")
            .update({
                data: {
                    ...row.data,
                    status: "cancelado",
                    canceled_reason: "Cancelada por el paciente (pago no completado)",
                    updated_at: new Date().toISOString(),
                },
            })
            .eq("id", row.id);

        if (updateError) {
            console.error("[cancel-booking] error cancelando cita:", updateError.message);
            return json({ error: "internal_error" }, 500);
        }

        console.log(`[cancel-booking] cita ${row.id} cancelada por el paciente (cancel_token válido)`);
        return json({ cancelled: true });
    } catch (e) {
        console.error("[cancel-booking] Error:", e);
        return json({ error: "internal_error" }, 500);
    }
});
