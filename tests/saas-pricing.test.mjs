/**
 * task-45 / QA-22 — Precios y checkout SaaS de clínicas.
 *
 * Cubre dos capas:
 *  1. Lógica pura de `_shared/saas-plans.ts`: catálogo server-side
 *     (Solo 11.990 / Pro 29.990 CLP/mes), validación de plan, payload de
 *     `preapproval` con `auto_recurring`, resolución de plan/monto desde la
 *     respuesta de MercadoPago y fallback legacy sin pisar filas existentes.
 *  2. Contratos estáticos de los handlers/UI: el monto nunca viene del
 *     cliente; `saas-subscribe` no cobra sin `SAAS_BILLING_ENABLED=true`;
 *     los webhooks ya no fijan `12990`/`'pro'`; el modal elige Solo/Pro y no
 *     usa el plan ID hardcodeado; el flujo Lab y la rama CxC no se rompen.
 *
 * No requiere red, Deno ni Supabase. Ejecutar:
 *   node tests/saas-pricing.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
    CLINIC_PLANS,
    CLINIC_PLAN_TYPES,
    LEGACY_CLINIC_MONTHLY_FEE,
    getClinicPlan,
    getClinicPlanIds,
    isClinicPlanType,
    isSaasBillingEnabled,
    normalizeClinicPlanType,
    buildClinicSubscriptionPayload,
    resolveClinicPlanFromMp,
    resolveClinicPlanForLedger,
    resolveRequestedClinicPlan,
} from '../supabase/functions/_shared/saas-plans.ts';
import { isVencida } from '../src/utils/subscriptionGuard.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

// ---------------------------------------------------------------------------
// 1. Catálogo y validación de plan
// ---------------------------------------------------------------------------

test('catálogo server-side: Solo 11.990 y Pro 29.990 CLP/mes, sin plan inventado', () => {
    assert.deepEqual(CLINIC_PLAN_TYPES, ['solo', 'pro']);
    assert.equal(CLINIC_PLANS.solo.monthlyFee, 11990);
    assert.equal(CLINIC_PLANS.pro.monthlyFee, 29990);
    for (const plan of Object.values(CLINIC_PLANS)) {
        assert.equal(plan.currency, 'CLP');
        assert.equal(plan.frequency, 1);
        assert.equal(plan.frequencyType, 'months');
    }
    assert.equal(CLINIC_PLANS.solo.planType, 'solo');
    assert.equal(CLINIC_PLANS.pro.planType, 'pro');
    assert.equal(CLINIC_PLANS.lab, undefined);
    assert.equal(isClinicPlanType('solo'), true);
    assert.equal(isClinicPlanType('pro'), true);
    assert.equal(isClinicPlanType('enterprise'), false);
    assert.equal(normalizeClinicPlanType('  PRO '), 'pro');
    assert.equal(getClinicPlan('gold'), null);
    // Fallback legacy conserva el valor que existía en el código anterior,
    // pero NO es un plan del catálogo ni se usa para altas nuevas.
    assert.equal(LEGACY_CLINIC_MONTHLY_FEE, 12990);
    assert.notEqual(LEGACY_CLINIC_MONTHLY_FEE, CLINIC_PLANS.pro.monthlyFee);
});

test('catálogo alineado con los precios publicados (landing y gestión)', () => {
    const landing = read('src/components/LandingPage.jsx');
    const management = read('src/components/SubscriptionManagementView.jsx');
    assert.match(landing, /name: 'Chronoa Solo'[\s\S]{0,200}price: '\$11\.990'/);
    assert.match(landing, /name: 'Chronoa Pro'[\s\S]{0,200}price: '\$29\.990'/);
    assert.match(management, /Chronoa Solo[\s\S]{0,120}price: 11990/);
    assert.match(management, /Chronoa Pro[\s\S]{0,120}price: 29990/);
});

test('resolveRequestedClinicPlan: plan explícito manda; el monto del body se ignora', () => {
    const solo = resolveRequestedClinicPlan({
        planType: 'solo',
        existing: null,
        // Campos extra que un atacante podría intentar colar: deben ignorarse.
        monthlyFee: 1,
        amount: 1,
        monthly_fee: 1,
    });
    assert.equal(solo.ok, true);
    assert.equal(solo.plan.planType, 'solo');
    assert.equal(solo.plan.monthlyFee, 11990);
    assert.equal(solo.plan.source, 'request');

    const pro = resolveRequestedClinicPlan({ planType: ' PRO ', existing: null });
    assert.equal(pro.ok, true);
    assert.equal(pro.plan.planType, 'pro');
    assert.equal(pro.plan.monthlyFee, 29990);

    for (const bad of ['gold', 'lab', 'pro; drop', 12990, { planType: 'pro' }]) {
        const result = resolveRequestedClinicPlan({ planType: bad, existing: null });
        assert.equal(result.ok, false, `plan inválido debe rechazarse: ${JSON.stringify(bad)}`);
        assert.equal(result.error, 'plan_type_invalido');
    }
});

test('resolveRequestedClinicPlan: renovación sin plan_type conserva fila existente o rechaza', () => {
    // Renovaciones legacy desde App/SubscriptionBlocked mandan sólo { email }.
    const legacyPro = resolveRequestedClinicPlan({
        planType: undefined,
        existing: { plan_type: 'pro', monthly_fee: 12990 },
    });
    assert.equal(legacyPro.ok, true);
    assert.equal(legacyPro.plan.planType, 'pro');
    // No se cambia el precio de una suscripción existente por sorpresa.
    assert.equal(legacyPro.plan.monthlyFee, 12990);
    assert.equal(legacyPro.plan.source, 'existing');

    const existingSolo = resolveRequestedClinicPlan({
        planType: '',
        existing: { plan_type: 'solo', monthly_fee: 11990 },
    });
    assert.equal(existingSolo.ok, true);
    assert.equal(existingSolo.plan.planType, 'solo');
    assert.equal(existingSolo.plan.monthlyFee, 11990);

    const existingIncomplete = resolveRequestedClinicPlan({
        planType: null,
        existing: { plan_type: 'solo', monthly_fee: null },
    });
    assert.equal(existingIncomplete.ok, true);
    assert.equal(existingIncomplete.plan.monthlyFee, 11990);

    const newWithoutPlan = resolveRequestedClinicPlan({ planType: undefined, existing: null });
    assert.equal(newWithoutPlan.ok, false);
    assert.equal(newWithoutPlan.error, 'plan_type_requerido');

    const unknownExisting = resolveRequestedClinicPlan({
        planType: undefined,
        existing: { plan_type: 'legacy_empresa', monthly_fee: 50000 },
    });
    assert.equal(unknownExisting.ok, false);
    assert.equal(unknownExisting.error, 'plan_type_requerido');

    // Un cambio explícito de plan sí usa el catálogo (p. ej. upgrade Solo→Pro).
    const upgrade = resolveRequestedClinicPlan({
        planType: 'pro',
        existing: { plan_type: 'solo', monthly_fee: 11990 },
    });
    assert.equal(upgrade.ok, true);
    assert.equal(upgrade.plan.planType, 'pro');
    assert.equal(upgrade.plan.monthlyFee, 29990);
});

test('guard de cobro: fail-closed; sólo el string exacto "true" habilita', () => {
    for (const falsy of [undefined, null, '', ' ', '1', 'yes', 'on', false, 0, 'false', 'TRUE ']) {
        // 'TRUE ' normaliza a true por trim+lowercase; el resto debe quedar off.
        if (String(falsy).trim().toLowerCase() === 'true') continue;
        assert.equal(isSaasBillingEnabled(falsy), false, `debe estar apagado: ${JSON.stringify(falsy)}`);
    }
    assert.equal(isSaasBillingEnabled('true'), true);
    assert.equal(isSaasBillingEnabled(' TRUE '), true);
});

test('payload de preapproval: auto_recurring desde catálogo, status pending, sin plan ID ni monto cliente', () => {
    const solo = buildClinicSubscriptionPayload({
        planType: 'solo',
        email: 'doctor@clinica.cl',
        frontendUrl: 'https://chronoasolutions.cl/',
    });
    assert.equal(solo.payer_email, 'doctor@clinica.cl');
    assert.equal(solo.external_reference, 'doctor@clinica.cl');
    assert.equal(solo.status, 'pending');
    assert.deepEqual(solo.auto_recurring, {
        frequency: 1,
        frequency_type: 'months',
        transaction_amount: 11990,
        currency_id: 'CLP',
    });
    assert.equal(solo.reason, 'Chronoa Solutions — Plan Solo');
    assert.equal(solo.back_url, 'https://chronoasolutions.cl/?pago=exitoso&entity=clinic&email=doctor%40clinica.cl');
    assert.equal('preapproval_plan_id' in solo, false);
    assert.equal('auto_renewing' in solo, false);

    const pro = buildClinicSubscriptionPayload({
        planType: 'pro',
        email: 'clinica@ejemplo.cl',
        frontendUrl: 'https://chronoasolutions.cl',
    });
    assert.equal(pro.auto_recurring.transaction_amount, 29990);
    assert.equal(pro.reason, 'Chronoa Solutions — Plan Pro');

    assert.throws(() => buildClinicSubscriptionPayload({
        planType: 'lab',
        email: 'x@y.cl',
        frontendUrl: 'https://chronoasolutions.cl',
    }), /plan_type inválido/);
});

// ---------------------------------------------------------------------------
// 2. Resolución de plan/monto desde MercadoPago (webhooks)
// ---------------------------------------------------------------------------

test('resolver MP: monto de catálogo identifica Solo/Pro; moneda distinta avisa', () => {
    const solo = resolveClinicPlanFromMp({ transactionAmount: 11990 });
    assert.equal(solo.planType, 'solo');
    assert.equal(solo.monthlyFee, 11990);
    assert.equal(solo.source, 'amount');

    const pro = resolveClinicPlanFromMp({ transactionAmount: '29990.00', currencyId: 'CLP' });
    assert.equal(pro.planType, 'pro');
    assert.equal(pro.monthlyFee, 29990);
    assert.equal(pro.source, 'amount');

    const usd = resolveClinicPlanFromMp({ transactionAmount: 29990, currencyId: 'USD' });
    assert.equal(usd.planType, 'pro');
    assert.match(usd.warning, /moneda_no_clp:USD/);
});

test('resolver MP: preapproval_plan_id mapeado por env manda; ID desconocido cae al monto', () => {
    const planIds = { solo: 'plan_solo_real', pro: 'plan_pro_real' };
    const byId = resolveClinicPlanFromMp({
        preapprovalPlanId: 'plan_pro_real',
        transactionAmount: 29990,
        planIds,
    });
    assert.equal(byId.planType, 'pro');
    assert.equal(byId.monthlyFee, 29990);
    assert.equal(byId.source, 'plan_id');

    // Si el monto real de MP difiere del catálogo, se guarda el monto real y
    // se avisa (no se inventa el precio publicado).
    const mismatch = resolveClinicPlanFromMp({
        preapprovalPlanId: 'plan_solo_real',
        transactionAmount: 15000,
        planIds,
    });
    assert.equal(mismatch.planType, 'solo');
    assert.equal(mismatch.monthlyFee, 15000);
    assert.equal(mismatch.source, 'plan_id');
    assert.match(mismatch.warning, /monto_distinto_al_catalogo:15000/);

    const unknownId = resolveClinicPlanFromMp({
        preapprovalPlanId: 'plan_de_otra_cuenta',
        transactionAmount: 11990,
        planIds,
    });
    assert.equal(unknownId.planType, 'solo');
    assert.equal(unknownId.source, 'amount');

    const noIds = resolveClinicPlanFromMp({
        preapprovalPlanId: 'plan_pro_real',
        transactionAmount: 29990,
        planIds: {},
    });
    assert.equal(noIds.source, 'amount');
    assert.equal(noIds.planType, 'pro');
});

test('resolver MP: fila existente se preserva si MP no trae datos; monto real manda si viene', () => {
    // Caso legacy: 12.990 no es precio de catálogo; con fila pro/12.990 se
    // conserva plan y monto real (no se convierte en Pro 29.990).
    const legacy = resolveClinicPlanFromMp({
        transactionAmount: 12990,
        existing: { plan_type: 'pro', monthly_fee: 12990 },
    });
    assert.equal(legacy.planType, 'pro');
    assert.equal(legacy.monthlyFee, 12990);
    assert.equal(legacy.source, 'existing_plan');

    // Sin monto ni plan ID: se conserva la fila.
    const noDataExisting = resolveClinicPlanFromMp({
        existing: { plan_type: 'solo', monthly_fee: 11990 },
    });
    assert.equal(noDataExisting.planType, 'solo');
    assert.equal(noDataExisting.monthlyFee, 11990);
    assert.equal(noDataExisting.source, 'existing_plan');

    // Con monto real desconocido y fila existente: se guarda el monto real.
    const custom = resolveClinicPlanFromMp({
        transactionAmount: 45000,
        existing: { plan_type: 'solo', monthly_fee: 11990 },
    });
    assert.equal(custom.planType, 'solo');
    assert.equal(custom.monthlyFee, 45000);
    assert.equal(custom.source, 'existing_plan');
    assert.match(custom.warning, /monto_fuera_de_catalogo:45000/);

    // Un monto de catálogo sí actualiza el plan aunque la fila dijera otra cosa
    // (MP es la fuente de verdad del cobro).
    const corrected = resolveClinicPlanFromMp({
        transactionAmount: 11990,
        existing: { plan_type: 'pro', monthly_fee: 12990 },
    });
    assert.equal(corrected.planType, 'solo');
    assert.equal(corrected.monthlyFee, 11990);
    assert.equal(corrected.source, 'amount');

    assert.equal(resolveClinicPlanFromMp({ existing: null }), null);
});

test('resolveClinicPlanForLedger: nunca devuelve null; fallback legacy sólo sin fila ni datos', () => {
    const fromMp = resolveClinicPlanForLedger({
        preapproval: { preapproval_plan_id: 'x', auto_recurring: { transaction_amount: 29990, currency_id: 'CLP' } },
        existing: { plan_type: 'solo', monthly_fee: 11990 },
        planIds: { solo: 'a', pro: 'b' },
    });
    assert.equal(fromMp.planType, 'pro');
    assert.equal(fromMp.monthlyFee, 29990);
    assert.equal(fromMp.source, 'amount');

    const preserved = resolveClinicPlanForLedger({
        preapproval: {},
        existing: { plan_type: 'pro', monthly_fee: 12990 },
    });
    assert.equal(preserved.planType, 'pro');
    assert.equal(preserved.monthlyFee, 12990);
    assert.equal(preserved.source, 'existing_plan');

    const preservedUnknown = resolveClinicPlanForLedger({
        preapproval: { auto_recurring: { transaction_amount: 'not-a-number' } },
        existing: { plan_type: 'empresa', monthly_fee: 50000 },
    });
    assert.equal(preservedUnknown.planType, 'empresa');
    assert.equal(preservedUnknown.monthlyFee, 50000);
    assert.equal(preservedUnknown.source, 'existing_preserved');

    const legacy = resolveClinicPlanForLedger({ preapproval: {}, existing: null });
    assert.equal(legacy.planType, 'pro');
    assert.equal(legacy.monthlyFee, 12990);
    assert.equal(legacy.source, 'legacy_fallback');
    assert.ok(legacy.warning);

    // Monto desconocido sin fila: conserva el monto real de MP, no 12.990.
    const legacyAmount = resolveClinicPlanForLedger({
        preapproval: { auto_recurring: { transaction_amount: 45000, currency_id: 'CLP' } },
        existing: null,
    });
    assert.equal(legacyAmount.planType, 'pro');
    assert.equal(legacyAmount.monthlyFee, 45000);
    assert.equal(legacyAmount.source, 'legacy_amount');
});

test('getClinicPlanIds: sólo lee IDs de env; no hardcodea ninguno', () => {
    const ids = getClinicPlanIds({
        MP_PLAN_SOLO_ID: '  plan_solo_real ',
        MP_PLAN_PRO_ID: 'plan_pro_real',
    });
    assert.deepEqual(ids, { solo: 'plan_solo_real', pro: 'plan_pro_real' });
    assert.deepEqual(getClinicPlanIds({}), { solo: null, pro: null });
    assert.deepEqual(getClinicPlanIds(null), { solo: null, pro: null });
});

// ---------------------------------------------------------------------------
// 3. Contratos estáticos: handlers, webhooks y UI
// ---------------------------------------------------------------------------

test('saas-subscribe: plan validado, monto de catálogo, guard de cobro y Lab intacto', () => {
    const src = read('supabase/functions/saas-subscribe/index.ts');
    assert.match(src, /from "\.\.\/_shared\/saas-plans\.ts"/);
    assert.match(src, /resolveRequestedClinicPlan\(/);
    assert.match(src, /isSaasBillingEnabled\(Deno\.env\.get\("SAAS_BILLING_ENABLED"\)\)/);
    assert.match(src, /buildClinicSubscriptionPayload\(/);
    assert.match(src, /planType:\s*body\?\.plan_type/);
    assert.match(src, /billing_not_enabled/);
    // Nunca un monto/plan ID desde el body ni un precio hardcodeado.
    assert.doesNotMatch(src, /SAAS_MONTHLY_FEE/);
    assert.doesNotMatch(src, /12990/);
    assert.doesNotMatch(src, /f46b2675174844d09cb9f59000fadd5d/);
    assert.doesNotMatch(src, /preapproval_plan_id/);
    assert.doesNotMatch(src, /body\?\.(amount|monthly_fee|monthlyFee|price|preapproval_plan_id)/);
    // Flujo Lab Pro: payload legado preservado (su webhook es mp-lab-webhook).
    assert.match(src, /entityType === "lab"/);
    assert.match(src, /reason: "Chronoa Lab Pro"/);
    assert.match(src, /external_reference: `lab:\$\{email\}`/);
    assert.match(src, /auto_renewing: true/);
});

test('saas-webhook: deriva plan/monto de MP, preserva fila existente y no fija 12990/pro', () => {
    const src = read('supabase/functions/saas-webhook/index.ts');
    assert.match(src, /from "\.\.\/_shared\/saas-plans\.ts"/);
    assert.match(src, /getClinicPlanIds\(/);
    assert.match(src, /resolveClinicPlanForLedger\(/);
    assert.match(src, /preapproval,/);
    assert.match(src, /existing: existingSub \|\| null/);
    assert.match(src, /plan_type:\s*pricing\.planType/);
    assert.match(src, /monthly_fee:\s*pricing\.monthlyFee/);
    assert.match(src, /existingSub\?\.clinic_name/);
    assert.match(src, /subscription_preapproval/);
    assert.doesNotMatch(src, /SAAS_MONTHLY_FEE/);
    assert.doesNotMatch(src, /12990/);
    assert.doesNotMatch(src, /plan_type:\s*'pro'/);
    // Sigue exigiendo firma y data.id firmado.
    assert.match(src, /verifyMercadoPagoSignature\(req\)/);
    assert.match(src, /signedDataId/);
});

test('mercadopago-webhook: pricing corregido sin romper Lab Pro ni la rama CxC', () => {
    const src = read('supabase/functions/mercadopago-webhook/index.ts');
    assert.match(src, /from "\.\.\/_shared\/saas-plans\.ts"/);
    assert.match(src, /resolveClinicPlanForLedger\(/);
    assert.match(src, /plan_type:\s*pricing\.planType/);
    assert.match(src, /monthly_fee:\s*pricing\.monthlyFee/);
    assert.match(src, /subscription_preapproval/);
    assert.doesNotMatch(src, /SAAS_MONTHLY_FEE/);
    assert.doesNotMatch(src, /12990/);
    assert.doesNotMatch(src, /plan_type:\s*'pro'/);
    // Lab Pro (rama preapproval) intacto.
    assert.match(src, /externalRef\.startsWith\("lab:"\)/);
    assert.match(src, /kind: "lab_preapproval"/);
    assert.match(src, /statusMapLab/);
    // CxC (flujo de cobro de cuentas por cobrar) intacto: misma detección y RPC.
    assert.match(src, /external_reference\.startsWith\("cxc:"\)/);
    assert.match(src, /kind: "cxc"/);
    assert.match(src, /cxc_mp_charges|cxc_apply_mp_payment|cxc_/);
});

test('SystemModals: selector Solo/Pro, plan_type al servidor, sin plan ID muerto ni montos cliente', () => {
    const src = read('src/components/SystemModals.jsx');
    assert.doesNotMatch(src, /f46b2675174844d09cb9f59000fadd5d/);
    assert.doesNotMatch(src, /MP_SUBSCRIPTION_LINK/);
    assert.match(src, /const \[subscribePlan, setSubscribePlan\] = useState\(initialSubscribePlan\)/);
    assert.match(src, /setSubscribePlan\(initialSubscribePlan\)/);
    assert.match(src, /plan_type:\s*subscribePlan/);
    assert.match(src, /setSubscribePlan\(p\.id\)/);
    assert.match(src, /role="radio"/);
    assert.match(src, /aria-checked=\{subscribePlan === p\.id\}/);
    assert.match(src, /\$11\.990/);
    assert.match(src, /\$29\.990/);
    assert.match(src, /disabled=\{subscribing \|\| !subscribePlan\}/);
    assert.match(src, /billing_not_enabled|El pago en línea de suscripciones aún no está habilitado/);
    assert.doesNotMatch(src, /\+ IVA/);

    // El handler de suscripción no manda monto, plan ID ni precio.
    const start = src.indexOf('const handleSubscribe = async');
    const end = src.indexOf('const handleResetPassword', start);
    assert.ok(start > 0 && end > start, 'handleSubscribe debe existir');
    const handler = src.slice(start, end);
    assert.match(handler, /plan_type:\s*subscribePlan/);
    assert.doesNotMatch(handler, /\b(amount|monthly_fee|monthlyFee|price|plan_id|preapproval_plan_id)\s*:/);
    assert.doesNotMatch(handler, /12990|11990|29990|f46b2675/);

    // El modal (sólo el bloque de suscripción) no afirma "+ IVA".
    const modalStart = src.indexOf('MINI-MODAL DE SUSCRIPCIÓN');
    assert.ok(modalStart > 0);
    const modal = src.slice(modalStart);
    assert.doesNotMatch(modal, /\+\s*IVA/);
});

test('subscriptionGuard sigue siendo agnóstico a plan/monto (sólo status/fechas)', () => {
    const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const past = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    for (const plan of ['solo', 'pro']) {
        const fee = plan === 'solo' ? 11990 : 29990;
        assert.equal(isVencida({ plan_type: plan, monthly_fee: fee, status: 'active', next_billing_date: future }), false);
        assert.equal(isVencida({ plan_type: plan, monthly_fee: fee, status: 'active', next_billing_date: past }), true);
        assert.equal(isVencida({ plan_type: plan, monthly_fee: fee, status: 'cancelled', next_billing_date: future }), true);
        assert.equal(isVencida({ plan_type: plan, monthly_fee: fee, status: 'past_due', next_billing_date: future }), true);
    }
    // Sin fila / sin datos nunca bloquea (legacy)
    assert.equal(isVencida(null), false);
    assert.equal(isVencida({ status: 'active' }), false);
});

test('billing_not_enabled se diferencia en renovación y suscripción (no error genérico)', async () => {
    const { BILLING_DISABLED_MESSAGE, isBillingNotEnabled, saasSubscribeUserMessage, readInvokeErrorPayload } =
        await import('../src/utils/saasSubscribeErrors.js');

    // Lógica pura del helper.
    assert.equal(isBillingNotEnabled({ error: 'billing_not_enabled' }), true);
    assert.equal(isBillingNotEnabled({ error: 'plan_type_invalido' }), false);
    assert.equal(isBillingNotEnabled(null), false);
    assert.equal(saasSubscribeUserMessage({ error: 'billing_not_enabled' }, 'fallback'), BILLING_DISABLED_MESSAGE);
    assert.equal(saasSubscribeUserMessage({ error: 'x', message: 'msg' }, 'fallback'), 'msg');
    assert.equal(saasSubscribeUserMessage(null, 'fallback'), 'fallback');
    assert.equal(await readInvokeErrorPayload(undefined), null);

    // Los tres puntos de llamada usan el helper: suscripción (modal),
    // renovación (pantalla de bloqueo) y chip de modo lectura.
    for (const file of ['src/components/SystemModals.jsx', 'src/components/SubscriptionBlocked.jsx', 'src/App.jsx']) {
        const src = read(file);
        assert.match(src, /saasSubscribeErrors/, `${file} debe importar el helper`);
    }
    // Suscripción: el mensaje sale del helper.
    assert.match(read('src/components/SystemModals.jsx'), /saasSubscribeUserMessage/);
    // Renovación (bloqueo y chip): mensaje específico + detección explícita.
    for (const file of ['src/components/SubscriptionBlocked.jsx', 'src/App.jsx']) {
        const src = read(file);
        assert.match(src, /BILLING_DISABLED_MESSAGE/, `${file} debe mostrar el mensaje específico`);
        assert.match(src, /isBillingNotEnabled/, `${file} debe detectar billing_not_enabled`);
    }
});

test('preselección de plan: CTAs de landing pasan ?plan= y el modal lo preselecciona', () => {
    const landing = read('src/components/LandingPage.jsx');
    // Los CTA "Suscribirme" (solo/pro) fijan ?plan=<id> sin recargar la página.
    assert.match(landing, /openSignupWithPlan/);
    assert.match(landing, /openSignupWithPlan\(plan\.id\)/);
    assert.match(landing, /replaceState\(\{\}, '', `\/\?plan=\$\{planId\}`\)/);
    assert.match(landing, /onLoginClick\?\.\(\)/);

    const modal = read('src/components/SystemModals.jsx');
    // El modal preselecciona el plan del parámetro; sin param (o inválido),
    // default 'solo'.
    assert.match(modal, /urlParams\.get\('plan'\)/);
    assert.match(modal, /planParam === 'solo' \|\| planParam === 'pro' \? planParam : 'solo'/);
    assert.doesNotMatch(modal, /location\.(href|replace|assign)[^\n]*plan/); // el modal no fija la URL
    // La pantalla de labs no tiene CTA de suscripción (Lab Pro sin cobro).
    const labs = read('src/components/LandingLaboratorios.jsx');
    assert.doesNotMatch(labs, /Suscribirme|saas-subscribe/);
});
