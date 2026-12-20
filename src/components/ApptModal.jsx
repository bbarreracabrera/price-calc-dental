import React, { useState } from 'react';
import { X, Trash2, MessageCircle, CalendarDays, Clock, FileText, Activity, Stethoscope } from 'lucide-react';
import { Card, Button, InputField } from './UIComponents';
import { PatientSelect } from './SystemModals';
import { supabase } from '../supabase';
import { friendlyError } from '../utils/errorMessages';

export default function ApptModal({
    themeMode, newAppt, setNewAppt, setModal, patientRecords, setPatientRecords,
    getPatient, savePatientData, notify, appointments, setAppointments,
    saveToSupabase, sendWhatsApp, getPatientPhone, team, adminEmail
}) {
    const [newPatId, setNewPatId] = useState(null);
    const [newPatPhone, setNewPatPhone] = useState('');

    const handleSendReminder = async (type) => {
        const patient = getPatient(newAppt.patient_id);
        const { getWhatsAppReminderLink, sendEmailReminder } = await import('../utils/appointmentAutomation');
        
        if (type === 'whatsapp') {
            const phone = patient?.personal?.phone || newPatPhone;
            const link = getWhatsAppReminderLink(phone, newAppt.name, newAppt.date, newAppt.time, adminEmail);
            if (link) window.open(link, '_blank');
            else notify("El paciente no tiene un teléfono válido");
        } else {
            const email = patient?.personal?.email;
            if (email) {
                notify("Enviando recordatorio por email...");
                const res = await sendEmailReminder(email, newAppt.name, newAppt.date, newAppt.time, adminEmail);
                if (res.success) notify("Recordatorio enviado");
                else notify("Error al enviar email", "error");
            } else {
                notify("El paciente no tiene un email registrado");
            }
        }
    };

    return (
        <div className="fixed inset-0 z-[100] bg-[#241F1B]/40 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
            {/* Contenedor principal con alto máximo controlado */}
            <Card className="w-full max-w-md shadow-2xl p-6 md:p-8 flex flex-col max-h-[90vh] bg-white/95 border-[#D9D2C7]/50">
                
                {/* --- HEADER DEL MODAL (Fijo arriba) --- */}
                <div className="flex justify-between items-center border-b border-[#D9D2C7]/40 pb-4 shrink-0">
                    <div>
                        <h3 className="font-black text-2xl text-[#241F1B] tracking-tight">
                            {newAppt.id ? 'Editar Cita' : 'Agendar Cita'}
                        </h3>
                        {newAppt.id && <p className="text-xs font-bold text-[#46523C] mt-1 uppercase tracking-widest">{newAppt.name}</p>}
                    </div>
                    <button
                        aria-label="Cerrar modal"
                        onClick={() => setModal(null)}
                        className="w-10 h-10 flex items-center justify-center rounded-full bg-[#FBFAF8] text-[#5E554E] hover:bg-[#D9D2C7]/30 hover:text-[#241F1B] transition-colors border border-[#D9D2C7]/50 shrink-0"
                    >
                        <X size={20}/>
                    </button>
                </div>
                
                {/* --- CONTENIDO CON SCROLL INTERNO --- */}
                <div className="overflow-y-auto custom-scrollbar flex-1 py-4 space-y-5 pr-1 -mr-1">
                    
                    {/* SELECCIÓN DE PACIENTE */}
                    {!newAppt.id && (
                        <div className="bg-[#FBFAF8] p-4 rounded-[3px] border border-[#D9D2C7]/40">
                            <label className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] mb-2 block ml-1">Seleccionar Paciente</label>
                            <PatientSelect
                                theme={themeMode}
                                patients={patientRecords}
                                placeholder="Buscar o Crear Paciente..."
                                adminEmail={adminEmail}
                                onSelect={(p) => {
                                    if (p.id === 'new') {
                                        const newId = "pac_" + Date.now().toString();
                                        const nombreReal = p.name;
                                        const newPatient = getPatient(newId);
                                        newPatient.id = newId;
                                        newPatient.name = nombreReal;
                                        if (!newPatient.personal) newPatient.personal = {};
                                        newPatient.personal.legalName = nombreReal;

                                        savePatientData(newId, newPatient);
                                        setNewAppt({...newAppt, name: nombreReal});
                                        setNewPatId(newId);
                                        setNewPatPhone('');
                                        notify("Paciente Creado Exitosamente");
                                    } else {
                                        setPatientRecords(prev => ({...prev, [p.id]: p}));
                                        setNewAppt({...newAppt, name: p.personal?.legalName || p.name, patient_id: p.id});
                                        setNewPatId(null);
                                    }
                                }}
                            />
                        </div>
                    )}

                    {newPatId && (
                        <div className="bg-[#46523C]/5 border border-[#46523C]/20 rounded-[3px] p-3 animate-in fade-in">
                            <label className="text-[11px] font-black uppercase tracking-widest text-[#46523C] block mb-2">Teléfono del nuevo paciente</label>
                            <InputField
                                icon={MessageCircle}
                                type="tel"
                                placeholder="+56 9 xxxx xxxx"
                                value={newPatPhone}
                                onChange={e => setNewPatPhone(e.target.value)}
                                onBlur={() => {
                                    if (newPatPhone) {
                                        const p = getPatient(newPatId);
                                        if (!p.personal) p.personal = {};
                                        savePatientData(newPatId, { ...p, personal: { ...p.personal, phone: newPatPhone } });
                                    }
                                }}
                            />
                        </div>
                    )}

                    {/* FORMULARIO RESTANTE */}
                    <div className="space-y-5">
                        <InputField 
                            label="Tratamiento o Motivo" 
                            value={newAppt.treatment} 
                            onChange={e => setNewAppt({...newAppt, treatment: e.target.value})}
                            placeholder="Ej. Limpieza, Ortodoncia..."
                            icon={FileText}
                        />

                        {/* ODONTÓLOGO TRATANTE */}
                        <div className="space-y-1.5">
                            <label className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] ml-1">Odontólogo Tratante</label>
                            <div className="relative">
                                <Stethoscope size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#D9D2C7]" />
                                <select 
                                    className="w-full pl-11 pr-4 py-3.5 rounded-[3px] border border-[#D9D2C7]/70 bg-[#FBFAF8] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 outline-none transition-all font-bold text-[#241F1B] text-sm appearance-none cursor-pointer" 
                                    value={newAppt.dentist_email || ''} 
                                    onChange={e => {
                                        const selectedDoc = team.find(m => m.email === e.target.value);
                                        setNewAppt({...newAppt, dentist_email: e.target.value, dentist_name: selectedDoc ? selectedDoc.name : ''});
                                    }}
                                >
                                    <option value="">Selecciona al Doctor...</option>
                                    {(team || []).filter(m => m.role === 'admin' || m.role === 'dentist').map(doc => (
                                        <option key={doc.email} value={doc.email}>Dr/a. {doc.name}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                        
                        <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                                <label className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] ml-1">Fecha</label>
                                <div className="relative">
                                    <CalendarDays size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#D9D2C7]" />
                                    <input 
                                        type="date" 
                                        className="w-full pl-11 pr-4 py-3.5 rounded-[3px] border border-[#D9D2C7]/70 bg-[#FBFAF8] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 outline-none transition-all font-medium text-[#241F1B] text-sm" 
                                        value={newAppt.date} 
                                        onChange={e => setNewAppt({...newAppt, date: e.target.value})}
                                    />
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] ml-1">Hora Inicio</label>
                                <div className="relative">
                                    <Clock size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#D9D2C7]" />
                                    <input 
                                        type="time" 
                                        className="w-full pl-11 pr-4 py-3.5 rounded-[3px] border border-[#D9D2C7]/70 bg-[#FBFAF8] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 outline-none transition-all font-medium text-[#241F1B] text-sm" 
                                        value={newAppt.time} 
                                        onChange={e => setNewAppt({...newAppt, time: e.target.value})}
                                    />
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] ml-1">Duración</label>
                                <div className="relative">
                                    <Activity size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#D9D2C7]" />
                                    <select 
                                        className="w-full pl-11 pr-4 py-3.5 rounded-[3px] border border-[#D9D2C7]/70 bg-[#FBFAF8] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 outline-none transition-all font-bold text-[#241F1B] text-sm appearance-none cursor-pointer" 
                                        value={newAppt.duration} 
                                        onChange={e => setNewAppt({...newAppt, duration: Number(e.target.value)})}
                                    >
                                        <option value={15}>15 minutos</option>
                                        <option value={30}>30 minutos</option>
                                        <option value={45}>45 minutos</option>
                                        <option value={60}>1 Hora</option>
                                        <option value={90}>1.5 Horas</option>
                                        <option value={120}>2 Horas</option>
                                    </select>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] ml-1">Estado</label>
                                <select 
                                    className={`w-full px-4 py-3.5 rounded-[3px] border focus:ring-4 outline-none transition-all font-bold text-sm appearance-none cursor-pointer ${
                                        newAppt.status === 'agendado' ? 'bg-[#FBFAF8] text-[#5E554E] border-[#D9D2C7]/70 focus:border-[#5E554E] focus:ring-[#5E554E]/20' :
                                        newAppt.status === 'confirmado' ? 'bg-[#46523C]/10 text-[#46523C] border-[#46523C]/30 focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 focus:ring-[#D3A9A0]/10' :
                                        newAppt.status === 'espera' ? 'bg-[#D9A86C]/10 text-[#9A6E2C] border-[#D9A86C]/35 focus:border-[#D9A86C] focus:ring-[#D9A86C]/30' :
                                        newAppt.status === 'atendiendo' ? 'bg-[#FBFAF8] text-[#46523C] border-[#D3A9A0]/30 focus:border-[#D3A9A0] focus:ring-[#D3A9A0]/20' :
                                        'bg-[#D3A9A0]/10 text-[#D3A9A0] border-[#D3A9A0]/30 focus:border-[#D3A9A0] focus:ring-[#D3A9A0]/20'
                                    }`} 
                                    value={newAppt.status} 
                                    onChange={e => setNewAppt({...newAppt, status: e.target.value})}
                                >
                                    <option value="agendado">Agendado</option>
                                    <option value="confirmado">Confirmado</option>
                                    <option value="espera">En Espera</option>
                                <option value="atendiendo">En Box</option>
                                <option value="atendida">Atendida</option>
                                <option value="no_asistio">No Asistió</option>
                                </select>
                            </div>
                        </div>
                    </div>
                </div>

                {/* --- BOTONES DE ACCIÓN (Fijos abajo) --- */}
                <div className="flex flex-col gap-3 pt-4 border-t border-[#D9D2C7]/40 shrink-0">
                    {newAppt.id && (
                        <div className="flex gap-2 mb-2">
                            <button 
                                onClick={() => handleSendReminder('whatsapp')}
                                className="flex-1 py-2 bg-[#25D366]/10 text-[#128C7E] border border-[#25D366]/20 rounded-[3px] text-[11px] font-black uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-[#25D366]/20 transition-all"
                            >
                                <MessageCircle size={14}/> Recordatorio WhatsApp
                            </button>
                            <button 
                                onClick={() => handleSendReminder('email')}
                                className="flex-1 py-2 bg-[#FBFAF8] text-[#46523C] border border-[#D3A9A0]/20 rounded-[3px] text-[11px] font-black uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-[#D3A9A0]/10 transition-all"
                            >
                                <FileText size={14}/> Recordatorio Email
                            </button>
                        </div>
                    )}
                    <div className="flex gap-3">
                        {newAppt.id && (
                            <Button
                                aria-label="Eliminar cita"
                                variant="danger"
                                className="px-5 !bg-[#D3A9A0]/10 !text-[#D3A9A0] hover:!bg-[#D3A9A0]/20 !border-transparent"
                                onClick={async (e) => {
                                    e.stopPropagation(); 
                                    try {
                                        const { error } = await supabase.from('appointments').update({ deleted_at: new Date().toISOString() }).eq('id', newAppt.id);
                                        if (error) throw error;
                                        setAppointments(appointments.filter(a => a.id !== newAppt.id)); 
                                        setModal(null); 
                                        notify("Cita Eliminada");
                                    } catch (err) {
                                        notify(friendlyError(err));
                                    }
                                }}
                            >
                                <Trash2 size={20}/>
                            </Button>
                        )}
                        
                        <Button 
                            variant="primary" 
                            className="flex-1 py-4 text-xs tracking-widest uppercase shadow-lg shadow-[#46523C]/20 hover:-translate-y-0.5" 
                            onClick={async () => {
                                if(newAppt.name) {
                                    // Validación de conflictos
                                    const { checkAppointmentConflict } = await import('../utils/appointmentAutomation');
                                    const conflict = checkAppointmentConflict(appointments, newAppt);
                                    if (conflict) {
                                        notify("Conflicto: El Dr/a ya tiene una cita a esta hora.", "error");
                                        return;
                                    }

                                    const id = newAppt.id || Date.now().toString();
                                    const nd = {...newAppt, id, patient_id: newAppt.patient_id || null};
                                    if (newAppt.id) {
                                        setAppointments(appointments.map(a => a.id === id ? nd : a));
                                    } else {
                                        setAppointments([...appointments, nd]);
                                    }
                                    await saveToSupabase('appointments', id, nd);
                                    setModal(null);
                                    notify(newAppt.id ? "Cita Actualizada" : "Cita Agendada");
                                }
                            }}
                        >
                            {newAppt.id ? 'ACTUALIZAR CITA' : 'AGENDAR CITA'}
                        </Button>
                    </div>
                    
                    {(newAppt.id || newAppt.patient_id) && getPatientPhone(newAppt.patient_id, newAppt.name) && (
                        <button
                            onClick={(e) => {
                                e.stopPropagation();
                                sendWhatsApp(getPatientPhone(newAppt.patient_id, newAppt.name), `Hola ${newAppt.name}, le escribimos de ShiningCloud Dental para confirmar su cita con el/la Dr/a. ${newAppt.dentist_name || ''} para el ${newAppt.date.split('-').reverse().join('/')} a las ${newAppt.time}. ¿Nos confirma su asistencia?`);
                            }}
                            className="w-full flex items-center justify-center gap-2 text-[11px] bg-[#46523C]/5 border border-[#46523C]/10 py-3 rounded-[3px] hover:bg-[#46523C]/10 text-[#46523C] transition-colors font-bold uppercase tracking-widest"
                        >
                            <MessageCircle size={16} /> Enviar WhatsApp
                        </button>
                    )}
                </div>
            </Card>
        </div>
    );
}
