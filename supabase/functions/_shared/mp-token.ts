// Token OAuth de MercadoPago por clínica (admin dueño de la conexión).
// secure_settings guarda id = admin_email; el token nunca se devuelve al cliente.
// El refresh rota el refresh_token: se persiste con control optimista para
// que dos refreshes concurrentes no invaliden el token del otro.

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

const MP_API = "https://api.mercadopago.com";

export interface MpTokenState {
    accessToken: string | null;
    data: Record<string, unknown>;
}

export async function readMpToken(
    supabase: SupabaseClient,
    adminEmail: string,
): Promise<MpTokenState | null> {
    const { data: row, error } = await supabase
        .from("secure_settings")
        .select("data")
        .eq("admin_email", adminEmail)
        .maybeSingle();
    if (error) {
        console.error("[mp-token] error leyendo secure_settings:", error.message);
        return null;
    }
    const data = (row?.data ?? {}) as Record<string, unknown>;
    return { accessToken: (data.mp_access_token as string) || null, data };
}

export async function refreshMpToken(
    supabase: SupabaseClient,
    adminEmail: string,
    state: MpTokenState,
): Promise<string | null> {
    const oldRefresh = state.data.mp_refresh_token as string | undefined;
    const clientId = Deno.env.get("MP_CLIENT_ID");
    const clientSecret = Deno.env.get("MP_CLIENT_SECRET");
    if (!oldRefresh || !clientId || !clientSecret) {
        console.error("[mp-token] refresh imposible: falta refresh_token o credenciales de app");
        return null;
    }
    const res = await fetch(`${MP_API}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            grant_type: "refresh_token",
            refresh_token: oldRefresh,
            client_id: clientId,
            client_secret: clientSecret,
        }),
    });
    if (!res.ok) {
        console.error("[mp-token] refresh falló:", await res.text());
        return null;
    }
    const refreshed = await res.json();
    const newAccess = refreshed.access_token as string | undefined;
    const newRefresh = (refreshed.refresh_token as string | undefined) || oldRefresh;
    if (!newAccess) return null;

    const nextData = { ...state.data, mp_access_token: newAccess, mp_refresh_token: newRefresh };
    // CAS: solo persiste si el refresh_token guardado sigue siendo el que usamos.
    const { data: updated, error: upErr } = await supabase
        .from("secure_settings")
        .update({ data: nextData })
        .eq("admin_email", adminEmail)
        .eq("data->>mp_refresh_token", oldRefresh)
        .select("id");
    if (!upErr && updated && updated.length > 0) {
        state.data = nextData;
        state.accessToken = newAccess;
        return newAccess;
    }
    if (upErr) console.error("[mp-token] no se pudo guardar el token refrescado:", upErr.message);

    // Otro proceso pudo refrescar primero: releer y usar el token vigente.
    const fresh = await readMpToken(supabase, adminEmail);
    if (fresh?.accessToken) {
        state.accessToken = fresh.accessToken;
        state.data = fresh.data;
        return fresh.accessToken;
    }
    return null;
}

export async function mpFetchWithRefresh(
    url: string,
    init: RequestInit,
    supabase: SupabaseClient,
    adminEmail: string,
    state: MpTokenState,
): Promise<Response> {
    const withAuth = (token: string): RequestInit => ({
        ...init,
        headers: {
            ...(init.headers as Record<string, string>),
            "Authorization": `Bearer ${token}`,
        },
    });
    if (!state.accessToken) return fetch(url, init);
    let res = await fetch(url, withAuth(state.accessToken));
    if (res.status === 401) {
        const fresh = await refreshMpToken(supabase, adminEmail, state);
        if (fresh) res = await fetch(url, withAuth(fresh));
    }
    return res;
}
