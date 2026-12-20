// Baja pública de recordatorios por email mediante token HMAC firmado.
// No requiere JWT; no revela datos: responde una página genérica.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verifyUnsubscribeToken } from "../_shared/unsubscribe.ts";

const page = (title: string, message: string, status = 200) => new Response(
    `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Chronoa Solutions</title></head><body style="font-family:system-ui,sans-serif;background:#FBFAF8;color:#241F1B;padding:40px 20px"><main style="max-width:520px;margin:40px auto;background:#fff;border:1px solid #D9D2C7;border-radius:12px;padding:32px"><h1 style="font-size:22px;margin-top:0">${title}</h1><p style="line-height:1.6;color:#5E554E">${message}</p><p style="font-size:12px;color:#8A7F74;margin-top:24px">Chronoa Solutions · chronoasolutions.cl</p></main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
);

serve(async (req) => {
    if (req.method !== "GET" && req.method !== "POST") return page("Método no permitido", "Usa el enlace del correo.", 405);
    const url = new URL(req.url);
    const token = url.searchParams.get("token") || "";
    const data = await verifyUnsubscribeToken(token);
    if (!data) return page("Enlace no válido", "El enlace venció o no es válido. Escríbele a tu clínica para actualizar tus preferencias.", 400);

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return page("No disponible", "Intenta nuevamente más tarde.", 503);
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: patient, error } = await supabase
        .from("patients")
        .select("id, admin_email, data")
        .eq("id", data.p)
        .eq("admin_email", data.a)
        .maybeSingle();
    if (error || !patient) return page("Enlace no válido", "No pudimos ubicar tu registro. Escríbele a tu clínica.", 400);

    // Baja de recordatorios y marketing por email; WhatsApp es un canal aparte.
    const prefs = patient.data?.communicationPrefs || {};
    const updated = {
        ...patient.data,
        communicationPrefs: {
            ...prefs,
            emailReminders: false,
            marketingEmail: false,
            updatedAt: new Date().toISOString(),
            source: "email_unsubscribe_link",
        },
    };
    const { error: updateError } = await supabase.from("patients").update({ data: updated }).eq("id", data.p).eq("admin_email", data.a);
    if (updateError) return page("No se pudo procesar la baja", "Intenta nuevamente más tarde o escríbele a tu clínica.", 500);
    return page("Baja registrada", "Ya no recibirás recordatorios ni comunicaciones de marketing por email de esta clínica. Si necesitas reagendar, contáctala directamente. Esta baja no afecta mensajes por WhatsApp que hayas autorizado por separado.");
});
