import React from 'react';
import { Calculator, CheckCircle, Clock } from 'lucide-react';
import { Card } from './UIComponents';
import { QUOTE_STATUS, quoteStatusKey, getQuoteStatus, isQuoteActiva, validarPiezasFDI } from '../utils/quoteStatus';

export default function ActiveQuotesTab({ getPatient, selectedPatientId, savePatientData, notify }) {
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
        const actualizados = (actual.clinical?.quotes || []).map(q =>
            String(q.id) === String(quoteId) ? { ...q, status: nuevoKey } : q
        );
        await savePatientData(selectedPatientId, {
            ...actual,
            clinical: { ...actual.clinical, quotes: actualizados },
        });
        notify?.('Estado del presupuesto actualizado');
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
                                        <span className="text-xs font-bold text-[#5E554E]">${Number(item.price || 0).toLocaleString()}</span>
                                    </div>
                                ))}
                            </div>
                        </Card>
                    );
                })}
            </div>
        </div>
    );
}
