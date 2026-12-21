// tests/privacy-terms.test.mjs — C6: privacidad versionada + subencargados + /terminos
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const read = (p) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', p), 'utf8');

test('política de privacidad versionada con encargados/subencargados y fecha', () => {
    const pp = read('src/components/PrivacyPolicy.jsx');
    assert.match(pp, /PRIVACY_VERSION = 'v0\.2'/, 'versión del documento (constante PRIVACY_VERSION, se muestra como “Borrador {PRIVACY_VERSION}”)');
    assert.match(pp, /Encargados y subencargados/);
    for (const enc of ['Vercel', 'Supabase', 'Resend', 'MercadoPago']) {
        assert.ok(pp.includes(enc), `debe listar ${enc} como encargado/subencargado`);
    }
    assert.match(pp, /BORRADOR/, 'la sección de subencargados va marcada como borrador');
    assert.match(pp, /Actualizado/i, 'fecha de actualización visible');
});

test('ruta /terminos con esqueleto TermsPage marcado borrador', () => {
    const tp = read('src/components/TermsPage.jsx');
    assert.match(tp, /BORRADOR/, 'TermsPage es esqueleto marcado borrador');
    const app = read('src/App.jsx');
    assert.match(app, /['"]\/terminos['"]/);
    assert.match(app, /TermsPage/);
});
