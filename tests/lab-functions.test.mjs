// tests/lab-functions.test.mjs
// ============================================================================
// Funciones de laboratorio (G2/G4):
//  - chat clínica ↔ laboratorio: flags de no leído, legado, tope y preview
//  - filtros del kanban: estado, clínica, fecha (vencidas/hoy/semana/rango) y texto
//  - estado en línea: ventana de heartbeat, etiquetas y presencia por team
//  - PDF de orden de laboratorio: fuente Unicode EMBEBIDA (DejaVu subset),
//    signo − (U+2212), ≥, →, ✓ y acentos extraíbles/copiables
//  - guardas estáticas de las integraciones (LabView/LabDashboard/JobDetailModal)
// ============================================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { inflateSync } from 'node:zlib';

import {
    CHAT_MAX_LENGTH,
    CHAT_MAX_MESSAGES,
    normalizeMessages,
    buildChatMessage,
    appendChatMessage,
    countUnreadForLab,
    countUnreadForClinic,
    hasUnreadForLab,
    hasUnreadForClinic,
    markReadForLab,
    markReadForClinic,
    lastChatMessage,
    chatPreview,
} from '../src/components/lab/labChat.js';
import {
    DEFAULT_LAB_FILTERS,
    LAB_STATUS_COLUMNS,
    normalizeLabStatus,
    labStatusLabel,
    localDateISO,
    labDueDate,
    isLabJobLate,
    filterLabJobs,
    getLabClinicOptions,
    countActiveLabFilters,
    getLabStatusOptions,
} from '../src/components/lab/labFilters.js';
import {
    PRESENCE_WINDOW_MS,
    isOnline,
    relativeLastSeen,
    describePresence,
    findLabMember,
    getLabPresence,
} from '../src/components/lab/labPresence.js';
import {
    normalizePresenceEmail,
    sendPresenceHeartbeat,
} from '../src/components/lab/labPresenceService.js';
import {
    fetchThread,
    markChatRead,
    aggregateUnreadByWork,
    fetchUnreadByWork,
} from '../src/components/lab/labChatService.js';
import { createHash } from 'node:crypto';
import { ordenLaboratorio } from '../src/pdf/documents/labOrder.js';
import { crearDocumento, fecha } from '../src/pdf/layout.js';
import { FUENTE } from '../src/pdf/theme.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

// ---------------------------------------------------------------------------
// 1. Chat clínica ↔ laboratorio
// ---------------------------------------------------------------------------
test('chat: mensajes nuevos nacen con el flag de no leído del receptor', () => {
    const deClinica = buildChatMessage('clinic', '  ¿Cómo va el trabajo?  ', 1_700_000_000_000);
    assert.equal(deClinica.from, 'clinic');
    assert.equal(deClinica.text, '¿Cómo va el trabajo?');
    assert.equal(deClinica.readLab, false, 'la clínica escribe → el lab aún no lo lee');
    assert.equal(deClinica.readClinic, true, 'quien escribe ya leyó lo suyo');
    assert.equal(deClinica.at, new Date(1_700_000_000_000).toISOString());
    assert.match(deClinica.id, /^m_1700000000000_/);

    const deLab = buildChatMessage('lab', 'Listo para despacho', 1_700_000_001_000);
    assert.equal(deLab.from, 'lab');
    assert.equal(deLab.readLab, true);
    assert.equal(deLab.readClinic, false, 'el lab escribe → la clínica aún no lo lee');

    assert.equal(buildChatMessage('clinic', '   ', 1), null);
    assert.equal(buildChatMessage('otro', 'hola', 1), null);
    assert.equal(buildChatMessage('lab', null, 1), null);
    assert.equal(buildChatMessage('lab', 'x'.repeat(CHAT_MAX_LENGTH + 50), 1).text.length, CHAT_MAX_LENGTH);
});

test('chat: no leídos por lado, marcar leído y no mutar la entrada', () => {
    const hilo = [
        buildChatMessage('clinic', '¿Avance?', 1000),
        buildChatMessage('lab', 'En cerámica', 2000),
        buildChatMessage('clinic', 'Gracias', 3000),
    ];
    const copia = JSON.stringify(hilo);
    assert.equal(countUnreadForLab(hilo), 2);
    assert.equal(countUnreadForClinic(hilo), 1);
    assert.equal(hasUnreadForLab(hilo), true);
    assert.equal(hasUnreadForClinic(hilo), true);

    const leidoPorLab = markReadForLab(hilo);
    assert.equal(countUnreadForLab(leidoPorLab), 0);
    assert.equal(countUnreadForClinic(leidoPorLab), 1, 'marcar para el lab no marca para la clínica');
    assert.equal(JSON.stringify(hilo), copia, 'markRead no muta el arreglo original');

    const leidoPorClinica = markReadForClinic(hilo);
    assert.equal(countUnreadForClinic(leidoPorClinica), 0);
    assert.equal(countUnreadForLab(leidoPorClinica), 2, 'marcar para la clínica no marca para el lab');
    assert.equal(JSON.stringify(hilo), copia);
});

test('chat: legado — lab sin readClinic cuenta como leído; clínica sin readLab cuenta como no leído por el lab', () => {
    // Bug QA: un mensaje histórico del lab (sin readClinic) NO debe generar badge en la clínica.
    const historicoLab = [{ id: 'm1', from: 'lab', text: 'Hola, trabajo listo', at: '2026-12-19T10:00:00Z', readLab: true }];
    assert.equal(countUnreadForClinic(historicoLab), 0);
    assert.equal(hasUnreadForClinic(historicoLab), false);
    assert.equal(normalizeMessages(historicoLab)[0].readClinic, true);

    // Los históricos de clínica sin readLab sí siguen pendientes para el lab (comportamiento previo).
    const historicoClinica = [{ id: 'm2', from: 'clinic', text: 'Hola', at: '2026-12-19T10:00:00Z' }];
    assert.equal(countUnreadForLab(historicoClinica), 1);

    // Un mensaje nuevo del lab sí lleva readClinic:false y cuenta hasta que la clínica lo abra.
    const nuevoLab = buildChatMessage('lab', 'Nuevo', 5000);
    assert.equal(countUnreadForClinic([...historicoLab, nuevoLab]), 1);
    assert.equal(countUnreadForClinic(markReadForClinic([...historicoLab, nuevoLab])), 0);
});

test('chat: append normaliza, recorta al máximo y conserva el último mensaje', () => {
    let hilo = [];
    for (let i = 0; i < CHAT_MAX_MESSAGES + 7; i++) {
        hilo = appendChatMessage(hilo, buildChatMessage(i % 2 ? 'lab' : 'clinic', `msg-${i}`, 10_000 + i));
    }
    assert.equal(hilo.length, CHAT_MAX_MESSAGES);
    assert.equal(hilo[hilo.length - 1].text, `msg-${CHAT_MAX_MESSAGES + 6}`);
    assert.equal(hilo[0].text, 'msg-7');

    assert.deepEqual(normalizeMessages(null), []);
    assert.deepEqual(normalizeMessages('no-array'), []);
    assert.deepEqual(normalizeMessages([null, 3, { text: '  ' }, { from: 'clinic', text: ' ok ' }]).length, 1);
    assert.equal(normalizeMessages([{ from: 'clinic', text: 'ok' }])[0].from, 'clinic');

    const uno = appendChatMessage([], { from: 'clinic', text: 'hola', at: '2026-12-20T10:00:00Z' });
    assert.equal(uno.length, 1);
    assert.equal(uno[0].readLab, false);
    assert.equal(appendChatMessage(uno, { from: 'clinic', text: '   ' }).length, 1, 'no agrega mensajes vacíos');
});

test('chat: preview y último mensaje para badges/notificaciones', () => {
    assert.equal(lastChatMessage([]), null);
    assert.equal(chatPreview([]), '');
    const hilo = [buildChatMessage('clinic', 'Hola', 1000), buildChatMessage('lab', 'Linea uno\nlinea dos con texto largo', 2000)];
    assert.equal(lastChatMessage(hilo).text, 'Linea uno\nlinea dos con texto largo');
    assert.equal(chatPreview(hilo, 20), 'Linea uno linea dos…');
    assert.equal(chatPreview(hilo, 200), 'Linea uno linea dos con texto largo');
});

// ---------------------------------------------------------------------------
// 2. Filtros del kanban (fecha / estado / clínica / texto)
// ---------------------------------------------------------------------------
const AHORA = new Date(2026, 11, 20, 12, 0, 0); // domingo 20-dic-2026, hora local

const TRABAJOS = [
    { id: 'a', patientName: 'Ana Pérez', workType: 'Corona zirconio', tooth: '16', admin_email: 'clinica-a@x.cl', lab_email: 'lab@x.cl', status: 'recibido', expectedDate: '2026-12-18', data: { status: 'recibido' } },
    { id: 'b', patientName: 'Bruno Soto', workType: 'Carilla', tooth: '11', admin_email: 'clinica-b@x.cl', lab_email: 'lab@x.cl', status: 'cad_cam', expectedDate: '2026-12-20', data: { status: 'cad_cam' } },
    { id: 'c', patientName: 'Carla Díaz', workType: 'Prótesis removible', tooth: '24,25', admin_email: 'clinica-a@x.cl', lab_email: 'lab@x.cl', status: 'listo', expectedDate: '2026-12-24', data: { status: 'listo' } },
    { id: 'd', patientName: 'Diego Ruiz', workType: 'Corona', tooth: '26', admin_email: 'clinica-b@x.cl', lab_email: 'lab@x.cl', status: 'despachado', expectedDate: '2026-12-10', data: { status: 'despachado' } },
    { id: 'e', patientName: 'Elena Rojas', workType: 'Corona', tooth: '36', admin_email: 'clinica-a@x.cl', lab_email: 'lab@x.cl', status: 'despachado', expectedDate: '2026-12-27', data: { status: 'despachado' } },
    { id: 'f', patientName: 'Felipe Mora', workType: 'Férula', tooth: '—', admin_email: 'clinica-c@x.cl', lab_email: 'lab@x.cl', status: 'enviado', expectedDate: '2026-12-28', data: { status: 'enviado' } },
    { id: 'g', patientName: 'Gabriela Paz', workType: 'Corona', tooth: '46', admin_email: 'clinica-a@x.cl', lab_email: 'lab@x.cl', status: 'cad_cam', expectedDate: '2027-01-15', data: { status: 'cad_cam' } },
];

const ids = (filtros, now = AHORA) => filterLabJobs(TRABAJOS, filtros, now).map(j => j.id);

test('filtros: estado normalizado y buckets del kanban', () => {
    assert.deepEqual(LAB_STATUS_COLUMNS.map(c => c.id), ['recibido', 'cad_cam', 'ceramica', 'listo', 'despachado']);
    assert.equal(normalizeLabStatus('sent'), 'recibido');
    assert.equal(normalizeLabStatus('enviado'), 'recibido');
    assert.equal(normalizeLabStatus('received'), 'recibido');
    assert.equal(normalizeLabStatus('cad_cam'), 'cad_cam');
    assert.equal(normalizeLabStatus(undefined), 'recibido');
    assert.equal(normalizeLabStatus('raro'), 'recibido');
    assert.equal(labStatusLabel('cad_cam'), 'Diseño & Fresado');
    assert.equal(labStatusLabel('sent'), 'Nuevos / Recibidos');
    assert.equal(getLabStatusOptions()[0].id, 'all');

    assert.deepEqual(ids(DEFAULT_LAB_FILTERS), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    assert.deepEqual(ids({ status: 'cad_cam' }), ['b', 'g']);
    assert.deepEqual(ids({ status: 'recibido' }), ['a', 'f'], "'sent'/'enviado' caen en recibido");
    assert.deepEqual(ids({ status: 'listo' }), ['c']);
});

test('filtros: clínica y búsqueda por texto (multi-token)', () => {
    assert.deepEqual(ids({ clinic: 'clinica-a@x.cl' }), ['a', 'c', 'e', 'g']);
    assert.deepEqual(ids({ clinic: 'clinica-b@x.cl' }), ['b', 'd']);
    assert.deepEqual(ids({ clinic: 'clinica-c@x.cl' }), ['f']);
    assert.deepEqual(ids({ clinic: 'no-existe@x.cl' }), []);

    assert.deepEqual(ids({ search: 'corona' }), ['a', 'd', 'e', 'g'], 'busca en tipo de trabajo');
    assert.deepEqual(ids({ search: 'ana zirconio' }), ['a'], 'todos los tokens deben aparecer');
    assert.deepEqual(ids({ search: '  ' }), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    assert.deepEqual(ids({ search: 'paciente-inexistente' }), []);
    assert.deepEqual(ids({ clinic: 'clinica-a@x.cl', status: 'cad_cam' }), ['g']);
});

test('filtros: fecha de entrega — vencidas, hoy, próximos 7 días y rango', () => {
    assert.deepEqual(ids({ date: 'overdue' }), ['a'], 'solo no despachados con entrega pasada');
    assert.deepEqual(ids({ date: 'today' }), ['b']);
    assert.deepEqual(ids({ date: 'week' }), ['b', 'c', 'e'], 'hoy .. hoy+7 inclusive (f entrega el 28, fuera de rango)');
    assert.deepEqual(ids({ date: 'custom', from: '2026-12-19', to: '2026-12-24' }), ['b', 'c']);
    assert.deepEqual(ids({ date: 'custom', from: '2026-12-20' }), ['b', 'c', 'e', 'f', 'g']);
    assert.deepEqual(ids({ date: 'custom', to: '2026-12-18' }), ['a', 'd']);
    assert.deepEqual(ids({ date: 'week', clinic: 'clinica-a@x.cl' }), ['c', 'e']);
    assert.deepEqual(ids({ date: 'today', status: 'listo' }), []);
});

test('filtros: vencimiento, fechas locales, opciones de clínica y filtros activos', () => {
    assert.equal(isLabJobLate(TRABAJOS[0], AHORA), true);
    assert.equal(isLabJobLate(TRABAJOS[1], AHORA), false);
    assert.equal(isLabJobLate(TRABAJOS[3], AHORA), false, 'despachado nunca figura atrasado');
    assert.equal(isLabJobLate({ expectedDate: '2026-12-19', status: 'listo' }, AHORA), true);
    assert.equal(isLabJobLate({ expectedDate: '' }, AHORA), false);

    assert.equal(localDateISO(AHORA), '2026-12-20');
    assert.equal(labDueDate({ expectedDate: '2026-12-24' }), '2026-12-24');
    assert.equal(labDueDate({ expectedDate: '2026-12-24T15:00:00.000Z' }), '2026-12-24');
    assert.equal(labDueDate({ expectedDate: '' }), '');

    assert.deepEqual(getLabClinicOptions(TRABAJOS), ['clinica-a@x.cl', 'clinica-b@x.cl', 'clinica-c@x.cl']);
    assert.deepEqual(getLabClinicOptions([]), []);

    assert.equal(countActiveLabFilters(DEFAULT_LAB_FILTERS), 0);
    assert.equal(countActiveLabFilters({ status: 'listo' }), 1);
    assert.equal(countActiveLabFilters({ ...DEFAULT_LAB_FILTERS, status: 'listo', clinic: 'clinica-a@x.cl', date: 'week', search: 'corona' }), 4);
    assert.equal(countActiveLabFilters({ search: '   ' }), 0);
});

// ---------------------------------------------------------------------------
// 3. Estado en línea (heartbeat sobre team.data.last_seen)
// ---------------------------------------------------------------------------
test('presencia: ventana de 2 minutos, tolerancia de reloj y etiquetas', () => {
    const now = Date.parse('2026-12-20T12:00:00.000Z');
    const iso = (deltaMs) => new Date(now - deltaMs).toISOString();

    assert.equal(PRESENCE_WINDOW_MS, 2 * 60 * 1000);
    assert.equal(isOnline(iso(0), now), true);
    assert.equal(isOnline(iso(PRESENCE_WINDOW_MS - 1000), now), true);
    assert.equal(isOnline(iso(PRESENCE_WINDOW_MS + 1000), now), false);
    assert.equal(isOnline(iso(-30_000), now), true, 'reloj del lab ligeramente adelantado');
    assert.equal(isOnline(iso(-5 * 60_000), now), false, 'fecha futura absurda no es "en línea"');
    assert.equal(isOnline(null, now), false);
    assert.equal(isOnline('no-es-fecha', now), false);

    assert.deepEqual(describePresence(iso(30_000), now), { online: true, label: 'En línea', lastSeen: iso(30_000) });
    assert.equal(describePresence(iso(5 * 60_000), now).online, false);
    assert.equal(describePresence(iso(5 * 60_000), now).label, 'Última conexión hace 5 min');
    assert.equal(relativeLastSeen(iso(20_000), now), 'hace instantes');
    assert.equal(relativeLastSeen(iso(42 * 60_000), now), 'hace 42 min');
    assert.equal(relativeLastSeen(iso(3 * 3600_000), now), 'hace 3 h');
    assert.equal(relativeLastSeen(null, now), '');
    assert.deepEqual(describePresence(null, now), { online: false, label: 'Sin conexión registrada', lastSeen: null });
});

test('presencia: team aplanado de LabView (última conexión, offline y sin señal)', () => {
    const now = Date.parse('2026-12-20T12:00:00.000Z');
    const team = [
        { id: 'u1', name: 'Dra. Uno', email: 'doc@x.cl', role: 'admin' },
        { id: 't1', name: 'Lab Norte', email: 'Lab@Norte.cl', role: 'lab', last_seen: new Date(now - 30_000).toISOString() },
        { id: 't2', name: 'Lab Sur', email: 'sur@lab.cl', role: 'lab', last_seen: new Date(now - 20 * 60_000).toISOString() },
        { id: 't3', name: 'Lab Viejo', email: 'viejo@lab.cl', role: 'lab' },
    ];

    assert.equal(findLabMember(team, 'lab@norte.cl')?.id, 't1', 'email sin distinguir mayúsculas');
    assert.equal(findLabMember(team, 'nadie@x.cl'), null);
    assert.equal(findLabMember(null, 'x'), null);

    const online = getLabPresence(team, 'lab@norte.cl', now);
    assert.deepEqual({ known: online.known, online: online.online, label: online.label }, { known: true, online: true, label: 'En línea' });

    const offline = getLabPresence(team, 'sur@lab.cl', now);
    assert.equal(offline.known, true);
    assert.equal(offline.online, false);
    assert.equal(offline.label, 'Última conexión hace 20 min');

    const sinLatido = getLabPresence(team, 'viejo@lab.cl', now);
    assert.equal(sinLatido.known, true);
    assert.equal(sinLatido.online, false);
    assert.equal(sinLatido.label, 'Sin conexión registrada');

    const tenant = getLabPresence(team, 'tenant@lab.cl', now);
    assert.equal(tenant.known, false, 'lab tenant sin fila en team no tiene señal visible');
    assert.equal(getLabPresence([], 'x@y.cl', now).known, false);

    assert.equal(normalizePresenceEmail('  Lab@Norte.CL '), 'lab@norte.cl');
    assert.equal(normalizePresenceEmail(null), '');
});

// ---------------------------------------------------------------------------
// 4. PDF de lab: fuente Unicode embebida y glifos correctos
// ---------------------------------------------------------------------------
function streamsDelPdf(bytes) {
    const raw = bytes.toString('latin1');
    const out = [];
    let idx = 0;
    while ((idx = raw.indexOf('stream', idx)) !== -1) {
        let start = idx + 'stream'.length;
        if (raw[start] === '\r') start++;
        if (raw[start] === '\n') start++;
        const end = raw.indexOf('endstream', start);
        if (end === -1) break;
        try {
            out.push(inflateSync(bytes.subarray(start, end)).toString('latin1'));
        } catch {
            /* stream sin FlateDecode o no comprimido: no interesa para el test */
        }
        idx = end + 'endstream'.length;
    }
    return out;
}

test('PDF lab: DejaVu Sans embebida (Type0 + FontFile2 + ToUnicode) y signo − correcto', () => {
    assert.equal(FUENTE, 'helvetica', 'el resto de los PDFs conserva Helvetica/WinAnsi');

    const { doc } = ordenLaboratorio({
        formato: 'a4',
        config: { name: 'Clínica Prueba', rut: '76.123.456-7', address: 'Av. Siempre Viva 742', phone: '+56 9 1234 5678', email: 'clinica@example.cl' },
        paciente: { personal: { legalName: 'Juan Pérez Muñoz', rut: '12.345.678-9', birthDate: '1980-05-04' } },
        trabajo: {
            workType: 'Corona zirconio − oclusal',
            tooth: '16, 17',
            labName: 'Lab Prueba',
            sendDate: '2026-12-20',
            expectedDate: '2026-12-27',
            shade: 'A2',
            notes: 'Ajustar margen −0,5 mm; desgaste ≥ 2 mm. Flecha → mesial. ✓ controlar oclusión.',
        },
        folio: 'LABO-20261220-TEST',
    });

    assert.equal(doc.getFont().fontName, 'ChronoaSans', 'la orden usa la familia embebida');

    const bytes = Buffer.from(doc.output('arraybuffer'));
    const raw = bytes.toString('latin1');
    assert.ok(bytes.length > 20_000, 'PDF con fuente incrustada no es un cascarón');
    assert.match(raw, /\/BaseFont\s*\/ChronoaSans/);
    assert.match(raw, /\/Subtype\s*\/Type0/);
    assert.match(raw, /\/FontFile2/);
    assert.match(raw, /\/ToUnicode/);
    assert.match(raw, /\/Identity-H/);

    const streams = streamsDelPdf(bytes);
    const toUnicode = streams.filter(s => s.includes('beginbfchar'));
    assert.ok(toUnicode.length >= 1, 'hay al menos un CMap ToUnicode');
    const todos = toUnicode.join('\n');
    for (const cp of ['2212', '2265', '2192', '2713', '00e9', '00f1', '00b7']) {
        assert.ok(todos.includes(`<${cp}>`), `ToUnicode incluye U+${cp}`);
    }

    // Contenido de página: el glifo mapeado a U+2212 se usa realmente en un Tj.
    const contenido = streams.filter(s => s.includes('Tj') || s.includes('TJ')).join('\n');
    assert.ok(contenido.length > 0, 'hay content stream con texto');
    for (const cp of ['2212', '2265', '2192', '2713']) {
        const m = todos.match(new RegExp(`<([0-9a-f]{4})><${cp}>`));
        assert.ok(m, `glifo para U+${cp}`);
        assert.ok(contenido.includes(m[1]), `el glifo de U+${cp} (${m[1]}) aparece en el contenido`);
    }
    // El nombre del paciente con acentos viaja por el mismo mapa Unicode.
    assert.ok(todos.includes('<00e9>') && todos.includes('<00f1>'));
});

test('PDF lab: caso mínimo sin notas ni paciente no rompe y sigue embebiendo fuente', () => {
    const { doc } = ordenLaboratorio({
        formato: 'carta',
        config: { name: 'Clínica Mínima' },
        paciente: null,
        trabajo: { workType: 'Provisional', labName: 'Lab X' },
        folio: 'LABO-20261220-MIN',
    });
    const bytes = Buffer.from(doc.output('arraybuffer'));
    const raw = bytes.toString('latin1');
    assert.match(raw, /\/BaseFont\s*\/ChronoaSans/);
    assert.match(raw, /\/FontFile2/);
    assert.equal(doc.getFont().fontName, 'ChronoaSans');
});

test('PDF: los documentos que no son de laboratorio NO registran la fuente embebida', () => {
    const { doc } = crearDocumento({ formato: 'a4' });
    assert.equal(doc.getFont().fontName, 'helvetica');
    assert.equal(doc.__fuenteDocumento, undefined);
});

test('PDF lab: las fechas sin hora (envío, entrega, nacimiento) no se corren un día por UTC', () => {
    // Regresión detectada al renderizar la orden: new Date('2026-12-20') es medianoche UTC
    // y en Chile imprimía 19-12-2026. Las fechas clínicas son locales.
    assert.equal(fecha('2026-12-20'), '20-12-2026');
    assert.equal(fecha('2026-12-27'), '27-12-2026');
    assert.equal(fecha('1985-07-14'), '14-07-1985');
    assert.equal(fecha('2026-01-01'), '01-01-2026');
    assert.equal(fecha('no-es-fecha'), '—');
});

// ---------------------------------------------------------------------------
// 5. Guardas estáticas de integración (G2/G4 + retiro de overclaims)
// ---------------------------------------------------------------------------
test('LabFileGallery: se retiró el badge "Ley 19.628" y queda el aviso de acceso seguro', () => {
    const galeria = read('src/components/lab/LabFileGallery.jsx');
    assert.doesNotMatch(galeria, /Ley\s*19\.628/);
    assert.match(galeria, /Acceso seguro · URLs firmadas/);
    assert.doesNotMatch(galeria, /^(<<<<<<<|>>>>>>>|=======)$/m, 'sin marcadores de conflicto');
});

test('Chat bidireccional: la clínica lee/escribe (LabView + modal) y el lab usa el hilo compartido', () => {
    const view = read('src/components/LabView.jsx');
    assert.match(view, /import ClinicLabChatModal from '\.\/lab\/ClinicLabChatModal'/);
    assert.match(view, /import LabChatButton from '\.\/lab\/LabChatButton'/);
    assert.match(view, /import LabPresenceBadge from '\.\/lab\/LabPresenceBadge'/);
    assert.match(view, /markChatRead\(supabase, work\.id, 'clinic'\)/);
    assert.match(view, /countUnreadForClinic\(/);
    assert.match(view, /<LabChatButton[\s\S]{0,120}openChat\(work\)/);
    assert.match(view, /<ClinicLabChatModal[\s\S]{0,400}onMessagesChange=\{updateWorkMessages\}/);

    const modal = read('src/components/lab/ClinicLabChatModal.jsx');
    assert.match(modal, /sendChatMessage\(supabase, work\.id, 'clinic', texto\)/);
    assert.match(modal, /viewer="clinic"/);
    assert.match(modal, /onMessagesChange\?\.\(work\.id, res\.messages\)/);

    const detalle = read('src/components/lab/JobDetailModal.jsx');
    assert.match(detalle, /import LabChatThread from '\.\/LabChatThread\.jsx'/);
    assert.match(detalle, /sendChatMessage\(supabase, job\.id, 'lab', text\)/);
    assert.match(detalle, /markChatRead\(supabase, job\.id, 'lab'\)/);
    assert.match(detalle, /viewer="lab"/);
    assert.doesNotMatch(detalle, /buildChatMessage/, 'ya no hay helper local duplicado');

    const servicio = read('src/components/lab/labChatService.js');
    assert.match(servicio, /\.from\('lab_messages'\)/, 'el hilo vive en la tabla lab_messages (P2-2)');
    assert.match(servicio, /lab_chat_mark_read/, 'marcar-leído por RPC acotada');
    assert.match(servicio, /aggregateUnreadByWork/, 'badge agregado de no leídos');
    assert.match(servicio, /subscribeLabMessages/, 'suscripción realtime postgres_changes');
    assert.match(servicio, /from: 'clinic' \| 'lab'/);
    assert.match(servicio, /fetchLegacyThread/, 'fallback de lectura al JSONB legacy');
});

test('Kanban: filtros por fecha/estado/clínica + heartbeat de presencia en LabDashboard', () => {
    const dash = read('src/components/LabDashboard.jsx');
    assert.match(dash, /import LabKanbanFilters from '\.\/lab\/LabKanbanFilters'/);
    assert.match(dash, /import \{ DEFAULT_LAB_FILTERS, filterLabJobs \} from '\.\/lab\/labFilters\.js'/);
    assert.match(dash, /import \{ useLabPresence \} from '\.\/lab\/useLabPresence\.js'/);
    assert.match(dash, /useLabPresence\(supabase, session\?\.user\?\.email\)/);
    assert.match(dash, /const filteredJobs = useMemo\(\(\) => filterLabJobs\(jobs, filters\), \[jobs, filters\]\)/);
    assert.match(dash, /const columnJobs = filteredJobs\.filter\(/);
    assert.match(dash, /<LabKanbanFilters[\s\S]{0,300}onChange=\{setFilters\}/);

    const filtros = read('src/components/lab/LabKanbanFilters.jsx');
    for (const etiqueta of ['Todas las clínicas', 'Limpiar filtros']) {
        assert.ok(filtros.includes(etiqueta), `la barra de filtros incluye "${etiqueta}"`);
    }
    assert.match(filtros, /LAB_DATE_PRESETS\.map/);
    assert.match(filtros, /getLabStatusOptions\(\)\.map|estados\.map/);
    assert.match(filtros, /type="date"/, 'rango personalizado con fechas desde/hasta');
    const defs = read('src/components/lab/labFilters.js');
    for (const etiqueta of ['Todas las fechas', 'Vencidas', 'Entregan hoy', 'Próximos 7 días', 'Rango de fechas…', 'Todos los estados']) {
        assert.ok(defs.includes(etiqueta), `las opciones de filtro incluyen "${etiqueta}"`);
    }
});

test('Lab Pro: sin checkout roto ni placeholder; precio $14.990 + IVA/mes y "en preparación"', () => {
    const banner = read('src/components/lab/LabSubscriptionBanner.jsx');
    assert.doesNotMatch(banner, /LAB_PRO_PLAN_ID/);
    assert.doesNotMatch(banner, /VITE_MP_LAB_PLAN_URL/);
    assert.doesNotMatch(banner, /Upgrade a Pro/);
    assert.doesNotMatch(banner, /mercadopago\.cl\/subscriptions/);
    assert.ok(banner.includes('$14.990 + IVA/mes'));
    assert.match(banner, /en preparación/i);
    assert.match(banner, /no se cobran hasta habilitarse/i);
    assert.match(banner, /wa\.me\/56932745439/);
    assert.match(banner, /Consultar por WhatsApp/);

    const shell = read('src/components/lab/LabShell.jsx');
    assert.doesNotMatch(shell, /startLabProCheckout/);
    assert.doesNotMatch(shell, /saas-subscribe/);
    assert.doesNotMatch(shell, /CreditCard/);
    assert.ok(shell.includes('$14.990 CLP / mes + IVA'));
    assert.match(shell, /Próximamente/);
    assert.match(shell, /wa\.me\/56932745439/);
    assert.match(shell, /no se cobra/i);
});

test('PDF lab: el resto de los documentos no cambia de fuente y la orden registra la embebida', () => {
    const labOrder = read('src/pdf/documents/labOrder.js');
    assert.match(labOrder, /registrarFuenteLab\(doc\)/);
    assert.match(labOrder, /font: fuenteActiva\(doc\)/);
    assert.doesNotMatch(labOrder, /font:\s*FUENTE/);
    const layout = read('src/pdf/layout.js');
    assert.match(layout, /doc\.setFont\(fuenteActiva\(doc\), estilo\)/);
    const fuentes = read('src/pdf/fonts/labFont.js');
    assert.match(fuentes, /LAB_FONT_FAMILY = 'ChronoaSans'/);
    assert.match(fuentes, /doc\.addFont\(ARCHIVO_REGULAR, LAB_FONT_FAMILY, 'normal'\)/);
    assert.match(fuentes, /doc\.addFont\(ARCHIVO_BOLD, LAB_FONT_FAMILY, 'bold'\)/);
    const data = read('src/pdf/fonts/labFontData.js');
    assert.ok(data.length > 300_000, 'fuente subset embebida como base64');
    assert.match(read('src/pdf/fonts/LICENSE-DejaVu.txt'), /DejaVu/);
});

// ---------------------------------------------------------------------------
// 6. P2-2 — chat sobre la tabla lab_messages: backfill, fallback, agregado,
//    presencia del tenant y contrato de la RPC mark-read
// ---------------------------------------------------------------------------
// PostgREST mínimo en memoria: cubre las cadenas exactas que usa
// labChatService y labPresenceService (select/update + eq/is/in/order/limit,
// maybeSingle y rpc thenable). Suficiente para probar el COMPORTAMIENTO del
// servicio sin red ni Supabase real.
function fakeSupabase({ tables = {}, rpcImpl = null, forceError = {} } = {}) {
    const log = [];

    const filtra = (rows, filters) => rows.filter((r) => filters.every(({ col, op, val }) => {
        if (col.includes('->>')) {
            const key = col.split('->>')[1].trim();
            return String((r.data || {})[key] ?? '') === String(val);
        }
        if (op === 'eq') return r[col] === val;
        if (op === 'is') return (r[col] ?? null) === val;
        if (op === 'in') return val.includes(r[col]);
        return true;
    }));

    const run = (q) => {
        log.push(q);
        if (q.kind === 'rpc') {
            if (rpcImpl) return rpcImpl(q.rpcArgs);
            return { data: null, error: { code: '42883', message: 'function lab_chat_mark_read does not exist' } };
        }
        if (forceError[q.table]) return { data: null, error: forceError[q.table] };
        const rows = tables[q.table] || [];
        if (q.action === 'update') {
            let n = 0;
            for (const r of rows) {
                if (!filtra([r], q.filters).length) continue;
                if (q.payload && Object.prototype.hasOwnProperty.call(q.payload, 'data')) {
                    r.data = { ...(r.data || {}), ...q.payload.data };
                } else {
                    Object.assign(r, q.payload || {});
                }
                n++;
            }
            return { data: null, error: null };
        }
        const visibles = filtra(rows, q.filters).map(r => ({ ...r, data: { ...(r.data || {}) } }));
        return { data: q.single ? (visibles[0] || null) : visibles, error: null };
    };

    const builder = (state) => {
        const q = { action: 'select', filters: [], ...state };
        const b = {
            select: (cols) => { q.cols = cols; return b; },
            eq: (col, val) => { q.filters.push({ col, op: 'eq', val }); return b; },
            is: (col, val) => { q.filters.push({ col, op: 'is', val }); return b; },
            in: (col, vals) => { q.filters.push({ col, op: 'in', val: vals }); return b; },
            order: () => b,
            limit: () => b,
            update: (payload) => { q.action = 'update'; q.payload = payload; return b; },
            insert: (payload) => { q.action = 'insert'; q.payload = payload; return b; },
            maybeSingle: () => { q.single = true; return b; },
            then: (res, rej) => { try { res(run(q)); } catch (e) { rej(e); } },
        };
        return b;
    };

    return {
        log,
        tables,
        from: (table) => builder({ table }),
        rpc: (name, args) => builder({ table: name, kind: 'rpc', rpcArgs: args }),
    };
}

test('chat P2-2: fetchThread lee la tabla y cae al JSONB legacy (sin filas o migración pendiente)', async () => {
    // (a) Tabla con filas → mapeadas al hilo de la UI, legacy=false.
    const conTabla = fakeSupabase({
        tables: {
            lab_messages: [
                { id: 'u1', lab_work_id: 'w1', sender_role: 'clinic', sender_email: 'a@x.cl', body: '¿Listo?', read_clinic: true, read_lab: false, created_at: '2026-12-20T10:00:00Z' },
                { id: 'u2', lab_work_id: 'w1', sender_role: 'lab', sender_email: 'lab@x.cl', body: 'En cerámica', read_clinic: false, read_lab: true, created_at: '2026-12-20T11:00:00Z' },
                { id: 'u3', lab_work_id: 'w1', sender_role: 'lab', sender_email: 'lab@x.cl', body: '   ', read_clinic: false, read_lab: true, created_at: '2026-12-20T12:00:00Z' },
            ],
            lab_works: [{ id: 'w1', data: { messages: [{ id: 'm0', from: 'lab', text: 'VIEJO' }] } }],
        },
    });
    const conFilas = await fetchThread(conTabla, 'w1');
    assert.equal(conFilas.ok, true);
    assert.equal(conFilas.legacy, false);
    assert.equal(conFilas.messages.length, 2, 'los mensajes vacíos se descartan');
    assert.deepEqual(conFilas.messages[0], { id: 'u1', from: 'clinic', text: '¿Listo?', at: '2026-12-20T10:00:00Z', readLab: false, readClinic: true });
    assert.equal(conFilas.messages[1].readClinic, false, 'mensaje del lab sin leer por la clínica');

    // (b) Tabla sin filas para el trabajo → respaldo de lectura JSONB.
    const sinFilas = fakeSupabase({
        tables: { lab_messages: [], lab_works: [{ id: 'w2', data: { messages: [{ id: 'm1', from: 'lab', text: 'Legacy' }] } }] },
    });
    const legacy1 = await fetchThread(sinFilas, 'w2');
    assert.equal(legacy1.ok, true);
    assert.equal(legacy1.legacy, true);
    assert.equal(legacy1.messages[0].text, 'Legacy');

    // (c) Migración pendiente (42P01) → fallback legacy directo.
    const pendiente = fakeSupabase({
        forceError: { lab_messages: { code: '42P01', message: 'relation "lab_messages" does not exist' } },
        tables: { lab_works: [{ id: 'w3', data: { messages: [{ id: 'm2', from: 'clinic', text: 'Hola' }] } }] },
    });
    const legacy2 = await fetchThread(pendiente, 'w3');
    assert.equal(legacy2.legacy, true);
    assert.equal(legacy2.messages.length, 1);

    assert.equal((await fetchThread(null, 'w1')).ok, false);
});

test('chat P2-2: backfill idempotente — la clave determinista no duplica en doble corrida y el JSONB queda intacto', () => {
    const migracion = read('supabase/migrations/20261221110000_lab_messages.sql');
    // Clave determinista + ON CONFLICT DO NOTHING: re-ejecutar no duplica.
    assert.match(migracion, /UNIQUE \(lab_work_id, created_at, sender_email, body_digest\)/);
    assert.match(migracion, /ON CONFLICT \(lab_work_id, created_at, sender_email, body_digest\) DO NOTHING/);
    // El backfill NO toca lab_works: ni UPDATE ni DELETE (respaldo de lectura).
    assert.doesNotMatch(migracion, /UPDATE\s+public\.lab_works/);
    assert.doesNotMatch(migracion, /DELETE\s+FROM\s+public\.lab_works/);
    assert.match(migracion, /set_config\('app\.lab_messages_backfill', 'on', true\)/, 'los flags legacy pasan por el GUC');

    // Simulación (en JS, mismas reglas del SQL): dos corridas sobre el mismo
    // JSONB producen EXACTAMENTE el mismo conjunto de claves → sin duplicados.
    const clave = (row) => `${row.lab_work_id}|${row.created_at}|${row.sender_email}|${createHash('md5').update(row.body).digest('hex')}`;
    const jsonb = [
        { from: 'clinic', text: '¿Listo?', at: '2026-12-20T10:00:00Z', readLab: false },
        { from: 'lab', text: 'En cerámica', at: '2026-12-20T11:00:00Z' },
        { from: 'clinic', text: 'Gracias', at: '2026-12-20T12:00:00Z', readLab: true },
    ];
    const corrida = () => {
        const filas = new Map();
        for (const m of jsonb) {
            const from = m.from === 'clinic' ? 'clinic' : 'lab';
            filas.set(clave({
                lab_work_id: 'w1',
                created_at: (m.at || '2026-12-20T00:00:00Z'),
                sender_email: from === 'clinic' ? 'admin@x.cl' : 'lab@x.cl',
                body: String(m.text || ''),
            }), {
                sender_role: from,
                read_clinic: from === 'clinic' ? true : (m.readClinic !== undefined ? m.readClinic === true : true),
                read_lab: from === 'clinic' ? (m.readLab === true) : true,
            });
        }
        return filas;
    };
    const primera = corrida();
    const segunda = corrida();
    assert.equal(primera.size, 3);
    assert.deepEqual([...segunda.keys()], [...primera.keys()], 'doble corrida: mismas claves, sin duplicados');
    assert.deepEqual([...segunda.values()], [...primera.values()], 'mismos flags de lectura en ambas corridas');
});

test('chat P2-2: unread agregado — aggregateUnreadByWork y fetchUnreadByWork por viewer', async () => {
    const filas = [
        { lab_work_id: 'w1', sender_role: 'clinic', read_lab: false, lab_email: 'lab@x.cl', admin_email: 'admin@x.cl' },
        { lab_work_id: 'w1', sender_role: 'clinic', read_lab: true, lab_email: 'lab@x.cl', admin_email: 'admin@x.cl' },
        { lab_work_id: 'w2', sender_role: 'clinic', read_lab: null, lab_email: 'lab@x.cl', admin_email: 'admin@x.cl' },
        { lab_work_id: 'w2', sender_role: 'lab', read_lab: true, lab_email: 'lab@x.cl', admin_email: 'admin@x.cl' },
        { lab_work_id: 'w3', sender_role: 'lab', read_clinic: false, lab_email: 'lab@x.cl', admin_email: 'admin@x.cl' },
        { lab_work_id: 'w3', sender_role: 'lab', read_clinic: true, lab_email: 'lab@x.cl', admin_email: 'admin@x.cl' },
    ];
    assert.deepEqual(aggregateUnreadByWork(filas, 'lab'), { w1: 1, w2: 1 }, 'el lab debe leer los de la clínica con read_lab != true');
    assert.deepEqual(aggregateUnreadByWork(filas, 'clinic'), { w3: 1 }, 'la clínica solo cuenta read_clinic === false EXPLÍCITO');
    assert.deepEqual(aggregateUnreadByWork([], 'lab'), {});
    assert.deepEqual(aggregateUnreadByWork(null, 'lab'), {});

    const db = fakeSupabase({ tables: { lab_messages: filas } });
    const res = await fetchUnreadByWork(db, 'lab', 'lab@x.cl');
    assert.equal(res.ok, true);
    // El fetch usa eq(read_lab, false): PostgREST excluye NULL (en la BD la
    // columna es NOT NULL DEFAULT false, así que NULL solo existe en fixtures).
    assert.deepEqual(res.counts, { w1: 1 });
    const consulta = db.log.find(q => q.table === 'lab_messages' && q.action === 'select' && q.cols === 'lab_work_id');
    assert.ok(consulta, 'un solo fetch acotado');
    assert.ok(consulta.filters.some(f => f.col === 'sender_role' && f.val === 'clinic'));
    assert.ok(consulta.filters.some(f => f.col === 'read_lab' && f.val === false));
    assert.ok(consulta.filters.some(f => f.col === 'lab_email' && f.val === 'lab@x.cl'), 'filtro por el lado propio (además de RLS)');

    const clinica = await fetchUnreadByWork(db, 'clinic', 'admin@x.cl');
    assert.deepEqual(clinica.counts, { w3: 1 });
    assert.ok((await fetchUnreadByWork(db, 'otro', null)).ok === false, 'viewer inválido rechazado');
    assert.ok((await fetchUnreadByWork(null, 'lab', null)).ok === false);
});

test('presencia tenant: heartbeat sobre labs.data.last_seen (además de team) con la misma ventana', async () => {
    const now = Date.parse('2026-12-21T12:00:00.000Z');
    const db = fakeSupabase({
        tables: {
            team: [{ id: 't1', data: { email: 'lab@x.cl', name: 'Lab Norte' } }],
            labs: [{ id: 'lab_1', admin_email: 'lab@x.cl', data: { name: 'Mi Lab', catalog: [] } }],
        },
    });
    const res = await sendPresenceHeartbeat(db, '  Lab@X.CL ', now, { includeTenant: true });
    assert.equal(res.ok, true);
    assert.equal(res.updated, 1, 'fila de team actualizada (modelo invitado)');
    assert.equal(res.tenantUpdated, 1, 'fila de labs actualizada (modelo enlazado)');

    const stamp = new Date(now).toISOString();
    const team = db.tables.team[0];
    const lab = db.tables.labs[0];
    assert.equal(team.data.last_seen, stamp);
    assert.equal(lab.data.last_seen, stamp);
    assert.equal(lab.data.name, 'Mi Lab', 'el resto del JSONB de labs se conserva');
    assert.equal(isOnline(lab.data.last_seen, now), true, 'misma ventana de 2 minutos');

    // Sin includeTenant: labs NO se toca (comportamiento previo del invitado).
    const soloInvitado = fakeSupabase({
        tables: {
            team: [{ id: 't1', data: { email: 'lab@x.cl' } }],
            labs: [{ id: 'lab_1', admin_email: 'lab@x.cl', data: { name: 'Mi Lab' } }],
        },
    });
    const r2 = await sendPresenceHeartbeat(soloInvitado, 'lab@x.cl', now);
    assert.equal(r2.tenantUpdated, 0);
    assert.equal(soloInvitado.tables.labs[0].data.last_seen, undefined);

    assert.deepEqual(await sendPresenceHeartbeat(null, 'lab@x.cl', now), { ok: false, updated: 0, tenantUpdated: 0, error: 'missing' });
    assert.deepEqual(await sendPresenceHeartbeat(db, '   ', now), { ok: false, updated: 0, tenantUpdated: 0, error: 'missing' });
});

test('RPC lab_chat_mark_read: contrato acotado y fallback cliente con UPDATE de solo flags', async () => {
    const migracion = read('supabase/migrations/20261221110000_lab_messages.sql');
    // Contrato server-side: viewer validado, invoker (sin SECURITY DEFINER),
    // UPDATE acotado por hilo + rol del emisor, y ejecución revocada a anon.
    assert.match(migracion, /p_viewer NOT IN \('clinic', 'lab'\)/);
    const fn = migracion.slice(migracion.indexOf('CREATE OR REPLACE FUNCTION public.lab_chat_mark_read'), migracion.indexOf('REVOKE ALL ON FUNCTION'));
    assert.doesNotMatch(fn, /SECURITY DEFINER/, 'SECURITY INVOKER: RLS del llamador scopea las filas');
    assert.match(fn, /sender_role = 'lab'\s+AND read_clinic = false/);
    assert.match(fn, /sender_role = 'clinic'\s+AND read_lab = false/);
    assert.match(migracion, /REVOKE ALL ON FUNCTION public\.lab_chat_mark_read\(text, text\) FROM PUBLIC, anon/);
    assert.match(migracion, /GRANT EXECUTE ON FUNCTION public\.lab_chat_mark_read\(text, text\) TO authenticated/);

    const filas = [
        { id: 'a', lab_work_id: 'w1', sender_role: 'clinic', read_lab: false, body: '¿Listo?', created_at: '2026-12-21T10:00:00Z' },
        { id: 'b', lab_work_id: 'w1', sender_role: 'clinic', read_lab: true, body: 'Gracias', created_at: '2026-12-21T10:05:00Z' },
        { id: 'c', lab_work_id: 'w1', sender_role: 'lab', read_clinic: false, body: '   ', created_at: '2026-12-21T10:10:00Z' },
    ];

    // (a) RPC disponible: marca SOLO los de la contraparte y devuelve cuántos.
    const conRpc = fakeSupabase({
        tables: { lab_messages: JSON.parse(JSON.stringify(filas)) },
        rpcImpl: ({ p_lab_work_id, p_viewer }) => {
            if (!['clinic', 'lab'].includes(p_viewer)) {
                return { data: null, error: { message: 'p_viewer debe ser clinic o lab' } };
            }
            const flag = p_viewer === 'lab' ? 'read_lab' : 'read_clinic';
            const rol = p_viewer === 'lab' ? 'clinic' : 'lab';
            let n = 0;
            for (const r of conRpc.tables.lab_messages) {
                if (r.lab_work_id === p_lab_work_id && r.sender_role === rol && r[flag] === false) { r[flag] = true; n++; }
            }
            return { data: n, error: null };
        },
    });
    const viaRpc = await markChatRead(conRpc, 'w1', 'lab');
    assert.equal(viaRpc.ok, true);
    assert.equal(viaRpc.changed, true, 'había 1 mensaje de la clínica sin leer');
    assert.equal(viaRpc.messages.length, 2, 'el hilo se releyó de la tabla (u3 con body vacío se descarta)');

    const yaLeido = fakeSupabase({
        tables: { lab_messages: [{ id: 'a', lab_work_id: 'w1', sender_role: 'clinic', read_lab: true, body: 'x' }] },
        rpcImpl: () => ({ data: 0, error: null }),
    });
    const sinCambios = await markChatRead(yaLeido, 'w1', 'lab');
    assert.equal(sinCambios.ok, true);
    assert.equal(sinCambios.changed, false, 'RPC devuelve 0 → nada cambió (idempotente)');

    // (b) RPC aún no existe (42883) → fallback cliente: UPDATE acotado a
    // (lab_work_id + sender_role + flag=false), nunca un rewrite de lab_works.
    const sinRpc = fakeSupabase({ tables: { lab_messages: JSON.parse(JSON.stringify(filas)) } });
    const fallback = await markChatRead(sinRpc, 'w1', 'lab');
    assert.equal(fallback.ok, true);
    assert.equal(fallback.changed, true);
    assert.equal(sinRpc.tables.lab_messages.find(r => r.id === 'a').read_lab, true);
    assert.equal(sinRpc.tables.lab_messages.find(r => r.id === 'c').read_clinic, false, 'solo el flag del viewer');
    const upd = sinRpc.log.find(q => q.table === 'lab_messages' && q.action === 'update');
    assert.ok(upd, 'hay UPDATE acotado');
    assert.ok(upd.filters.some(f => f.col === 'lab_work_id' && f.val === 'w1'));
    assert.ok(upd.filters.some(f => f.col === 'sender_role' && f.val === 'clinic'));
    assert.ok(upd.filters.some(f => f.col === 'read_lab' && f.val === false));
    assert.deepEqual(upd.payload, { read_lab: true }, 'el UPDATE solo toca el flag de lectura');
    assert.equal(sinRpc.log.filter(q => q.table === 'lab_works' && q.action === 'update').length, 0, 'lab_works NO se reescribe');
    assert.equal((await markChatRead(sinRpc, 'w1', 'otro')).ok, false, 'viewer inválido rechazado en cliente');
});
