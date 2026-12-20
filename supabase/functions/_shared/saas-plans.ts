/**
 * Chronoa Solutions — catálogo server-side de planes SaaS de clínica y
 * resolución de plan/monto para suscripciones MercadoPago (preapproval).
 *
 * Reglas de oro (task-45 / QA-22):
 *  - El monto y el plan NUNCA vienen del cliente: se derivan del catálogo
 *    de este módulo o de la respuesta de MercadoPago.
 *  - El catálogo refleja los precios publicados en landing/gestión:
 *    Solo 11.990 CLP/mes y Pro 29.990 CLP/mes. El tratamiento de IVA y el
 *    monto total que debe cobrar MercadoPago NO están verificados aquí:
 *    por eso `SAAS_BILLING_ENABLED` debe permanecer apagado hasta que el
 *    dueño confirme el monto real del plan en MercadoPago.
 *  - El ID de plan de MercadoPago no se hardcodea: sólo se mapea si llega
 *    por env (`MP_PLAN_SOLO_ID` / `MP_PLAN_PRO_ID`). Un plan de MercadoPago
 *    creado desde el panel no queda asociado a la aplicación y no notifica
 *    a nuestros webhooks (ver docs), así que no se usa para crear cobros.
 *  - Compatibilidad legacy: el código anterior guardaba `plan_type='pro'`
 *    y `monthly_fee=12990` para toda suscripción de clínica. 12.990 se
 *    conserva SOLO como fallback de lectura/escritura para filas antiguas
 *    sin datos identificables en MercadoPago; nunca se usa para nuevas
 *    suscripciones creadas por `saas-subscribe`.
 */

export type ClinicPlanType = 'solo' | 'pro';

export interface ClinicPlan {
    readonly planType: ClinicPlanType;
    readonly name: string;
    /** Monto base publicado en CLP (sin resolver el tratamiento de IVA). */
    readonly monthlyFee: number;
    readonly currency: 'CLP';
    readonly frequency: number;
    readonly frequencyType: 'months';
    readonly reason: string;
}

export const CLINIC_PLANS: Readonly<Record<ClinicPlanType, ClinicPlan>> = Object.freeze({
    solo: Object.freeze({
        planType: 'solo',
        name: 'Chronoa Solo',
        monthlyFee: 11990,
        currency: 'CLP',
        frequency: 1,
        frequencyType: 'months',
        reason: 'Chronoa Solutions — Plan Solo',
    }),
    pro: Object.freeze({
        planType: 'pro',
        name: 'Chronoa Pro',
        monthlyFee: 29990,
        currency: 'CLP',
        frequency: 1,
        frequencyType: 'months',
        reason: 'Chronoa Solutions — Plan Pro',
    }),
});

export const CLINIC_PLAN_TYPES: readonly ClinicPlanType[] = Object.freeze(['solo', 'pro']);

/** Fallback legacy: valor que el código anterior escribía para toda clínica. */
export const LEGACY_CLINIC_MONTHLY_FEE = 12990;
export const LEGACY_CLINIC_PLAN_TYPE: ClinicPlanType = 'pro';

export interface ExistingClinicSubscription {
    plan_type?: unknown;
    monthly_fee?: unknown;
    clinic_name?: unknown;
    next_billing_date?: unknown;
}

export interface MpPreapprovalLike {
    preapproval_plan_id?: unknown;
    auto_recurring?: {
        transaction_amount?: unknown;
        currency_id?: unknown;
    } | null;
}

export interface ClinicPlanIds {
    solo?: string | null;
    pro?: string | null;
}

export interface ResolvedClinicPlan {
    planType: ClinicPlanType;
    monthlyFee: number;
    source: 'plan_id' | 'amount' | 'existing_plan' | 'legacy_amount';
    warning?: string;
}

export interface LedgerClinicPlan {
    planType: string;
    monthlyFee: number;
    source: 'plan_id' | 'amount' | 'existing_plan' | 'legacy_amount' | 'existing_preserved' | 'legacy_fallback';
    warning?: string;
}

export interface RequestedClinicPlan {
    planType: ClinicPlanType;
    monthlyFee: number;
    source: 'request' | 'existing';
}

export type RequestedClinicPlanResult =
    | { ok: true; plan: RequestedClinicPlan }
    | { ok: false; error: 'plan_type_invalido' | 'plan_type_requerido' };

function toPositiveAmount(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    return amount;
}

function cleanText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

/** Normaliza el plan recibido del cliente/frontend. Sólo `solo` o `pro`. */
export function normalizeClinicPlanType(value: unknown): ClinicPlanType | null {
    const normalized = cleanText(value).toLowerCase();
    return normalized === 'solo' || normalized === 'pro' ? normalized : null;
}

export function isClinicPlanType(value: unknown): value is ClinicPlanType {
    return normalizeClinicPlanType(value) !== null;
}

export function getClinicPlan(planType: unknown): ClinicPlan | null {
    const normalized = normalizeClinicPlanType(planType);
    return normalized ? CLINIC_PLANS[normalized] : null;
}

/**
 * Guard de cobro real. Fail-closed: sólo se habilita con el string exacto
 * `true` en `SAAS_BILLING_ENABLED`. Cualquier otro valor (ausente, `1`,
 * `TRUE`, `yes`) mantiene el checkout de clínicas apagado.
 */
export function isSaasBillingEnabled(rawFlag: unknown): boolean {
    return String(rawFlag ?? '').trim().toLowerCase() === 'true';
}

/**
 * Resuelve el plan a cobrar en `saas-subscribe`.
 *
 * - Si el cliente/frontend manda `plan_type` válido, manda el catálogo
 *   (nunca un `monthly_fee` del body).
 * - Si NO manda `plan_type` (renovaciones legacy desde App/SubscriptionBlocked),
 *   se conserva el plan y el monto de la fila existente si el plan es
 *   reconocible; así una renovación no cambia el precio por sorpresa.
 * - Alta nueva sin `plan_type` o plan desconocido: se rechaza (400). No se
 *   asume Pro por defecto para no cobrar un plan equivocado.
 */
export function resolveRequestedClinicPlan({
    planType,
    existing,
}: {
    planType?: unknown;
    existing?: ExistingClinicSubscription | null;
}): RequestedClinicPlanResult {
    const raw = planType;
    const requested = normalizeClinicPlanType(raw);
    const wasProvided = raw !== undefined && raw !== null
        && !(typeof raw === 'string' && raw.trim() === '');

    if (wasProvided && !requested) return { ok: false, error: 'plan_type_invalido' };
    if (requested) {
        return {
            ok: true,
            plan: {
                planType: requested,
                monthlyFee: CLINIC_PLANS[requested].monthlyFee,
                source: 'request',
            },
        };
    }

    const current = normalizeClinicPlanType(existing?.plan_type);
    if (current) {
        const existingFee = toPositiveAmount(existing?.monthly_fee);
        return {
            ok: true,
            plan: {
                planType: current,
                monthlyFee: existingFee ?? CLINIC_PLANS[current].monthlyFee,
                source: 'existing',
            },
        };
    }

    return { ok: false, error: 'plan_type_requerido' };
}

/**
 * Payload de `POST /preapproval` para una suscripción de clínica con pago
 * pendiente (el pagador completa el medio en `init_point`).
 * Ver docs: Suscripciones sin plan asociado / con pago pendiente.
 *
 * No incluye `preapproval_plan_id` ni monto del cliente. `external_reference`
 * mantiene el email para que los webhooks actuales (`external_reference ||
 * payer_email`) sigan resolviendo la clínica; es una deuda técnica conocida
 * (MercadoPago desaconseja PII en `external_reference`) que se debe migrar
 * junto con los webhooks, no en este cambio.
 */
export function buildClinicSubscriptionPayload({
    planType,
    email,
    frontendUrl,
}: {
    planType: ClinicPlanType;
    email: string;
    frontendUrl: string;
}): Record<string, unknown> {
    const plan = CLINIC_PLANS[planType];
    if (!plan) throw new Error(`plan_type inválido: ${String(planType)}`);
    const base = String(frontendUrl || '').replace(/\/+$/, '');
    return {
        reason: plan.reason,
        payer_email: email,
        external_reference: email,
        auto_recurring: {
            frequency: plan.frequency,
            frequency_type: plan.frequencyType,
            transaction_amount: plan.monthlyFee,
            currency_id: plan.currency,
        },
        back_url: `${base}/?pago=exitoso&entity=clinic&email=${encodeURIComponent(email)}`,
        status: 'pending',
    };
}

/**
 * Deriva plan/monto desde la respuesta real de MercadoPago (`GET /preapproval`).
 *
 * Prioridad:
 *  1. `preapproval_plan_id` mapeado por env (`MP_PLAN_SOLO_ID`/`MP_PLAN_PRO_ID`),
 *     con el monto real de `auto_recurring.transaction_amount` si viene.
 *  2. Monto igual a un precio del catálogo (11.990 → Solo, 29.990 → Pro).
 *  3. Fila existente: conserva su `plan_type` y usa el monto real de MP si
 *     existe (o su `monthly_fee` histórico si MP no lo trae).
 *  4. Monto desconocido sin fila: conserva el monto real y usa `pro` legacy
 *     como etiqueta (se registra warning); no inventa un monto de catálogo.
 *  5. Sin datos suficientes: `null` (el caller decide preservar legacy).
 */
export function resolveClinicPlanFromMp({
    preapprovalPlanId,
    transactionAmount,
    currencyId,
    existing,
    planIds,
}: {
    preapprovalPlanId?: unknown;
    transactionAmount?: unknown;
    currencyId?: unknown;
    existing?: ExistingClinicSubscription | null;
    planIds?: ClinicPlanIds | null;
}): ResolvedClinicPlan | null {
    const amount = toPositiveAmount(transactionAmount);
    const planId = cleanText(preapprovalPlanId);
    const soloId = cleanText(planIds?.solo);
    const proId = cleanText(planIds?.pro);
    const byId: ClinicPlanType | null =
        planId && soloId && planId === soloId ? 'solo' :
        planId && proId && planId === proId ? 'pro' : null;

    const byAmount: ClinicPlanType | null =
        amount !== null && amount === CLINIC_PLANS.solo.monthlyFee ? 'solo' :
        amount !== null && amount === CLINIC_PLANS.pro.monthlyFee ? 'pro' : null;

    const warnings: string[] = [];
    if (cleanText(currencyId) && cleanText(currencyId).toUpperCase() !== 'CLP') {
        warnings.push(`moneda_no_clp:${cleanText(currencyId)}`);
    }

    if (byId) {
        const fee = amount ?? CLINIC_PLANS[byId].monthlyFee;
        if (amount !== null && amount !== CLINIC_PLANS[byId].monthlyFee) {
            warnings.push(`monto_distinto_al_catalogo:${amount}`);
        }
        return {
            planType: byId,
            monthlyFee: fee,
            source: 'plan_id',
            ...(warnings.length ? { warning: warnings.join(',') } : {}),
        };
    }

    if (byAmount) {
        return {
            planType: byAmount,
            monthlyFee: amount as number,
            source: 'amount',
            ...(warnings.length ? { warning: warnings.join(',') } : {}),
        };
    }

    const existingType = normalizeClinicPlanType(existing?.plan_type);
    if (existingType) {
        const existingFee = toPositiveAmount(existing?.monthly_fee);
        const existingWarnings = [...warnings];
        if (amount !== null && amount !== CLINIC_PLANS.solo.monthlyFee && amount !== CLINIC_PLANS.pro.monthlyFee) {
            existingWarnings.push(`monto_fuera_de_catalogo:${amount}`);
        }
        return {
            planType: existingType,
            monthlyFee: amount ?? existingFee ?? CLINIC_PLANS[existingType].monthlyFee,
            source: 'existing_plan',
            ...(existingWarnings.length ? { warning: existingWarnings.join(',') } : {}),
        };
    }

    if (amount !== null) {
        return {
            planType: LEGACY_CLINIC_PLAN_TYPE,
            monthlyFee: amount,
            source: 'legacy_amount',
            warning: [`monto_fuera_de_catalogo:${amount}`, ...warnings].join(','),
        };
    }

    return null;
}

/**
 * Resultado que se persiste en `saas_subscriptions` para un webhook de
 * preapproval. Nunca devuelve `null`:
 *  - Si MP permite identificar plan/monto: eso manda.
 *  - Si no, y existe fila: se preserva lo guardado (no se pisa con un plan
 *    equivocado ni con el fallback).
 *  - Si no hay fila ni datos: fallback legacy documentado (Pro 12.990), que
 *    replica el comportamiento anterior y se registra como `legacy_fallback`.
 */
export function resolveClinicPlanForLedger({
    preapproval,
    existing,
    planIds,
}: {
    preapproval?: MpPreapprovalLike | null;
    existing?: ExistingClinicSubscription | null;
    planIds?: ClinicPlanIds | null;
}): LedgerClinicPlan {
    const resolved = resolveClinicPlanFromMp({
        preapprovalPlanId: preapproval?.preapproval_plan_id,
        transactionAmount: preapproval?.auto_recurring?.transaction_amount,
        currencyId: preapproval?.auto_recurring?.currency_id,
        existing,
        planIds,
    });
    if (resolved) return resolved;

    const existingType = cleanText(existing?.plan_type);
    const existingFee = toPositiveAmount(existing?.monthly_fee);
    if (existingType && existingFee !== null) {
        return { planType: existingType, monthlyFee: existingFee, source: 'existing_preserved' };
    }

    return {
        planType: LEGACY_CLINIC_PLAN_TYPE,
        monthlyFee: LEGACY_CLINIC_MONTHLY_FEE,
        source: 'legacy_fallback',
        warning: 'sin_datos_mp_ni_fila_previa',
    };
}

/** Lee los IDs de plan configurados en env; ausentes = no mapear por ID. */
export function getClinicPlanIds(env: Record<string, string | undefined> | null | undefined): ClinicPlanIds {
    return {
        solo: cleanText(env?.MP_PLAN_SOLO_ID) || null,
        pro: cleanText(env?.MP_PLAN_PRO_ID) || null,
    };
}
