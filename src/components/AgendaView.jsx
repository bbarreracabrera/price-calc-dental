import React, { useState, useMemo } from 'react';
import AlertasMedicas from './AlertasMedicas';
import {
    ChevronLeft, ChevronRight, Plus, CalendarClock, Filter, Calendar, Search, X,
    User, Phone, MessageCircle, CalendarDays, CreditCard, Stethoscope, History,
    Loader, MoreVertical, ScrollText, CheckCircle2, UserX
} from 'lucide-react';
import { supabase } from '../supabase';
import toast from 'react-hot-toast';

import { AppointmentCardSkeleton } from './SkeletonLoaders';

// Normalización para búsqueda: minúsculas + sin acentos (igual que el resto de la app).
const norm = (str) =>
    (str || '').toString().toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Variante "compacta" para RUT y teléfono: sin puntos, guiones ni espacios,
// de modo que "12.345.678-9" coincida al buscar "123456789".
const compact = (str) => (str || '').toString().replace(/[.\-\s]/g, '');

const STATUS_LABELS = {
    agendado: 'Agendado',
    confirmado: 'Confirmado',
    espera: 'En espera',
    atendiendo: 'En box',
    atendida: 'Atendida',
    atendido: 'Atendido',
    no_asistio: 'No asistió',
    pending_payment: 'Pago pendiente',
};

// Una cita está pendiente de pago cuando viene del flujo de reserva pública
// (status 'pending_payment') o cuando la propia cita declara el requisito
// (data.require_payment_at_booking) y aún está agendada/confirmada.
const isPaymentPending = (appt) =>
    appt.status === 'pending_payment' ||
    ((appt.require_payment_at_booking === true || appt.require_payment_at_booking === 'true') &&
        ['agendado', 'confirmado'].includes(appt.status));

const isAttended = (appt) => ['atendiendo', 'atendida', 'atendido'].includes(appt.status);

const waLink = (phone) => {
    let digits = (phone || '').replace(/\D/g, '');
    if (digits.length === 8 || digits.length === 9) digits = `56${digits}`;
    return digits ? `https://wa.me/${digits}` : null;
};

export default function AgendaView({ patientRecords = {}, appointments = [], onOpenModal, team, isLoading = false, onGoToPatient, handleGeneratePDF, onUpdateAppointment }) {
    const [currentDate, setCurrentDate] = useState(new Date());
    const [selectedDentistFilter, setSelectedDentistFilter] = useState('all');
    const [viewMode, setViewMode] = useState('week');
    const [selectedDay, setSelectedDay] = useState(new Date());

    // Buscador de la agenda: filtra por nombre, RUT, teléfono y tratamiento
    // en las vistas de semana y de día.
    const [agendaSearch, setAgendaSearch] = useState('');

    // Acciones por cita: barra flotante fijada en táctil (primer tap), hover en escritorio.
    const [actionBarOpenId, setActionBarOpenId] = useState(null);
    const [payingId, setPayingId] = useState(null);
    const [historyFor, setHistoryFor] = useState(null); // cita cuyo paciente se está consultando
    // Tokens de cancelación generados en esta sesión (la prop appointments no se puede mutar).
    const [tokenOverrides, setTokenOverrides] = useState({});

    // El primer tap sobre la tarjeta en pantallas táctiles abre la barra de acciones
    // en lugar del modal de edición (en escritorio las acciones aparecen al hover).
    const isTouchOnly = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(hover: none)').matches;

    // Citas con override local de cancel_token (persistido en Supabase al cobrar).
    const withTokens = useMemo(
        () => appointments.map(a => (tokenOverrides[a.id] ? { ...a, cancel_token: tokenOverrides[a.id] } : a)),
        [appointments, tokenOverrides]
    );

    // Paciente asociado a la cita: por patient_id, o por nombre único como respaldo
    // (mismo criterio que getPatientPhone en App.jsx).
    const getPatientForAppt = (appt) => {
        if (appt.patient_id && patientRecords[appt.patient_id]) return patientRecords[appt.patient_id];
        if (!appt.name) return null;
        const matches = Object.values(patientRecords).filter(p => p?.personal?.legalName === appt.name);
        return matches.length === 1 ? matches[0] : null;
    };

    const phoneFor = (appt) =>
        appt.phone || getPatientForAppt(appt)?.personal?.phone || '';

    const matchesSearch = (appt) => {
        const q = agendaSearch.trim();
        if (!q) return true;
        const p = getPatientForAppt(appt);
        const hay = [
            appt.name,
            appt.treatment,
            p?.personal?.legalName,
            p?.personal?.rut,
            appt.phone,
            p?.personal?.phone,
        ];
        const hayNorm = norm(hay.join(' '));
        const hayCompact = compact(hay.join(' '));
        if (hayNorm.includes(norm(q)) || hayCompact.includes(compact(q))) return true;
        // Teléfono: comparación solo con dígitos (+56 9… contra 9123…)
        const qDigits = q.replace(/\D/g, '');
        if (qDigits.length >= 3) {
            const phoneDigits = hay.join(' ').replace(/\D/g, '');
            if (phoneDigits.includes(qDigits)) return true;
        }
        return false;
    };

    if (isLoading) {
        return (
            <div className="flex flex-col h-full min-h-0 animate-in fade-in pb-4">
                <div className="flex flex-col md:flex-row justify-between md:items-end gap-6 pb-6 mb-4 border-b border-[#D9D2C7]/50 shrink-0">
                    <div className="h-20 w-80 bg-[#D9D2C7]/20 animate-pulse rounded-[3px]"></div>
                    <div className="h-12 w-48 bg-[#D9D2C7]/20 animate-pulse rounded-[3px]"></div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-7 gap-4 h-full">
                    {Array.from({ length: 7 }).map((_, i) => (
                        <div key={i} className="space-y-4">
                            <div className="h-8 bg-[#D9D2C7]/10 animate-pulse rounded-[3px]"></div>
                            {Array.from({ length: 3 }).map((_, j) => (
                                <AppointmentCardSkeleton key={j} />
                            ))}
                        </div>
                    ))}
                </div>
            </div>
        );
    }
    const dayNames = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'];
    const dentists = (team || []).filter(m => m.role === 'admin' || m.role === 'dentist');
    const getDentistColor = (dentistEmail) => {
        const member = (team || []).find(m => m.email === dentistEmail);
        return member?.color || '#46523C';
    };

    const statusColors = {
        agendado:   'border-l-[#5E554E] bg-[#FBFAF8] text-[#5E554E] hover:bg-white border border-[#D9D2C7]/50 shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)]',
        confirmado: 'border-l-[#46523C] bg-[#46523C]/10 text-[#241F1B] hover:bg-[#46523C]/20 border border-[#46523C]/20 shadow-[0_2px_10px_-4px_rgba(91,102,81,0.2)]',
        espera:     'border-l-[#D9A86C] bg-[#D9A86C]/10 text-[#9A6E2C] hover:bg-[#D9A86C]/20 border border-[#D9A86C]/35 shadow-[0_2px_10px_-4px_rgba(217,168,108,0.2)]',
        atendiendo: 'border-l-[#5F7A61] bg-[#5F7A61]/10 text-[#241F1B] hover:bg-[#5F7A61]/20 border border-[#5F7A61]/30 shadow-[0_2px_10px_-4px_rgba(95,122,97,0.2)]',
        no_asistio: 'border-l-[#D3A9A0] bg-[#D3A9A0]/10 text-[#241F1B] hover:bg-[#D3A9A0]/20 border border-[#D3A9A0]/30 shadow-[0_2px_10px_-4px_rgba(203,170,162,0.2)]'
    };

    // Filtro por dentista + buscador, aplicados a AMBAS vistas.
    const matchesDentist = (a) => selectedDentistFilter === 'all' || a.dentist_email === selectedDentistFilter;
    const filteredAppts = withTokens.filter(a => matchesDentist(a) && matchesSearch(a));

    // La grilla muestra 08:00–19:59 por defecto, pero si hay citas fuera de esa
    // ventana (p. ej. 07:30 o 20:00) amplía el rango para que no queden ocultas.
    // Filas con altura mínima de 72px que crecen para repartir el espacio.
    let startHour = 8;
    let endHour = 19;
    filteredAppts.forEach(a => {
        const h = Number.parseInt(String(a.time || '').split(':')[0], 10);
        if (Number.isFinite(h)) {
            startHour = Math.min(startHour, Math.max(0, h));
            endHour = Math.max(endHour, Math.min(23, h));
        }
    });
    const hours = Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i);
    const hourRowsTemplate = `auto repeat(${hours.length}, minmax(72px, 1fr))`;

    const selectedDayStr = `${selectedDay.getFullYear()}-${String(selectedDay.getMonth() + 1).padStart(2, '0')}-${String(selectedDay.getDate()).padStart(2, '0')}`;
    const appointmentsForDay = withTokens.filter(a => a.date === selectedDayStr && matchesDentist(a) && matchesSearch(a));
    // Vista Día: las citas sin profesional (o con un email que ya no está en
    // el equipo) no se pierden; se muestran en una columna "Sin profesional".
    const dayHasUnassigned = appointmentsForDay.some(a => !a.dentist_email || !dentists.some(d => d.email === a.dentist_email));
    const dayColumns = [...dentists, ...(dayHasUnassigned ? [{ email: '__unassigned', name: 'Sin profesional', color: '#8A7F74' }] : [])];

    const navigateDay = (dir) => setSelectedDay(prev => {
        const d = new Date(prev);
        d.setDate(d.getDate() + dir);
        return d;
    });

    // --- COBRAR: mismo flujo create-payment que usa PublicBooking, por la ruta
    // admin (JWT de la sesión). El monto lo resuelve el servidor desde settings;
    // nunca se envía desde el cliente. Si la cita no tiene cancel_token se genera
    // uno, se persiste en Supabase y recién entonces se invoca la función.
    const handleCobrar = async (appt) => {
        if (payingId) return;
        setPayingId(appt.id);
        try {
            let token = appt.cancel_token;
            if (!token) {
                token = (typeof crypto !== 'undefined' && crypto.randomUUID)
                    ? crypto.randomUUID()
                    : `cxl_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
                const { error: tokenError } = await supabase
                    .from('appointments')
                    .update({ data: { ...appt, cancel_token: token } })
                    .eq('id', appt.id);
                if (tokenError) throw tokenError;
                setTokenOverrides(prev => ({ ...prev, [appt.id]: token }));
            }

            const { data: sessData } = await supabase.auth.getSession();
            const clinicEmail = sessData?.session?.user?.email || '';

            const { data: payData, error: payError } = await supabase.functions.invoke('create-payment', {
                body: {
                    appointment_id: appt.id,
                    clinic_email: clinicEmail,
                    patient_name: appt.name || '',
                    description: `Cita ${appt.treatment || 'de consulta'} — ${appt.date} ${appt.time}`,
                },
            });

            if (payError || payData?.error) {
                throw new Error(payData?.error || payError?.message || 'No se pudo iniciar el cobro');
            }
            if (!payData?.init_point) {
                throw new Error('No se recibió el enlace de pago');
            }

            const win = window.open(payData.init_point, '_blank', 'noopener,noreferrer');
            if (!win) {
                toast.error('El navegador bloqueó la ventana de pago. Permite popups para este sitio e inténtalo de nuevo.', { duration: 5000 });
            } else {
                toast.success('Pago iniciado: MercadoPago se abrió en una pestaña nueva.');
            }
        } catch (err) {
            toast.error(err?.message || 'No se pudo iniciar el cobro', { duration: 4500 });
        } finally {
            setPayingId(null);
        }
    };

    // Acciones de la tarjeta, según el estado de la cita y los datos disponibles.
    const buildActions = (appt) => {
        const phone = phoneFor(appt);
        const wa = waLink(phone);
        const actions = [];

        if (onGoToPatient && appt.patient_id) {
            actions.push(isAttended(appt)
                ? { key: 'ficha', icon: Stethoscope, label: 'Ficha: registrar atención', onClick: () => { setActionBarOpenId(null); onGoToPatient(appt.patient_id); } }
                : { key: 'ficha', icon: User, label: 'Ver ficha del paciente', onClick: () => { setActionBarOpenId(null); onGoToPatient(appt.patient_id); } }
            );
        }
        // Cierre rápido desde la tarjeta, sin abrir el modal.
        const status = String(appt.status || 'agendado').toLowerCase();
        if (onUpdateAppointment && appt.id && !['cancelled', 'cancelado', 'cancelada', 'no_asistio'].includes(status)) {
            if (!['atendida', 'atendido'].includes(status)) {
                actions.push({ key: 'atendida', icon: CheckCircle2, label: 'Marcar atendida', onClick: async () => { setActionBarOpenId(null); await onUpdateAppointment(appt, 'atendida'); } });
            }
            if (!isAttended(appt)) {
                actions.push({ key: 'no_asistio', icon: UserX, label: 'Marcar no asistió', onClick: async () => { setActionBarOpenId(null); await onUpdateAppointment(appt, 'no_asistio'); } });
            }
        }
        actions.push({ key: 'historial', icon: History, label: 'Historial de citas del paciente', onClick: () => { setActionBarOpenId(null); setHistoryFor(appt); } });
        actions.push({ key: 'reprogramar', icon: CalendarDays, label: 'Reprogramar cita', onClick: () => { setActionBarOpenId(null); onOpenModal(appt); } });
        if (handleGeneratePDF) {
            // Certificado de atención por el pipeline central (folio, membrete,
            // hash y audit_logs). Paciente: la ficha vinculada o, si la cita
            // solo trae el nombre, se envuelve en { personal: { legalName } }
            // (normalización como en P1) para que el guard de index.js decida
            // con lo que haya.
            actions.push({
                key: 'certificado',
                icon: ScrollText,
                label: 'Certificado de atención',
                onClick: () => {
                    setActionBarOpenId(null);
                    const ficha = getPatientForAppt(appt);
                    if (!ficha && !appt.name) {
                        toast.error('La cita no tiene paciente asociado: vincúlala a una ficha antes de emitir el certificado.');
                        return;
                    }
                    handleGeneratePDF('certificado', {
                        paciente: ficha || null,
                        nombrePaciente: appt.name || null,
                        fecha: appt.date,
                        prestacion: appt.treatment,
                        responsable: appt.dentist_name || appt.dentist_email || null,
                    });
                },
            });
        }
        if (phone) {
            actions.push({ key: 'llamar', icon: Phone, label: `Llamar a ${phone}`, href: `tel:${phone.replace(/\s/g, '')}` });
        }
        if (wa) {
            actions.push({ key: 'whatsapp', icon: MessageCircle, label: 'Enviar WhatsApp', href: wa, external: true });
        }
        if (isPaymentPending(appt)) {
            actions.push({ key: 'cobrar', icon: payingId === appt.id ? Loader : CreditCard, label: 'Cobrar reserva', spin: payingId === appt.id, onClick: () => handleCobrar(appt) });
        }
        return actions;
    };

    const handleCardClick = (appt) => {
        if (isTouchOnly && actionBarOpenId !== appt.id) {
            setActionBarOpenId(appt.id);
            return;
        }
        setActionBarOpenId(null);
        onOpenModal(appt);
    };

    // Barra de acciones: iconos compactos al hover (escritorio); en táctil se
    // fijan con el primer tap y todos los targets miden al menos 44px.
    const ActionBar = ({ appt }) => {
        const open = actionBarOpenId === appt.id;
        const actions = buildActions(appt);
        if (!actions.length) return null;
        return (
            <div
                className={`absolute top-1 right-1 z-40 flex flex-wrap justify-end items-center gap-1 rounded-[3px] border border-[#D9D2C7] bg-white/95 backdrop-blur-sm p-1 shadow-lg transition-opacity ${
                    open
                        ? 'opacity-100'
                        : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-events-none group-hover:pointer-events-auto focus-within:pointer-events-auto'
                }`}
                onClick={(e) => e.stopPropagation()}
            >
                {actions.map(a => {
                    const Icon = a.icon;
                    const cls = `h-11 w-11 md:h-8 md:w-8 flex items-center justify-center rounded-[3px] text-[#5E554E] hover:bg-[#46523C]/10 hover:text-[#46523C] transition-colors shrink-0`;
                    if (a.href) {
                        return (
                            <a
                                key={a.key}
                                href={a.href}
                                title={a.label}
                                aria-label={a.label}
                                target={a.external ? '_blank' : undefined}
                                rel={a.external ? 'noopener,noreferrer' : undefined}
                                onClick={() => setActionBarOpenId(null)}
                                className={cls}
                            >
                                <Icon size={16} />
                            </a>
                        );
                    }
                    return (
                        <button
                            key={a.key}
                            title={a.label}
                            aria-label={a.label}
                            onClick={(e) => { e.stopPropagation(); a.onClick(); }}
                            className={cls}
                        >
                            <Icon size={16} className={a.spin ? 'animate-spin' : ''} />
                        </button>
                    );
                })}
            </div>
        );
    };

    // Botón flotante que indica acciones disponibles en táctil (donde no hay hover).
    const ActionsHint = ({ appt }) => (
        <button
            aria-label="Acciones de la cita"
            onClick={(e) => {
                e.stopPropagation();
                setActionBarOpenId(actionBarOpenId === appt.id ? null : appt.id);
            }}
            className={`h-11 w-11 md:h-8 md:w-8 flex items-center justify-center rounded-[3px] transition-colors shrink-0 ${
                actionBarOpenId === appt.id ? 'text-[#46523C] bg-[#46523C]/10' : 'text-[#8A7F74] hover:bg-[#46523C]/10'
            }`}
        >
            <MoreVertical size={16} />
        </button>
    );

    return (
        <div className="flex flex-col h-full min-h-0 animate-in fade-in pb-4">

            {/* --- ENCABEZADO --- */}
            <div className="flex flex-col md:flex-row justify-between md:items-end gap-6 pb-6 mb-4 border-b border-[#D9D2C7]/50 shrink-0">
                <div>
                    <div className="flex items-center gap-2 mb-2">
                        <CalendarClock size={14} className="text-[#8A7F74]"/>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Gestión de Citas</p>
                    </div>
                    <div className="flex flex-col md:flex-row md:items-center gap-4">
                        <h2 className="text-4xl md:text-5xl font-black text-[#241F1B] tracking-tighter capitalize">
                            {viewMode === 'week'
                                ? currentDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
                                : selectedDay.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
                            }
                        </h2>

                        {/* El filtro por dentista ahora está disponible en ambas vistas */}
                        {viewMode === 'week' && (
                        <div className="flex items-center bg-white border border-[#D9D2C7] rounded-[3px] px-3 py-1 shadow-sm mt-2 md:mt-0 w-fit">
                            <Filter size={14} className="text-[#8A7F74] mr-2"/>
                            <select
                                className="bg-transparent text-[11px] font-bold text-[#241F1B] outline-none cursor-pointer"
                                value={selectedDentistFilter}
                                onChange={(e) => setSelectedDentistFilter(e.target.value)}
                            >
                                <option value="all">Todas las agendas</option>
                                {dentists.map(doc => (
                                    <option key={doc.email} value={doc.email}>Agenda Dr. {doc.name}</option>
                                ))}
                            </select>
                        </div>
                        )}
                    </div>
                </div>

                <div className="flex flex-col items-end gap-4">
                    <div className="flex flex-wrap items-center justify-end gap-4">

                        <div className="hidden lg:flex gap-4 text-[11px] font-black uppercase tracking-widest text-[#5E554E] bg-white px-5 py-3 rounded-[3px] border border-[#D9D2C7]/50 shadow-sm">
                            <span className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-[#D9D2C7]"></div>Agendado</span>
                            <span className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-[#46523C]"></div>Confirmado</span>
                            <span className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-[#D9A86C]"></div>Espera</span>
                            <span className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-[#5F7A61]"></div>En Box</span>
                            <span className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 rounded-full bg-[#D3A9A0]"></div>No Asistió</span>
                        </div>

                        {/* Vista toggle */}
                        <div className="flex gap-1 bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] p-1">
                            <button
                                onClick={() => setViewMode('week')}
                                className={`px-3 py-1.5 rounded-[3px] text-[11px] font-black transition-all ${viewMode === 'week' ? 'bg-[#241F1B] text-white shadow-sm' : 'text-[#241F1B] hover:bg-[#D9D2C7]/30'}`}
                            >
                                Semana
                            </button>
                            <button
                                onClick={() => { setViewMode('day'); setSelectedDay(new Date()); }}
                                className={`px-3 py-1.5 rounded-[3px] text-[11px] font-black transition-all ${viewMode === 'day' ? 'bg-[#241F1B] text-white shadow-sm' : 'text-[#241F1B] hover:bg-[#D9D2C7]/30'}`}
                            >
                                Día
                            </button>
                        </div>

                        {/* Navegación */}
                        {viewMode === 'week' ? (
                            <div className="flex items-center p-1.5 bg-white rounded-[3px] border border-[#D9D2C7]/60 shadow-sm">
                                <button onClick={() => { const d = new Date(currentDate); d.setDate(d.getDate() - 7); setCurrentDate(d); }} className="p-2 rounded-[3px] hover:bg-[#FBFAF8] text-[#5E554E] hover:text-[#241F1B] transition-colors">
                                    <ChevronLeft size={18}/>
                                </button>
                                <button onClick={() => setCurrentDate(new Date())} className="px-5 py-2 text-[11px] font-black uppercase tracking-widest text-[#241F1B] hover:text-[#46523C] transition-all">
                                    Hoy
                                </button>
                                <button onClick={() => { const d = new Date(currentDate); d.setDate(d.getDate() + 7); setCurrentDate(d); }} className="p-2 rounded-[3px] hover:bg-[#FBFAF8] text-[#5E554E] hover:text-[#241F1B] transition-colors">
                                    <ChevronRight size={18}/>
                                </button>
                            </div>
                        ) : (
                            <div className="flex items-center p-1.5 bg-white rounded-[3px] border border-[#D9D2C7]/60 shadow-sm">
                                <button onClick={() => navigateDay(-1)} className="p-2 rounded-[3px] hover:bg-[#FBFAF8] text-[#5E554E] hover:text-[#241F1B] transition-colors">
                                    <ChevronLeft size={18}/>
                                </button>
                                <button onClick={() => setSelectedDay(new Date())} className="px-5 py-2 text-[11px] font-black uppercase tracking-widest text-[#241F1B] hover:text-[#46523C] transition-all">
                                    Hoy
                                </button>
                                <button onClick={() => navigateDay(1)} className="p-2 rounded-[3px] hover:bg-[#FBFAF8] text-[#5E554E] hover:text-[#241F1B] transition-colors">
                                    <ChevronRight size={18}/>
                                </button>
                            </div>
                        )}

                        <button
                            onClick={() => onOpenModal({
                                name: '', treatment: '',
                                date: viewMode === 'day' ? selectedDayStr : '',
                                time: '', duration: 60, status: 'agendado', id: null
                            })}
                            className="flex items-center gap-2 px-6 py-3.5 bg-[#241F1B] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-all shadow-none "
                        >
                            <Plus size={16}/> Agendar
                        </button>
                    </div>
                </div>
            </div>

            {/* --- BÚSQUEDA Y CHIPS DE ESTADO (estilo InventoryView) --- */}
            <div className="relative shrink-0 group mb-2">
                <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-[#8A7F74] group-focus-within:text-[#46523C] transition-colors" size={20}/>
                <input 
                    type="text" 
                    placeholder="Paciente, RUT, teléfono o tratamiento..." 
                    aria-label="Buscar citas"
                    value={agendaSearch} 
                    onChange={e=>setAgendaSearch(e.target.value)} 
                    className="w-full p-4 pl-14 rounded-[3px] bg-white border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#46523C] transition-colors shadow-sm"
                />
                {agendaSearch && (
                    <button aria-label="Limpiar búsqueda" onClick={() => setAgendaSearch('')} className="absolute right-4 top-1/2 -translate-y-1/2 text-[#8A7F74] hover:text-[#241F1B] transition-colors"><X size={16}/></button>
                )}
            </div>

            {/* --- VISTA SEMANA --- */}
            {viewMode === 'week' && (
                <div className="flex-1 overflow-hidden rounded-[3px] border border-[#D9D2C7]/60 bg-white shadow-pop relative" style={{ boxShadow: '0 10px 40px -10px rgba(0,0,0,0.05)' }}>

                    {/* Aviso cuando la búsqueda activa no arroja resultados */}
                    {agendaSearch && filteredAppts.length === 0 && (
                        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-white/85 pointer-events-none">
                            <Search size={28} className="text-[#D9D2C7]" />
                            <p className="text-sm font-bold text-[#5E554E]">Sin resultados para «{agendaSearch}»</p>
                            <p className="text-xs font-bold text-[#8A7F74]">Prueba con nombre, RUT, teléfono o tratamiento.</p>
                        </div>
                    )}

                <div className="h-full overflow-auto custom-scrollbar">
                    <div className="grid grid-cols-8 min-w-[900px] h-full" style={{ gridTemplateRows: hourRowsTemplate }}>

                        <div className="p-2 border-b border-r border-[#D9D2C7]/40 bg-white/95 backdrop-blur-md sticky top-0 z-30 flex items-center justify-center rounded-tl-[2rem]">
                            <span className="text-[11px] font-black text-[#5E554E] uppercase tracking-widest">Hora</span>
                        </div>

                        {Array.from({length: 7}, (_, i) => {
                            const d = new Date(currentDate);
                            d.setDate(d.getDate() - d.getDay() + (d.getDay() === 0 ? -6 : 1) + i);
                            const isToday = d.toDateString() === new Date().toDateString();

                            return (
                                <div key={d} className={`py-3 px-2 border-b border-r text-center sticky top-0 z-20 backdrop-blur-md transition-colors ${isToday ? 'bg-[#46523C]/[0.07] border-[#46523C]/30 border-b-2 border-b-[#46523C]' : 'bg-white/95 border-[#D9D2C7]/40'}`}>
                                    <div className="flex flex-col items-center justify-center gap-0.5">
                                        <p className={`text-[11px] font-black uppercase tracking-widest ${isToday ? 'text-[#46523C]' : 'text-[#5E554E]'}`}>
                                            {dayNames[i]}
                                        </p>
                                        <div className={`w-9 h-9 flex items-center justify-center rounded-full text-lg font-black ${isToday ? 'bg-[#46523C] text-white shadow-md shadow-[#46523C]/30' : 'text-[#241F1B] bg-[#FBFAF8] border border-[#D9D2C7]/40'}`}>
                                            {d.getDate()}
                                        </div>
                                        {isToday && (
                                            <span className="text-[11px] font-black uppercase tracking-[0.15em] text-[#46523C] mt-0.5">HOY</span>
                                        )}
                                    </div>
                                </div>
                            );
                        })}

                        {hours.map(h => (
                            <React.Fragment key={h}>
                                <div className="border-r border-b border-[#D9D2C7]/40 text-[11px] font-black text-[#8A7F74] text-center flex items-start justify-center pt-2 bg-[#FBFAF8]">
                                    {h}:00
                                </div>

                                {Array.from({length: 7}, (_, i) => {
                                    const d = new Date(currentDate);
                                    d.setDate(d.getDate() - d.getDay() + (d.getDay() === 0 ? -6 : 1) + i);
                                    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                                    const isTodayCell = d.toDateString() === new Date().toDateString();
                                    const hourAppts = filteredAppts
                                        .filter(a => a.date === dateStr && parseInt(a.time.split(':')[0], 10) === h)
                                        .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));

                                    return (
                                        <div
                                            key={d+h}
                                            className={`border-b border-r border-[#D9D2C7]/30 relative group transition-colors cursor-pointer ${isTodayCell ? 'bg-[#46523C]/[0.03] hover:bg-[#46523C]/[0.07]' : 'hover:bg-[#FBFAF8]'}`}
                                            onClick={() => onOpenModal({name: '', treatment: '', date: dateStr, time: `${h.toString().padStart(2, '0')}:00`, duration: 60, status: 'agendado', id: null})}
                                        >
                                            {hourAppts.map((appt, index) => {
                                                const minutes = parseInt(appt.time.split(':')[1]) || 0;
                                                const topOffset = (minutes / 60) * 100;
                                                const heightPercent = (appt.duration || 60) / 60 * 100;
                                                const barOpen = actionBarOpenId === appt.id;
                                                // Si hay varias citas en la misma hora, repartirlas en columnas
                                                // en vez de superponerlas unas sobre otras.
                                                const slotCount = hourAppts.length;
                                                const slotWidth = slotCount > 1 ? 100 / slotCount : 100;
                                                const slotLeft = slotCount > 1 ? index * slotWidth : 0;

                                                return (
                                                    <div
                                                        key={appt.id || index}
                                                        className={`absolute left-1.5 right-1.5 rounded-[3px] border-l-[4px] flex flex-col justify-between cursor-pointer transition-all hover:-translate-y-[2px] hover:z-30 p-2 z-10 ${barOpen ? 'z-30' : ''} ${statusColors[appt.status || 'agendado']}`}
                                                        onClick={(e) => { e.stopPropagation(); handleCardClick(appt); }}
                                                        style={{
                                                            top: `calc(${topOffset}% + 2px)`,
                                                            height: `calc(${heightPercent}% - 4px)`,
                                                            minHeight: '40px',
                                                            borderLeftColor: getDentistColor(appt.dentist_email),
                                                            ...(slotCount > 1 ? {
                                                                left: `calc(${slotLeft}% + 3px)`,
                                                                width: `calc(${slotWidth}% - 6px)`,
                                                                right: 'auto',
                                                            } : {}),
                                                        }}
                                                    >
                                                        <div>
                                                            <p className="text-[11px] font-black truncate leading-none flex items-center gap-1.5">
                                                                {/* Un punto rojo antes de que el paciente entre al box:
                                                                    la alergia deja de ser algo que hay que ir a buscar
                                                                    dentro de la ficha. */}
                                                                <AlertasMedicas p={patientRecords[appt.patient_id]} variante="punto" />
                                                                <span className="truncate">{appt.name}</span>
                                                            </p>
                                                            {(appt.duration || 60) >= 30 && (
                                                                <p className="text-[11px] font-bold opacity-80 truncate mt-1.5 leading-none tracking-wide">{appt.time} • {appt.treatment}</p>
                                                            )}
                                                        </div>
                                                        {isPaymentPending(appt) && (
                                                            <p className="text-[10px] font-black uppercase tracking-widest text-[#9A6E2C] mt-1 truncate">
                                                                Pago pendiente
                                                            </p>
                                                        )}
                                                        {(appt.duration || 60) >= 45 && appt.dentist_name && (
                                                            <p className="text-[11px] font-black uppercase tracking-widest opacity-60 mt-1 truncate">
                                                                Dr. {appt.dentist_name.split(" ")[0]}
                                                            </p>
                                                        )}

                                                        {/* Acciones contextuales según el estado de la cita */}
                                                        <ActionBar appt={appt} />
                                                        {/* En táctil (sin hover): abre la barra con el primer tap */}
                                                        <div
                                                            className={`md:hidden absolute top-0.5 right-0.5 ${barOpen ? 'hidden' : ''}`}
                                                            onClick={(e) => e.stopPropagation()}
                                                        >
                                                            <ActionsHint appt={appt} />
                                                        </div>
                                                    </div>
                                                );
                                            })}

                                            {hourAppts.length === 0 && (
                                                <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                                    <div className="w-8 h-8 rounded-full bg-white shadow-md flex items-center justify-center border border-[#D9D2C7] text-[#8A7F74] group-hover:scale-110 transition-transform">
                                                        <Plus size={16}/>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </React.Fragment>
                        ))}
                    </div>
                </div>
                </div>
            )}

            {/* --- VISTA DÍA: COLUMNAS POR PROFESIONAL --- */}
            {viewMode === 'day' && (
                <div className="flex-1 overflow-hidden rounded-[3px] border border-[#D9D2C7]/60 bg-white shadow-pop" style={{ boxShadow: '0 10px 40px -10px rgba(0,0,0,0.05)' }}>
                <div className="h-full overflow-auto custom-scrollbar">
                    {dayColumns.length === 0 ? (
                        <div className="flex items-center justify-center h-full text-[#5E554E] font-bold text-sm p-12 text-center">
                            No hay profesionales configurados. Agrega dentistas en Configuración → Equipo.
                        </div>
                    ) : (
                        <div
                            className="grid min-w-[500px] h-full"
                            style={{ gridTemplateColumns: `60px repeat(${dayColumns.length}, 1fr)`, gridTemplateRows: hourRowsTemplate }}
                        >
                            {/* Header */}
                            <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-r border-[#D9D2C7]/40 p-2 rounded-tl-[2rem]" />
                            {dayColumns.map(d => (
                                <div
                                    key={d.email}
                                    className={`sticky top-0 z-20 backdrop-blur-md border-b border-r border-[#D9D2C7]/40 py-3 px-2 text-center transition-opacity ${selectedDentistFilter !== 'all' && d.email !== selectedDentistFilter ? 'opacity-40' : ''}`}
                                    style={{ backgroundColor: `${d.color || '#46523C'}14` }}
                                >
                                    <div
                                        className="w-9 h-9 rounded-full mx-auto mb-1.5 flex items-center justify-center text-white font-black text-sm shadow-sm"
                                        style={{ backgroundColor: d.color || '#46523C' }}
                                    >
                                        {d.name.charAt(0).toUpperCase()}
                                    </div>
                                    <p className="text-[11px] font-black text-[#241F1B] uppercase tracking-widest truncate px-1">
                                        {d.name.split(' ')[0]}
                                    </p>
                                </div>
                            ))}

                            {/* Filas de horas */}
                            {hours.map(hour => (
                                <React.Fragment key={hour}>
                                    <div className="border-b border-r border-[#D9D2C7]/40 text-[11px] font-black text-[#8A7F74] text-right pr-2 pt-2 bg-[#FBFAF8]">
                                        {hour}:00
                                    </div>
                                    {dayColumns.map(d => {
                                        const isUnassignedCol = d.email === '__unassigned';
                                        const slotAppts = appointmentsForDay.filter(a =>
                                            (isUnassignedCol
                                                ? (!a.dentist_email || !dentists.some(x => x.email === a.dentist_email))
                                                : a.dentist_email === d.email) &&
                                            parseInt(a.time.split(':')[0], 10) === hour
                                        );
                                        return (
                                            <div
                                                key={`${d.email}-${hour}`}
                                                className="border-b border-r border-[#D9D2C7]/30 relative group cursor-pointer hover:bg-[#FBFAF8] transition-colors"
                                                onClick={() => onOpenModal({
                                                    name: '', treatment: '',
                                                    date: selectedDayStr,
                                                    time: `${hour.toString().padStart(2, '0')}:00`,
                                                    duration: 60, status: 'agendado', id: null,
                                                    dentist_email: isUnassignedCol ? '' : d.email,
                                                    dentist_name: isUnassignedCol ? '' : d.name
                                                })}
                                            >
                                                {slotAppts.map((appt, idx) => {
                                                    const minutes = parseInt(appt.time.split(':')[1]) || 0;
                                                    const topOffset = (minutes / 60) * 100;
                                                    const heightPercent = (appt.duration || 60) / 60 * 100;
                                                    const barOpen = actionBarOpenId === appt.id;
                                                    const slotCount = slotAppts.length;
                                                    const slotWidth = slotCount > 1 ? 100 / slotCount : 100;
                                                    const slotLeft = slotCount > 1 ? idx * slotWidth : 0;
                                                    return (
                                                        <div
                                                            key={appt.id || idx}
                                                            onClick={(e) => { e.stopPropagation(); handleCardClick(appt); }}
                                                            className={`absolute inset-x-1 rounded-[3px] p-2 cursor-pointer z-10 hover:z-20 transition-all  ${barOpen ? 'z-30' : ''}`}
                                                            style={{
                                                                top: `calc(${topOffset}% + 2px)`,
                                                                height: `calc(${heightPercent}% - 4px)`,
                                                                minHeight: '36px',
                                                                backgroundColor: `${d.color || '#46523C'}20`,
                                                                borderLeft: `3px solid ${d.color || '#46523C'}`,
                                                                ...(slotCount > 1 ? {
                                                                    left: `calc(${slotLeft}% + 3px)`,
                                                                    width: `calc(${slotWidth}% - 6px)`,
                                                                    right: 'auto',
                                                                } : {}),
                                                            }}
                                                        >
                                                            <p className="text-[11px] font-black text-[#241F1B] truncate leading-none">{appt.name}</p>
                                                            <p className="text-[11px] font-bold text-[#5E554E] truncate mt-1 leading-none">{appt.time} · {appt.treatment}</p>
                                                            {isPaymentPending(appt) && (
                                                                <p className="text-[10px] font-black uppercase tracking-widest text-[#9A6E2C] mt-1 truncate">
                                                                    Pago pendiente
                                                                </p>
                                                            )}

                                                            {/* Acciones contextuales según el estado de la cita */}
                                                            <ActionBar appt={appt} />
                                                            {/* En táctil (sin hover): abre la barra con el primer tap */}
                                                            <div
                                                                className={`md:hidden absolute top-0.5 right-0.5 ${barOpen ? 'hidden' : ''}`}
                                                                onClick={(e) => e.stopPropagation()}
                                                            >
                                                                <ActionsHint appt={appt} />
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                                {slotAppts.length === 0 && (
                                                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                                        <div className="w-7 h-7 rounded-full bg-white shadow-sm flex items-center justify-center border border-[#D9D2C7] text-[#8A7F74] group-hover:scale-110 transition-transform">
                                                            <Plus size={14}/>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </React.Fragment>
                            ))}
                        </div>
                    )}
                    {dentists.length > 0 && appointmentsForDay.length === 0 && (
                        <div className="text-center py-12 text-[#5E554E]">
                            {agendaSearch ? (
                                <>
                                    <Search size={32} className="mx-auto mb-2 opacity-50" />
                                    <p className="text-sm font-bold">Sin resultados para «{agendaSearch}» en este día</p>
                                </>
                            ) : (
                                <>
                                    <Calendar size={32} className="mx-auto mb-2 opacity-50" />
                                    <p className="text-sm font-bold">No hay citas agendadas para este día</p>
                                    <button
                                        onClick={() => onOpenModal({
                                            name: '', treatment: '',
                                            date: selectedDayStr,
                                            time: '09:00', duration: 60, status: 'agendado', id: null
                                        })}
                                        className="mt-3 px-4 py-2 bg-[#241F1B] text-white text-xs font-bold rounded-[3px] hover:bg-[#1a1512] transition-colors"
                                    >
                                        + Agendar primera cita
                                    </button>
                                </>
                            )}
                        </div>
                    )}
                </div>
                </div>
            )}

            {/* --- MODAL: HISTORIAL DE CITAS DEL PACIENTE --- */}
            {historyFor && (() => {
                const patient = getPatientForAppt(historyFor);
                const patientId = historyFor.patient_id || patient?.id || null;
                const historial = withTokens
                    .filter(a => patientId
                        ? (a.patient_id === patientId || (!a.patient_id && a.name === historyFor.name))
                        : a.name === historyFor.name)
                    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.time || '').localeCompare(a.time || ''));

                return (
                    <div
                        className="fixed inset-0 z-[100] bg-[#241F1B]/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
                        onClick={() => setHistoryFor(null)}
                    >
                        <div
                            className="w-full sm:max-w-md bg-white rounded-t-[2rem] sm:rounded-[3px] border border-[#D9D2C7]/50 shadow-pop max-h-[85vh] flex flex-col animate-in slide-in-from-bottom"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex justify-between items-center border-b border-[#D9D2C7]/40 p-5 shrink-0">
                                <div>
                                    <h3 className="font-black text-xl text-[#241F1B] tracking-tight">Historial de citas</h3>
                                    <p className="text-xs font-bold text-[#46523C] mt-1 uppercase tracking-widest truncate">{historyFor.name}</p>
                                </div>
                                <button
                                    aria-label="Cerrar historial"
                                    onClick={() => setHistoryFor(null)}
                                    className="w-10 h-10 flex items-center justify-center rounded-full bg-[#FBFAF8] text-[#5E554E] hover:bg-[#D9D2C7]/30 hover:text-[#241F1B] transition-colors border border-[#D9D2C7]/50 shrink-0"
                                >
                                    <X size={18}/>
                                </button>
                            </div>
                            <div className="overflow-y-auto custom-scrollbar flex-1 p-4 space-y-2">
                                {historial.length === 0 && (
                                    <p className="text-sm font-bold text-[#5E554E] text-center py-8">Este paciente no tiene otras citas registradas.</p>
                                )}
                                {historial.map(a => (
                                    <button
                                        key={a.id}
                                        onClick={() => { setHistoryFor(null); onOpenModal(a); }}
                                        className="w-full text-left flex items-center gap-3 p-3 rounded-[3px] border border-[#D9D2C7]/40 hover:bg-[#FBFAF8] transition-colors"
                                    >
                                        <div className="px-3 py-2 rounded-[3px] bg-[#46523C]/5 border border-[#46523C]/10 text-[#46523C] font-black text-sm shrink-0">
                                            {(a.date || '').split('-').reverse().join('/')}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-xs font-black text-[#241F1B] truncate">{a.time || ''} · {a.treatment || 'Consulta'}</p>
                                            <p className="text-[11px] font-bold uppercase tracking-widest text-[#8A7F74] mt-0.5">
                                                {STATUS_LABELS[a.status] || a.status || 'Agendado'}
                                            </p>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
}
