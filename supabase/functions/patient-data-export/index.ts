// Edge Function: patient-data-export
// =============================================================
// Export ARCO de datos del paciente (Ley 19.628 derecho de acceso;
// portabilidad conforme Ley 21.719, vigente desde el 15-10-2027).
//
// Junta TODO el dato registrado de un paciente y lo devuelve como JSON
// descargable:
//   - patients.data (ficha completa)
//   - patient_consents (consentimientos con sello server-side, incluido
//     el representante legal si lo hay)
//   - appointments del paciente
//   - financials vinculados (incluye soft-deleted, marcados como tal)
//   - lab_works del paciente
//   - archivos del bucket (solo LISTADOS con metadatos: no se descargan
//     los objetos)
//
// Seguridad: JWT obligatorio (auth.getUser); solo el admin dueño del
// tenant o un miembro activo de su equipo (mismo patrón que la RLS
// "Aislamiento total de Pacientes"). La exportación queda registrada en
// audit_logs con action ARCO_EXPORT (tabla append-only desde la
// migración 20261221200000).
// =============================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (req.method !== "POST") {
        return new Response(JSON.stringify({ error: "método no permitido" }), { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    if (!SUPABASE_URL || !ANON_KEY || !SERVICE_ROLE_KEY) {
        return new Response(JSON.stringify({ error: "configuración incompleta" }), { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 1) Usuario autenticado.
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabaseUser = createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !user?.email) {
        return new Response(JSON.stringify({ error: "no autorizado" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 2) Paciente solicitado.
    let body: Record<string, unknown>;
    try {
        body = await req.json();
    } catch {
        return new Response(JSON.stringify({ error: "cuerpo inválido" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const patientId = typeof body.patient_id === "string" ? body.patient_id.trim() : "";
    if (!patientId) {
        return new Response(JSON.stringify({ error: "falta patient_id" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    const { data: patient, error: patientError } = await supabase
        .from("patients")
        .select("id, admin_email, data, created_at, updated_at, deleted_at")
        .eq("id", patientId)
        .maybeSingle();
    if (patientError || !patient) {
        return new Response(JSON.stringify({ error: "paciente no encontrado" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 3) Tenant: admin dueño o miembro activo del equipo del tenant.
    const tenant = patient.admin_email;
    const isOwner = tenant === user.email;
    let isTeam = false;
    if (!isOwner) {
        const { data: teammate } = await supabase
            .from("team")
            .select("id")
            .eq("admin_email", tenant)
            .eq("deleted_at", null)
            .filter("data->>email", "eq", user.email)
            .limit(1)
            .maybeSingle();
        isTeam = Boolean(teammate);
    }
    if (!isOwner && !isTeam) {
        return new Response(JSON.stringify({ error: "paciente fuera del tenant" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 4) Reunión del dato. Tope defensivo por tabla para no convertir una
    //    exportación en una consulta sin límites.
    const LIMIT = 5000;

    const { data: consents } = await supabase
        .from("patient_consents")
        .select("*")
        .eq("admin_email", tenant)
        .eq("patient_id", patientId)
        .order("signed_at", { ascending: false })
        .limit(LIMIT);

    const { data: appointments } = await supabase
        .from("appointments")
        .select("id, data, admin_email, deleted_at, google_event_id, sync_origin, sede, updated_at")
        .eq("admin_email", tenant)
        .or(`data->>patient_id.eq.${patientId},data->>patientId.eq.${patientId}`)
        .limit(LIMIT);

    const { data: financials } = await supabase
        .from("financials")
        .select("id, data, admin_email, boleta_emitida, boleta_fecha, deleted_at")
        .eq("admin_email", tenant)
        .or(`data->>patient_id.eq.${patientId},data->>patientId.eq.${patientId}`)
        .limit(LIMIT);

    const { data: labWorks } = await supabase
        .from("lab_works")
        .select("*")
        .eq("admin_email", tenant)
        .eq("patientId", patientId)
        .limit(LIMIT);

    // 5) Archivos: solo el LISTADO (nombre, tamaño, fecha), sin descargar
    //    objetos. Se recogen las referencias guardadas en la ficha
    //    (data.files / data.images) y se completa con un listado del
    //    bucket por prefijo del id del paciente.
    const ficha = patient.data ?? {};
    const refs: Array<Record<string, unknown>> = [];
    for (const key of ["files", "images"] as const) {
        const arr = Array.isArray(ficha[key]) ? ficha[key] : [];
        for (const e of arr) {
            if (e && typeof e === "object" && (e.path || e.fileName || e.url)) {
                refs.push({
                    origen: `ficha.${key}`,
                    bucket: e.bucket ?? (e.fileType === "lab" ? "lab_works" : "patient-images"),
                    path: e.path ?? e.fileName ?? null,
                    folder: e.folder ?? null,
                    name: e.name ?? null,
                    size: e.size ?? null,
                    mime: e.mime ?? e.type ?? null,
                    uploadedAt: e.uploadedAt ?? e.createdAt ?? null,
                });
            }
        }
    }
    const listed: Array<Record<string, unknown>> = [];
    for (const bucket of ["patient-images", "lab_works"]) {
        const { data: objects } = await supabase.storage.from(bucket).list("", { search: patientId, limit: 1000 });
        for (const o of objects ?? []) {
            listed.push({
                origen: `bucket:${bucket}`,
                name: o.name,
                size: o.metadata?.size ?? null,
                mime: o.metadata?.mimeType ?? null,
                updatedAt: o.updated_at ?? null,
            });
        }
    }

    // 6) Registro de auditoría del ejercicio del derecho (append-only).
    let auditLogged = false;
    const { error: auditError } = await supabase.from("audit_logs").insert({
        user_email: user.email,
        action: "ARCO_EXPORT",
        patient_id: patientId,
        admin_email: tenant,
        details: {
            generado_por: user.email,
            consents: consents?.length ?? 0,
            appointments: appointments?.length ?? 0,
            financials: financials?.length ?? 0,
            lab_works: labWorks?.length ?? 0,
            storage_refs: refs.length,
            storage_listed: listed.length,
        },
    });
    auditLogged = !auditError;
    if (auditError) console.error("ARCO_EXPORT: no se pudo registrar en audit_logs", auditError);

    const payload = {
        metadata: {
            tipo: "export_arco",
            ley: "Ley 19.628 (derecho de acceso); portabilidad Ley 21.719 (rige 15-10-2027)",
            generado_en: new Date().toISOString(),
            generado_por: user.email,
            audit_logged: auditLogged,
            nota: "Los archivos de Storage se listan con metadatos; sus contenidos no se descargan por esta vía.",
        },
        paciente: {
            id: patient.id,
            admin_email: tenant,
            created_at: patient.created_at,
            updated_at: patient.updated_at,
            deleted_at: patient.deleted_at,
            data: ficha,
        },
        consentimientos: consents ?? [],
        citas: appointments ?? [],
        financieros: financials ?? [],
        trabajos_laboratorio: labWorks ?? [],
        archivos: { referencias_en_ficha: refs, listados_bucket: listed },
    };

    const safeId = patientId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60);
    const date = new Date().toISOString().slice(0, 10);
    return new Response(JSON.stringify(payload, null, 2), {
        status: 200,
        headers: {
            ...corsHeaders,
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": `attachment; filename="arco_${safeId}_${date}.json"`,
            "Cache-Control": "no-store",
        },
    });
});
