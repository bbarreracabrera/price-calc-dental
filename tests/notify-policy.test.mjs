/**
 * La cita ya quedó pagada aunque el email falle. Solo los fallos transitorios
 * deben devolver 500 a MercadoPago para que reintente; los permanentes
 * (config ausente, 4xx) no deben crear un bucle de reintentos.
 */
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
    isRetryableResendStatus,
    sendBookingNotificationToAdmin,
} from '../supabase/functions/_shared/notify.ts';

let env = {};
const originalFetch = globalThis.fetch;
const originalWarn = console.warn;
const originalError = console.error;

beforeEach(() => {
    env = { RESEND_API_KEY: "re_test_key" };
    console.warn = () => {};
    console.error = () => {};
});

afterEach(() => {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
    console.error = originalError;
});

globalThis.Deno = {
    env: {
        get: (key) => env[key],
    },
};

const notification = {
    clinicEmail: "clinica@example.com",
    patientName: "Paciente de prueba",
    date: "2026-12-19",
    time: "10:00",
    paid: true,
};

test("clasifica 408/425/429/5xx como transitorios y 4xx permanentes como no reintentables", () => {
    for (const status of [408, 425, 429, 500, 502, 503, 599]) {
        assert.equal(isRetryableResendStatus(status), true, `status ${status}`);
    }
    for (const status of [400, 401, 403, 404, 409, 422]) {
        assert.equal(isRetryableResendStatus(status), false, `status ${status}`);
    }
});

test("sin RESEND_API_KEY devuelve fallo permanente (no bucle 500)", async () => {
    env = {};
    const result = await sendBookingNotificationToAdmin(notification);
    assert.equal(result.sent, false);
    assert.equal(result.retryable, false);
});

test("payload inválido (clinicEmail ausente) es permanente y no lanza", async () => {
    const result = await sendBookingNotificationToAdmin({ ...notification, clinicEmail: undefined });
    assert.equal(result.sent, false);
    assert.equal(result.retryable, false);
    assert.equal(result.error, "invalid_notification_payload");
});

test("Resend 400/422 es permanente; 500/503 es transitorio", async () => {
    for (const [status, expectedRetryable] of [[400, false], [422, false], [500, true], [503, true]]) {
        globalThis.fetch = async () => new Response(`error ${status}`, { status });
        const result = await sendBookingNotificationToAdmin(notification);
        assert.equal(result.sent, false, `sent status ${status}`);
        assert.equal(result.retryable, expectedRetryable, `retryable status ${status}`);
    }
});

test("error de red es transitorio", async () => {
    globalThis.fetch = async () => { throw new Error("network down"); };
    const result = await sendBookingNotificationToAdmin(notification);
    assert.equal(result.sent, false);
    assert.equal(result.retryable, true);
});

test("Respuesta 2xx de Resend marca sent=true", async () => {
    globalThis.fetch = async () => new Response(JSON.stringify({ id: "email_1" }), { status: 200 });
    const result = await sendBookingNotificationToAdmin(notification);
    assert.equal(result.sent, true);
});
