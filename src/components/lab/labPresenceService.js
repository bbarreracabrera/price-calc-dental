// src/components/lab/labPresenceService.js
// ============================================================================
// Heartbeat de presencia del laboratorio invitado sobre team.data.last_seen.
// RLS: la policy "Aislamiento total del Equipo" permite al miembro (data.email
// = jwt email) leer/actualizar su propia fila de team. No requiere migración.
// ============================================================================

/** Limpia/valida un email para usarlo como filtro PostgREST. */
export function normalizePresenceEmail(email) {
    return String(email || '').trim().toLowerCase();
}

/**
 * Registra el latido del laboratorio en TODAS sus filas de team (un lab puede
 * estar invitado en más de una clínica). No lanza: devuelve el resultado.
 * @returns {Promise<{ok: boolean, updated: number, error?: string}>}
 */
export async function sendPresenceHeartbeat(supabase, email, now = Date.now()) {
    const labEmail = normalizePresenceEmail(email);
    if (!supabase || !labEmail) return { ok: false, updated: 0, error: 'missing' };

    const { data: rows, error } = await supabase
        .from('team')
        .select('id, data')
        .eq('data->>email', labEmail)
        .is('deleted_at', null);
    if (error) {
        console.warn('[labPresence] no se pudo leer team:', error.message);
        return { ok: false, updated: 0, error: error.message };
    }
    if (!rows || rows.length === 0) return { ok: true, updated: 0 };

    const stamp = new Date(Number.isFinite(now) ? now : Date.now()).toISOString();
    let updated = 0;
    for (const row of rows) {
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
    return { ok: updated > 0, updated };
}
