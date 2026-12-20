import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseLocalDate, toLocalDateKey, formatDateCL } from '../src/utils/dates.js';
import { isCancelledAppointment, isUpcomingAppointment } from '../src/utils/appointmentStatus.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('fecha de calendario: 2026-12-20 no se corre a 19 en zona local', () => {
    const d = parseLocalDate('2026-12-20');
    assert.equal(d.getDate(), 20);
    assert.equal(d.getMonth(), 11);
    assert.equal(toLocalDateKey('2026-12-20'), '2026-12-20');
    assert.match(formatDateCL('2026-12-20'), /20/);
    assert.equal(parseLocalDate('no-es-fecha'), null);
    assert.equal(parseLocalDate(''), null);
});

test('estados de cita: canceladas no son de hoy ni próxima cita; no_asistio tampoco es próxima', () => {
    for (const s of ['cancelled', 'cancelado', 'cancelada']) {
        assert.equal(isCancelledAppointment({ status: s }), true);
        assert.equal(isUpcomingAppointment({ status: s }), false);
    }
    assert.equal(isCancelledAppointment({ status: 'agendado' }), false);
    assert.equal(isUpcomingAppointment({ status: 'no_asistio' }), false);
    assert.equal(isUpcomingAppointment({ status: 'atendida' }), true);
});

test('Agenda: Atendida disponible; canceladas fuera de hoy; próxima cita filtra estado y fecha local', () => {
    const appt = read('src/components/ApptModal.jsx');
    assert.match(appt, /<option value="atendida">Atendida<\/option>/);
    const app = read('src/App.jsx');
    assert.match(app, /isCancelledAppointment\(a\)/);
    assert.match(app, /const todaysAppointments = appointments[\s\S]{0,220}getLocalDate\(\)[\s\S]{0,120}isCancelledAppointment/);
    const summary = read('src/components/PatientSummaryTab.jsx');
    assert.match(summary, /isUpcomingAppointment\(c\)/);
    assert.match(summary, /const hoy = getLocalDate\(\)/);
    assert.doesNotMatch(summary, /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/);
});

test('Vista Día muestra columna Sin profesional y no pierde citas sin dentista', () => {
    const agenda = read('src/components/AgendaView.jsx');
    assert.match(agenda, /dayHasUnassigned/);
    assert.match(agenda, /__unassigned/);
    assert.match(agenda, /Sin profesional/);
    assert.match(agenda, /repeat\(\$\{dayColumns\.length\}/);
});

test('Inicio: filas de agenda navegables, loading y etiquetas honestas', () => {
    const dash = read('src/components/DashboardView.jsx');
    assert.match(dash, /setSelectedPatientId\(a\.patient_id\)/);
    assert.match(dash, /openApptModal\(a\)/);
    assert.match(dash, /Utilidad Neta del Período/);
    const main = read('src/components/MainViewManager.jsx');
    assert.match(main, /<DashboardView[\s\S]{0,900}isLoading=\{isLoadingFinancials\}/);
});

test('cierre rápido de cita: acciones Atendida/No asistió persisten y Agenda de Hoy va primero', () => {
    const agenda = read('src/components/AgendaView.jsx');
    assert.match(agenda, /onUpdateAppointment/);
    assert.match(agenda, /label: 'Marcar atendida'/);
    assert.match(agenda, /label: 'Marcar no asistió'/);
    assert.match(agenda, /await onUpdateAppointment\(appt, 'atendida'\)/);
    const app = read('src/App.jsx');
    assert.match(app, /const updateAppointmentStatus = useCallback/);
    assert.match(app, /saveToSupabase\('appointments', appt\.id, updated\)/);
    assert.match(app, /onUpdateAppointment: updateAppointmentStatus/);
    const main = read('src/components/MainViewManager.jsx');
    assert.match(main, /onUpdateAppointment=\{props\.onUpdateAppointment\}/);
    const dash = read('src/components/DashboardView.jsx');
    assert.match(dash, /className="flex flex-col gap-8/);
    assert.match(dash, /className="order-1 flex flex-col md:flex-row/);
    assert.match(dash, /className="order-2 grid grid-cols-1 lg:grid-cols-3/);
    assert.match(dash, /className="order-3 grid grid-cols-1 sm:grid-cols-2/);
});
