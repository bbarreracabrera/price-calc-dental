import React from 'react';
import { Camera, Building2, Link, Copy, CalendarDays, Clock } from 'lucide-react';
import { Card } from '../UIComponents';
import { formatRUT } from '../../constants';
import { inputClass, labelClass, DEFAULT_SCHEDULE } from './ui';

// --- IDENTIDAD VISUAL (logo) ---
export function ClinicIdentitySection({ config, logoInputRef, handleLogoUpload }) {
    return (
        <Card className="rounded-[2.5rem] border border-[#D9D2C7]/60 bg-white p-8 shadow-sm">
            <h3 className="font-black text-xl text-[#241F1B] mb-6 flex items-center gap-2">
                <Camera className="text-[#D3A9A0]"/> Identidad Visual
            </h3>
            <div onClick={()=>logoInputRef.current.click()} className="w-full max-w-md p-8 border-2 border-dashed border-[#D9D2C7] bg-[#FBFAF8] rounded-[2rem] flex flex-col items-center justify-center cursor-pointer hover:bg-white hover:border-[#8A7F74] transition-all shadow-inner group">
                <input type="file" ref={logoInputRef} className="hidden" accept="image/*" onChange={handleLogoUpload}/>
                {config.logo ? (
                    <div className="flex flex-col items-center gap-4">
                        <img src={config.logo} className="h-24 object-contain drop-shadow-sm transition-transform group-hover:scale-105" alt="Logo Clínica"/>
                        <span className="text-[11px] font-black uppercase tracking-widest text-[#8A7F74] bg-white px-4 py-1.5 rounded-full border border-[#D9D2C7]/50 shadow-sm">Cambiar Logo</span>
                    </div>
                ) : (
                    <div className="flex flex-col items-center gap-3 opacity-60 group-hover:opacity-100 transition-opacity">
                        <div className="w-16 h-16 rounded-full bg-white shadow-sm flex items-center justify-center text-[#8A7F74] border border-[#D9D2C7] group-hover:scale-110 transition-transform"><Camera size={28}/></div>
                        <span className="text-[11px] font-black uppercase tracking-widest text-[#46523C]">Click para subir logo</span>
                        <p className="text-xs font-bold text-[#5E554E]">Formato PNG transparente recomendado</p>
                    </div>
                )}
            </div>
        </Card>
    );
}

// --- DATOS GENERALES Y LINK PÚBLICO ---
export function ClinicDataSection({ config, setConfigLocal, notify }) {
    return (
        <Card className="rounded-[2.5rem] border border-[#D9D2C7]/60 bg-white p-8 shadow-sm">
            <h3 className="font-black text-xl text-[#241F1B] mb-6 flex items-center gap-2 border-b border-[#D9D2C7]/50 pb-4">
                <Building2 className="text-[#8A7F74]"/> Datos de la Clínica
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

                <div className="md:col-span-2 p-5 bg-indigo-50/50 border border-indigo-100 rounded-3xl mb-2">
                    <div className="flex justify-between items-center mb-2 ml-2">
                        <label className="text-[11px] font-black uppercase tracking-widest text-indigo-800/60 block">Link de Reservas (Slug)</label>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-3">
                        <div className="relative flex items-center flex-1">
                            <Link size={16} className="absolute left-4 text-indigo-400" />
                            <span className="absolute left-11 text-indigo-900/40 font-bold text-sm hidden sm:block">?reserva=</span>
                            <input
                                className={`${inputClass} !bg-white !border-indigo-100 !text-indigo-900 focus:!border-indigo-400 sm:pl-[100px] pl-11`}
                                placeholder="clinica-shining"
                                value={config.publicSlug || ''}
                                onChange={e => {
                                    const slug = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-');
                                    setConfigLocal({...config, publicSlug: slug});
                                }}
                            />
                        </div>
                        <button
                            onClick={() => {
                                if(!config.publicSlug) {
                                    notify("Primero escribe un nombre para tu enlace.");
                                    return;
                                }
                                const fullLink = `${window.location.origin}/?reserva=${config.publicSlug}`;
                                navigator.clipboard.writeText(fullLink);
                                notify("🔗 Enlace copiado al portapapeles");
                            }}
                            className="px-6 py-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-black text-[11px] uppercase tracking-widest transition-all shadow-md flex items-center justify-center gap-2"
                        >
                            <Copy size={16} /> Copiar Link
                        </button>
                    </div>
                    <p className="text-[11px] text-indigo-800/50 font-bold mt-3 ml-2 uppercase tracking-widest">
                        Pega este enlace en tu Instagram o envíalo por WhatsApp a tus pacientes.
                    </p>
                </div>

                <div><label className={labelClass}>Nombre Clínica / Doctor</label><input className={inputClass} placeholder="Ej: Clínica ShiningCloud" value={config.name || ''} onChange={e=>setConfigLocal({...config, name:e.target.value})} /></div>
                <div><label className={labelClass}>RUT Profesional / Empresa</label><input className={inputClass} placeholder="12.345.678-9" value={config.rut || ''} onChange={e=>setConfigLocal({...config, rut: formatRUT(e.target.value)})} /></div>
                <div><label className={labelClass}>Especialidad Principal</label><input className={inputClass} placeholder="Ej: Odontología Integral" value={config.specialty || ''} onChange={e=>setConfigLocal({...config, specialty:e.target.value})} /></div>
                <div><label className={labelClass}>Teléfono de Contacto</label><input className={inputClass} placeholder="+56 9 1234 5678" value={config.phone || ''} onChange={e=>setConfigLocal({...config, phone:e.target.value})} /></div>
                <div className="md:col-span-2"><label className={labelClass}>Dirección Física</label><input className={inputClass} placeholder="Av. Siempre Viva 123, Oficina 405" value={config.address || ''} onChange={e=>setConfigLocal({...config, address:e.target.value})} /></div>
            </div>
        </Card>
    );
}

// --- HORARIOS DE ATENCIÓN ONLINE ---
export function ClinicScheduleSection({ config, setConfigLocal }) {
    const schedule = config.schedule || DEFAULT_SCHEDULE;

    const handleScheduleChange = (day, field, value) => {
        const updatedSchedule = { ...schedule, [day]: { ...schedule[day], [field]: value } };
        setConfigLocal({ ...config, schedule: updatedSchedule });
    };

    return (
        <Card className="rounded-[2.5rem] border border-[#D9D2C7]/60 bg-[#FBFAF8] p-8 shadow-inner">
            <div className="flex justify-between items-center mb-6 border-b border-[#D9D2C7]/50 pb-4">
                <div>
                    <h3 className="font-black text-xl text-[#241F1B] flex items-center gap-2"><CalendarDays className="text-[#46523C]"/> Horarios de Atención Online</h3>
                    <p className="text-xs text-[#5E554E] font-bold mt-1">Configura los bloques en los que los pacientes podrán agendar automáticamente.</p>
                </div>
            </div>
            <div className="space-y-4">
                {Object.keys(DEFAULT_SCHEDULE).map((day) => (
                    <div key={day} className={`flex flex-col xl:flex-row items-start xl:items-center gap-4 p-4 rounded-2xl border transition-colors ${schedule[day].active ? 'bg-white border-[#D9D2C7]/80 shadow-sm' : 'bg-stone-50 border-stone-200 opacity-60'}`}>
                        <div className="flex items-center gap-3 w-40 shrink-0">
                            <div className={`w-10 h-5 rounded-full flex items-center cursor-pointer transition-colors px-0.5 ${schedule[day].active ? 'bg-[#46523C]' : 'bg-stone-300'}`} onClick={() => handleScheduleChange(day, 'active', !schedule[day].active)}>
                                <div className={`w-4 h-4 bg-white rounded-full shadow-sm transition-transform ${schedule[day].active ? 'translate-x-5' : 'translate-x-0'}`}></div>
                            </div>
                            <span className={`font-black text-sm ${schedule[day].active ? 'text-[#241F1B]' : 'text-[#5E554E]'}`}>{day}</span>
                        </div>
                        <div className={`flex flex-wrap md:flex-nowrap items-center gap-3 transition-opacity ${schedule[day].active ? 'opacity-100' : 'opacity-30 pointer-events-none'}`}>
                            <div className="flex items-center gap-2 bg-[#FBFAF8] px-3 py-2 rounded-xl border border-[#D9D2C7]/50">
                                <Clock size={12} className="text-[#8A7F74]"/><span className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mr-1">Mañana:</span>
                                <input type="time" className="bg-transparent font-bold text-xs text-[#241F1B] outline-none" value={schedule[day].start1} onChange={(e) => handleScheduleChange(day, 'start1', e.target.value)} />
                                <span className="text-[#D9D2C7] font-bold">-</span>
                                <input type="time" className="bg-transparent font-bold text-xs text-[#241F1B] outline-none" value={schedule[day].end1} onChange={(e) => handleScheduleChange(day, 'end1', e.target.value)} />
                            </div>
                            <div className="flex items-center gap-2 bg-[#FBFAF8] px-3 py-2 rounded-xl border border-[#D9D2C7]/50">
                                <Clock size={12} className="text-[#8A7F74]"/><span className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mr-1">Tarde:</span>
                                <input type="time" className="bg-transparent font-bold text-xs text-[#241F1B] outline-none" value={schedule[day].start2} onChange={(e) => handleScheduleChange(day, 'start2', e.target.value)} />
                                <span className="text-[#D9D2C7] font-bold">-</span>
                                <input type="time" className="bg-transparent font-bold text-xs text-[#241F1B] outline-none" value={schedule[day].end2} onChange={(e) => handleScheduleChange(day, 'end2', e.target.value)} />
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </Card>
    );
}
