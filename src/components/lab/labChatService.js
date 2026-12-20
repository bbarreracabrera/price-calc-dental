// src/components/lab/labChatService.js
// ============================================================================
// Persistencia del chat clínica ↔ laboratorio sobre lab_works.data.messages.
// RLS vigente: el admin de la clínica (master_lab_auth: admin_email =
// get_my_email()) y el laboratorio asignado (lab_email = jwt email) pueden
// UPDATE/SELECT su fila de lab_works; no hace falta migración.
//
// Releemos la fila justo antes de escribir para no pisar cambios de estado u
// otros mensajes recientes (merge sobre data fresca). Sigue siendo
// read-modify-write sobre JSONB: dos escrituras simultáneas de clínica y lab
// pueden perder una (documentado).
// ============================================================================

import {
    appendChatMessage,
    buildChatMessage,
    normalizeMessages,
    markReadForLab,
    markReadForClinic,
    hasUnreadForLab,
    hasUnreadForClinic,
} from './labChat.js';

const ERROR_ENVIO = 'No se pudo enviar el mensaje. Revisa tu conexión e inténtalo de nuevo.';

/** Envía un mensaje (from: 'clinic' | 'lab') y devuelve el hilo actualizado. */
export async function sendChatMessage(supabase, jobId, from, text) {
    if (!supabase || !jobId) return { ok: false, error: 'missing', message: ERROR_ENVIO };
    const nuevo = buildChatMessage(from, text);
    if (!nuevo) return { ok: false, error: 'empty', message: 'Escribe un mensaje antes de enviarlo.' };

    const { data: row, error: readError } = await supabase
        .from('lab_works')
        .select('id, data')
        .eq('id', jobId)
        .maybeSingle();
    if (readError) {
        console.error('[labChat] error leyendo trabajo:', readError.message);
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
        console.error('[labChat] error guardando mensaje:', writeError.message);
        return { ok: false, error: 'write', message: ERROR_ENVIO };
    }
    return { ok: true, message: nuevo, messages };
}

/**
 * Marca como leídos los mensajes del otro lado (viewer 'lab' marca los de la
 * clínica; viewer 'clinic' marca los del lab). Solo escribe si había no leídos.
 * Devuelve siempre el hilo normalizado (también cuando no había nada que hacer).
 */
export async function markChatRead(supabase, jobId, viewer) {
    if (!supabase || !jobId || !['lab', 'clinic'].includes(viewer)) {
        return { ok: false, changed: false, messages: [] };
    }
    const { data: row, error: readError } = await supabase
        .from('lab_works')
        .select('id, data')
        .eq('id', jobId)
        .maybeSingle();
    if (readError || !row) {
        if (readError) console.error('[labChat] error leyendo para marcar leído:', readError.message);
        return { ok: false, changed: false, messages: [] };
    }

    const dataActual = row.data || {};
    const crudos = dataActual.messages;
    const pendientes = viewer === 'lab' ? hasUnreadForLab(crudos) : hasUnreadForClinic(crudos);
    if (!pendientes) {
        return { ok: true, changed: false, messages: normalizeMessages(crudos) };
    }

    const messages = viewer === 'lab' ? markReadForLab(crudos) : markReadForClinic(crudos);
    const { error: writeError } = await supabase
        .from('lab_works')
        .update({ data: { ...dataActual, messages } })
        .eq('id', jobId);
    if (writeError) {
        console.error('[labChat] error marcando leído:', writeError.message);
        return { ok: false, changed: false, messages: normalizeMessages(crudos) };
    }
    return { ok: true, changed: true, messages };
}
