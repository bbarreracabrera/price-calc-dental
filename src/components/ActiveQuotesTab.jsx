import React, { useState } from 'react';
import { Calculator, CheckCircle, Clock, Printer, CalendarPlus, CalendarCheck } from 'lucide-react';
import { Card, Button, InputField } from './UIComponents';
import { getLocalDate } from '../constants';
import { QUOTE_STATUS, quoteStatusKey, getQuoteStatus, isQuoteActiva, validarPiezasFDI } from '../utils/quoteStatus';
import { crearCuentaPorCobrar } from '../utils/cxc';

export default function ActiveQuotesTab({ getPatient, selectedPatientId, savePatientData, notify, financialRecords = [], setFinancialRecords, generatePDF, appointments = [], setAppointments, saveToSupabase, team = [], catalog = [], session }) {
    const patient = getPatient(selectedPatientId);
    const quotes = patient.clinical?.quotes || [];
    const teeth = patient.clinical?.teeth || {};

    // Filtramos con el ciclo de estados normalizado: propuesto / aceptado /
    // en curso (incluye los legacy en_proceso, pending y active).
    const activeQuotes = quotes.filter(isQuoteActiva);

    // B1: selector de estado por tarjeta. Se persiste sobre el JSONB del
    // paciente (clinical.quotes), sin columnas nuevas.
    const cambiarEstado = async (quoteId, nuevoKey) => {
        if (!savePatientData) return;
        const actual = getPatient(selectedPatientId);
        const quote = (actual.clinical?.quotes || []).find(q => String(q.id) === String(quoteId));
        let actualizados = (actual.clinical?.quotes || []).map(q =>
            String(q.id) === String(quoteId) ? { ...q, status: nuevoKey } : q
        );
        // Al aceptar (o pasar a en curso) un presupuesto con monto, se crea su
        // cuenta por cobrar en Caja si todavía no existe. La cuenta es un
        // registro income con total y payments=[]; los abonos se registran
        // después desde Caja/Deudores y el saldo queda actualizado.
        let cuentaCreada = false;
        const yaTieneCuenta = Boolean(quote?.financial_id) || (financialRecords || []).some(f =>
            f.quote_id && String(f.quote_id) === String(quoteId)
        );
        if (quote && ['aceptado', 'en_curso'].includes(nuevoKey) && !yaTieneCuenta) {
            const cuentaId = `inc_${Date.now()}_${Math.floor(Math.random() * 9000 + 1000)}`;
            const cuenta = crearCuentaPorCobrar({
                quote,
                patient: actual,
                patientId: selectedPatientId,
                id: cuentaId,
                date: getLocalDate(),
                createdBy: session?.user?.email || '',
            });
            if (cuenta) {
                const guardadoOk = saveToSupabase ? await saveToSupabase('financials', cuenta.id, cuenta) : true;
                if (guardadoOk === false) {
                    notify?.('No se pudo crear la cuenta por cobrar. Revisa tu conexión e inténtalo de nuevo.', 'error');
                    return;
                }
                setFinancialRecords?.(prev => [cuenta, ...(Array.isArray(prev) ? prev : [])]);
                actualizados = actualizados.map(q =>
                    String(q.id) === String(quoteId) ? { ...q, financial_id: cuenta.id } : q
                );
                cuentaCreada = true;
            }
        }
        await savePatientData(selectedPatientId, {
            ...actual,
            clinical: { ...actual.clinical, quotes: actualizados },
        });
        notify?.(cuentaCreada
            ? 'Presupuesto aceptado y cuenta por cobrar creada en Caja'
            : 'Estado del presupuesto actualizado');
    };

    // C3: conversión presupuesto → agenda. Los ítems de un presupuesto aceptado
    // se pueden agendar: crea una cita vinculada (data.quote_id + data.tooth +
    // servicio del catálogo) por el flujo de guardado existente (saveToSupabase,
    // igual que ApptModal — sin INSERT directo) y marca el ítem 'en curso'.
    // Guard anti doble conversión: si item.data.appointment_id existe, el botón
    // se deshabilita y muestra el estado 'Agendada'.
    const [agendar, setAgendar] = useState(null); // { quote, item, form }
    const [agendando, setIsAgendando] = useState(false);

    const abrirAgendar = (quote, item) => {
        if (item?.data?.appointment_id) return;
        setAgendar({
            quote,
            item,
            form: { date: getLocalDate(), time: '09:00', duration: 30, dentist_email: '' },
        });
    };

    const confirmarAgendar = async () => {
        if (!agendar || agendando) return;
        const { quote, item, form } = agendar;
        if (!form.date || !form.time) {
            notify?.('Completa fecha y hora de la cita', 'error');
            return;
        }
        // Servicio real del catálogo cuando el nombre del ítem coincide
        const servicio = (catalog || []).find(c => c.name === item.name);
        const dentista = (team || []).find(m => m.email === form.dentist_email);
        const apptId = Date.now().toString();
        // F9 (A5): payload PLANO. saveToSupabase('appointments', id, nd) guarda
        // nd completo en la columna data (App.jsx: payload.data = dataObj), y
        // la carga de citas lee { ...r.data, id }. Con el objeto anidado
        // anterior, quote_id quedaba en data->data->>quote_id y el vínculo era
        // invisible para cualquier lectura SQL/RLS sobre data->>quote_id.
        // Los campos del vínculo van al nivel superior del dataObj.
        const nd = {
            id: apptId,
            name: patient.personal?.legalName || patient.name,
            patient_id: selectedPatientId,
            treatment: item.name,
            date: form.date,
            time: form.time,
            duration: Number(form.duration) || 30,
            status: 'agendado',
            dentist_email: form.dentist_email || null,
            dentist_name: dentista ? dentista.name : '',
            // Vínculo presupuesto → cita, plano en el JSONB data de la cita
            quote_id: String(quote.id),
            quote_item_id: String(item.id),
            tooth: item.tooth || '',
            service: servicio?.name || item.name,
            price: Number(item.price ?? servicio?.price ?? 0),
        };
        // Misma validación de conflictos que usa ApptModal
        const { checkAppointmentConflict } = await import('../utils/appointmentAutomation');
        if (checkAppointmentConflict(appointments, nd)) {
            notify?.('Conflicto: el profesional ya tiene una cita a esa hora', 'error');
            return;
        }
        setIsAgendando(true);
        try {
            // Flujo de guardado de citas existente (estado local + saveToSupabase).
            // F9 (A5): la marca 'en_curso' + appointment_id se condiciona al
            // ÉXITO del guardado (saveToSupabase devuelve true/false; false
            // también cubre modo offline en bóveda). Si falla: notify de error
            // y revertir la cita optimista del estado local.
            setAppointments?.(prev => [...(Array.isArray(prev) ? prev : []), nd]);
            const guardadoOk = await saveToSupabase?.('appointments', apptId, nd);
            if (!guardadoOk) {
                setAppointments?.(prev => (Array.isArray(prev) ? prev.filter(a => a.id !== apptId) : prev));
                notify?.('No se pudo guardar la cita. Revisa tu conexión e intenta de nuevo; el presupuesto NO quedó marcado.', 'error');
                return;
            }
            // Marca el ítem 'en curso' y deja el guard de doble conversión
            const actual = getPatient(selectedPatientId);
            const quotesActualizados = (actual.clinical?.quotes || []).map(q => {
                if (String(q.id) !== String(quote.id)) return q;
                return {
                    ...q,
                    items: (q.items || []).map(it => String(it.id) === String(item.id)
                        ? {
                            ...it,
                            status: 'en_curso',
                            data: { ...(it.data || {}), appointment_id: apptId, fecha: form.date, hora: form.time },
                        }
                        : it),
                };
            });
            await savePatientData(selectedPatientId, {
                ...actual,
                clinical: { ...actual.clinical, quotes: quotesActualizados },
            });
            notify?.('Cita agendada y tratamiento en curso');
            setAgendar(null);
        } finally {
            setIsAgendando(false);
        }
    };

    // B1: códigos FDI de un ítem (soporta multi-pieza nuevo y legado).
    const codigosPieza = (item) => {
        if (Array.isArray(item.teeth) && item.teeth.length) return item.teeth.map(String);
        if (item.tooth) {
            const v = validarPiezasFDI(item.tooth);
            if (v.valid && v.teeth.length) return v.teeth;
            return [String(item.tooth)];
        }
        return [];
    };

    // B2: abonos imputados a un presupuesto (quote_id guardado dentro del pago
    // en el JSONB de caja). El saldo sale al re-imprimir el presupuesto.
    const abonosDelQuote = (quoteId) => {
        const pagos = (financialRecords || [])
            .filter(f => !f.type || f.type === 'income')
            .flatMap(f => f.payments || []);
        return pagos.filter(p => p.quote_id && String(p.quote_id) === String(quoteId));
    };

    const reimprimirQuote = (quote) => {
        if (!generatePDF) return;
        const abonos = abonosDelQuote(quote.id);
        const totalAbonos = abonos.reduce((s, p) => s + (Number(p.amount) || 0), 0);
        const ultimoAbono = abonos.length
            ? abonos.map(p => p.date).filter(Boolean).sort().slice(-1)[0]
            : null;
        generatePDF('quote', {
            items: quote.items || [],
            opciones: {
                estado: quote.status,
                abono: totalAbonos,
                ultimoAbono,
            },
        });
    };

    if (activeQuotes.length === 0) {
        return (
            <div className="text-center py-16 border border-dashed border-[#D9D2C7] bg-[#FBFAF8]/50 rounded-[3px] flex flex-col items-center gap-4 animate-in fade-in">
                <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center border border-[#D9D2C7]/50 text-[#8A7F74]">
                    <Calculator size={28} strokeWidth={1.5}/>
                </div>
                <div>
                    <p className="text-sm font-black text-[#241F1B]">No hay presupuestos activos</p>
                    <p className="text-[11px] mt-1 text-[#8A7F74] font-bold uppercase tracking-widest">Genera uno desde el cotizador</p>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-6 animate-in fade-in pb-10">
            {/* --- ENCABEZADO --- */}
            <div className="border-b border-[#D9D2C7]/50 pb-6">
                <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Documentos</p>
                <h2 className="text-4xl font-black text-[#241F1B] tracking-tighter mt-1">Presupuestos activos</h2>
                <p className="text-xs font-bold text-[#8A7F74] mt-2">Seguimiento automático clínico-financiero de cada tratamiento.</p>
            </div>

            {/* --- LISTA DE PRESUPUESTOS --- */}
            <div className="grid gap-6">
                {activeQuotes.map(quote => {
                    let completedCount = 0;

                    // El id puede venir como number (ej. Date.now() desde el cotizador rápido)
                    // o como string (ej. desde otro flujo de creación) — normalizamos siempre
                    // a string antes de usar métodos de string como .substring().
                    const quoteIdStr = String(quote.id ?? '');
                    
                    // MAGIA: Cruzamos los ítems del presupuesto con el estado real del odontograma.
                    // B1: con multi-pieza el ítem se considera hecho solo si TODAS sus
                    // piezas registran el mismo tratamiento completado en el odontograma.
                    const processedItems = (quote.items || []).map(item => {
                        let isDone = false;
                        const codigos = codigosPieza(item);

                        if (codigos.length > 0) {
                            const piezasHechas = codigos.filter(codigo => {
                                const tData = teeth[codigo] || teeth[String(Number(codigo))];
                                return tData?.treatment?.name === item.name && tData?.treatment?.status === 'completed';
                            });
                            isDone = piezasHechas.length === codigos.length;
                        } else if (item.status === 'completed') {
                            isDone = true;
                        }

                        if (isDone) completedCount++;
                        return { ...item, isDone };
                    });

                    // Calculamos el porcentaje de avance
                    const progress = processedItems.length > 0 ? Math.round((completedCount / processedItems.length) * 100) : 0;

                    // C3: el agendado por ítem aplica a presupuestos aceptados y en curso
                    const quoteKey = quoteStatusKey(quote.status);
                    const esQuoteAgendable = quoteKey === 'aceptado' || quoteKey === 'en_curso';

                    return (
                        <Card key={quote.id} className="p-6 rounded-[3px] border border-[#D9D2C7]/60 bg-white shadow-sm overflow-hidden relative">
                            {/* Barra de progreso visual en la parte superior de la tarjeta */}
                            <div className="absolute top-0 left-0 h-1 bg-[#FBFAF8] w-full">
                                <div className="h-full bg-[#46523C] transition-all duration-1000" style={{width: `${progress}%`}}></div>
                            </div>
                            
                            <div className="flex justify-between items-start mb-4 mt-2 border-b border-[#D9D2C7]/40 pb-4">
                                <div>
                                    <span className="text-[11px] font-black uppercase tracking-widest text-[#46523C] bg-[#46523C]/10 px-3 py-1 rounded-md border border-[#46523C]/20">
                                        {quote.date}
                                    </span>
                                    <h3 className="text-lg font-black text-[#241F1B] mt-2 tracking-tight">Presupuesto #{quoteIdStr.slice(-4)}</h3>
                                    {/* B1: estado actual con el color del catálogo */}
                                    {(() => {
                                        const st = getQuoteStatus(quote.status);
                                        return (
                                            <span
                                                className="inline-block mt-2 text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-md"
                                                style={{ backgroundColor: st.color, color: st.ink }}
                                            >
                                                {st.label}
                                            </span>
                                        );
                                    })()}
                                </div>
                                <div className="text-right">
                                    <p className="text-2xl font-black text-[#241F1B]">${Number(quote.total || 0).toLocaleString()}</p>
                                    <p className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest">Total</p>
                                    {/* B2: saldo vivo del presupuesto según abonos imputados */}
                                    {(() => {
                                        const abonado = abonosDelQuote(quote.id).reduce((s, p) => s + (Number(p.amount) || 0), 0);
                                        if (abonado <= 0) return null;
                                        const saldo = Math.max(0, Number(quote.total || 0) - abonado);
                                        return (
                                            <p className={`text-[11px] font-black uppercase tracking-widest mt-1 ${saldo <= 0 ? 'text-[#5F7A61]' : 'text-[#D3A9A0]'}`}>
                                                {saldo <= 0 ? 'Saldo cubierto' : `Saldo: $${saldo.toLocaleString()}`}
                                            </p>
                                        );
                                    })()}
                                    <button
                                        onClick={() => reimprimirQuote(quote)}
                                        className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] border border-[#D9D2C7] bg-white text-[10px] font-black uppercase tracking-widest text-[#5E554E] hover:border-[#46523C] hover:text-[#46523C] transition-all"
                                    >
                                        <Printer size={12} /> Reimprimir
                                    </button>
                                </div>
                            </div>

                            {/* B1: selector de estado con los 5 chips del ciclo */}
                            <div className="flex flex-wrap gap-1.5 mb-4">
                                {QUOTE_STATUS.map(st => {
                                    const actual = quoteStatusKey(quote.status);
                                    const esActual = actual === st.key;
                                    return (
                                        <button
                                            key={st.key}
                                            onClick={() => { if (!esActual) cambiarEstado(quote.id, st.key); }}
                                            disabled={esActual}
                                            title={esActual ? 'Estado actual' : `Marcar como ${st.label.toLowerCase()}`}
                                            className="px-2.5 py-1 rounded-[3px] text-[10px] font-black uppercase tracking-widest border transition-all"
                                            style={esActual
                                                ? { backgroundColor: st.color, color: st.ink, borderColor: st.color }
                                                : { backgroundColor: 'transparent', color: '#5E554E', borderColor: '#D9D2C7' }}
                                        >
                                            {st.label}
                                        </button>
                                    );
                                })}
                            </div>

                            <div className="divide-y divide-[#D9D2C7]/40">
                                {processedItems.map((item, idx) => (
                                    <div key={idx} className={`flex items-center justify-between py-3 transition-colors ${item.isDone ? 'text-[#46523C]' : ''}`}>
                                        <div className="flex items-center gap-3">
                                            {item.isDone ? (
                                                <CheckCircle size={18} className="text-[#46523C]" />
                                            ) : (
                                                <Clock size={18} className="text-[#D3A9A0]" />
                                            )}
                                            <div>
                                                <p className={`text-sm font-bold ${item.isDone ? 'text-[#46523C]' : 'text-[#241F1B]'}`}>{item.name}</p>
                                                <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">
                                                    {item.teeth?.length > 1 ? `Piezas ${item.tooth || item.teeth.join(', ')}` : item.tooth ? `Pieza ${item.tooth}` : 'Sin pieza'}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <span className="text-xs font-bold text-[#5E554E]">${Number(item.price || 0).toLocaleString()}</span>
                                            {esQuoteAgendable && !item.isDone && (
                                                item.data?.appointment_id ? (
                                                    // Guard anti doble conversión: ítem ya agendado
                                                    <span
                                                        title={`Cita agendada${item.data.fecha ? ` el ${item.data.fecha.split('-').reverse().join('/')}` : ''}${item.data.hora ? ` ${item.data.hora}` : ''}`}
                                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] text-[10px] font-black uppercase tracking-widest border border-[#46523C]/30 text-[#46523C] bg-[#46523C]/10"
                                                    >
                                                        <CalendarCheck size={12} /> Agendada
                                                    </span>
                                                ) : (
                                                    <button
                                                        onClick={() => abrirAgendar(quote, item)}
                                                        title="Agendar tratamiento"
                                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] text-[10px] font-black uppercase tracking-widest bg-[#46523C] text-white hover:bg-[#36402F] transition-all shadow-sm"
                                                    >
                                                        <CalendarPlus size={12} /> Agendar
                                                    </button>
                                                )
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </Card>
                    );
                })}
            </div>

            {/* C3: modal de agendamiento (mismo esquema que ApptModal) */}
            {agendar && (
                <div className="fixed inset-0 z-[150] bg-[#241F1B]/40 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
                    <Card className="w-full max-w-md shadow-2xl p-6 md:p-8 flex flex-col max-h-[90vh] bg-white/95 border-[#D9D2C7]/50 rounded-[3px]">
                        <div className="flex justify-between items-center border-b border-[#D9D2C7]/40 pb-4 shrink-0">
                            <div>
                                <h3 className="font-black text-xl text-[#241F1B] tracking-tight">Agendar tratamiento</h3>
                                <p className="text-xs font-bold text-[#46523C] mt-1 uppercase tracking-widest">{agendar.item.name}</p>
                                {agendar.item.tooth && <p className="text-[11px] font-bold text-[#5E554E]">Pieza: {agendar.item.tooth}</p>}
                            </div>
                        </div>
                        <div className="overflow-y-auto custom-scrollbar flex-1 py-4 space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <InputField
                                    label="Fecha"
                                    type="date"
                                    value={agendar.form.date}
                                    onChange={e => setAgendar({ ...agendar, form: { ...agendar.form, date: e.target.value } })}
                                />
                                <InputField
                                    label="Hora"
                                    type="time"
                                    value={agendar.form.time}
                                    onChange={e => setAgendar({ ...agendar, form: { ...agendar.form, time: e.target.value } })}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] ml-1">Duración</label>
                                <select
                                    className="w-full px-4 py-3.5 rounded-[3px] border border-[#D9D2C7]/70 bg-[#FBFAF8] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 outline-none transition-all font-bold text-[#241F1B] text-sm appearance-none cursor-pointer"
                                    value={agendar.form.duration}
                                    onChange={e => setAgendar({ ...agendar, form: { ...agendar.form, duration: Number(e.target.value) } })}
                                >
                                    <option value={15}>15 minutos</option>
                                    <option value={30}>30 minutos</option>
                                    <option value={45}>45 minutos</option>
                                    <option value={60}>1 Hora</option>
                                    <option value={90}>1.5 Horas</option>
                                    <option value={120}>2 Horas</option>
                                </select>
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] ml-1">Odontólogo Tratante</label>
                                <select
                                    className="w-full px-4 py-3.5 rounded-[3px] border border-[#D9D2C7]/70 bg-[#FBFAF8] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 outline-none transition-all font-bold text-[#241F1B] text-sm appearance-none cursor-pointer"
                                    value={agendar.form.dentist_email}
                                    onChange={e => setAgendar({ ...agendar, form: { ...agendar.form, dentist_email: e.target.value } })}
                                >
                                    <option value="">Selecciona al Doctor...</option>
                                    {team.filter(m => m.role === 'admin' || m.role === 'dentist').map(doc => (
                                        <option key={doc.email} value={doc.email}>Dr/a. {doc.name}</option>
                                    ))}
                                </select>
                            </div>
                            {(() => {
                                const servicio = (catalog || []).find(c => c.name === agendar.item.name);
                                return servicio ? (
                                    <p className="text-[11px] font-bold text-[#5E554E] bg-[#FBFAF8] border border-[#D9D2C7]/50 rounded-[3px] p-3">
                                        Servicio del catálogo: <span className="text-[#46523C]">{servicio.name}</span> · ${Number(servicio.price || 0).toLocaleString()}
                                    </p>
                                ) : null;
                            })()}
                        </div>
                        <div className="flex gap-3 pt-4 border-t border-[#D9D2C7]/40 shrink-0">
                            <Button
                                className="px-5 !bg-white !text-[#5E554E] hover:!bg-[#FBFAF8] !border-[#D9D2C7]"
                                onClick={() => setAgendar(null)}
                            >
                                Cancelar
                            </Button>
                            <Button
                                variant="primary"
                                className="flex-1 py-4 text-xs tracking-widest uppercase shadow-lg shadow-[#46523C]/20"
                                onClick={confirmarAgendar}
                                disabled={agendando}
                            >
                                {agendando ? 'AGENDANDO...' : 'AGENDAR CITA'}
                            </Button>
                        </div>
                    </Card>
                </div>
            )}
        </div>
    );
}
