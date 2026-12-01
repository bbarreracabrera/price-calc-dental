import React from 'react';
import { Calculator, CheckCircle, Clock } from 'lucide-react';
import { Card } from './UIComponents';

export default function ActiveQuotesTab({ getPatient, selectedPatientId }) {
    const patient = getPatient(selectedPatientId);
    const quotes = patient.clinical?.quotes || [];
    const teeth = patient.clinical?.teeth || {};

    // Filtramos para mostrar solo los presupuestos que están en proceso
    const activeQuotes = quotes.filter(q => q.status === 'en_proceso' || q.status === 'pending');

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
                <h2 className="text-4xl font-black text-[#241F1B] tracking-tighter mt-1">Presupuestos en proceso</h2>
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
                    
                    // MAGIA: Cruzamos los ítems del presupuesto con el estado real del odontograma
                    const processedItems = (quote.items || []).map(item => {
                        let isDone = false;
                        
                        if (item.tooth && teeth[item.tooth]) {
                            const tData = teeth[item.tooth];
                            // Si el tratamiento en el odontograma coincide en nombre y está completado, marcamos check
                            if (tData.treatment?.name === item.name && tData.treatment?.status === 'completed') {
                                isDone = true;
                            }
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
                                </div>
                                <div className="text-right">
                                    <p className="text-2xl font-black text-[#241F1B]">${Number(quote.total || 0).toLocaleString()}</p>
                                    <p className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest">Total</p>
                                </div>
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
                                                {item.tooth && <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Pieza {item.tooth}</p>}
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
