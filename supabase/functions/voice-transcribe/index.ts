/**
 * Chronoa Solutions — Edge Function: voice-transcribe
 * Transcribe un audio corto de dictado clínico a texto (borrador editable).
 * No guarda audio ni transcripción; solo devuelve texto al cliente autenticado.
 *
 * Secretos: OPENAI_API_KEY (obligatorio), OPENAI_TRANSCRIBE_MODEL (default
 * gpt-transcribe), VOICE_MONTHLY_LIMIT_MIN (default 500), VOICE_KILL_SWITCH=1.
 * Antes de pacientes reales: DPA/transferencia, consentimiento de voz y aviso.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_BYTES = 6 * 1024 * 1024;
const MAX_DURATION_MS = 90_000;
const MIN_DURATION_MS = 500;
const PRICE_PER_MINUTE_USD = 0.0045;
const ALLOWED_FIELDS = new Set(["evolution", "anamnesis", "tooth_note", "rx_indications"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
}

// Firma real del contenedor de audio (no confiar solo en el Content-Type).
function sniffAudioMime(bytes: Uint8Array): string | null {
    if (bytes.length < 12) return null;
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "audio/webm";
    if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return "audio/ogg";
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45) return "audio/wav";
    if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return "audio/mp4";
    if ((bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
        (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return "audio/mpeg";
    return null;
}

serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
    if (!SUPABASE_URL || !ANON_KEY || !SERVICE_ROLE_KEY) return json({ error: "server_not_configured" }, 503);
    if (Deno.env.get("VOICE_KILL_SWITCH") === "1") return json({ error: "voice_disabled" }, 503);
    if (!OPENAI_API_KEY) return json({ error: "voice_not_configured" }, 503);

    // JWT obligatorio (el SDK de Supabase lo envía al invocar la función).
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "unauthorized" }, 401);
    const supabaseUser = createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !user?.id) return json({ error: "unauthorized" }, 401);

    const declaredLength = Number(req.headers.get("content-length") || 0);
    if (declaredLength > MAX_BYTES + 250_000) return json({ error: "audio_too_large" }, 413);

    let form: FormData;
    try {
        form = await req.formData();
    } catch {
        return json({ error: "invalid_multipart" }, 400);
    }

    const audio = form.get("audio") as File | null;
    if (!audio || typeof audio.arrayBuffer !== "function") return json({ error: "audio_required" }, 400);
    if (audio.size <= 0) return json({ error: "empty_audio" }, 400);
    if (audio.size > MAX_BYTES) return json({ error: "audio_too_large" }, 413);

    const field = String(form.get("field") || "");
    if (!ALLOWED_FIELDS.has(field)) return json({ error: "invalid_field" }, 400);
    const mode = String(form.get("mode") || "verbatim");
    if (mode !== "verbatim") return json({ error: "unsupported_mode" }, 400);
    const requestId = String(form.get("request_id") || "");
    if (!UUID_RE.test(requestId)) return json({ error: "invalid_request_id" }, 400);
    const durationMs = Math.round(Number(form.get("duration_ms") || 0));
    if (!Number.isFinite(durationMs) || durationMs < MIN_DURATION_MS || durationMs > MAX_DURATION_MS) {
        return json({ error: "invalid_duration" }, 400);
    }

    let bytes: Uint8Array;
    try {
        bytes = new Uint8Array(await audio.slice(0, 16).arrayBuffer());
    } catch {
        return json({ error: "audio_unreadable" }, 400);
    }
    const sniffed = sniffAudioMime(bytes);
    if (!sniffed) return json({ error: "unsupported_audio_format" }, 400);

    const model = Deno.env.get("OPENAI_TRANSCRIBE_MODEL") || "gpt-transcribe";
    const monthlyLimitMin = Number(Deno.env.get("VOICE_MONTHLY_LIMIT_MIN") || 500);
    const supabaseAdmin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    // Idempotencia por request_id (no se guarda texto, así que un duplicado no se reprocesa).
    const { data: existing } = await supabaseAdmin
        .from("voice_usage").select("id").eq("request_id", requestId).maybeSingle();
    if (existing) return json({ error: "duplicate_request" }, 409);

    // Cuota móvil de 30 días por usuario (MVP; el tope por clínica se añadirá con clínica/tenant).
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const { data: usageRows, error: usageError } = await supabaseAdmin
        .from("voice_usage").select("duration_ms")
        .eq("user_id", user.id).gte("created_at", since).eq("status", "ok");
    if (usageError) return json({ error: "usage_unavailable" }, 503);
    const usedMs = (usageRows || []).reduce((sum: number, row: { duration_ms: number }) => sum + (Number(row.duration_ms) || 0), 0);
    if (usedMs + durationMs > monthlyLimitMin * 60_000) return json({ error: "quota_exceeded" }, 429);

    const startedAt = Date.now();
    let status = "ok";
    let text = "";
    let providerStatus = 0;
    try {
        const audioBlob = new Blob([await audio.arrayBuffer()], { type: sniffed });
        const openaiForm = new FormData();
        openaiForm.append("file", audioBlob, audio.name || "dictado.webm");
        openaiForm.append("model", model);
        openaiForm.append("language", "es");
        openaiForm.append("prompt", "Dictado clínico odontológico en español de Chile. Conserva literalmente lo dicho, incluidas negaciones, números de pieza FDI y nombres de dientes. No agregues interpretaciones ni completes datos.");
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 25_000);
        let openaiRes: Response;
        try {
            openaiRes = await fetch("https://api.openai.com/v1/audio/transcriptions", {
                method: "POST",
                headers: { Authorization: `Bearer ${OPENAI_API_KEY}` },
                body: openaiForm,
                signal: controller.signal,
            });
        } finally {
            clearTimeout(timeout);
        }
        providerStatus = openaiRes.status;
        if (!openaiRes.ok) {
            status = "provider_error";
            await openaiRes.text().catch(() => ""); // descartar; nunca loguear contenido
        } else {
            const data = await openaiRes.json();
            text = String(data?.text || "").trim();
            if (!text) {
                status = "provider_error";
                return json({ error: "empty_transcription" }, 502);
            }
        }
    } catch (e) {
        status = "provider_error";
        console.error("[voice-transcribe] provider error", e instanceof Error ? e.name : "unknown");
    }

    const latencyMs = Date.now() - startedAt;
    const estimatedCost = Number(((durationMs / 60_000) * PRICE_PER_MINUTE_USD).toFixed(6));
    const { error: insertError } = await supabaseAdmin.from("voice_usage").insert({
        user_id: user.id,
        request_id: requestId,
        duration_ms: durationMs,
        provider: "openai",
        model,
        status,
        estimated_cost_usd: estimatedCost,
    });
    if (insertError) console.error("[voice-transcribe] usage insert failed", insertError.code || "unknown");

    if (status !== "ok") {
        console.error("[voice-transcribe] failed", { providerStatus, latencyMs, durationMs });
        return json({ error: "transcription_unavailable" }, 502);
    }

    const minutesUsed = (usedMs + durationMs) / 60_000;
    return json({
        request_id: requestId,
        text,
        provider: "openai",
        model,
        usage: {
            minutes_used: Number(minutesUsed.toFixed(2)),
            minutes_remaining: Number((monthlyLimitMin - minutesUsed).toFixed(2)),
            monthly_limit: monthlyLimitMin,
        },
        warnings: [],
    });
});
