/**
 * Shining Cloud Labs — Guard de suscripción unificado (Tanda 1, L6)
 * =================================================================
 * Bloqueo por suscripción vencida compartido por clínicas y labs:
 *
 *   - Clínicas: fila propia en `saas_subscriptions`
 *     ({ status, next_billing_date, mp_preapproval_id }) — la policy
 *     SELECT propio la agrega la migración 20261213100000 (L1).
 *   - Labs (modelo enlazado): `labs.data.subscription`
 *     ({ plan, status, current_period_end, cancelled_at, ... }) — la
 *     escribe el dispatcher de preapproval de mercadopago-webhook.
 *
 * Regla de vencimiento (tolerante a null):
 *   vencida = (current_period_end | next_billing_date) < now (con 24h de
 *   gracia para el día de cobro) || cancelled_at || status en
 *   ('cancelled', 'past_due').
 *
 * Sin fila / sin subscription (labs invitados, clínicas legacy) NUNCA
 * bloquea: isVencida(null) === false.
 */

// Gracia de 24h: la fecha de fin de período / próxima facturación cuenta
// como día válido completo (evita bloquear la mañana del día de cobro por
// la diferencia entre date 'YYYY-MM-DD' en UTC y la hora local).
const GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * ¿Está vencida la suscripción?
 * @param {object|null|undefined} sub Fila de suscripción en cualquiera de
 *   los dos formatos (labs.data.subscription o saas_subscriptions).
 * @returns {boolean}
 */
export function isVencida(sub) {
    if (!sub || typeof sub !== 'object') return false;
    if (sub.cancelled_at) return true;
    const status = typeof sub.status === 'string' ? sub.status.trim().toLowerCase() : null;
    if (status === 'cancelled' || status === 'past_due') return true;
    const rawEnd = sub.current_period_end || sub.next_billing_date || null;
    if (rawEnd) {
        const end = new Date(rawEnd);
        if (!Number.isNaN(end.getTime()) && end.getTime() + GRACE_MS < Date.now()) return true;
    }
    return false;
}

const MUTATOR_METHODS = ['insert', 'update', 'upsert', 'delete'];

/**
 * Modo solo lectura: intercepta TODA escritura del cliente de Supabase
 * (insert/update/upsert/delete en cualquier tabla) sin tocar los SELECT.
 *
 * Las pantallas siguen visibles (fichas, agenda, datos) pero cualquier
 * intento de guardar recibe un error 403 sintético y dispara `onBlocked`
 * (para el toast). `rpc` no se toca: la app solo llama 'get_my_role',
 * que es lectura.
 *
 * Devuelve una función `restore()` para desactivar el guard (p.ej. cuando
 * el master override aplica o la suscripción se renueva).
 *
 * @param {object} supabaseClient Cliente singleton de src/supabase.js
 * @param {() => void} [onBlocked] Callback al intentar escribir.
 * @returns {() => void} restore
 */
export function applyReadOnlyGuard(supabaseClient, onBlocked) {
    if (!supabaseClient || typeof supabaseClient.from !== 'function') return () => {};
    if (supabaseClient.__scReadOnlyGuard) return () => {}; // ya aplicado (StrictMode/re-renders)

    const blockedError = () => ({
        message: 'Suscripción vencida: modo solo lectura. Renueva tu plan para volver a guardar cambios.',
        code: 'SUBSCRIPTION_READONLY',
        details: null,
        hint: null,
    });

    const origFrom = supabaseClient.from.bind(supabaseClient);
    const guardedFrom = (table) => {
        const builder = origFrom(table);
        for (const method of MUTATOR_METHODS) {
            if (typeof builder?.[method] !== 'function') continue;
            builder[method] = () => {
                try { onBlocked?.(method, table); } catch { /* noop */ }
                return Promise.resolve({
                    data: null,
                    error: blockedError(),
                    count: null,
                    status: 403,
                    statusText: 'Forbidden',
                });
            };
        }
        return builder;
    };

    supabaseClient.from = guardedFrom;
    supabaseClient.__scReadOnlyGuard = true;

    return () => {
        supabaseClient.from = origFrom;
        supabaseClient.__scReadOnlyGuard = false;
    };
}
