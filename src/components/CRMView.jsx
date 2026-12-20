import React, { useState } from 'react';
import { Users, Star, MessageCircle, CalendarClock, ArrowRight, CheckCircle2, RefreshCw, PhoneOff, XCircle, History } from 'lucide-react';

// C5: resultados de contacto de recall (CRM) — registro de 1 clic.
const RESULTADOS = [
    { key: 'contactado', label: 'Contactado', icon: CheckCircle2, cls: 'bg-[#46523C] text-white border-[#46523C] hover:bg-[#36402F]' },
    { key: 're-agendado', label: 'Re-agendado', icon: RefreshCw, cls: 'bg-white text-[#46523C] border-[#46523C]/40 hover:bg-[#46523C]/10' },
    { key: 'sin-respuesta', label: 'Sin respuesta', icon: PhoneOff, cls: 'bg-white text-[#8A7F74] border-[#D9D2C7] hover:bg-[#FBFAF8]' },
    { key: 'descartado', label: 'Descartado', icon: XCircle, cls: 'bg-white text-[#D3A9A0] border-[#D3A9A0]/50 hover:bg-[#D3A9A0]/10' },
];

// Plantilla de WhatsApp para recall (config.data.wpRecallTemplate, editable en Ajustes).
const buildRecallMessage = (config, appt) => {
    const tpl = config?.wpRecallTemplate || 'Hola {nombre}, te saludamos de {clinica}. Vemos que ha pasado tiempo desde tu última visita ({fecha}) y nos encantaría agendar tu control. ¿Te envío horarios disponibles?';
    return tpl
        .replaceAll('{nombre}', appt.name.split(' ')[0])
        .replaceAll('{fecha}', appt.date.split('-').reverse().join('/'));
};

// C5: registro de contacto ({id, at, via, resultado, nota}) — helper a nivel de módulo
// para mantener la pureza de render (Date.now fuera del alcance del compilador).
const nuevoRegistroContacto = (resultado) => ({
    id: Date.now().toString(),
    at: new Date().toISOString(),
    via: 'crm',
    resultado,
    nota: '',
});

export default function CRMView({
    getRecalls, patientRecords,
    setActiveTab, setSelectedPatientId, sendWhatsApp, getPatientPhone,
    savePatientData, config = {}
}) {

    const registrarContacto = (appt, patientId, resultado) => {
        if (!patientId) return;
        const p = patientRecords[patientId];
        const nuevo = nuevoRegistroContacto(resultado);
        const previos = Array.isArray(p?.recallContacts) ? p.recallContacts : [];
        savePatientData(patientId, { ...p, recallContacts: [nuevo, ...previos] });
    };

    const [optInMsg, setOptInMsg] = useState('');

    return (
        <div className="space-y-8 animate-in fade-in pb-10">

            {/* --- ENCABEZADO BOUTIQUE --- */}
            <div className="flex flex-col md:flex-row justify-between md:items-end gap-6 pb-6 mb-4 border-b border-[#D9D2C7]/50 shrink-0">
                <div>
                    <div className="flex items-center gap-2 mb-2">
                        <Users size={14} className="text-[#8A7F74]"/>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Marketing & Retención</p>
                    </div>
                    <h2 className="text-4xl font-black text-[#241F1B] tracking-tighter">Retención</h2>
                    <p className="text-xs font-bold text-[#8A7F74] mt-2">Pacientes inactivos por más de 6 meses sin citas futuras.</p>
                </div>

                <div className="flex flex-col items-end gap-4">
                    <div className="flex items-center gap-4 px-6 py-4 bg-white rounded-[3px] border border-[#D9D2C7]/60 shadow-sm">
                        <div className="w-10 h-10 rounded-full bg-[#D3A9A0]/20 flex items-center justify-center text-[#D3A9A0] font-black text-lg">
                            {getRecalls.length}
                        </div>
                        <div className="flex flex-col">
                            <span className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Pacientes</span>
                            <span className="text-sm font-black text-[#241F1B]">Por Recuperar</span>
                        </div>
                    </div>
                </div>
            </div>

            {optInMsg && (
                <div className="rounded-[3px] border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-800">
                    {optInMsg}
                </div>
            )}

            {/* --- ESTADO VACÍO (Si no hay pacientes a recuperar) --- */}
            {getRecalls.length === 0 ? (
                <div className="p-16 border border-dashed border-[#D9D2C7] bg-[#FBFAF8]/50 rounded-[3px] text-center flex flex-col items-center gap-5">
                    <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center shadow-sm border border-[#D9D2C7]/50 text-[#D3A9A0]">
                        <Star size={40} strokeWidth={1.5}/>
                    </div>
                    <div>
                        <h4 className="font-black text-[#241F1B] text-2xl tracking-tight">¡Excelente trabajo!</h4>
                        <p className="text-sm text-[#5E554E] mt-2 font-bold max-w-md mx-auto leading-relaxed">
                            No tienes pacientes inactivos o atrasados en sus controles. Tu retención de clínica está al 100%.
                        </p>
                    </div>
                </div>
            ) : (
                /* --- CUADRÍCULA DE PACIENTES A RECUPERAR --- */
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                    {getRecalls.map(appt => {
                        const patientId = Object.keys(patientRecords).find(k => patientRecords[k]?.personal?.legalName === appt.name);
                        const patient = patientId ? patientRecords[patientId] : null;
                        // C5: historial de contactos de recall (últimos 3)
                        const historial = Array.isArray(patient?.recallContacts) ? patient.recallContacts.slice(0, 3) : [];
                        return (
                        <div key={appt.id} className="p-6 rounded-[3px] bg-white border border-[#D9D2C7]/50 shadow-sm hover:shadow-lg hover:border-[#D3A9A0]/50 transition-all flex flex-col justify-between group">

                            {/* Información del Paciente */}
                            <div className="flex items-start justify-between mb-6">
                                <div className="flex items-center gap-5">
                                    <div className="w-14 h-14 rounded-full bg-[#FBFAF8] flex items-center justify-center font-black text-2xl text-[#8A7F74] border border-[#D9D2C7]/40 group-hover:bg-[#D3A9A0] group-hover:text-white transition-colors shadow-sm">
                                        {appt.name.charAt(0).toUpperCase()}
                                    </div>
                                    <div>
                                        <h4 className="font-black text-[#241F1B] text-xl group-hover:text-[#D3A9A0] transition-colors">{appt.name}</h4>
                                        <div className="flex items-center gap-1.5 mt-1.5">
                                            <CalendarClock size={12} className="text-[#8A7F74]"/>
                                            <p className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E]">
                                                Última visita: <span className="text-[#D3A9A0]">{appt.date.split('-').reverse().join('/')}</span>
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Tratamiento Previo */}
                            <div className="bg-[#FBFAF8] p-4 rounded-[3px] border border-[#D9D2C7]/30 mb-4">
                                <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-1">Tratamiento Previo</p>
                                <p className="text-sm font-bold text-[#241F1B]">{appt.treatment || 'Sin registro en agenda'}</p>
                            </div>

                            {/* C5: Historial de contactos de recall (últimos 3) */}
                            {historial.length > 0 && (
                                <div className="mb-4">
                                    <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-2 flex items-center gap-1.5"><History size={12}/> Últimos contactos</p>
                                    <div className="space-y-1.5">
                                        {historial.map(h => (
                                            <div key={h.id} className="flex items-center justify-between bg-white border border-[#D9D2C7]/40 rounded-[3px] px-3 py-1.5">
                                                <span className="text-[11px] font-bold text-[#241F1B] capitalize">{h.resultado?.replace('-', ' ')}</span>
                                                <span className="text-[10px] font-bold text-[#8A7F74]">{h.at ? new Date(h.at).toLocaleDateString('es-CL') : ''}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* C5: Registro de contacto de 1 clic */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
                                {RESULTADOS.map(r => (
                                    <button key={r.key} onClick={() => registrarContacto(appt, patientId, r.key)}
                                        className={`flex items-center justify-center gap-1.5 py-2.5 rounded-[3px] border text-[10px] font-black uppercase tracking-wider transition-all ${r.cls}`}>
                                        <r.icon size={13}/> {r.label}
                                    </button>
                                ))}
                            </div>

                            {/* Botones de Acción */}
                            <div className="flex flex-col sm:flex-row gap-3 mt-auto">
                                <button onClick={()=>{
                                    setActiveTab('ficha');
                                    setSelectedPatientId(patientId);
                                }} className="flex-1 py-3.5 bg-white border border-[#D9D2C7] hover:bg-[#FBFAF8] text-[#241F1B] rounded-[3px] text-[11px] font-black uppercase tracking-widest transition-all shadow-sm flex items-center justify-center gap-2">
                                    Ver Ficha <ArrowRight size={14}/>
                                </button>

                                <button onClick={()=>{
                                    // C5: plantilla editable desde Ajustes (config.data.wpRecallTemplate)
                                    if (patientRecords[patientId]?.communicationPrefs?.marketingWhatsApp !== true) {
                                        setOptInMsg('Sin autorización de marketing por WhatsApp para este paciente. Regístrala en la ficha → Consentimientos → Autorizaciones de contacto antes de contactar.');
                                        return;
                                    }
                                    setOptInMsg('');
                                    const msg = buildRecallMessage(config, appt);
                                    sendWhatsApp(getPatientPhone(patientId, appt.name), msg);
                                }}
                                className="flex-[1.5] py-3.5 bg-[#46523C] hover:bg-[#36402F] text-white rounded-[3px] text-[11px] font-black uppercase tracking-widest transition-all shadow-lg shadow-[#46523C]/20 flex items-center justify-center gap-2 hover:-translate-y-0.5">
                                    <MessageCircle size={16}/> Contactar por WhatsApp
                                </button>
                            </div>
                        </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
