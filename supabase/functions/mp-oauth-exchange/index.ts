/**
 * ShiningCloud Dental — Edge Function: mp-oauth-exchange
 * =======================================================
 * Intercambia el código de autorización OAuth de MercadoPago por
 * access_token + refresh_token y los guarda en public.secure_settings
 * (NO en settings.data, que se descarga completa al cliente de cada
 * miembro del equipo).
 *
 * El frontend (src/components/MPOAuthCallback.jsx) ya invocaba esta
 * función con { code, user_email }, pero la función no existía en el
 * repo (estaba desplegada con el token guardado en settings.data).
 * Esta versión:
 *   - Exige JWT (auth.getUser): solo el usuario logueado conecta su
 *     propia clínica; el email del body se ignora salvo coincidencia
 *     con el JWT (no se puede conectar la cuenta de otro).
 *   - Intercambia el código server-side (MP_CLIENT_ID y
 *     MP_CLIENT_SECRET son secrets del servidor, nunca VITE_).
 *   - Escribe el par de tokens en secure_settings con service role.
 *   - No toca settings.data: el trigger settings_strip_mp_tokens
 *     impediría guardarlo ahí de todos modos (y por diseño no debe
 *     vivir ahí).
 *
 * Secrets requeridos:
 *   MP_CLIENT_ID, MP_CLIENT_SECRET (además de los provistos por
 *   Supabase: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY).
 *   Despliegue con verificación JWT por defecto (sin --no-verify-jwt).
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

const MP_API = "https://api.mercadopago.com";

serve(async (req) => {
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !ANON_KEY) {
        return new Response(
            JSON.stringify({ error: "No autorizado" }),
            { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }

    const supabaseUser = createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !user?.email) {
        return new Response(
            JSON.stringify({ error: "No autorizado" }),
            { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    try {
        const { code } = await req.json();

        if (!code) {
            return new Response(
                JSON.stringify({ error: "Falta el código de autorización" }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        const clientId = Deno.env.get("MP_CLIENT_ID");
        const clientSecret = Deno.env.get("MP_CLIENT_SECRET");
        if (!clientId || !clientSecret) {
            console.error("[mp-oauth-exchange] Faltan MP_CLIENT_ID / MP_CLIENT_SECRET");
            return new Response(
                JSON.stringify({ error: "Error interno" }),
                { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        const redirectUri = Deno.env.get("MP_REDIRECT_URI")
            ?? `https://shiningclouddental.vercel.app/mp-oauth-callback`;

        // Intercambio del código por tokens (OAuth de MercadoPago)
        const tokenRes = await fetch(`${MP_API}/oauth/token`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                grant_type: "authorization_code",
                code,
                client_id: clientId,
                client_secret: clientSecret,
                redirect_uri: redirectUri,
            }),
        });

        if (!tokenRes.ok) {
            console.error("[mp-oauth-exchange] Error MP:", await tokenRes.text());
            return new Response(
                JSON.stringify({ error: "Error al conectar con MercadoPago" }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        const tokens = await tokenRes.json();
        const accessToken = tokens.access_token;
        const refreshToken = tokens.refresh_token;
        const mpUserId = tokens.user_id ?? null;

        if (!accessToken) {
            return new Response(
                JSON.stringify({ error: "MercadoPago no devolvió un token" }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // Guardar SOLO en secure_settings (RLS: solo el admin dueño).
        // admin_email UNIQUE: si la clínica ya tenía conexión, se
        // reemplaza el par de tokens (re-conexión).
        const { error: upErr } = await supabase
            .from("secure_settings")
            .upsert({
                id: user.email,
                admin_email: user.email,
                data: {
                    mp_access_token: accessToken,
                    ...(refreshToken ? { mp_refresh_token: refreshToken } : {}),
                    ...(mpUserId ? { mp_user_id: mpUserId } : {}),
                    mp_connected_at: new Date().toISOString(),
                },
            }, { onConflict: "id" });

        if (upErr) throw upErr;

        return new Response(
            JSON.stringify({ success: true }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );

    } catch (e) {
        console.error("[mp-oauth-exchange] Error:", e);
        return new Response(
            JSON.stringify({ error: "Error interno" }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }
});
