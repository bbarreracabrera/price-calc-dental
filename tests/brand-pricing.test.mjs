import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('rebranding Chronoa Solutions en app, landing, PWA y plantillas', () => {
    const landing = read('src/components/LandingPage.jsx');
    assert.match(landing, /Chronoa <span className="text-accent">Solutions<\/span>/);
    assert.match(landing, /© 2026 Chronoa Solutions/);
    assert.doesNotMatch(landing, /ShiningCloud|Shining Cloud/);
    assert.match(read('src/components/MainViewManager.jsx'), /Chronoa <span className="text-\[#8A7F74\]">Solutions<\/span>/);
    assert.match(read('src/components/SystemModals.jsx'), /Chronoa<span className="text-\[#D9D2C7\]">Solutions<\/span>/);
    assert.match(read('index.html'), /<title>Chronoa Solutions \| Software Dental<\/title>/);
    assert.match(read('vite.config.js'), /name: 'Chronoa Solutions \| Software Dental'/);
    assert.match(read('src/App.jsx'), /document.title = "Chronoa Solutions \| Software Dental"/);
    assert.match(read('supabase/functions/_shared/notify.ts'), /Chronoa Solutions/);
    assert.equal(existsSync(join(root, 'public/chronoa-icon.svg')), true);
    assert.equal(existsSync(join(root, 'public/logo192.png')), false);
    assert.match(read('vite.config.js'), /src: 'chronoa-icon\.svg'/);
});

test('precios publicados: Solo 11.990, Pro 29.990 y Lab 14.990 + IVA; add-on IA 5.000', () => {
    const landing = read('src/components/LandingPage.jsx');
    for (const [name, price] of [['Chronoa Solo', '$11.990'], ['Chronoa Pro', '$29.990'], ['Chronoa Lab', '$14.990']]) {
        assert.match(landing, new RegExp(`name: '${name}'[\\s\\S]{0,200}price: '\\$${price.slice(1)}'`));
    }
    assert.match(landing, /\+ IVA \/ mes/);
    assert.match(landing, /Add-on IA: \$5\.000 \+ IVA \/ mes por clínica/);
    assert.match(landing, /WhatsApp con tu propio número/);
    assert.match(landing, /costos de conversación de Meta|Cargos de Meta|META|Meta/);
    // Promesas retiradas
    assert.doesNotMatch(landing, /Precio fijo de por vida|gratis por 30 días|Empezar gratis|cada abono genera su boleta|que cumple la Ley 20\.584 desde/);
});

test('planes internos alineados con el pricing publicado', () => {
    const sub = read('src/components/SubscriptionManagementView.jsx');
    assert.match(sub, /Chronoa Solo[\s\S]{0,120}price: 11990/);
    assert.match(sub, /Chronoa Pro[\s\S]{0,120}price: 29990/);
    assert.match(sub, /Chronoa Lab[\s\S]{0,120}price: 14990/);
});
