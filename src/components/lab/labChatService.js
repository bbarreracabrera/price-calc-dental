// src/components/lab/labChatService.js
// ============================================================================
// Persistencia del chat clínica ↔ laboratorio sobre la TABLA lab_messages
// (migración 20261221110000_lab_messages.sql) con fallback de LECTURA al
// JSONB legacy (lab_works.data.messages) mientras la tabla no tenga mensajes
// del trabajo.
//
// Cambios clave respecto del servicio anterior (P2-2):
//   * Los mensajes viven en filas (una por mensaje): ya no hay
//     read-modify-write del JSONB ni pérdida de mensajes por escrituras
//     simultáneas de clínica y lab.
//   * Marcar-leído es un UPDATE acotado a los flags de lectura (RPC
//     lab_chat_mark_read, y si la RPC aún no existe, un UPDATE acotado del
//     cliente). NUNCA reescribe lab_works.data (el audit señalaba el
//     markChatRead propio de LabDashboard compitiendo con este servicio).
//   * Si la migración aún no está aplicada (tabla 42P01) el servicio cae al
//     flujo legacy completo (lectura y escritura sobre data.messages) para
//     que el despliegue no sea una transición dura.
//
// RLS de lab_messages: el admin de la clínica (admin_email =
// get_my_email()) y el laboratorio asignado (lab_email = jwt email) leen e
// insertan; el UPDATE solo puede tocar flags de lectura (trigger en la BD
// además bloquea sender/body/created_at).
// ============================================================================

import {
    buildChatMessage,
    normalizeMessages,
    appendChatMessage,
    markReadForLab,
    markReadForClinic,
} from './labChat.js';

const ERROR_ENVIO = 'No se pudo enviar el mensaje. Revisa tu conexión e inténtalo de nuevo.';

// Tope defensivo de filas por hilo (un trabajo no genera miles de mensajes).
const CHAT_MAX_MENSAJES_TABLA = 500;

/** Columnas que pedimos de lab_messages (orden estable para el hilo). */
const COLUMNAS = 'id, lab_work_id, admin_email, lab_email, sender_role, sender_email, body, read_clinic, read_lab, created_at';

/** ¿El error indica que la tabla (o la RPC) todavía no existe? */
function esMigracionPendiente(error) {
    if (!error) return false;
    return error.code === '42P01' // undefined_table
        || error.code === '42883' // undefined_function
        || /lab_messages|lab_chat_mark_read|does not exist|Could not find/i.test(error.message || '');
}

/** Fila de lab_messages → forma del hilo usada por la UI (igual al JSONB legacy). */
export function mapRowToMessage(row) {
    if (!row || typeof row !== 'object') return null;
    const text = String(row.body ?? '');
    if (!text.trim()) return null;
    return {
        id: String(row.id || ''),
        from: row.sender_role === 'clinic' ? 'clinic' : 'lab',
        text,
        at: row.created_at || null,
        readLab: row.read_lab === true,
        readClinic: row.read_clinic === true,
    };
}

/** Hilo legacy: lectura del JSONB lab_works.data.messages (sin escribir). */
export async function fetchLegacyThread(supabase, jobId) {
    const { data: row, error } = await supabase
        .from('lab_works')
        .select('id, data')
        .eq('id', jobId)
        .maybeSingle();
    if (error || !row) {
        if (error) console.error('[labChat] error leyendo trabajo (legacy):', error.message);
        return { ok: false, messages: [] };
    }
    return { ok: true, messages: normalizeMessages(row.data?.messages) };
}

/**
 * Lee el hilo completo de un trabajo. Usa lab_messages; si la tabla no
 * devuelve filas para el trabajo cae al JSONB legacy (respaldo de lectura,
 * no borra nada). Devuelve { ok, messages, legacy }.
 */
export async function fetchThread(supabase, jobId) {
    if (!supabase || !jobId) return { ok: false, messages: [], legacy: false };

    const { data, error } = await supabase
        .from('lab_messages')
        .select(COLUMNAS)
        .eq('lab_work_id', jobId)
        .is('deleted_at', null)
        .order('created_at', { ascending: true })
        .limit(CHAT_MAX_MENSAJES_TABLA);

    if (error) {
        // Tabla pendiente de migrar → fallback legacy directo.
        if (esMigracionPendiente(error)) {
            const legacy = await fetchLegacyThread(supabase, jobId);
            return { ...legacy, legacy: true };
        }
        console.error('[labChat] error leyendo lab_messages:', error.message);
        return { ok: false, messages: [], legacy: false };
    }

    const filas = (data || []).map(mapRowToMessage).filter(Boolean);
    if (filas.length === 0) {
        // Trabajo con historial solo en JSONB (o hilo vacío): respaldo lectura.
        const legacy = await fetchLegacyThread(supabase, jobId);
        return { ...legacy, legacy: true };
    }
    return { ok: true, messages: filas, legacy: false };
}

/** Envío legacy (JSONB): relee la fila fresca y agrega el mensaje. */
async function sendChatMessageLegacy(supabase, jobId, from, nuevo) {
    const { data: row, error: readError } = await supabase
        .from('lab_works')
        .select('id, data')
        .eq('id', jobId)
        .maybeSingle();
    if (readError) {
        console.error('[labChat] error leyendo trabajo (legacy):', readError.message);
        return { ok: false, error: 'read', message: ERROR_ENVIO };
    }
    if (!row) return { ok: false, error: 'not_found', message: 'El trabajo ya no existe o no tienes acceso.' };

    const dataActual = row.data || {};
    const messages = appendChatMessage(dataActual.messages, nuevo);
    const { error: writeError } = await supabase
        .from('lab_works')
        .update({ data: { ...dataActual, messages } })
        .eq('id', jobId);
    if (writeError) {
        console.error('[labChat] error guardando mensaje (legacy):', writeError.message);
        return { ok: false, error: 'write', message: ERROR_ENVIO };
    }
    return { ok: true, message: nuevo, messages, legacy: true };
}

/**
 * Envía un mensaje (from: 'clinic' | 'lab') a la tabla lab_messages y
 * devuelve el hilo actualizado. El emisor se deduce del trabajo (la clínica
 * escribe como admin_email, el lab como lab_email): la RLS ya garantiza que
 * solo las partes del hilo pueden insertar.
 */
export async function sendChatMessage(supabase, jobId, from, text) {
    if (!supabase || !jobId) return { ok: false, error: 'missing', message: ERROR_ENVIO };
    const nuevo = buildChatMessage(from, text);
    if (!nuevo) return { ok: false, error: 'empty', message: 'Escribe un mensaje antes de enviarlo.' };

    // Datos del trabajo para poblar la fila (RLS permite leerlo a ambas partes).
    const { data: work, error: workError } = await supabase
        .from('lab_works')
        .select('id, admin_email, lab_email')
        .eq('id', jobId)
        .maybeSingle();
    if (workError && !esMigracionPendiente(workError)) {
        console.error('[labChat] error leyendo trabajo:', workError.message);
        return { ok: false, error: 'read', message: ERROR_ENVIO };
    }
    if (!work) return { ok: false, error: 'not_found', message: 'El trabajo ya no existe o no tienes acceso.' };

    const fila = {
        lab_work_id: jobId,
        admin_email: work.admin_email || null,
        lab_email: work.lab_email || null,
        sender_role: from,
        sender_email: from === 'clinic' ? (work.admin_email || null) : (work.lab_email || null),
        body: nuevo.text,
        read_clinic: from === 'clinic',
        read_lab: from === 'lab',
    };
    const { error: insertError } = await supabase.from('lab_messages').insert(fila);
    if (insertError) {
        // Migración pendiente → flujo legacy completo (lectura + escritura JSONB).
        if (esMigracionPendiente(insertError)) return sendChatMessageLegacy(supabase, jobId, from, nuevo);
        console.error('[labChat] error insertando en lab_messages:', insertError.message);
        return { ok: false, error: 'write', message: ERROR_ENVIO };
    }

    const thread = await fetchThread(supabase, jobId);
    if (!thread.ok) return { ok: true, message: nuevo, messages: [nuevo], legacy: false };
    return { ok: true, message: nuevo, messages: thread.messages, legacy: thread.legacy };
}

/**
 * Marca como leídos los mensajes del OTRO lado (viewer 'lab' marca los de la
 * clínica → read_lab; viewer 'clinic' marca los del lab → read_clinic).
 * UPDATE acotado a los flags: primero la RPC lab_chat_mark_read (server-side,
 * RLS del llamador), y si la RPC no existe todavía, un UPDATE acotado del
 * cliente a (lab_work_id + sender_role + flag=false). Nunca reescribe el work.
 */
export async function markChatRead(supabase, jobId, viewer) {
    if (!supabase || !jobId || !['lab', 'clinic'].includes(viewer)) {
        return { ok: false, changed: false, messages: [] };
    }

    // 1) RPC acotada (devuelve filas marcadas; 0 = ya estaban leídas).
    const { data: marcados, error: rpcError } = await supabase
        .rpc('lab_chat_mark_read', { p_lab_work_id: jobId, p_viewer: viewer });
    if (!rpcError) {
        const thread = await fetchThread(supabase, jobId);
        return {
            ok: true,
            changed: (Number(marcados) || 0) > 0,
            messages: thread.ok ? thread.messages : [],
            legacy: thread.legacy,
        };
    }
    if (!esMigracionPendiente(rpcError)) {
        console.error('[labChat] error en lab_chat_mark_read:', rpcError.message);
        return { ok: false, changed: false, messages: [] };
    }

    // 2) Fallback: UPDATE acotado del cliente (mismo efecto, mismo trigger RLS).
    const flagCol = viewer === 'lab' ? 'read_lab' : 'read_clinic';
    const senderRole = viewer === 'lab' ? 'clinic' : 'lab';
    const { error: updError } = await supabase
        .from('lab_messages')
        .update({ [flagCol]: true })
        .eq('lab_work_id', jobId)
        .eq('sender_role', senderRole)
        .eq(flagCol, false);
    if (updError) {
        // Migración pendiente → marca leído sobre el JSONB legacy (comportamiento previo).
        const legacy = await fetchLegacyThread(supabase, jobId);
        if (!legacy.ok) return { ok: false, changed: false, messages: [] };
        const messages = viewer === 'lab' ? markReadForLab(legacy.messages) : markReadForClinic(legacy.messages);
        const { data: row } = await supabase
            .from('lab_works')
            .select('id, data')
            .eq('id', jobId)
            .maybeSingle();
        if (!row) return { ok: false, changed: false, messages: legacy.messages };
        const { error: writeError } = await supabase
            .from('lab_works')
            .update({ data: { ...(row.data || {}), messages } })
            .eq('id', jobId);
        if (writeError) {
            console.error('[labChat] error marcando leído (legacy):', writeError.message);
            return { ok: false, changed: false, messages: legacy.messages };
        }
        return { ok: true, changed: true, messages, legacy: true };
    }

    const thread = await fetchThread(supabase, jobId);
    return {
        ok: true,
        changed: true,
        messages: thread.ok ? thread.messages : [],
        legacy: thread.legacy,
    };
}

// ---------------------------------------------------------------------------
// Badge agregado de no leídos del kanban (un solo fetch + subscription)
// ---------------------------------------------------------------------------

/**
 * Agrega filas crudas de lab_messages a { lab_work_id: noLeídos }.
 * viewer 'lab': mensajes de la clínica (sender_role 'clinic') con read_lab
 * distinto de true; viewer 'clinic': mensajes del lab con read_clinic false
 * explícito (mismas reglas de countUnreadForLab/ForClinic).
 */
export function aggregateUnreadByWork(rows, viewer) {
    const counts = {};
    if (!Array.isArray(rows)) return counts;
    for (const r of rows) {
        if (!r || !r.lab_work_id) continue;
        const unread = viewer === 'lab'
            ? (r.sender_role === 'clinic' && r.read_lab !== true)
            : (r.sender_role === 'lab' && r.read_clinic === false);
        if (unread) counts[r.lab_work_id] = (counts[r.lab_work_id] || 0) + 1;
    }
    return counts;
}

/**
 * Un solo fetch de los no leídos del viewer (solo filas con el flag en
 * false), agregado por trabajo. La suscripción realtime (subscribeLabMessages)
 * decide cuándo refrescarlo.
 */
export async function fetchUnreadByWork(supabase, viewer, email = null) {
    if (!supabase || !['lab', 'clinic'].includes(viewer)) {
        return { ok: false, counts: {} };
    }
    const flagCol = viewer === 'lab' ? 'read_lab' : 'read_clinic';
    const senderRole = viewer === 'lab' ? 'clinic' : 'lab';
    let query = supabase
        .from('lab_messages')
        .select('lab_work_id')
        .eq('sender_role', senderRole)
        .eq(flagCol, false)
        .is('deleted_at', null);
    // Filtro explícito por el lado propio (además de RLS, usa el índice).
    if (email) query = query.eq(viewer === 'lab' ? 'lab_email' : 'admin_email', email);

    const { data, error } = await query.limit(1000);
    if (error) {
        if (!esMigracionPendiente(error)) {
            console.error('[labChat] error agregando no leídos:', error.message);
        }
        return { ok: false, counts: {} };
    }
    return { ok: true, counts: aggregateUnreadByWork(data || [], viewer) };
}

// ---------------------------------------------------------------------------
// Realtime postgres_changes sobre lab_messages
// ---------------------------------------------------------------------------

/**
 * Suscripción postgres_changes a lab_messages filtrada por la parte propia:
 * - labWorkId  → filter lab_work_id=eq.<id> (hilo abierto: modal/detalle).
 * - adminEmail → filter admin_email=eq.<email> (lado clínica, todos sus works).
 * - labEmail   → filter lab_email=eq.<email> (lado lab).
 * Devuelve función de cleanup (idempotente). El filter + RLS garantizan que
 * solo llegan eventos del hilo/tenant propio.
 */
export function subscribeLabMessages(supabase, { labWorkId = null, adminEmail = null, labEmail = null, onChange } = {}) {
    if (!supabase || typeof onChange !== 'function') return () => {};
    const clave = labWorkId || adminEmail || labEmail;
    if (!clave) return () => {};
    const filter = labWorkId
        ? `lab_work_id=eq.${labWorkId}`
        : adminEmail
            ? `admin_email=eq.${adminEmail}`
            : `lab_email=eq.${labEmail}`;

    const channel = supabase
        .channel(`lab-messages-${labWorkId ? 'work' : adminEmail ? 'clinic' : 'lab'}-${clave}`)
        .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'lab_messages', filter },
            (payload) => onChange(payload),
        )
        .subscribe((status) => {
            if (status === 'SUBSCRIBED') console.log('[Realtime] Canal lab_messages activo');
        });

    return () => {
        try { supabase.removeChannel(channel); } catch { /* canal ya removido */ }
    };
}
