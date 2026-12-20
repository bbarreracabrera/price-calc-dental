import React, { useState, useEffect, useRef } from 'react';
import { Mic, MicOff, FileLock, PenTool, Clock, User, ShieldCheck, ListTodo, CheckCircle2, BookOpen, Plus, Trash2, ChevronDown, ChevronUp, X, Tag, Save } from 'lucide-react';
import { Button } from './UIComponents';
import { supabase } from '../supabase';
import { useDialog } from './DialogProvider';
import DraftDictationButton from './DraftDictationButton';

// Importar los nuevos componentes de seguimiento
import OrthodonticsTrackingTab from './OrthodonticsTrackingTab';
import ImplantologyTrackingTab from './ImplantologyTrackingTab';
import EndodonticsTrackingTab from './EndodonticsTrackingTab';

const FACTORY_TEMPLATES = [
    {
        title: "Evaluación Inicial",
        content: "Paciente acude a consulta por primera vez. Se realiza anamnesis completa, examen clínico extraoral e intraoral. Se discuten antecedentes médicos y dentales. Se establecen objetivos de tratamiento y se solicitan exámenes complementarios.",
        category: "general"
    },
    {
        title: "Control de Ortodoncia Mensual",
        content: "Control de avance de tratamiento de ortodoncia. Se evalúa higiene, estado de brackets y arcos. Se realizan ajustes necesarios (cambio de ligaduras, arcos, etc.). Se dan indicaciones y se programa próxima cita.",
        category: "ortodoncia"
    },
    {
        title: "Instalación de Implante Dental",
        content: "Procedimiento quirúrgico para la instalación de implante dental en zona [especificar zona]. Anestesia local. Incisión, osteotomía, inserción del implante. Sutura. Indicaciones post-operatorias y medicación.",
        category: "implantologia"
    },
    {
        title: "Tratamiento de Endodoncia (1ra Sesión)",
        content: "Diagnóstico de pulpitis irreversible en pieza [especificar pieza]. Anestesia local. Aislamiento absoluto. Apertura cameral, instrumentación y conformación de conductos. Irrigación. Medicación intraconducto. Cierre provisional. Indicaciones.",
        category: "endodoncia"
    },
    {
        title: "Control Post-Operatorio (Cirugía Menor)",
        content: "Control de herida quirúrgica en zona [especificar zona]. Se evalúa cicatrización, ausencia de signos inflamatorios o infecciosos. Retiro de suturas si aplica. Indicaciones finales y alta.",
        category: "cirugia"
    },
    {
        title: "Limpieza Dental Profesional",
        content: "Profilaxis dental completa. Remoción de placa bacteriana y cálculo supragingival y subgingival. Pulido coronario. Instrucciones de higiene oral y recomendaciones de productos.",
        category: "general"
    },
    {
        title: "Exodoncia Simple",
        content: "Extracción de pieza [especificar pieza]. Anestesia local. Sindesmotomía, luxación y avulsión. Revisión de alvéolo. Compresión y hemostasia. Indicaciones post-operatorias.",
        category: "cirugia"
    },
    {
        title: "Restauración con Resina Compuesta",
        content: "Diagnóstico de caries en pieza [especificar pieza]. Anestesia local si es necesario. Eliminación de tejido cariado. Preparación cavitaria. Adhesión y restauración con resina compuesta. Pulido y ajuste oclusal.",
        category: "general"
    },
    {
        title: "Blanqueamiento Dental (Sesión Clínica)",
        content: "Aplicación de agente blanqueador en clínica. Protección de tejidos blandos. Activación del agente. Sesiones según protocolo. Indicaciones post-blanqueamiento y cuidados.",
        category: "estetica"
    },
    {
        title: "Tratamiento Periodontal (Fase Higiénica)",
        content: "Diagnóstico de gingivitis/periodontitis. Instrucción de higiene oral. Destartraje y alisado radicular por cuadrante. Control de placa. Reevaluación periodontal.",
        category: "periodoncia"
    },
    {
        title: "Consulta Pediátrica (Primera Visita)",
        content: "Anamnesis a padres. Examen clínico bucal en niño/a. Evaluación de riesgo de caries. Instrucción de higiene oral para padres e hijo/a. Fluoración tópica. Recomendaciones dietéticas.",
        category: "pediatria"
    },
];

// ─── Categorías predefinidas para las plantillas ───────────────────────────
const TEMPLATE_CATEGORIES = [
    { id: 'general', label: 'General' },
    { id: 'ortodoncia', label: 'Ortodoncia' },
    { id: 'implantologia', label: 'Implantología' },
    { id: 'endodoncia', label: 'Endodoncia' },
    { id: 'periodoncia', label: 'Periodoncia' },
    { id: 'cirugia', label: 'Cirugía' },
    { id: 'pediatria', label: 'Pediatría' },
    { id: 'estetica', label: 'Estética' },
];

// Consulta única de plantillas; la usan la carga inicial (efecto) y la
// recarga posterior a guardar una plantilla nueva.
async function queryEvolutionTemplates(clinicEmail) {
    return supabase
        .from("evolution_templates")
        .select("*")
        .eq("clinic_email", clinicEmail);
}

// ─── Sub-componente: Modal para crear nueva plantilla ─────────────────────
function NewTemplateModal({ onClose, onSave, clinicEmail }) {
    const [title, setTitle] = useState('');
    const [content, setContent] = useState('');
    const [category, setCategory] = useState('general');
    const [saving, setSaving] = useState(false);

    const handleSave = async () => {
        if (!title.trim() || !content.trim()) return;
        setSaving(true);
        try {
            const { error } = await supabase
                .from("evolution_templates")
                .insert([{ clinic_email: clinicEmail, title: title.trim(), content: content.trim(), category }]);
            if (error) throw error;
            onSave();
        } catch (err) {
            console.error('Error guardando plantilla:', err);
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-md z-[200] flex items-center justify-center p-4">
            <div className="bg-white rounded-[3px]  shadow-sm w-full max-w-lg border border-[#D9D2C7]/60 animate-in fade-in zoom-in-95">
                <div className="p-6 border-b border-[#D9D2C7]/50 flex justify-between items-center">
                    <h3 className="text-lg font-black text-[#241F1B] flex items-center gap-2">
                        <BookOpen size={18} className="text-[#D3A9A0]" />
                        Nueva Plantilla de Evolución
                    </h3>
                    <button onClick={onClose} className="p-2 rounded-md hover:bg-[#F5EFE8] text-[#5E554E] transition-colors">
                        <X size={18} />
                    </button>
                </div>
                <div className="p-6 space-y-4">
                    <div>
                        <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] block mb-1.5">
                            Título de la Plantilla
                        </label>
                        <input
                            type="text"
                            value={title}
                            onChange={e => setTitle(e.target.value)}
                            placeholder="Ej: Control de Ortodoncia Estándar"
                            className="w-full bg-[#FBFAF8] border border-[#D9D2C7]/60 rounded-md px-4 py-3 text-sm font-medium text-[#241F1B] outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors placeholder:text-[#5E554E]/50"
                        />
                    </div>
                    <div>
                        <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] block mb-1.5">
                            Categoría
                        </label>
                        <select
                            value={category}
                            onChange={e => setCategory(e.target.value)}
                            className="w-full bg-[#FBFAF8] border border-[#D9D2C7]/60 rounded-md px-4 py-3 text-sm font-medium text-[#241F1B] outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                        >
                            {TEMPLATE_CATEGORIES.map(cat => (
                                <option key={cat.id} value={cat.id}>{cat.label}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] block mb-1.5">
                            Contenido de la Plantilla
                        </label>
                        <textarea
                            rows={5}
                            value={content}
                            onChange={e => setContent(e.target.value)}
                            placeholder="Redacte el texto que se autocompletará al seleccionar esta plantilla..."
                            className="w-full bg-[#FBFAF8] border border-[#D9D2C7]/60 rounded-md px-4 py-3 text-sm font-medium text-[#241F1B] outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors resize-none placeholder:text-[#5E554E]/50 custom-scrollbar"
                        />
                    </div>
                </div>
                <div className="p-6 bg-[#FBFAF8] border-t border-[#D9D2C7]/50 flex justify-end gap-3 rounded-b-[2rem]">
                    <Button onClick={onClose} variant="secondary">
                        <X size={16} /> Cancelar
                    </Button>
                    <Button onClick={handleSave} disabled={saving}>
                        <Save size={16} /> {saving ? 'Guardando...' : 'Guardar Plantilla'}
                    </Button>
                </div>
            </div>
        </div>
    );
}

export default function PatientEvolutionTab({
    p, selectedPatientId, savePatientData,
    newEvolution, setNewEvolution, notify, session
}) {
    const [templates, setTemplates] = useState([]);
    const [showNewTemplateModal, setShowNewTemplateModal] = useState(false);
    const [showTemplates, setShowTemplates] = useState(false);
    const [activeTemplateCategory, setActiveTemplateCategory] = useState('all');
    const evolutionInputRef = useRef(null);

    const fetchTemplates = async () => {
        if (!session?.user?.email) return;
        const { data, error } = await queryEvolutionTemplates(session.user.email);
        if (error) console.error("Error fetching templates:", error);
        else setTemplates(data);
    };

    useEffect(() => {
        const loadTemplates = async () => {
            if (!session?.user?.email) return;
            const { data, error } = await queryEvolutionTemplates(session.user.email);
            if (error) console.error("Error fetching templates:", error);
            else setTemplates(data);
        };
        loadTemplates();
    }, [session]);

    useEffect(() => {
        if (newEvolution && evolutionInputRef.current) {
            evolutionInputRef.current.focus();
        }
    }, [newEvolution]);

    const handleSaveEvolution = async () => {
        if (!newEvolution.trim()) {
            notify("La evolución no puede estar vacía.", "error");
            return;
        }

        const updatedPatient = JSON.parse(JSON.stringify(p));
        if (!updatedPatient.clinical) updatedPatient.clinical = {};
        
        // Corregimos la discrepancia: usamos 'evolutions' consistentemente
        if (!updatedPatient.clinical.evolutions) {
            // Si existía bajo el nombre 'evolution' (singular), lo migramos
            updatedPatient.clinical.evolutions = updatedPatient.clinical.evolution || [];
        }
        delete updatedPatient.clinical.evolution;

        updatedPatient.clinical.evolutions.unshift({
            id: Date.now(),
            date: new Date().toISOString(),
            content: newEvolution,
            dentist: session?.user?.email || 'Desconocido',
            locked: false,
        });

        await savePatientData(selectedPatientId, updatedPatient);
        setNewEvolution('');
        notify("Evolución guardada exitosamente.", "success");
    };

    const applyTemplate = (templateContent) => {
        setNewEvolution(templateContent);
        setShowTemplates(false);
        notify("Plantilla aplicada.", "info");
    };

    // BLOQUEO PERMANENTE (requisito legal): una vez bloqueada, una evolución
    // registra en la ficha y NO vuelve a desbloquearse. Se guarda locked_at y
    // locked_by como rastro de auditoría de quién selló el registro. El botón
    // de bloqueo desaparece tras bloquear: no hay toggle de vuelta.
    const lockEvolution = async (evolutionId) => {
        const updatedPatient = JSON.parse(JSON.stringify(p));
        const evolutions = updatedPatient.clinical?.evolutions || updatedPatient.clinical?.evolution || [];
        const evolutionIndex = evolutions.findIndex(e => e.id === evolutionId);

        if (evolutionIndex > -1) {
            const evo = evolutions[evolutionIndex];
            // Guard: si ya está bloqueada, no re-sellar (mantiene locked_at original).
            if (evo.locked) {
                notify('Esta evolución ya está bloqueada de forma permanente.', 'info');
                return;
            }
            evolutions[evolutionIndex] = {
                ...evo,
                locked: true,
                locked_at: new Date().toISOString(),
                locked_by: session?.user?.email || 'Desconocido',
            };
            updatedPatient.clinical.evolutions = evolutions;
            delete updatedPatient.clinical.evolution;

            await savePatientData(selectedPatientId, updatedPatient);
            notify('Evolución bloqueada de forma permanente. Queda sellada en la ficha y no puede desbloquearse ni eliminarse.', 'success');
        }
    };

    const { confirm } = useDialog();

    const deleteEvolution = async (evolutionId) => {
        const ok = await confirm("¿Estás seguro de que quieres eliminar esta evolución? Esta acción es irreversible.");
        if (!ok) return;

        const updatedPatient = JSON.parse(JSON.stringify(p));
        const evolutions = updatedPatient.clinical?.evolutions || updatedPatient.clinical?.evolution || [];
        updatedPatient.clinical.evolutions = evolutions.filter(e => e.id !== evolutionId);
        delete updatedPatient.clinical.evolution;

        await savePatientData(selectedPatientId, updatedPatient);
        notify("Evolución eliminada.", "success");
    };

    const filteredTemplates = activeTemplateCategory === 'all'
        ? templates
        : templates.filter(t => t.category === activeTemplateCategory);

    const evolutionsList = p.clinical?.evolutions || p.clinical?.evolution || [];

    return (
        <div className="space-y-6">
            <div className="border-b border-[#D9D2C7]/50 pb-6 mb-2">
                <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Clínica</p>
                <h3 className="text-4xl font-black text-[#241F1B] tracking-tighter mt-1">Evolución clínica</h3>
            </div>

            {/* Área para nueva evolución */}
            <div className="bg-white p-6 rounded-[3px] shadow-sm border border-[#D9D2C7]/60">
                <textarea
                    id="new-evolution-input"
                    ref={evolutionInputRef}
                    value={newEvolution}
                    onChange={e => setNewEvolution(e.target.value)}
                    placeholder="Escribe una nueva evolución clínica aquí..."
                    rows={6}
                    className="w-full p-4 border border-[#D9D2C7]/60 rounded-md bg-[#FBFAF8] text-[#241F1B] font-medium outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors resize-none custom-scrollbar"
                ></textarea>
                <div className="flex flex-wrap items-center gap-3 mt-3">
                    <DraftDictationButton
                        notify={notify}
                        field="evolution"
                        onText={(text) => setNewEvolution(prev => (prev && prev.trim() ? `${prev.trimEnd()} ${text}` : text))}
                    />
                    <span className="text-[11px] font-bold text-[#8A7F74]">
                        Borrador por voz: revisa y edita antes de guardar; no se guarda solo. El audio del dictado se procesa para transcribirlo.
                    </span>
                </div>
                <div className="flex flex-col sm:flex-row justify-between items-center gap-3 mt-4">
                    <div className="flex gap-2">
                        <Button onClick={() => setShowTemplates(!showTemplates)} variant="secondary">
                            <BookOpen size={16} /> Plantillas
                        </Button>
                        <Button onClick={() => setShowNewTemplateModal(true)} variant="secondary">
                            <Plus size={16} /> Nueva Plantilla
                        </Button>
                    </div>
                    <Button onClick={handleSaveEvolution} disabled={!newEvolution.trim()}>
                        <CheckCircle2 size={16} /> Guardar Evolución
                    </Button>
                </div>

                {/* Modal de Nueva Plantilla */}
                {showNewTemplateModal && (
                    <NewTemplateModal
                        onClose={() => setShowNewTemplateModal(false)}
                        onSave={() => { setShowNewTemplateModal(false); fetchTemplates(); }}
                        clinicEmail={session?.user?.email}
                    />
                )}

                {/* Selector de Plantillas */}
                {showTemplates && (
                    <div className="mt-6 bg-[#FBFAF8] p-4 rounded-md border border-[#D9D2C7]/60 shadow-inner">
                        <div className="flex flex-wrap gap-2 mb-4">
                            <button
                                onClick={() => setActiveTemplateCategory('all')}
                                className={`px-3 py-1.5 rounded-[3px] text-xs font-bold transition-colors ${activeTemplateCategory === 'all' ? 'bg-[#46523C] text-white' : 'bg-white text-[#5E554E] hover:bg-[#FBFAF8]'}`}
                            >
                                Todas
                            </button>
                            {TEMPLATE_CATEGORIES.map(cat => (
                                <button
                                    key={cat.id}
                                    onClick={() => setActiveTemplateCategory(cat.id)}
                                    className={`px-3 py-1.5 rounded-[3px] text-xs font-bold transition-colors ${activeTemplateCategory === cat.id ? 'bg-[#46523C] text-white' : 'bg-white text-[#5E554E] hover:bg-[#FBFAF8]'}`}
                                >
                                    {cat.label}
                                </button>
                            ))}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-60 overflow-y-auto custom-scrollbar pr-2">
                            {filteredTemplates.length === 0 ? (
                                <p className="text-sm text-[#5E554E] col-span-full">No hay plantillas disponibles para esta categoría.</p>
                            ) : (
                                filteredTemplates.map(template => (
                                    <div
                                        key={template.id}
                                        onClick={() => applyTemplate(template.content)}
                                        className="p-3 bg-white border border-[#D9D2C7]/60 rounded-md cursor-pointer hover:bg-[#FBFAF8] transition-colors shadow-sm"
                                    >
                                        <p className="font-bold text-[#241F1B] text-sm">{template.title}</p>
                                        <p className="text-xs text-[#5E554E] mt-1 truncate">{template.content}</p>
                                        <span className="text-[11px] font-black uppercase tracking-widest text-[#D3A9A0] mt-2 block">{TEMPLATE_CATEGORIES.find(cat => cat.id === template.category)?.label || 'General'}</span>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Historial de evoluciones */}
            <div className="space-y-4">
                {evolutionsList.length === 0 ? (
                    <div className="text-center py-16 border border-dashed border-[#D9D2C7] bg-[#FBFAF8]/50 rounded-[3px] flex flex-col items-center gap-3">
                        <p className="text-sm font-black text-[#241F1B]">No hay evoluciones clínicas registradas para este paciente.</p>
                        <p className="text-[11px] font-bold text-[#8A7F74] uppercase tracking-widest">La primera atención aparece aquí</p>
                    </div>
                ) : (
                    evolutionsList.map(evolution => (
                        <div key={evolution.id} className="bg-white p-6 rounded-[3px] shadow-sm border border-[#D9D2C7]/60">
                            <div className="flex justify-between items-start mb-3">
                                <div>
                                    <p className="text-xs font-bold text-[#5E554E] uppercase tracking-widest">{new Date(evolution.date).toLocaleDateString()} - {new Date(evolution.date).toLocaleTimeString()}</p>
                                    <p className="text-sm font-medium text-[#5E554E]">Dr. {evolution.dentist}</p>
                                </div>
                                <div className="flex gap-2">
                                    {evolution.locked ? (
                                        <span
                                            className="p-2 text-[#46523C]"
                                            title="Evolución bloqueada de forma permanente (sellada; no se desbloquea ni elimina)"
                                        >
                                            <FileLock size={16} />
                                        </span>
                                    ) : (
                                        <button
                                            onClick={() => lockEvolution(evolution.id)}
                                            className="p-2 text-[#D3A9A0] hover:bg-[#FBFAF8] rounded-md transition-colors"
                                            title="Bloquear evolución (permanente: no se puede desbloquear)"
                                        >
                                            <FileLock size={16} />
                                        </button>
                                    )}
                                    {!evolution.locked && (
                                        <button
                                            onClick={() => deleteEvolution(evolution.id)}
                                            className="p-2 text-red-500 hover:bg-red-50 rounded-md transition-colors"
                                            title="Eliminar evolución"
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    )}
                                </div>
                            </div>
                            <p className="text-[#241F1B] leading-relaxed whitespace-pre-wrap">{evolution.content}</p>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
