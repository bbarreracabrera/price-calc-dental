// tests/consent-ip.test.mjs
// ============================================================================
// C1 — IP del consentimiento capturada en el edge SIN terceros:
//  - mapeo de encabezados → IP (CF-Connecting-IP / x-forwarded-for),
//  - fail-closed: sin encabezado plausible la IP es null, nunca inventada,
//  - estáticas: PatientConsentTab ya no consulta api.ipify.org y firma
//    contra la Edge Function consent-register, que lee la IP del request.
// ============================================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { extractClientIp, isPlausibleIp, isPrivateIp } from '../supabase/functions/_shared/requestIp.js';

const read = (p) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', p), 'utf8');

const headers = (obj) => new Headers(obj);

test('extrae la IP real desde cf-connecting-ip (Cloudflare)', () => {
    const r = extractClientIp(headers({ 'cf-connecting-ip': '200.12.34.56', 'x-forwarded-for': '1.1.1.1, 10.0.0.1' }));
    assert.equal(r.ip, '200.12.34.56');
    assert.equal(r.source, 'cf-connecting-ip');
});

test('x-forwarded-for: toma el PRIMER valor (cliente original), no los proxies', () => {
    const r = extractClientIp(headers({ 'x-forwarded-for': '190.44.12.9, 10.0.0.2, 172.16.0.1' }));
    assert.equal(r.ip, '190.44.12.9');
    assert.equal(r.source, 'x-forwarded-for');
});

test('sin encabezados, sin IP inventada: null (fail-closed)', () => {
    assert.deepEqual(extractClientIp(headers({})), { ip: null, source: null });
    assert.deepEqual(extractClientIp(null), { ip: null, source: null });
});

test('rechaza valores basura y encadenados: no registra la IP de un proxy', () => {
    assert.equal(extractClientIp(headers({ 'x-forwarded-for': 'no-es-una-ip' })).ip, null);
    assert.equal(extractClientIp(headers({ 'cf-connecting-ip': '   ' })).ip, null);
    assert.equal(extractClientIp(headers({ 'x-forwarded-for': '10.0.0.1' })).ip, null, 'IP privada de proxy no debe aceptarse como cliente');
});

test('rangos privados/reservados no se registran como IP del firmante', () => {
    for (const ip of ['10.0.0.5', '172.16.0.9', '192.168.1.1', '127.0.0.1', '169.254.1.1', '::1', 'fc00::1', 'fe80::1']) {
        assert.equal(isPrivateIp(ip), true, ip);
    }
    for (const ip of ['200.12.34.56', '190.44.12.9', '2001:db8:85a3::8a2e:370:7334']) {
        assert.equal(isPrivateIp(ip), false, ip);
    }
});

test('valida IPv4 e IPv6 plausibles', () => {
    assert.equal(isPlausibleIp('1.2.3.4'), true);
    assert.equal(isPlausibleIp('255.255.255.255'), true);
    assert.equal(isPlausibleIp('256.1.1.1'), false);
    assert.equal(isPlausibleIp('2001:0db8:85a3::8a2e:0370:7334'), true);
    assert.equal(isPlausibleIp('1.2.3.4:8080'), false, 'con puerto no es una IP válida a secas');
    assert.equal(isPlausibleIp(''), false);
});

test('la CSP de vercel.json es consistente con los usos de ipify que quedan', () => {
    // PublicBooking (reserva pública) aún consulta el servicio externo:
    // mientras exista ese uso, la entrada CSP debe mantenerse. Cuando se
    // migre también esa IP al edge, la entrada debe eliminarse.
    const vercel = read('vercel.json');
    const usages = ['src/components/PatientConsentTab.jsx', 'src/components/PublicBooking.jsx']
        .filter((f) => read(f).includes('api.ipify.org'));
    assert.equal(vercel.includes('api.ipify.org'), usages.length > 0,
        `usos de ipify: ${usages.length ? usages.join(', ') : 'ninguno'}; CSP ${vercel.includes('api.ipify.org') ? 'lo declara' : 'no lo declara'}`);
});

test('PatientConsentTab ya NO consulta api.ipify.org y firma contra consent-register', () => {
    const src = read('src/components/PatientConsentTab.jsx');
    assert.ok(!src.includes('api.ipify.org'), 'el componente no debe llamar a api.ipify.org');
    assert.match(src, /functions\.invoke\(['"]consent-register['"]/);
    assert.match(src, /full_hash:\s*hashHex/);
    assert.doesNotMatch(src, /clientIP/, 'no debe quedar la variable clientIP del flujo antiguo');
});

test('la Edge Function consent-register lee la IP del request y valida tenant', () => {
    const src = read('supabase/functions/consent-register/index.ts');
    assert.match(src, /extractClientIp\(req\.headers\)/);
    assert.match(src, /record_patient_consent/);
    assert.match(src, /auth\.getUser/);
    assert.match(src, /paciente fuera del tenant/, 'debe rechazar pacientes de otro tenant');
    assert.match(src, /_shared\/requestIp\.js/);
});
