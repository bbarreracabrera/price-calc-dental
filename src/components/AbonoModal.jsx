import React, { useState } from 'react';
import { X, User } from 'lucide-react';
import { InputField } from './UIComponents';
import { getLocalDate } from '../constants';
import { isQuoteActiva } from '../utils/quoteStatus';
import { PAYMENT_METHODS, DEFAULT_PAYMENT_METHOD } from '../utils/paymentMethods';
import { supabase } from '../supabase';

export default function AbonoModal({
    selectedFinancialRecord, setModal, paymentInput, setPaymentInput,
    financialRecords, setFinancialRecords, notify,
    session, team = [], patientRecords = {}, handleGeneratePDF,
}) {
    // F10 (A6): validación de monto + confirmación de saldo a favor.
    // Estado local (los hooks van antes del early return de abajo).
    const [confirmarExceso, setConfirmarExceso] = useState(false);
    const [registrando, setRegistrando] = useState(false);

    if (!selectedFinancialRecord) return null;

    const totalPaid = (selectedFinancialRecord.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0)
        + (selectedFinancialRecord.paid && !selectedFinancialRecord.payments ? selectedFinancialRecord.paid : 0);
    const debt = (selectedFinancialRecord.total || 0) - totalPaid;

    // B2: resolver el paciente del ingreso (por id o por nombre) para ofrecer
    // sus presupuestos activos como destino del abono.
    const paciente = selectedFinancialRecord.patientId && patientRecords[selectedFinancialRecord.patientId]
        ? patientRecords[selectedFinancialRecord.patientId]
        : Object.values(patientRecords).find(p => p && (
            p.personal?.legalName === selectedFinancialRecord.patientName
            || p.name === selectedFinancialRecord.patientName
        ));
    const presupuestosActivos = (paciente?.clinical?.quotes || []).filter(isQuoteActiva);

    // F10 (A6): error inline derivado del valor del input (sin estado extra:
    // se recalcula en cada render). monto <= 0 o no numérico: bloqueante.
    const montoIngresado = Number(paymentInput.amount);
    const montoInvalido = paymentInput.amount === '' || paymentInput.amount === null || Number.isNaN(montoIngresado) || montoIngresado <= 0;
    // F10 (A6): tope contra el saldo pendiente. Si el abono excede la deuda,
    // el excedente queda como saldo a favor del paciente: NO se bloquea el
    // registro (es un caso legítimo, p. ej. abono que cubre copago futuro)
    // pero exige confirmación explícita para evitar capturas erradas.
    const excedeSaldo = !montoInvalido && montoIngresado > debt;

    return (
        <div className="fixed inset-0 z-[100] bg-[#241F1B]/60 flex items-end md:items-center justify-center p-0 md:p-4">
            <div className="bg-white rounded-[3px] w-full md:max-w-md p-6 max-h-[95vh] overflow-y-auto shadow-2xl border border-[#D9D2C7]/50">

                {/* Header */}
                <div className="flex justify-between items-center border-b border-[#D9D2C7]/50 pb-4 mb-5">
                    <div>
                        <h3 className="text-xl font-black text-[#241F1B]">{selectedFinancialRecord.patientName}</h3>
                        <p className="text-xs font-bold text-[#5E554E] mt-0.5">{selectedFinancialRecord.date}</p>
                        {/* B4: trazabilidad de boleta a nivel de registro */}
                        {selectedFinancialRecord.boleta_emitida && (
                            <p className="text-[11px] font-black uppercase tracking-widest text-[#5F7A61] mt-1">
                                Boleta emitida{selectedFinancialRecord.boleta_fecha ? ` · ${String(selectedFinancialRecord.boleta_fecha).slice(0, 10)}` : ''}
                                {selectedFinancialRecord.folio ? ` · Folio ${selectedFinancialRecord.folio}` : ''}
                            </p>
                        )}
                    </div>
                    <button
                        onClick={() => setModal(null)}
                        className="w-9 h-9 flex items-center justify-center rounded-full bg-[#FBFAF8] text-[#5E554E] hover:bg-[#D9D2C7]/40 hover:text-[#241F1B] transition-colors border border-[#D9D2C7]/50"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Stat boxes */}
                <div className="grid grid-cols-3 gap-2 text-center mb-5">
                    <div className="p-3 bg-[#FBFAF8] border border-[#D9D2C7]/50 rounded-[3px]">
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-1">Total</p>
                        <p className="font-black text-[#241F1B]">${(selectedFinancialRecord.total || 0).toLocaleString()}</p>
                    </div>
                    <div className="p-3 bg-[#46523C]/5 border border-[#46523C]/20 rounded-[3px]">
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#46523C] mb-1">Pagado</p>
                        <p className="font-black text-[#46523C]">${totalPaid.toLocaleString()}</p>
                    </div>
                    <div className="p-3 bg-[#D3A9A0]/10 border border-[#D3A9A0]/20 rounded-[3px]">
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#D3A9A0] mb-1">Deuda</p>
                        <p className="font-black text-[#D3A9A0]">${debt.toLocaleString()}</p>
                    </div>
                </div>

                {/* New payment form */}
                <div className="bg-[#FBFAF8] border border-[#D9D2C7]/50 rounded-[3px] p-4 mb-5 space-y-3">
                    <h4 className="font-black text-sm text-[#241F1B]">Registrar Nuevo Abono</h4>
                    <div className="space-y-1">
                        <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] block">Fecha del pago</label>
                        <input
                            type="date"
                            value={paymentInput.date}
                            onChange={e => setPaymentInput({ ...paymentInput, date: e.target.value })}
                            className="w-full p-3 border border-[#D9D2C7] rounded-[3px] bg-[#FBFAF8] text-[#241F1B] font-bold text-sm outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                        />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        <InputField
                            type="number"
                            placeholder="$ Monto"
                            value={paymentInput.amount}
                            onChange={e => setPaymentInput({ ...paymentInput, amount: e.target.value })}
                        />
                        {/* F10 (A6): error inline boutique bajo el monto */}
                        <div className="md:col-span-1">
                            {montoInvalido && paymentInput.amount !== '' && (
                                <p className="text-[11px] font-black uppercase tracking-widest text-[#B4553F] mt-1">Ingresa un monto mayor a $0</p>
                            )}
                            {!montoInvalido && excedeSaldo && (
                                <p className="text-[11px] font-black uppercase tracking-widest text-[#8A7F74] mt-1">El abono excede la deuda de ${Math.max(debt, 0).toLocaleString()}</p>
                            )}
                        </div>
                        <select
                            className="w-full p-3 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] text-[#241F1B] font-bold text-xs outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                            value={paymentInput.method}
                            onChange={e => setPaymentInput({ ...paymentInput, method: e.target.value })}
                        >
                            {/* B5: el selector nace del catálogo único de métodos */}
                            {PAYMENT_METHODS.map(m => (
                                <option key={m} value={m}>{m}</option>
                            ))}
                        </select>
                        <InputField
                            placeholder="N° Boleta (Opc.)"
                            value={paymentInput.receiptNumber}
                            onChange={e => setPaymentInput({ ...paymentInput, receiptNumber: e.target.value })}
                        />
                    </div>
                    {/* B2: imputación opcional del abono a un presupuesto activo.
                        El abono guardado lleva quote_id y el saldo se refleja al
                        re-imprimir el presupuesto desde la ficha. */}
                    {presupuestosActivos.length > 0 && (
                        <div className="space-y-1">
                            <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] block">Imputar a presupuesto (opcional)</label>
                            <select
                                className="w-full p-3 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] text-[#241F1B] font-bold text-xs outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                                value={paymentInput.quoteId || ''}
                                onChange={e => setPaymentInput({ ...paymentInput, quoteId: e.target.value || null })}
                            >
                                <option value="">Sin imputar a presupuesto</option>
                                {presupuestosActivos.map(q => (
                                    <option key={q.id} value={q.id}>
                                        #{String(q.id).slice(-4)} · {q.date} · ${Number(q.total || 0).toLocaleString()}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}
                    {/* F10 (A6): confirmación explícita si el abono excede el saldo pendiente */}
                    {excedeSaldo && (
                        <label className="flex items-start gap-2 p-2 bg-[#8A7F74]/5 border border-[#8A7F74]/20 rounded-[3px] cursor-pointer">
                            <input
                                type="checkbox"
                                checked={confirmarExceso}
                                onChange={e => setConfirmarExceso(e.target.checked)}
                                className="mt-0.5 accent-[#5E554E]"
                            />
                            <span className="text-[11px] font-bold text-[#5E554E] leading-snug">
                                Registrar igualmente: el excedente (${(montoIngresado - Math.max(debt, 0)).toLocaleString()}) queda como saldo a favor del paciente.
                            </span>
                        </label>
                    )}
                    <button
                        className="w-full py-3 bg-[#241F1B] hover:bg-[#1a1512] text-white font-black text-xs uppercase tracking-widest rounded-[3px] transition-colors"
                        disabled={registrando}
                        onClick={async () => {
                            // F10 (A6): validar monto > 0 (antes aceptaba 0, negativos y vacíos)
                            if (montoInvalido) {
                                notify?.('Ingresa un monto de abono válido (mayor a $0)', 'error');
                                return;
                            }
                            // F10 (A6): tope contra el saldo pendiente, con confirmación explícita
                            if (excedeSaldo && !confirmarExceso) {
                                notify?.('El abono excede la deuda pendiente. Confirma el saldo a favor para continuar.', 'error');
                                return;
                            }
                            if (registrando) return;
                            setRegistrando(true);

                            const autor = session?.user?.email || 'Desconocido';
                            const newPayment = {
                                amount: Number(paymentInput.amount),
                                method: paymentInput.method,
                                // A4: respetar la fecha elegida en "Fecha del pago"
                                // (default hoy, pero guarda lo que el usuario indicó).
                                date: paymentInput.date || getLocalDate(),
                                receiptNumber: paymentInput.receiptNumber,
                                received_by: autor
                            };
                            // B2: si el usuario imputó el abono a un presupuesto,
                            // guardamos quote_id dentro del pago (data JSONB).
                            if (paymentInput.quoteId) newPayment.quote_id = String(paymentInput.quoteId);

                            try {
                                // RPC atómica con FOR UPDATE: evita pisar abonos de
                                // MercadoPago u otra pestaña que escriban el JSONB.
                                const { data: res, error } = await supabase.rpc('cxc_append_manual_abono', {
                                    p_financial_id: selectedFinancialRecord.id,
                                    p_abono: newPayment,
                                });
                                if (error || !res?.ok) {
                                    console.error('Error registrando abono:', error || res);
                                    notify?.('No se pudo registrar el abono. Revisa tu conexión e intenta de nuevo.', 'error');
                                    return;
                                }
                                const nr = {
                                    ...selectedFinancialRecord,
                                    ...(res.financial || {}),
                                    id: selectedFinancialRecord.id,
                                    paid: Number(res.paid) || 0,
                                    payments: res.financial?.payments || [...(selectedFinancialRecord.payments || []), res.abono],
                                    boleta_emitida: false,
                                };
                                // El registro puede venir del histórico completo de Deudores y
                                // no estar en financialRecords (rango de 90 días): si falta, se
                                // agrega para que el pago quede visible y cuente en la deuda.
                                setFinancialRecords(prev => {
                                    const base = Array.isArray(prev) ? prev : financialRecords;
                                    return base.some(h => h.id === nr.id)
                                        ? base.map(h => h.id === nr.id ? nr : h)
                                        : [nr, ...base];
                                });
                                setModal(null);
                                setPaymentInput({ amount: '', method: 'Efectivo', date: getLocalDate(), receiptNumber: '', quoteId: null });
                                notify("Abono Registrado");
                            } catch (err) {
                                console.error('Error de red registrando abono:', err);
                                notify?.('No se pudo registrar el abono. Revisa tu conexión e intenta de nuevo.', 'error');
                            } finally {
                                setRegistrando(false);
                            }
                        }}
                    >
                        {registrando ? 'Registrando...' : 'Confirmar Pago'}
                    </button>
                </div>

                {/* Payment history */}
                <div className="space-y-2">
                    <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Historial de Pagos</p>
                    {(selectedFinancialRecord.payments || []).length > 0 ? (
                        selectedFinancialRecord.payments.map((p, i) => (
                            <div key={i} className="flex flex-col gap-1 p-3 bg-[#FBFAF8] border border-[#D9D2C7]/40 rounded-[3px]">
                                <div className="flex justify-between items-center text-xs">
                                    <div className="flex gap-2 items-center">
                                        <span className="text-[#5E554E] font-bold">{p.date}</span>
                                        <span className="font-black text-[#241F1B]">{p.method}</span>
                                        {p.receiptNumber && (
                                            <span className="text-[11px] bg-[#D9D2C7]/40 text-[#5E554E] px-1.5 py-0.5 rounded font-mono tracking-wider border border-[#D9D2C7]">
                                                Bol: {p.receiptNumber}
                                            </span>
                                        )}
                                    </div>
                                    <span className="font-black text-[#46523C]">+${p.amount.toLocaleString()}</span>
                                </div>
                                {p.received_by && (
                                    <div className="flex items-center gap-1 text-[#5E554E]">
                                        <User size={9} />
                                        <span className="text-[11px] uppercase tracking-widest font-black">
                                            Recibido por: {team.find(m => m.email === p.received_by)?.name || p.received_by.split('@')[0]}
                                        </span>
                                    </div>
                                )}
                                {/* B4: boleta y folio por abono */}
                                {(p.boleta_emitida || p.folio || p.receiptNumber) && (
                                    <div className="flex items-center gap-2 text-[11px] font-bold">
                                        {p.boleta_emitida && (
                                            <span className="text-[#5F7A61] uppercase tracking-widest font-black">
                                                Boleta emitida{p.boleta_fecha ? ` · ${String(p.boleta_fecha).slice(0, 10)}` : ''}
                                            </span>
                                        )}
                                        {(p.folio || p.receiptNumber) && (
                                            <span className="text-[#5E554E]">Folio: {p.folio || p.receiptNumber}</span>
                                        )}
                                    </div>
                                )}
                                {/* Comprobante POR ABONO: usa el monto/método/fecha de
                                    este pago concreto, no el total del ingreso. El
                                    guard avisa si no hay abono (no debería pasar:
                                    viene del map, pero si la fila trajo payments
                                    corruptos el click no se queda mudo). */}
                                <button
                                    onClick={() => {
                                        if (!p) {
                                            notify?.('Selecciona un abono para generar su comprobante.', 'error');
                                            return;
                                        }
                                        if (!handleGeneratePDF) return;
                                        handleGeneratePDF('comprobante', {
                                            paciente: paciente || null,
                                            ingreso: selectedFinancialRecord,
                                            abono: p,
                                        });
                                    }}
                                    className="self-start px-2 py-1 rounded-[3px] text-[10px] font-black uppercase tracking-widest text-[#241F1B] bg-white border border-[#D9D2C7] hover:border-[#46523C] hover:bg-[#46523C]/5 transition-all"
                                >
                                    Comprobante
                                </button>
                            </div>
                        ))
                    ) : (
                        <p className="text-xs font-bold text-[#5E554E] text-center py-4">Sin abonos registrados.</p>
                    )}
                </div>
            </div>
        </div>
    );
}
