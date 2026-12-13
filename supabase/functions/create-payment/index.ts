import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// ---------------------------------------------------------------- Rate limit (path anónimo, en memoria)
// Igual que create-booking: máx 5 intentos por hora por IP (x-forwarded-for),
// por instancia de la función. Frena spam automatizado básico contra el
// endpoint público.
const RATE_LIMIT_MAX = 5;
const RATE_WINDOW_MS = 60 * 60 * 1000; // 1 hora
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

// Fallback de FRONTEND_URL (secret SaaS_FRONTEND_URL, default producción).
// La URL real de las back_urls usa SIEMPRE el Origin del request cuando existe
// (mismo origen desde el que se inició el pago), porque el flujo debe volver a
// la reserva pública que lo inició.
const DEFAULT_FRONTEND_URL = "https://shiningclouddental.vercel.app";

interface AppointmentData {
    status?: string;
    cancel_token?: string;
    name?: string;
    email?: string | null;
}

interface SecureSettingsRow {
    data: { mp_access_token?: string } | null;
}

interface ClinicSettingsRow {
    data: { appointment_price?: unknown } | null;
}

// BACK_URLS: la reserva pública vive en el mismo SPA (App.jsx enruta con
// ?reserva=<slug>), no hay rutas /payment-success ni similares. MP devuelve
// al usuario a la MISMA reserva con el resultado del pago en la query, el
// cancel_token de la cita y el slug de la reserva (para que App.jsx enrute a
// PublicBooking y no al flujo de cancelación) para que la UI consulte el
// estado vía la Edge Function pública `payment-status`.
function buildBackUrls(frontendUrl: string, cancelToken: string, publicSlug: string) {
    const base = frontendUrl.replace(/\/+$/, "");
    const slugPart = publicSlug ? `&reserva=${encodeURIComponent(publicSlug)}` : "";
    return {
        success: `${base}/?pago=success&cancel=${encodeURIComponent(cancelToken)}${slugPart}`,
        pending: `${base}/?pago=pending&cancel=${encodeURIComponent(cancelToken)}${slugPart}`,
        failure: `${base}/?pago=failure&cancel=${encodeURIComponent(cancelToken)}${slugPart}`,
    };
}

// Crea la preferencia MP para el path anónimo: el admin de la cita manda
// (secure_settings y settings de appointment.admin_email, NUNCA del body).
// Comparte con el path admin la creación de la preferencia y la respuesta
// { init_point }.
async function createAnonPreference(
    supabase: SupabaseClient,
    supabaseUrl: string,
    adminEmail: string,
    appointmentId: string,
    apptData: AppointmentData,
    description: string,
    cancelToken: string,
    frontendUrl: string,
): Promise<Response> {
    // Token OAuth del admin de la cita: se lee de secure_settings, cuya RLS
    // solo le permite al admin dueño de la conexión (admin_email = auth.email()).
    const { data: secureRow } = await supabase
        .from("secure_settings")
        .select("data")
        .eq("id", adminEmail)
        .eq("admin_email", adminEmail)
        .maybeSingle<SecureSettingsRow>();
    const MP_ACCESS_TOKEN = secureRow?.data?.mp_access_token;
    if (!MP_ACCESS_TOKEN) {
        return json({ error: "MercadoPago no está conectado para esta clínica" }, 400);
    }

    // Slug público de la reserva: para que las back_urls vuelvan a la MISMA
    // reserva (App.jsx enruta con ?reserva=<slug>) y no al flujo de cancelación.
    // F11 (A8): lectura alineada con create-booking: la fila de config es
    // id='general' del admin. Filtrar SOLO por admin_email puede matchear
    // varias filas de settings (la tabla no tiene PK/UNIQUE en
    // admin_email) y maybeSingle falla con PGRST116 → "no hay precio".
    const { data: clinicSettingsRow, error: clinicSettingsError } = await supabase
        .from("settings")
        .select("data")
        .eq("id", "general")
        .eq("admin_email", adminEmail)
        .maybeSingle();
    if (clinicSettingsError) {
        console.error("[create-payment] error leyendo settings de la clínica:", clinicSettingsError.message);
    }
    const publicSlug = typeof clinicSettingsRow?.data?.publicSlug === "string"
        ? clinicSettingsRow.data.publicSlug
        : "";

    // El monto NUNCA viene del cliente: settings del admin de la cita (la
    // fila ya fue leída arriba para el slug público de las back_urls).
    const settings = clinicSettingsRow;

    const amount = Number(settings?.data?.appointment_price);
    if (!Number.isFinite(amount) || amount <= 0) {
        return json({ error: "La clínica no tiene precio de cita configurado" }, 400);
    }

    // Payer desde la cita (datos ya validados server-side al reservar).
    const payerName = typeof apptData.name === "string" ? apptData.name : "";
    const payerEmail = typeof apptData.email === "string" ? apptData.email : "";

    // Crear preferencia de pago en MercadoPago (idéntica al path admin)
    const mpResponse = await fetch("https://api.mercadopago.com/checkout/preferences", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${MP_ACCESS_TOKEN}`,
        },
        body: JSON.stringify({
            items: [
                {
                    title: description,
                    quantity: 1,
                    unit_price: amount,
                },
            ],
            payer: {
                name: payerName,
                email: payerEmail,
            },
            external_reference: appointmentId, // Usar el ID de la cita como referencia externa
            back_urls: buildBackUrls(frontendUrl, cancelToken, publicSlug),
            auto_return: "approved",
            notification_url: `${supabaseUrl}/functions/v1/mercadopago-webhook?clinic=${encodeURIComponent(adminEmail)}`, // URL del webhook; clinic permite al webhook resolver el token de la clínica
        }),
    });

    if (!mpResponse.ok) {
        throw new Error(`MercadoPago API error: ${await mpResponse.text()}`);
    }

    const preference = await mpResponse.json();

    return json({ init_point: preference.init_point });
}

serve(async (req) => {
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    // Origen del frontend para las back_urls: SIEMPRE el Origin del request
    // cuando existe (la reserva pública que inició el pago). Fallback: secret
    // SaaS_FRONTEND_URL y luego el default de producción.
    const FRONTEND_URL = req.headers.get("origin")
        || Deno.env.get("SaaS_FRONTEND_URL")
        || DEFAULT_FRONTEND_URL;

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

    // --- Bifurcación autenticado/anónimo ---
    // supabase-js.functions.invoke SIEMPRE envía Authorization: el JWT del
    // usuario loggeado si hay sesión, o el anon key si es un paciente público
    // sin login. getUser() con el anon key falla, así que ese es el punto de
    // bifurcación. Un JWT de rol anon NO autoriza el path de admin.
    let adminEmail: string | null = null;
    const authHeader = req.headers.get("Authorization");
    if (authHeader && ANON_KEY) {
        try {
            const supabaseUser = createClient(SUPABASE_URL, ANON_KEY, {
                global: { headers: { Authorization: authHeader } },
            });
            const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
            if (!userError && user?.email && user.role !== "anon") {
                adminEmail = user.email;
            }
        } catch {
            adminEmail = null;
        }
    }

    // Cliente con service role para leer datos (ignora RLS de forma controlada)
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    try {
        const body = await req.json().catch(() => null);
        if (!body || typeof body !== "object") {
            return new Response(
                JSON.stringify({ error: "Faltan datos requeridos" }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }
        const {
            patient_name,
            patient_email,
            description,
            appointment_id,
            cancel_token,
        } = body as Record<string, unknown>;

        // Reintento desde la pantalla de vuelta: puede llegar SOLO el
        // cancel_token (el cliente ya no conserva el id de la cita). Al menos
        // uno de los dos es obligatorio.
        if (!appointment_id && !cancel_token) {
            return new Response(
                JSON.stringify({ error: "Faltan datos requeridos" }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // =====================================================================
        // PATH ANÓNIMO (booking público desde PublicBooking.jsx): exige el
        // token de verificación de la cita (cancel_token insertado en el JSONB
        // data de appointments por create-booking). clinic_email y amount del
        // body se IGNORAN: el admin de la cita manda.
        // =====================================================================
        if (!adminEmail) {
            const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim() || "unknown";
            if (isRateLimited(ip)) {
                console.warn(`[create-payment] rate limit alcanzado para ip=${ip}`);
                return json({ error: "rate_limited" }, 429);
            }

            // 403 genérico ante CUALQUIER fallo, sin filtrar detalles (no se
            // revela si la cita existe, si el token no coincide o si el estado
            // no es el esperado).
            if (!cancel_token || typeof cancel_token !== "string") {
                return json({ error: "No autorizado" }, 403);
            }

            // Resolución server-side de la cita: por id cuando se conoce, o
            // SOLO por cancel_token en el reintento desde la pantalla de vuelta
            // (el token es el secreto de la cita, generado por create-booking).
            let appointment: { id: string; admin_email: string; data: AppointmentData } | null = null;
            if (appointment_id) {
                const { data: row, error: apptError } = await supabase
                    .from("appointments")
                    .select("id, admin_email, data")
                    .eq("id", String(appointment_id))
                    .maybeSingle();
                if (apptError) {
                    console.error("[create-payment] error buscando cita:", apptError.message);
                    return json({ error: "No autorizado" }, 403);
                }
                appointment = row ?? null;
            } else {
                const { data: rows, error: tokenError } = await supabase
                    .from("appointments")
                    .select("id, admin_email, data")
                    .eq("data->>cancel_token", cancel_token)
                    .limit(1);
                if (tokenError) {
                    console.error("[create-payment] error buscando cita por cancel_token:", tokenError.message);
                    return json({ error: "No autorizado" }, 403);
                }
                appointment = (rows?.[0] as { id: string; admin_email: string; data: AppointmentData } | undefined) ?? null;
            }

            if (!appointment) return json({ error: "No autorizado" }, 403);

            const apptData = (appointment.data ?? {}) as AppointmentData;
            if (apptData.cancel_token !== cancel_token) {
                console.warn(`[create-payment] cancel_token inválido para cita ${appointment_id}`);
                return json({ error: "No autorizado" }, 403);
            }
            // Solo se permite iniciar el pago de una cita que aún espera pago,
            // o de un reintento tras rechazo (la UI de vuelta muestra el CTA de
            // reintento con el mismo cancel_token; el webhook movió la cita a
            // 'rechazado' al fallar el intento anterior).
            if (apptData.status !== "pending_payment" && apptData.status !== "rechazado") {
                return json({ error: "No autorizado" }, 403);
            }
            // Reintento tras rechazo: resetear a pending_payment con MERGE PARCIAL
            // (nunca sobreescribir el JSONB completo) para que el webhook pueda
            // actualizar de nuevo al completar el nuevo intento. El reset también
            // renueva data.updated_at, que es la referencia de la expiración de 2 h.
            if (apptData.status === "rechazado") {
                const { error: resetError } = await supabase
                    .from("appointments")
                    .update({
                        data: {
                            ...apptData,
                            status: "pending_payment",
                            updated_at: new Date().toISOString(),
                        },
                    })
                    .eq("id", appointment.id);
                if (resetError) {
                    console.error("[create-payment] error reseteando cita tras rechazo:", resetError.message);
                    return json({ error: "No autorizado" }, 403);
                }
                apptData.status = "pending_payment";
            }

            // El admin de la cita manda (NUNCA el clinic_email del body).
            const apptAdminEmail = appointment.admin_email;
            if (!apptAdminEmail) return json({ error: "No autorizado" }, 403);

            return await createAnonPreference(
                supabase,
                SUPABASE_URL,
                apptAdminEmail,
                appointment.id,
                apptData,
                typeof description === "string" ? description : "",
                cancel_token,
                FRONTEND_URL,
            );
        }

        const { data: secureRow } = await supabase
            .from("secure_settings")
            .select("data")
            .eq("id", adminEmail)
            .eq("admin_email", adminEmail)
            .maybeSingle();

        const MP_ACCESS_TOKEN = secureRow?.data?.mp_access_token;

        if (!MP_ACCESS_TOKEN) {
            return new Response(
                JSON.stringify({ error: "MercadoPago no está conectado para esta clínica" }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // IDOR: verificar que la cita existe y pertenece a la clínica del JWT
        const { data: appointment, error: apptError } = await supabase
            .from("appointments")
            .select("id, admin_email")
            .eq("id", appointment_id)
            .maybeSingle();

        if (apptError) throw apptError;
        if (!appointment || appointment.admin_email !== adminEmail) {
            return new Response(
                JSON.stringify({ error: "Cita no encontrada" }),
                { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // El monto NUNCA viene del cliente: se lee del lado servidor
        // desde settings (id = 'general', data.appointment_price).
        // F11 (A8): .eq("id", "general") añadido, igual que arriba y que
        // create-booking, para no matchear filas de settings ajenas.
        const { data: settings, error: settingsError } = await supabase
            .from("settings")
            .select("data")
            .eq("id", "general")
            .eq("admin_email", adminEmail)
            .maybeSingle();

        if (settingsError) throw settingsError;

        const amount = Number(settings?.data?.appointment_price);
        if (!Number.isFinite(amount) || amount <= 0) {
            return new Response(
                JSON.stringify({ error: "La clínica no tiene precio de cita configurado" }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // Crear preferencia de pago en MercadoPago (back_urls de vuelta a la
        // MISMA reserva, con el cancel_token de la cita y el slug público leídos
        // server-side).
        const { data: adminApptRow } = await supabase
            .from("appointments")
            .select("data")
            .eq("id", appointment_id)
            .maybeSingle();
        const adminApptData = (adminApptRow?.data ?? {}) as AppointmentData;
        const adminApptCancelToken = typeof adminApptData.cancel_token === "string"
            ? adminApptData.cancel_token
            : "";

        // Slug público de la reserva para las back_urls.
        // F11 (A8): .eq("id", "general") + chequeo de error con log, igual
        // que las demás lecturas de settings de esta función.
        const { data: adminSettingsRow, error: adminSettingsError } = await supabase
            .from("settings")
            .select("data")
            .eq("id", "general")
            .eq("admin_email", adminEmail)
            .maybeSingle();
        if (adminSettingsError) {
            console.error("[create-payment] error leyendo settings (slug) del admin:", adminSettingsError.message);
        }
        const adminPublicSlug = typeof adminSettingsRow?.data?.publicSlug === "string"
            ? adminSettingsRow.data.publicSlug
            : "";

        const mpResponse = await fetch("https://api.mercadopago.com/checkout/preferences", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${MP_ACCESS_TOKEN}`,
            },
            body: JSON.stringify({
                items: [
                    {
                        title: description,
                        quantity: 1,
                        unit_price: amount,
                    },
                ],
                payer: {
                    name: patient_name,
                    email: patient_email,
                },
                external_reference: appointment_id, // Usar el ID de la cita como referencia externa
                back_urls: buildBackUrls(FRONTEND_URL, adminApptCancelToken, adminPublicSlug),
                auto_return: "approved",
                notification_url: `${SUPABASE_URL}/functions/v1/mercadopago-webhook?clinic=${encodeURIComponent(adminEmail)}`,
            }),
        });

        if (!mpResponse.ok) {
            throw new Error(`MercadoPago API error: ${await mpResponse.text()}`);
        }

        const preference = await mpResponse.json();

        return new Response(
            JSON.stringify({ init_point: preference.init_point }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );

    } catch (e) {
        console.error("[create-payment] Error:", e);
        return new Response(
            JSON.stringify({ error: "Error interno" }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }
});
