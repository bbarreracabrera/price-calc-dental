// Tokens y utilidades compartidas por las secciones de Ajustes.
// Solo clases CSS y datos: sin lógica de negocio.

export const inputClass = "w-full p-4 rounded-2xl bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors shadow-sm";
export const labelClass = "text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-2 mb-2 block";

// Horario por defecto (7 días, mañana + tarde). Antes vivía en SettingsView.
export const DEFAULT_SCHEDULE = {
    Lunes: { active: true, start1: '09:00', end1: '13:00', start2: '15:00', end2: '19:00' },
    Martes: { active: true, start1: '09:00', end1: '13:00', start2: '15:00', end2: '19:00' },
    Miércoles: { active: true, start1: '09:00', end1: '13:00', start2: '15:00', end2: '19:00' },
    Jueves: { active: true, start1: '09:00', end1: '13:00', start2: '15:00', end2: '19:00' },
    Viernes: { active: true, start1: '09:00', end1: '13:00', start2: '15:00', end2: '19:00' },
    Sábado: { active: false, start1: '09:00', end1: '14:00', start2: '', end2: '' },
    Domingo: { active: false, start1: '', end1: '', start2: '', end2: '' }
};

export const validateEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((email || '').trim().toLowerCase());
