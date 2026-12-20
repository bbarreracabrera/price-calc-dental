// src/components/lab/labPresenceService.js
// ============================================================================
// Heartbeat de presencia del laboratorio sobre team.data.last_seen (invitado)
// y, opcionalmente, sobre labs.data.last_seen (tenant propio, modelo
// enlazado). Misma ventana (labPresence.js: 45 s de latido / 2 min).
// RLS: la policy "Aislamiento total del Equipo" permite al miembro (data.email
// = jwt email) leer/actualizar su propia fila de team; la policy "Labs
// actualizan su perfil" permite al tenant escribir SU fila de labs (el JSONB
// data se reescribe completo, pero es la misma fila del propio lab que ya
// edita desde "Mi Laboratorio"). No requiere migración.
// ============================================================================

/** Limpia/valida un email para usarlo como filtro PostgREST. */
export function normalizePresenceEmail(email) {
    return String(email || '').trim().toLowerCase();
}

/**
 * Registra el latido del laboratorio. Por defecto sobre TODAS sus filas de
 * team (un lab puede estar invitado en más de una clínica); con
 * `includeTenant` también sobre su fila de public.labs (labs.data.last_seen),
 * que es la señal que ven las clínicas enlazadas cuando el lab no está
 * invitado al team. No lanza: devuelve el resultado.
 * @returns {Promise<{ok: boolean, updated: number, tenantUpdated: number, error?: string}>}
 */
export async function sendPresenceHeartbeat(supabase, email, now = Date.now(), { includeTenant = false } = {}) {
    const labEmail = normalizePresenceEmail(email);
    if (!supabase || !labEmail) return { ok: false, updated: 0, tenantUpdated: 0, error: 'missing' };

    const stamp = new Date(Number.isFinite(now) ? now : Date.now()).toISOString();

    // ── Modelo invitado: filas de team con data.email = mi email ──
    const { data: rows, error } = await supabase
        .from('team')
        .select('id, data')
        .eq('data->>email', labEmail)
        .is('deleted_at', null);
    if (error) {
        console.warn('[labPresence] no se pudo leer team:', error.message);
        return { ok: false, updated: 0, tenantUpdated: 0, error: error.message };
    }

    let updated = 0;
    for (const row of rows || []) {
        const { error: upError } = await supabase
            .from('team')
            .update({ data: { ...(row.data || {}), last_seen: stamp } })
            .eq('id', row.id);
        if (upError) {
            console.warn('[labPresence] no se pudo actualizar last_seen:', upError.message);
        } else {
            updated++;
        }
    }

    // ── Modelo enlazado: la fila propia de public.labs (tenant) ──
    let tenantUpdated = 0;
    if (includeTenant) {
        const { data: labRows, error: labError } = await supabase
            .from('labs')
            .select('id, data')
            .eq('admin_email', labEmail)
            .is('deleted_at', null);
        if (labError) {
            console.warn('[labPresence] no se pudo leer labs:', labError.message);
        } else {
            for (const row of labRows || []) {
                const { error: upError } = await supabase
                    .from('labs')
                    .update({ data: { ...(row.data || {}), last_seen: stamp } })
                    .eq('id', row.id);
                if (upError) {
                    console.warn('[labPresence] no se pudo actualizar labs.data.last_seen:', upError.message);
                } else {
                    tenantUpdated++;
                }
            }
        }
    }

    return { ok: updated > 0 || tenantUpdated > 0, updated, tenantUpdated };
}
