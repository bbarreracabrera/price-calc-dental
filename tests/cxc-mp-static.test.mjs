import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('create-cxc-payment: JWT, autorización por clínica, token del admin y link idempotente', () => {
    const fn = read('supabase/functions/create-cxc-payment/index.ts');
    assert.match(fn, /auth\.getUser\(\)/);
    assert.match(fn, /canCharge\(/);
    assert.match(fn, /role === "admin" \|\| role === "assistant"/);
    assert.match(fn, /admin_email/);
    assert.match(fn, /readMpToken\(supabase, adminEmail\)/);
    assert.match(fn, /cxc_payment_links/);
    assert.match(fn, /idempotency_key/);
    assert.match(fn, /external_reference: `cxc:\$\{financialId\}`/);
    assert.match(fn, /mercadopago-webhook\?clinic=/);
    assert.match(fn, /auto_return: "approved"/);
    assert.match(fn, /mpFetchWithRefresh\(/);
    assert.doesNotMatch(fn, /body\.admin_email|body\.email/);
    assert.match(fn, /unit_price: amount/);
});

test('webhook: rama cxc: usa RPC atómica y no toca la máquina de citas', () => {
    const wh = read('supabase/functions/mercadopago-webhook/index.ts');
    assert.match(wh, /external_reference\.startsWith\("cxc:"\)/);
    assert.match(wh, /cxc_register_mp_payment/);
    assert.match(wh, /\.eq\("admin_email", clinicEmail\)/);
    const cxcBranch = wh.slice(wh.indexOf('startsWith("cxc:")'), wh.indexOf('const appointmentId = external_reference'));
    assert.match(cxcBranch, /return new Response/);
    assert.ok(wh.indexOf('startsWith("cxc:")') < wh.indexOf('const appointmentId = external_reference'));
    assert.match(wh, /mpFetchWithRefresh\(/);
});

test('mp-token: refresh con CAS y reintento ante 401', () => {
    const helper = read('supabase/functions/_shared/mp-token.ts');
    assert.match(helper, /grant_type: "refresh_token"/);
    assert.match(helper, /\.eq\("data->>mp_refresh_token", oldRefresh\)/);
    assert.match(helper, /if \(res\.status === 401\)/);
    assert.match(helper, /refreshMpToken\(/);
    assert.doesNotMatch(helper, /console\.log\(.*access_token/);
});

test('UI: Deudores ofrece Cobrar MP, link/QR y OAuth con state/offline_access', () => {
    const finance = read('src/components/FinanceCenter.jsx');
    assert.match(finance, /CxcPaymentModal/);
    assert.match(finance, /Cobrar MP/);
    const modal = read('src/components/CxcPaymentModal.jsx');
    assert.match(modal, /functions\.invoke\('create-cxc-payment'/);
    assert.match(modal, /QRCode\.toDataURL/);
    assert.match(modal, /idempotency_key: crypto\.randomUUID\(\)/);
    assert.match(modal, /Enviar por WhatsApp/);
    assert.match(modal, /Actualizar estado del pago/);
    assert.match(modal, /supabase\s*\.from\('financials'\)/);
    assert.match(finance, /onRefresh=\{refrescarHistorico\}/);
    const settings = read('src/components/SettingsView.jsx');
    assert.match(settings, /scope=offline_access/);
    assert.match(settings, /mp_oauth_state/);
    const callback = read('src/components/MPOAuthCallback.jsx');
    assert.match(callback, /state !== expectedState/);
});
