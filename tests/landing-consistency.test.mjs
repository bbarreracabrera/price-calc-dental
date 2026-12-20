import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Consistencia de las landings públicas (task-41).
// Los tests existentes (brand-pricing / claims-pricing) fijan precios y
// frases retiradas. Este archivo cubre el resto del contrato editorial:
//   · una sola marca (Chronoa Solutions) y un solo icono (chronoa-icon.svg);
//   · landing principal: plan Lab ≠ plan gratis de /laboratorios; Lab Pro y
//     add-on IA "en preparación" y sin cobro hasta habilitarse;
//   · landing de Labs: plan gratuito real, flujo invitado vs cuenta propia,
//     sin features fantasma ni promesas legales;
//   · calculadoras públicas: integración descrita con lo que realmente
//     precargan/guardan, sin "100% gratis" ni "comparte".
// Los tests son estáticos a propósito: no requieren build ni navegador.

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const landing = read('src/components/LandingPage.jsx');
const labs = read('src/components/LandingLaboratorios.jsx');
const cariogram = read('src/components/public/LandingCariogram.jsx');
const pra = read('src/components/public/LandingPRA.jsx');
const icon = read('public/chronoa-icon.svg');
// El copy está partido en líneas JSX; normalizamos espacios para afirmar
// frases completas sin depender del salto de línea.
const flat = (src) => src.replace(/\s+/g, ' ');
const cariogramFlat = flat(cariogram);
const praFlat = flat(pra);

test('marca e icono: Chronoa Solutions en las cuatro páginas, con el monograma oficial', () => {
    // El icono aprobado (monograma C) es public/chronoa-icon.svg; el nombre
    // "chrono-icon.svg" no existe y no debe referenciarse en ninguna landing.
    assert.equal(existsSync(join(root, 'public/chronoa-icon.svg')), true);
    assert.match(icon, /aria-label="Chronoa Solutions"/);
    assert.match(icon, /viewBox="0 0 512 512"/);
    assert.match(icon, /<circle[^>]+stroke="#D3A9A0"/);

    for (const [nombre, src] of [
        ['LandingPage', landing],
        ['LandingLaboratorios', labs],
        ['LandingCariogram', cariogram],
        ['LandingPRA', pra],
    ]) {
        assert.match(src, /src="\/chronoa-icon\.svg"/, `${nombre} debe usar el icono oficial`);
        assert.doesNotMatch(src, /chrono-icon\.svg/, `${nombre} no debe usar el nombre inexistente chrono-icon.svg`);
    }

    // Las cabeceras/pies ya no usan la nube genérica de lucide.
    assert.doesNotMatch(landing, /<Cloud\b/);
    assert.doesNotMatch(labs, /<Cloud\b/);

    // La marca de las calculadoras era "Chronoa Dental"; ahora es la misma
    // que el resto de la app.
    for (const [nombre, src] of [['LandingCariogram', cariogram], ['LandingPRA', pra]]) {
        assert.match(src, /Chronoa<\/span> <span[^>]*>Solutions<\/span>/, `${nombre}: marca Chronoa Solutions`);
        assert.doesNotMatch(src, />Dental</, `${nombre}: no debe quedar "Chronoa Dental"`);
        assert.match(src, /© 2026 Chronoa Solutions/, `${nombre}: footer con la marca actual`);
    }
    assert.doesNotMatch(landing, /ShiningCloud|Shining Cloud/);
});

test('landing principal: Solo $11.990, Pro $29.990 y Lab $14.990 + IVA; Lab como Lab Pro en preparación', () => {
    assert.match(landing, /name: 'Chronoa Solo'[\s\S]{0,200}price: '\$11\.990'/);
    assert.match(landing, /name: 'Chronoa Pro'[\s\S]{0,200}price: '\$29\.990'/);
    assert.match(landing, /name: 'Chronoa Lab'[\s\S]{0,200}price: '\$14\.990'/);
    assert.match(landing, /\+ IVA \/ mes/);

    // Lab: el precio publicado es Lab Pro, no el plan gratuito que hoy se usa
    // en /laboratorios. La tarjeta debe decirlo explícitamente.
    assert.match(landing, /badge: 'Lab Pro · en preparación'/);
    assert.match(landing, /Hoy: plan gratuito para laboratorios enlazados a clínicas Chronoa/);
    assert.match(landing, /Lab Pro en preparación: trabajos externos, multi-técnico, materiales y análisis/);
    assert.match(landing, /Lab Pro no se cobra hasta habilitar sus funciones/);
    assert.match(landing, /cta: 'Conocer Chronoa Lab'/);

    // Add-on IA: precio aprobado, pero en preparación/lista de espera.
    assert.match(landing, /Add-on IA: \$5\.000 \+ IVA \/ mes por clínica \(en preparación\)/);
    assert.match(landing, /lista de espera: no se cobra hasta habilitar el piloto/);
    assert.doesNotMatch(landing, /En piloto con cupos limitados para el soft launch/);

    // WhatsApp con número propio: en habilitación, todavía no disponible.
    assert.match(landing, /WhatsApp con tu propio número/);
    assert.match(landing, /En habilitación para el soft launch: aún no está disponible/);
    assert.match(landing, /cargos de conversación de Meta los paga directamente la clínica/);
});

test('landing principal: comparativa y FAQ sin cifras ni promesas retiradas', () => {
    // Costos: ya no se publica un "$10.000" obsoleto ni un precio de
    // competencia sin fuente.
    assert.doesNotMatch(landing, /\$10\.000|\$35\.000\+/);
    assert.match(landing, /Desde \$11\.990/);
    assert.match(landing, /De pago/);
    assert.match(landing, /El costo de otros software varía según plan y cantidad de profesionales/);

    // Importación: Excel/CSV con perfiles; no se vende como migración total.
    assert.doesNotMatch(landing, /Importación desde Dentalink y Clinic Cloud/);
    assert.match(landing, /Importación de pacientes desde Excel\/CSV/);
    assert.match(landing, /el historial clínico anterior no se migra/);
    assert.match(landing, /en validación con exports reales/);

    // Exportación completa de pacientes: en preparación, no prometida.
    assert.doesNotMatch(landing, /Puedes exportar toda tu base de pacientes/);
    assert.match(landing, /La exportación completa de la base de pacientes en un archivo está en preparación/);
    assert.doesNotMatch(landing, /coordinar una entrega/);

    // Firma: firma electrónica simple, no "firmados" a secas.
    assert.doesNotMatch(landing, /consentimientos firmados en pantalla/);
    assert.match(landing, /firma electrónica simple en pantalla \(no es firma avanzada ni documento público\)/);

    // Receta: la app emite un PDF imprimible que no es la receta electrónica
    // oficial; no se dice que "se emite fuera de la app".
    assert.match(landing, /receta electrónica oficial \(MINSAL\)/);
    assert.match(landing, /receta PDF imprimible para uso interno/);
    assert.doesNotMatch(landing, /se emiten fuera de la app/);

    // Capturas: no hay PNGs en public/screenshots, así que no se afirma que
    // los mocks sean "capturas reales de la aplicación corriendo".
    assert.doesNotMatch(landing, /Capturas reales de la aplicación corriendo, no maquetas/);
    assert.match(landing, /mostramos vistas ilustrativas/);
    // El panel del hero usa cifras de demostración y va rotulado como tal.
    assert.match(landing, /Panel de hoy · vista de ejemplo/);
    assert.doesNotMatch(landing, /cero cifras\s+inventadas/);

    // Sin overclaims legales o de IA.
    assert.doesNotMatch(landing, /grado bancario|Propiedad Absoluta|100% precisa|de por vida|gratis por 30 días/i);
});

test('landing principal: footer con dominio .cl, WhatsApp y rutas públicas reales', () => {
    assert.match(landing, /© 2026 Chronoa Solutions · chronoasolutions\.cl/);
    for (const href of [
        '/laboratorios',
        '/calculadora-caries',
        '/calculadora-periodontal',
        '/privacidad',
    ]) {
        assert.ok(landing.includes(`href="${href}"`), `falta enlace ${href}`);
    }
    assert.match(landing, /wa\.me\/56932745439/);
    assert.doesNotMatch(landing, /shiningclouddental|chronoasolutions\.com|chronoa\.cl/);
});

test('landing de Labs: plan gratuito real, Lab Pro $14.990 en preparación y coherente con la principal', () => {
    // Plan gratuito: disponible hoy, sin tarjeta.
    assert.match(labs, /\$0/);
    assert.match(labs, /Plan gratuito · disponible hoy/);
    assert.match(labs, /Sin tarjeta de crédito/);

    // Lab Pro: precio aprobado, + IVA, en preparación y sin cobro.
    assert.match(labs, /\$14\.990/);
    assert.match(labs, /Lab Pro · en preparación/);
    assert.match(labs, /\+ IVA \/ mes/);
    assert.match(labs, /No se cobra hasta habilitar sus funciones/);
    assert.match(labs, /no se cobran hasta habilitarse/);
    assert.doesNotMatch(labs, /\$12\.990|12\.990/);
    // Mismo precio que la tarjeta Lab de la landing principal: si uno cambia,
    // el otro debe cambiar también.
    const precioPrincipal = landing.match(/name: 'Chronoa Lab'[\s\S]{0,200}price: '\$([\d.]+)'/)?.[1];
    assert.equal(precioPrincipal, '14.990');
    assert.match(labs, new RegExp(`\\$${precioPrincipal.replace('.', '\\.')}`));

    // El plan gratuito cubre el trabajo con clínicas Chronoa.
    assert.match(labs, /plan gratuito cubre el trabajo con clínicas Chronoa/);
});

test('landing de Labs: flujo invitado vs cuenta propia, chat y filtros sin promesas fantasma', () => {
    // Portal de trabajos = laboratorio invitado. La cuenta propia no promete
    // recibir órdenes ni estado en línea.
    assert.match(labs, /portal de trabajos para laboratorios invitados por una clínica/);
    assert.match(labs, /Portal de trabajos para laboratorios invitados: órdenes, archivos y chat/);
    assert.match(labs, /El portal de órdenes es el flujo de laboratorio invitado|el portal de órdenes es el flujo de laboratorio invitado/);
    assert.match(labs, /Cuenta propia con resumen de trabajos por clínica/);

    // Chat bidireccional (task-42) y filtros/estado en línea del portal.
    assert.match(labs, /Chat por trabajo/);
    assert.match(labs, /conversación entre la clínica y el laboratorio/);
    assert.match(labs, /La clínica responde desde su pestaña Laboratorio/);
    assert.match(labs, /filtrar por fecha, estado y clínica/);
    assert.match(labs, /estado en línea del laboratorio \(última conexión\)/);

    // Reputación: la evaluación es por enlace activo, no "al cerrar cada trabajo".
    assert.doesNotMatch(labs, /al cerrar cada trabajo|Al cerrar un trabajo/);
    assert.match(labs, /Las clínicas con enlace activo te evalúan/);
    assert.match(labs, /Cuando tienes un enlace activo con una clínica/);

    // Sin promesas retiradas ni overclaims legales.
    assert.doesNotMatch(labs, /datos cifrados|Nunca compartimos información con terceros|trazabilidad completa/);
    assert.doesNotMatch(labs, /Cumplimiento Ley 19\.628|cumpliendo la Ley 19\.628/);
    assert.doesNotMatch(labs, /Trabajos externos \(sin clínica conectada\)|Materiales y stock con trazabilidad|Análisis de ingresos mensuales|Multi-técnico interno/);
    assert.doesNotMatch(labs, /boleta SII|fresado|onboarding autoinvitado/i);
    assert.match(labs, /validación legal está pendiente de revisión del abogado/);
    assert.match(labs, /No se cobra hasta habilitar sus funciones/);

    // Capturas: vistas ilustrativas, no "capturas reales" mientras no existan.
    assert.doesNotMatch(labs, /Capturas reales de la aplicación corriendo, no maquetas/);
    assert.match(labs, /mostramos vistas ilustrativas/);

    // CTAs coherentes con el alta real (invitación/WhatsApp), sin "Empezar
    // gratis" que lleva a un login sin registro de laboratorio.
    assert.doesNotMatch(labs, /Empezar gratis|Unirse gratis/);
    assert.match(labs, /onClick=\{onLoginClick\}[\s\S]{0,240}>[\s\S]{0,40}Iniciar sesión/);
    assert.match(labs, /handleWhatsApp/);
    assert.match(labs, /Iniciar sesión/);

    // Footer: dominio .cl y contacto real (WhatsApp/Gmail del lab), sin buzón inventado.
    assert.match(labs, /© 2026 Chronoa Solutions · chronoasolutions\.cl/);
    assert.match(labs, /contactEmail = "b\.barreracabrera\.dent@gmail\.com"/);
    assert.match(labs, /wa\.me\/\$\{contactWhatsApp\}/);
    assert.doesNotMatch(labs, /@chronoasolutions\.cl|@chronoa\.cl/);
});

test('calculadoras públicas: integración descrita con lo que de verdad precargan y guardan', () => {
    for (const [nombre, src] of [['LandingCariogram', cariogram], ['LandingPRA', pra]]) {
        assert.match(src, /Gratis y sin registro: esta página no guarda datos del paciente/);
        assert.match(src, /Herramienta orientativa de apoyo clínico; no reemplaza el juicio profesional ni constituye diagnóstico/);
        assert.doesNotMatch(src, /100% gratis|sin datos personales/);
        assert.match(src, /href="\/#precio"/);
        assert.match(src, /href="\/privacidad"/);
        assert.doesNotMatch(src, /@chronoasolutions\.cl|@chronoa\.cl/);
    }

    // Cariogram: no existe "compartir"; sí historial en la ficha e impresión/PDF.
    assert.doesNotMatch(cariogram, /comparte el resultado/);
    assert.match(cariogram, /se integra en la ficha del paciente/);
    assert.match(cariogramFlat, /guarda cada evaluación, revisa el historial de riesgo entre visitas/);
    assert.match(cariogramFlat, /imprime o guarda en PDF el resultado con recomendaciones e intervalos de control/);

    // PRA: la precarga es parcial (no PPD ni pérdida ósea, y dientes perdidos
    // se ajusta a mano); no se promete que "los datos del periodontograma se
    // cargan automáticamente".
    assert.doesNotMatch(pra, /Los datos del periodontograma se cargan automáticamente/);
    assert.match(praFlat, /precarga edad, BOP y antecedentes como tabaquismo o diabetes/);
    assert.match(praFlat, /los dientes perdidos, las bolsas residuales y la pérdida ósea se ingresan o ajustan a mano/);
    assert.match(praFlat, /Guarda cada evaluación y muestra el historial de riesgo entre visitas/);
});
