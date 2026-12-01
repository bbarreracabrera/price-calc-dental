import React from 'react';
import { Shield, UserPlus, Percent, Trash2 } from 'lucide-react';
import { Card } from '../UIComponents';
import { supabase } from '../../supabase';
import { labelClass, validateEmail } from './ui';

const TEAM_COLORS = ['#46523C', '#8A7F74', '#D3A9A0', '#D9A86C', '#7A8B7F', '#B89B85', '#9B7E7A', '#6B7B6E'];

export { TEAM_COLORS };

// --- GESTIÓN DE ACCESOS Y EQUIPO ---
export function TeamSection({
    team, setTeam, newMember, setNewMember,
    saveToSupabase, notify, confirm,
    colorPickerOpenFor, setColorPickerOpenFor, updateMemberColor
}) {
    return (
        <Card className="rounded-[2.5rem] border border-[#D9D2C7]/60 bg-white p-8 shadow-sm">
            <h3 className="font-black text-xl text-[#241F1B] mb-6 flex items-center gap-2 border-b border-[#D9D2C7]/50 pb-4"><Shield className="text-[#D3A9A0]"/> Gestión de Accesos y Equipo</h3>
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 bg-[#FBFAF8] p-5 rounded-3xl border border-[#D9D2C7]/50 mb-8 shadow-inner items-end">
                <div className="md:col-span-3 space-y-1"><label className={labelClass}>Nombre</label><input className="w-full p-3.5 rounded-xl bg-white border border-[#D9D2C7] outline-none font-bold text-sm text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors" placeholder="Nombre completo" value={newMember.name || ''} onChange={e=>setNewMember({...newMember, name:e.target.value})}/></div>
                <div className="md:col-span-3 space-y-1"><label className={labelClass}>Correo Electrónico</label><input className="w-full p-3.5 rounded-xl bg-white border border-[#D9D2C7] outline-none font-bold text-sm text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors" placeholder="usuario@clinica.com" value={newMember.email || ''} onChange={e=>setNewMember({...newMember, email:e.target.value})}/></div>
                <div className="md:col-span-2 space-y-1">
                    <label className={labelClass}>Rol</label>
                    <select className="w-full p-3.5 rounded-xl bg-white border border-[#D9D2C7] outline-none font-bold text-sm text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors appearance-none cursor-pointer" value={newMember.role || 'dentist'} onChange={e=>setNewMember({...newMember, role:e.target.value})}><option value="admin">Administrador</option><option value="dentist">Dentista</option><option value="assistant">Asistente</option></select>
                </div>
                <div className={`md:col-span-2 space-y-1 transition-opacity ${newMember.role === 'dentist' ? 'opacity-100' : 'opacity-30 pointer-events-none'}`}>
                    <label className={labelClass}>Comisión %</label>
                    <div className="relative">
                        <Percent size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#D9D2C7]" />
                        <input type="number" min="0" max="100" className="w-full pl-9 pr-3 py-3.5 rounded-xl bg-white border border-[#D9D2C7] outline-none font-bold text-sm text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors" placeholder="0" value={newMember.commission || ''} onChange={e=>setNewMember({...newMember, commission: Number(e.target.value)})}/>
                    </div>
                </div>
                <div className="md:col-span-2">
                    <button
                        className="w-full h-[50px] bg-[#46523C] hover:bg-[#36402F] text-white rounded-xl font-black text-[11px] uppercase tracking-widest transition-all shadow-lg shadow-[#46523C]/20 flex items-center justify-center gap-2"
                        onClick={async()=>{
                            if (!newMember.name || !newMember.email) {
                                notify("Por favor ingresa un nombre y correo electrónico válidos.");
                                return;
                            }
                            if (!validateEmail(newMember.email)) {
                                notify("El email ingresado no es válido");
                                return;
                            }
                            const id = Date.now().toString();
                            const comisionAsignada = newMember.role === 'dentist' ? (newMember.commission || 0) : 0;
                            const dentistIndex = team.filter(m => m.role === 'admin' || m.role === 'dentist').length;

                            const u = {
                                ...newMember,
                                id,
                                commission: comisionAsignada,
                                email: newMember.email.toLowerCase().trim(),
                                color: TEAM_COLORS[dentistIndex % TEAM_COLORS.length],
                            };

                            setTeam([...team, u]);
                            await saveToSupabase('team', id, u);

                            const { error } = await supabase.auth.signInWithOtp({ email: u.email, options: { emailRedirectTo: window.location.origin } });
                            if (error) {
                                notify("Error enviando invitación: " + error.message);
                            } else {
                                setNewMember({ name: '', email: '', role: 'dentist', commission: 0 });
                                notify("Usuario agregado e Invitación enviada 📩");
                            }
                        }}
                    ><UserPlus size={16}/> Añadir</button>
                </div>
            </div>

            <div className="space-y-3">
                <label className={labelClass}>Usuarios Registrados</label>
                {team.map(member => (
                    <div key={member.id} className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 p-5 bg-white rounded-2xl border border-[#D9D2C7]/40 hover:border-[#8A7F74] transition-all shadow-sm group">
                        <div className="flex items-center gap-4">
                            <div className="color-picker-container relative shrink-0">
                                <button
                                    onClick={() => setColorPickerOpenFor(colorPickerOpenFor === member.id ? null : member.id)}
                                    className="w-10 h-10 rounded-full border-2 border-white shadow-sm hover:scale-110 transition-transform flex items-center justify-center font-black text-white text-sm"
                                    style={{ backgroundColor: member.color || '#8A7F74' }}
                                    aria-label="Cambiar color"
                                >
                                    {member.name ? member.name.charAt(0).toUpperCase() : '?'}
                                </button>

                                {colorPickerOpenFor === member.id && (
                                    <div className="absolute z-50 top-12 left-0 bg-white rounded-2xl shadow-xl border border-[#D9D2C7] p-3 min-w-[180px]">
                                        <p className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] mb-2 px-1">
                                            Color del profesional
                                        </p>
                                        <div className="grid grid-cols-4 gap-2">
                                            {TEAM_COLORS.map(color => (
                                                <button
                                                    key={color}
                                                    onClick={() => { updateMemberColor(member.id, color); setColorPickerOpenFor(null); }}
                                                    className={`w-8 h-8 rounded-full border-2 transition-all hover:scale-110 ${member.color === color ? 'border-[#241F1B] scale-110' : 'border-white shadow-sm'}`}
                                                    style={{ backgroundColor: color }}
                                                    title={color}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                            <div>
                                <p className="font-black text-[#241F1B]">{member.name}</p>
                                <p className="text-[11px] font-bold text-[#5E554E] mt-0.5">{member.email}</p>
                            </div>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-6 w-full sm:w-auto">
                            <div className="flex flex-col items-end gap-1">
                                <span className={`text-[11px] uppercase font-black px-3 py-1.5 rounded-full border tracking-widest ${member.role === 'admin' ? 'bg-[#46523C]/10 text-[#46523C] border-[#46523C]/20' : member.role === 'dentist' ? 'bg-[#8A7F74]/10 text-[#8A7F74] border-[#8A7F74]/20' : member.role === 'lab' ? 'bg-blue-50 text-blue-600 border-blue-200' : 'bg-[#D3A9A0]/10 text-[#D3A9A0] border-[#D3A9A0]/20'}`}>
                                    {member.role === 'admin' ? 'Administrador' : member.role === 'dentist' ? 'Odontólogo' : member.role === 'lab' ? 'Laboratorio' : 'Asistente'}
                                </span>
                                {member.role === 'dentist' && <span className="text-[11px] font-black text-[#5E554E] pr-2">Comisión: {member.commission || 0}%</span>}
                            </div>
                            <button
                                onClick={async()=>{
                                    if(await confirm(`¿Estás seguro de eliminar a ${member.name}? Perderá acceso a la clínica.`)){
                                        const f = team.filter(t => t.id !== member.id);
                                        setTeam(f);
                                        await supabase.from('team').update({ deleted_at: new Date().toISOString() }).eq('id', member.id);
                                        notify("Usuario Eliminado");
                                    }
                                }}
                                className="p-2 text-[#D9D2C7] hover:bg-red-50 hover:text-red-500 rounded-lg transition-all"
                                title="Eliminar Usuario"
                            >
                                <Trash2 size={18}/>
                            </button>
                        </div>
                    </div>
                ))}
            </div>
        </Card>
    );
}
