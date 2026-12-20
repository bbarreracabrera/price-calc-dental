/**
 * Pruebas de la máquina de estados pura del webhook de pagos de citas.
 * Las condiciones atómicas reales viven en los UPDATE de Supabase; aquí se
 * cubre la decisión y los merges que usa el handler.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildMergedAppointmentData,
    resolveAppointmentPaymentAction,
    withAppointmentNotified,
} from '../supabase/functions/_shared/appointment-payment-state.ts';

const PAYMENT_ID = '987654321';
const NEXT = 'agendado';

test('pending_payment siempre intenta la transición atómica', () => {
    assert.equal(resolveAppointmentPaymentAction({
        currentStatus: 'pending_payment',
        currentPaymentId: PAYMENT_ID,
        currentNotified: false,
        nextStatus: 'agendado',
        paymentId: PAYMENT_ID,
    }), 'transition');
});

test('agendado + mismo pago + notified=false reintenta solo la notificación', () => {
    assert.equal(resolveAppointmentPaymentAction({
        currentStatus: 'agendado',
        currentPaymentId: PAYMENT_ID,
        currentNotified: false,
        nextStatus: 'agendado',
        paymentId: PAYMENT_ID,
    }), 'retry_notification');
});

test('agendado + mismo pago + notified=true es idempotente', () => {
    assert.equal(resolveAppointmentPaymentAction({
        currentStatus: 'agendado',
        currentPaymentId: PAYMENT_ID,
        currentNotified: true,
        nextStatus: 'agendado',
        paymentId: PAYMENT_ID,
    }), 'idempotent');
});

test('filas legadas agendadas sin marca notified no se reenvían (idempotentes)', () => {
    assert.equal(resolveAppointmentPaymentAction({
        currentStatus: 'agendado',
        currentPaymentId: PAYMENT_ID,
        currentNotified: undefined,
        nextStatus: 'agendado',
        paymentId: PAYMENT_ID,
    }), 'idempotent');
});

test('agendado con otro pago no se revive ni se notifica', () => {
    assert.equal(resolveAppointmentPaymentAction({
        currentStatus: 'agendado',
        currentPaymentId: '111',
        currentNotified: false,
        nextStatus: 'agendado',
        paymentId: PAYMENT_ID,
    }), 'skip');
});

test('rechazado, cancelado, expirado o sin estado no se reviven', () => {
    for (const currentStatus of ['rechazado', 'cancelado', 'expirado', 'otro', null, undefined]) {
        assert.equal(resolveAppointmentPaymentAction({
            currentStatus,
            currentPaymentId: PAYMENT_ID,
            currentNotified: false,
            nextStatus: NEXT,
            paymentId: PAYMENT_ID,
        }), 'skip', `estado ${currentStatus}`);
    }
});

test('compara el pago como texto (tolera ids numéricos legados)', () => {
    assert.equal(resolveAppointmentPaymentAction({
        currentStatus: 'agendado',
        currentPaymentId: 987654321,
        currentNotified: true,
        nextStatus: 'agendado',
        paymentId: PAYMENT_ID,
    }), 'idempotent');
});

test('buildMergedAppointmentData conserva el JSONB previo y marca notified=false', () => {
    const original = {
        status: 'pending_payment',
        cancel_token: 'uuid-token',
        consent: { accepted: true },
        name: 'Paciente de prueba',
        notified: true,
        payment_status: 'pending',
    };
    const snapshot = structuredClone(original);
    const merged = buildMergedAppointmentData(original, {
        nextStatus: 'agendado',
        paymentStatus: 'approved',
        paymentId: PAYMENT_ID,
        now: '2026-12-19T12:00:00.000Z',
    });
    assert.deepEqual(original, snapshot);
    assert.equal(merged.status, 'agendado');
    assert.equal(merged.payment_status, 'approved');
    assert.equal(merged.mp_payment_id, PAYMENT_ID);
    assert.equal(merged.notified, false);
    assert.equal(merged.updated_at, '2026-12-19T12:00:00.000Z');
    assert.equal(merged.cancel_token, 'uuid-token');
    assert.deepEqual(merged.consent, { accepted: true });
    assert.equal(merged.name, 'Paciente de prueba');
});

test('withAppointmentNotified solo cambia notified/updated_at', () => {
    const base = { status: 'agendado', mp_payment_id: PAYMENT_ID, cancel_token: 'abc', notified: false };
    const claimed = withAppointmentNotified(base, true, '2026-12-19T12:01:00.000Z');
    assert.equal(claimed.notified, true);
    assert.equal(claimed.updated_at, '2026-12-19T12:01:00.000Z');
    assert.equal(claimed.cancel_token, 'abc');
    assert.equal(claimed.mp_payment_id, PAYMENT_ID);
    assert.equal(base.notified, false);
    const rolledBack = withAppointmentNotified(claimed, false, '2026-12-19T12:02:00.000Z');
    assert.equal(rolledBack.notified, false);
    assert.equal(rolledBack.updated_at, '2026-12-19T12:02:00.000Z');
});
