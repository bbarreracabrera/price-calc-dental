import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('Lab Pro: precio consistente $14.990 y sin features no implementadas', () => {
    const landing = read('src/components/LandingLaboratorios.jsx');
    assert.doesNotMatch(landing, /\$12\.990|12\.990/);
    assert.match(landing, /\$14\.990/);
    assert.doesNotMatch(landing, /Trabajos externos \(sin clínica conectada\)|Materiales y stock con trazabilidad|Análisis de ingresos mensuales|Multi-técnico interno/);
    assert.match(landing, /funciones Pro \(trabajos externos, multi-técnico, materiales y análisis\) están en preparación/);
    assert.match(landing, /no se cobran hasta|en preparación/);
    const shell = read('src/components/lab/LabShell.jsx');
    assert.match(shell, /\$14\.990 CLP \/ mes/);
    assert.doesNotMatch(shell, /\$12\.990/);
    const banner = read('src/components/lab/LabSubscriptionBanner.jsx');
    assert.doesNotMatch(banner, /Facturaci[^<']*SII/);
    assert.match(banner, /\$14\.990/);
});

test('Afirmaciones legales: sin Propiedad Absoluta, grado bancario ni cumplimiento Ley 19.628 en Lab', () => {
    assert.doesNotMatch(read('src/components/LegalText.jsx'), /Propiedad Absoluta|grado bancario/);
    assert.match(read('src/components/LegalText.jsx'), /Titularidad de la ficha/);
    assert.doesNotMatch(read('src/components/SystemModals.jsx'), /grado bancario|trazabilidad absoluta/i);
    const landing = read('src/components/LandingLaboratorios.jsx');
    assert.doesNotMatch(landing, /Cumplimiento Ley 19\.628|cumpliendo la Ley 19\.628/);
    assert.match(read('src/components/PrivacyPolicy.jsx'), /versión de trabajo pendiente de validación/);
});
