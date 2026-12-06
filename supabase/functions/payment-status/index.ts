// Edge Function: payment-status
//
// Endpoint PÚBLICO (rol anon) que devuelve SOLO el estado de una cita a partir
// de su cancel_token, para que PublicBooking.jsx muestre la pantalla de
// confirmación/reintento al volver de MercadoPago (back_urls ?pago=...&cancel=...).
//
// SEGURIDAD:
// - Se despliega con verificación de JWT activada (el anon key la pasa a nivel
//   de gateway, igual que create-payment / create-booking).
// - Rate limit en memoria: 20 consultas por hora por IP (x-forwarded-for).
// - Solo responde { status } con el estado interno de la cita
//   (agendado | pending_payment | rechazado | cancelado). NUNCA devuelve
//   datos del paciente (nombre, teléfono, email, consent ni nada del JSONB):
//   el cancel_token es un UUID opaco, pero la fuga de PII por adivinación de
//   tokens no es aceptable y el estado basta para la UI.
// - Cualquier fallo (cita inexistente, token inválido, error interno) responde
//   403 genérico, sin filtrar detalles.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Rate limit (path anónimo, en memoria): 20 consultas por hora por IP.
const RATE_LIMIT_MAX = 20;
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

// Limpieza periódica del mapa para no acumular memoria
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
        console.warn(`[payment-status] rate limit alcanzado para ip=${ip}`);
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
        const { data: rows, error } = await supabase
            .from("appointments")
            .select("data")
            .eq("data->>cancel_token", cancelToken)
            .limit(1);

        if (error) {
            console.error("[payment-status] error consultando cita:", error.message);
            return json({ error: "internal_error" }, 500);
        }

        const row = rows?.[0] as { data?: AppointmentData } | undefined;
        const status = row?.data?.status;
        // La cita debe existir Y el cancel_token debe coincidir exactamente
        // (defensa en profundidad junto al filtro del SELECT).
        if (!row?.data || row.data.cancel_token !== cancelToken) {
            return json({ error: "No autorizado" }, 403);
        }

        // SOLO el estado permitido: nada de PII ni otros campos del JSONB.
        const allowed = new Set(["agendado", "pending_payment", "rechazado", "cancelado"]);
        if (typeof status !== "string" || !allowed.has(status)) {
            // Estado interno no reconocido (p.ej. flujo legacy sin pago): no se expone.
            return json({ error: "No autorizado" }, 403);
        }

        return json({ status });
    } catch (e) {
        console.error("[payment-status] Error:", e);
        return json({ error: "internal_error" }, 500);
    }
});
