// Edge Function: consent-register
// =============================================================
// Registra el consentimiento informado con la IP REAL del request,
// capturada en el edge (cf-connecting-ip / x-forwarded-for). El navegador
// ya NO consulta api.ipify.org: el dato del paciente no se expone a un
// tercero antes de quedar registrado (Ley 19.628; docs/legal/02-SUBENCARGADOS.md).
//
// Seguridad:
// - JWT del usuario verificado con auth.getUser() (config verify_jwt).
// - Valida que el paciente exista y pertenezca al tenant del caller
//   (dueño de la clínica o miembro del equipo, mismo patrón que la RLS
//   "Aislamiento total de Pacientes").
// - La RPC record_patient_consent se llama con el JWT del usuario: su
//   chequeo interno de tenant (SECURITY DEFINER) se mantiene como última
//   barrera. Hoy esa RPC solo admite al admin dueño; los miembros del
//   equipo siguen bloqueados por ella (comportamiento previo, sin cambio).
// - La IP se captura SOLO del encabezado del request. Si no hay IP
//   plausible el registro continúa SIN IP (fail-closed, nunca una IP
//   inventada); la respuesta no devuelve la IP (minimización).

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { extractClientIp } from "../_shared/requestIp.js";

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body, status = 200) => new Response(
    JSON.stringify(body),
    { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } },
);

serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (req.method !== "POST") return json({ error: "método no permitido" }, 405);

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    if (!SUPABASE_URL || !ANON_KEY || !SERVICE_ROLE_KEY) return json({ error: "configuración incompleta" }, 503);

    // 1) Usuario autenticado (JWT del header Authorization).
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabaseUser = createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !user?.email) return json({ error: "no autorizado" }, 401);

    // 2) Carga útil: el cliente ya no envía IP (se toma del request).
    let body: Record<string, unknown>;
    try {
        body = await req.json();
    } catch {
        return json({ error: "cuerpo inválido" }, 400);
    }
    const patientId = typeof body.patient_id === "string" ? body.patient_id.trim() : "";
    const type = typeof body.type === "string" ? body.type.trim() : "";
    const text = typeof body.text === "string" ? body.text : "";
    const fullHash = typeof body.full_hash === "string" ? body.full_hash : "";
    const signature = typeof body.signature === "string" ? body.signature : null;
    const clientSignedAt = typeof body.client_signed_at === "string" ? body.client_signed_at : null;
    const representative = body.representative && typeof body.representative === "object"
        ? body.representative
        : null;
    if (!patientId || !type || !text || fullHash.length < 32) {
        return json({ error: "faltan datos del consentimiento" }, 400);
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    // 3) Tenant/paciente: la ficha debe pertenecer al tenant del caller.
    const { data: patient, error: patientError } = await supabase
        .from("patients")
        .select("id, admin_email")
        .eq("id", patientId)
        .maybeSingle();
    if (patientError || !patient) return json({ error: "paciente no encontrado" }, 404);

    const isOwner = patient.admin_email === user.email;
    let isTeam = false;
    if (!isOwner) {
        const { data: teammate } = await supabase
            .from("team")
            .select("id")
            .eq("admin_email", patient.admin_email)
            .eq("deleted_at", null)
            .filter("data->>email", "eq", user.email)
            .limit(1)
            .maybeSingle();
        isTeam = Boolean(teammate);
    }
    if (!isOwner && !isTeam) return json({ error: "paciente fuera del tenant" }, 403);

    // 4) IP real del request, SOLO desde encabezados del edge. Sin IP
    //    plausible se registra sin IP (fail-closed).
    const { ip, source } = extractClientIp(req.headers);
    // El UA del navegador del firmante llega directo al edge: evidencia
    // más fiel que un campo enviado por el cliente.
    const userAgent = (req.headers.get("user-agent") ?? "").slice(0, 200) || null;

    // 5) RPC server-side con el JWT del usuario: mantiene su validación
    //    propia de tenant (admin dueño) y el sello de tiempo server-side.
    //    p_representative solo se envía si el menor firma con representante
    //    (compatible con la firma actual de la RPC hasta migrar C4).
    const rpcArgs: Record<string, unknown> = {
        p_patient_id: patientId,
        p_type: type,
        p_text: text,
        p_full_hash: fullHash,
        p_signature: signature,
        p_client_signed_at: clientSignedAt,
        p_ip: ip,
        p_user_agent: userAgent,
    };
    if (representative) rpcArgs.p_representative = representative;
    const { data: consentId, error: rpcError } = await supabaseUser.rpc("record_patient_consent", rpcArgs);
    if (rpcError || !consentId) {
        const msg = String(rpcError?.message ?? "");
        const status = msg.includes("unauthorized") ? 401
            : (msg.includes("forbidden") || msg.includes("tenant") ? 403
            : (msg.includes("representante") ? 400 : 500));
        return json({ error: "no se pudo registrar el consentimiento", detalle: status >= 500 ? undefined : msg }, status);
    }

    return json({ consent_id: consentId, ip_source: source, ip_registered: Boolean(ip) });
});
