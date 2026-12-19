import React from 'react';
import { FlaskConical, Plus, Mail, Phone, Trash2 } from 'lucide-react';
import { Card } from '../UIComponents';
import { labelClass } from './ui';
import { FindLabsSection } from './FindLabsSection';

// Hora actual encapsulada en helper de módulo para el cálculo del cooldown de
// reenvío de invitaciones (se evalúa en cada render, como antes).
const ahoraMs = () => Date.now();

// --- DIRECTORIO DE LABORATORIOS ---
export function LabsSection({
    laboratories, newLab, setNewLab,
    handleAddLab, handleResendInvite, handleDeleteLab,
    clinicEmail, notify, setModal, setNewLabWork
}) {
    const ahora = ahoraMs();

    return (
        <Card className="rounded-[2.5rem] border border-[#D9D2C7]/60 bg-white p-8 shadow-sm">
            <h3 className="font-black text-xl text-[#241F1B] mb-6 flex items-center gap-2 border-b border-[#D9D2C7]/50 pb-4">
                <FlaskConical className="text-[#46523C]"/> Directorio de Laboratorios
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 bg-[#FBFAF8] p-5 rounded-3xl border border-[#D9D2C7]/50 mb-8 shadow-inner items-end">
                <div className="md:col-span-4 space-y-1">
                    <label className={labelClass}>Nombre del Lab</label>
                    <input className="w-full p-3.5 rounded-xl bg-white border border-[#D9D2C7] outline-none font-bold text-sm text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors" placeholder="Ej: Lab Cerámico Sur" value={newLab.name} onChange={e=>setNewLab({...newLab, name:e.target.value})}/>
                </div>
                <div className="md:col-span-4 space-y-1">
                    <label className={labelClass}>Correo (Acceso Online)</label>
                    <div className="relative">
                        <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#D9D2C7]" />
                        <input className="w-full pl-10 pr-3 py-3.5 rounded-xl bg-white border border-[#D9D2C7] outline-none font-bold text-sm text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors" placeholder="contacto@lab.com" value={newLab.email} onChange={e=>setNewLab({...newLab, email:e.target.value})}/>
                    </div>
                </div>
                <div className="md:col-span-4 space-y-1">
                    <label className={labelClass}>Teléfono (Opcional)</label>
                    <div className="relative">
                        <Phone size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#D9D2C7]" />
                        <input className="w-full pl-10 pr-3 py-3.5 rounded-xl bg-white border border-[#D9D2C7] outline-none font-bold text-sm text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors" placeholder="+56 9..." value={newLab.phone} onChange={e=>setNewLab({...newLab, phone:e.target.value})}/>
                    </div>
                </div>
                <div className="md:col-span-12 mt-2">
                    <button
                        className="w-full h-[50px] bg-[#D3A9A0] hover:bg-[#b09088] text-white rounded-xl font-black text-[11px] uppercase tracking-widest transition-all shadow-lg shadow-[#D3A9A0]/30 flex items-center justify-center gap-2"
                        onClick={handleAddLab}
                    >
                        <Plus size={16}/> Añadir Laboratorio
                    </button>
                </div>
            </div>

            <div className="space-y-3">
                <label className={labelClass}>Laboratorios Registrados ({laboratories.length})</label>
                {laboratories.length === 0 ? (
                    <p className="text-xs text-[#5E554E] font-bold py-4 text-center border-2 border-dashed border-[#D9D2C7] rounded-2xl bg-[#FBFAF8]">Aún no has registrado laboratorios.</p>
                ) : (
                    laboratories.map(lab => {
                        const isPending = !lab.accepted_at;
                        const lastSent = lab.last_invite_sent_at ? new Date(lab.last_invite_sent_at) : null;
                        const minutesSinceLastSent = lastSent
                            ? Math.floor((ahora - lastSent.getTime()) / 60000)
                            : null;
                        const canResend = minutesSinceLastSent === null || minutesSinceLastSent >= 2;

                        return (
                            <div key={lab.id} className="flex flex-col sm:flex-row sm:items-center gap-4 p-5 bg-white rounded-2xl border border-[#D9D2C7]/40 hover:border-[#46523C] transition-all shadow-sm">
                                <div className="flex items-center gap-4 flex-1 min-w-0">
                                    <div className="w-10 h-10 rounded-xl bg-[#46523C]/10 flex items-center justify-center text-[#46523C] shrink-0"><FlaskConical size={20}/></div>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap mb-1">
                                            <p className="font-black text-[#241F1B] truncate">{lab.name}</p>
                                            {lab.email && (isPending ? (
                                                <span className="text-[11px] uppercase tracking-widest font-bold px-2 py-0.5 rounded-full bg-[#D9A86C]/20 text-[#9A6E2C] shrink-0">Pendiente</span>
                                            ) : (
                                                <span className="text-[11px] uppercase tracking-widest font-bold px-2 py-0.5 rounded-full bg-[#46523C]/20 text-[#46523C] shrink-0">Activo</span>
                                            ))}
                                        </div>
                                        <div className="flex gap-3 flex-wrap">
                                            {lab.email && <span className="text-[11px] font-bold text-[#5E554E] truncate">{lab.email}</span>}
                                            {lab.phone && <span className="text-[11px] font-bold text-[#5E554E]">{lab.phone}</span>}
                                        </div>
                                        {lab.email && isPending && lab.invited_at && (
                                            <p className="text-[11px] text-[#5E554E] mt-1">
                                                Invitado el {new Date(lab.invited_at).toLocaleDateString('es-CL')}
                                            </p>
                                        )}
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    {lab.email && isPending && (
                                        <button
                                            onClick={() => handleResendInvite(lab)}
                                            disabled={!canResend}
                                            title={canResend ? 'Reenviar invitación' : `Espera ${2 - (minutesSinceLastSent || 0)} min más`}
                                            className="flex items-center gap-1.5 px-3 py-2 text-[11px] font-black uppercase tracking-widest rounded-xl bg-[#241F1B] text-white hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
                                        >
                                            <Mail size={12}/> Reenviar
                                        </button>
                                    )}
                                    <button onClick={() => handleDeleteLab(lab.id)} className="p-2 text-[#D9D2C7] hover:bg-red-50 hover:text-red-500 rounded-lg transition-all" title="Eliminar Laboratorio"><Trash2 size={18}/></button>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>

            {/* Tanda 1 Shining Cloud Labs (L4b): modelo enlazado — labs
                auto-registrados en public.labs, con estado del enlace en
                clinic_labs. El flujo invitado de arriba NO se toca. */}
            <FindLabsSection clinicEmail={clinicEmail} notify={notify} setModal={setModal} setNewLabWork={setNewLabWork} />
        </Card>
    );
}
