import React, { useEffect } from 'react';
import { 
    AlertCircle, FileText, Syringe, Activity, ChevronDown, 
    Save, FilePlus2, CheckSquare, ArrowLeft, ArrowRight, History
} from 'lucide-react';
import { Card, InputField, Button } from './UIComponents';
import { ANAMNESIS_TAGS, CONDICIONES_MEDICAS } from '../constants';
import { useDialog } from './DialogProvider';
import OrthodonticsTab from './specialties/OrthodonticsTab';
import ImplantologyTab from './specialties/ImplantologyTab';
import EndodonticsTab from './specialties/EndodonticsTab';

// Fallback estable: evita recrear el objeto en cada render cuando el paciente
// aún no tiene anamnesis guardada.
const ANAMNESIS_VACIA = { conditions: {}, drafts: {}, history: [] };
// La lectura del reloj se encapsula en un helper de módulo; se invoca desde el
// handler al guardar la ficha, nunca durante el render.
const ahoraMs = () => Date.now();

export default function PatientAnamnesisTab({
    getPatient, selectedPatientId, savePatientData,
    session, notify, activeFormType, setActiveFormType,
    viewingForm, setViewingForm
}) {
    const { confirm } = useDialog();
    const p = getPatient(selectedPatientId);
    
    const anamnesis = p.anamnesis || ANAMNESIS_VACIA;
    const drafts = anamnesis.drafts || { general: {}, cirugia: {}, endodoncia: {} };
    const history = anamnesis.history || [];
    
    useEffect(() => {
        if (!activeFormType && !viewingForm) setActiveFormType('general');
    }, [activeFormType, viewingForm, setActiveFormType]);

    const availableForms = [
        { id: 'general', label: 'Anamnesis General', icon: FileText, quickAccess: true },
        { id: 'cirugia', label: 'Ficha de Cirugía', icon: Syringe, quickAccess: true },
        { id: 'endodoncia', label: 'Ficha Endodoncia', icon: Activity, quickAccess: true },
        { id: 'ortodoncia', label: 'Ortodoncia', icon: FilePlus2, quickAccess: true },
        { id: 'implantologia', label: 'Implantología', icon: Syringe, quickAccess: true },
        { id: 'periodoncia', label: 'Periodoncia', icon: FilePlus2, quickAccess: false },
        { id: 'pediatria', label: 'Odontopediatría', icon: FilePlus2, quickAccess: false },
    ];

    // Detalle por condición marcada. El texto vive en anamnesis.details[tag]
    // y lo leen AlertasMedicas, el PDF de la ficha y el popover de la agenda a
    // través de src/utils/alertas.js. Antes este input escribía anamnesis.remote
    // (nota general legacy) y nadie lo leía: por eso el badge "falta detalle"
    // aparecía siempre.
    const setDetalle = (tag, value) => {
        const details = { ...(anamnesis.details || {}), [tag]: value };
        savePatientData(selectedPatientId, { ...p, anamnesis: { ...anamnesis, details } });
    };

    // --- FUNCIÓN CIEGA PARA EVITAR EL BUCLE INFINITO ---
    const handleConditionToggle = (tag, isActive) => {
        const newCond = { ...anamnesis.conditions, [tag]: !isActive }; 
        savePatientData(selectedPatientId, { ...p, anamnesis: { ...anamnesis, conditions: newCond } }); 
    };

    const setDraft = (type, field, value) => {
        savePatientData(selectedPatientId, { 
            ...p, 
            anamnesis: { ...anamnesis, drafts: { ...drafts, [type]: { ...drafts[type], [field]: value } } } 
        });
    };

    const saveFinalForm = async (type) => {
        if (!await confirm(`¿Guardar esta Ficha de ${type} como definitiva? No se podrá editar después.`)) return;
        const formLabel = availableForms.find(f => f.id === type)?.label || type;
        const newForm = { id: ahoraMs().toString(), type: type, label: formLabel, date: new Date().toLocaleString(), author: session?.user?.email || 'Usuario Clínico', data: { ...drafts[type] } };
        savePatientData(selectedPatientId, { ...p, anamnesis: { ...anamnesis, history: [newForm, ...history], drafts: { ...drafts, [type]: {} } } });
        notify(`Ficha de ${formLabel} guardada en el historial`);
        setViewingForm(newForm); 
    };

    const activeData = viewingForm ? viewingForm.data : (drafts[activeFormType] || {});

    const dictationFor = (field) => ({
        notify,
        field: 'anamnesis',
        onText: (text) => {
            const current = activeData[field] || '';
            setDraft('general', field, current && current.trim() ? `${current.trimEnd()} ${text}` : text);
        },
    });
    const isReadOnly = viewingForm !== null;
    const currentFormDef = availableForms.find(f => f.id === (viewingForm ? viewingForm.type : activeFormType)) || availableForms[0];

    return (
        <div className="space-y-6 animate-in fade-in max-w-5xl mx-auto pb-10">
            
            {/* ALERTAS MÉDICAS */}
            <div className="bg-[#FBFAF8] border border-[#D3A9A0]/50 rounded-[3px] p-6 shadow-sm relative overflow-hidden">
                <div className="absolute top-0 left-0 w-2 h-full bg-[#D3A9A0]"></div>
                <div className="flex items-center gap-3 mb-5">
                    <div className="p-2 bg-[#D3A9A0]/10 rounded-md text-[#D3A9A0]"><AlertCircle size={20} /></div>
                    <div><h3 className="text-[11px] font-black text-[#241F1B] uppercase tracking-widest leading-none">Alertas Médicas Activas</h3></div>
                </div>

                <div className="flex flex-wrap gap-2 mb-4">
                    {ANAMNESIS_TAGS.map(tag => {
                        const isActive = anamnesis.conditions?.[tag];
                        const def = CONDICIONES_MEDICAS.find(c => c.id === tag);
                        return (
                            <button 
                                key={tag} 
                                onClick={() => handleConditionToggle(tag, isActive)} // Usamos la función segura
                                className={`flex items-center gap-2 px-3 py-1.5 rounded-md border text-[11px] font-bold transition-all ${isActive ? 'bg-[#D3A9A0] border-[#D3A9A0] text-white shadow-sm' : 'bg-white border-[#D9D2C7]/50 text-[#5E554E] hover:border-[#D9D2C7]'}`}
                            >
                                {isActive && <CheckSquare size={12} />} {def?.label || tag}
                            </button>
                        );
                    })}
                </div>

                {/* Detalle por condición marcada: cada hallazgo guarda su propio
                    texto en anamnesis.details[tag]. La nota general libre (remote)
                    queda más abajo como nota complementaria de la receta. */}
                {(() => {
                    const marcadas = ANAMNESIS_TAGS.filter(t => anamnesis.conditions?.[t]);
                    if (!marcadas.length) return null;
                    return (
                        <div className="space-y-2 mb-4">
                            {marcadas.map(tag => {
                                const def = CONDICIONES_MEDICAS.find(c => c.id === tag);
                                return (
                                    <div key={tag} className="bg-white p-1 rounded-md border border-[#D9D2C7]/50 focus-within:border-[#D3A9A0] transition-colors">
                                        <input
                                            className="w-full bg-transparent border-none outline-none px-4 py-2.5 text-[11px] font-bold text-[#241F1B] placeholder-[#5E554E]/50"
                                            placeholder={`${def?.label || tag}: ${def?.placeholder || 'Agregar detalle...'}`}
                                            value={anamnesis.details?.[tag] || ''}
                                            onChange={(e) => setDetalle(tag, e.target.value)}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    );
                })()}

                {/* Nota general (legacy, anamnesis.remote): la sigue leyendo la receta. */}
                <div className="bg-white p-1 rounded-md border border-[#D9D2C7]/50 focus-within:border-[#D3A9A0] transition-colors">
                    <input className="w-full bg-transparent border-none outline-none px-4 py-3 text-[11px] font-bold text-[#241F1B] placeholder-[#5E554E]/50" placeholder="Nota general (la lee la receta)..." value={anamnesis.remote || ''} onChange={(e) => savePatientData(selectedPatientId, { ...p, anamnesis: { ...anamnesis, remote: e.target.value } })} />
                </div>
            </div>

            {/* CABECERA: NAVEGACIÓN Y SELECTOR */}
            {isReadOnly ? (
                <div className="flex items-center justify-between bg-white border border-[#D9D2C7]/50 p-4 rounded-md shadow-sm">
                    <button onClick={() => setViewingForm(null)} className="flex items-center gap-2 px-4 py-2 bg-[#FBFAF8] hover:bg-[#D9D2C7]/30 rounded-md text-[11px] font-black text-[#5E554E] uppercase transition-colors"><ArrowLeft size={14}/> Volver a Edición</button>
                    <div className="text-center"><p className="text-[11px] font-black text-[#46523C] uppercase mb-1">Archivo Histórico Intocable</p><h2 className="text-lg font-black text-[#241F1B] capitalize">{viewingForm.label}</h2></div>
                    <div className="text-right hidden sm:block"><p className="text-[11px] font-bold text-[#5E554E] uppercase">{viewingForm.date}</p><p className="text-[11px] font-bold text-[#5E554E] uppercase">{viewingForm.author}</p></div>
                </div>
            ) : (
                <div className="flex flex-col md:flex-row items-center justify-between gap-4 border-b border-[#D9D2C7]/50 pb-6">
                    <div className="flex bg-[#FBFAF8] p-1.5 rounded-md border border-[#D9D2C7] shadow-sm w-full md:w-auto overflow-x-auto hide-scrollbar">
                        {availableForms.filter(f => f.quickAccess).map(form => {
                            const isActive = activeFormType === form.id;
                            return (
                                <button key={form.id} onClick={() => setActiveFormType(form.id)} className={`flex items-center gap-2 px-5 py-2.5 rounded-md text-[11px] font-black uppercase transition-all whitespace-nowrap ${isActive ? 'bg-[#46523C] text-white  shadow-sm' : 'text-[#5E554E] hover:text-[#46523C]'}`}>
                                    <form.icon size={16} /> {form.label}
                                </button>
                            )
                        })}
                    </div>
                    <div className="relative w-full md:w-64">
                        <select value={activeFormType} onChange={(e) => setActiveFormType(e.target.value)} className="w-full appearance-none bg-white border border-[#D9D2C7] text-[#241F1B] text-[11px] font-black uppercase tracking-widest px-5 py-3.5 rounded-md outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 shadow-sm cursor-pointer">
                            <optgroup label="Accesos Rápidos">{availableForms.filter(f => f.quickAccess).map(f => <option key={f.id} value={f.id}>{f.label}</option>)}</optgroup>
                            <optgroup label="Otras Especialidades">{availableForms.filter(f => !f.quickAccess).map(f => <option key={f.id} value={f.id}>{f.label}</option>)}</optgroup>
                        </select>
                        <ChevronDown size={16} className="absolute right-4 top-1/2 -translate-y-1/2 text-[#5E554E] pointer-events-none" />
                    </div>
                </div>
            )}

            {/* LIENZO DE LA FICHA */}
            <div className="bg-white border border-[#D9D2C7]/40 rounded-[3px] p-6 md:p-10 shadow-sm relative">
                {!isReadOnly && (
                    <div className="flex items-center gap-3 mb-8 border-b border-[#D9D2C7]/40 pb-4">
                        <div className="p-3 bg-[#46523C]/10 text-[#46523C] rounded-md">{React.createElement(currentFormDef.icon, { size: 24 })}</div>
                        <div><h2 className="text-2xl font-black text-[#241F1B] tracking-tight">{currentFormDef.label}</h2><p className="text-[11px] font-black text-[#5E554E] uppercase tracking-widest">Borrador en edición</p></div>
                    </div>
                )}

                <div className="space-y-8">
                    {(isReadOnly ? viewingForm.type === 'general' : activeFormType === 'general') && (
                        <>
                            <div className="space-y-4">
                                <h4 className="text-[11px] font-black uppercase text-[#5E554E] border-b border-[#D9D2C7]/50 pb-1">1. Motivo de Consulta</h4>
                <InputField textarea label="Motivo de Consulta" disabled={isReadOnly} dictation={dictationFor('motivo')} value={activeData.motivo || ''} onChange={e=>setDraft('general', 'motivo', e.target.value)} />
                <InputField textarea label="Historia de la Enfermedad" disabled={isReadOnly} dictation={dictationFor('enfermedadActual')} value={activeData.enfermedadActual || ''} onChange={e=>setDraft('general', 'enfermedadActual', e.target.value)} />
                            </div>
                            <div className="space-y-4">
                                <h4 className="text-[11px] font-black uppercase text-[#5E554E] border-b border-[#D9D2C7]/50 pb-1">2. Antecedentes Remotos</h4>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <InputField textarea label="Médicos y Quirúrgicos" disabled={isReadOnly} dictation={dictationFor('medicos')} value={activeData.medicos || ''} onChange={e=>setDraft('general', 'medicos', e.target.value)} />
                <InputField textarea label="Fármacos y Alergias" disabled={isReadOnly} dictation={dictationFor('farmacosAlergias')} value={activeData.farmacosAlergias || ''} onChange={e=>setDraft('general', 'farmacosAlergias', e.target.value)} />
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <InputField textarea label="Hábitos (Tabaco, Bruxismo)" disabled={isReadOnly} dictation={dictationFor('habitos')} value={activeData.habitos || ''} onChange={e=>setDraft('general', 'habitos', e.target.value)} />
                <InputField textarea label="Antecedentes Odontológicos" disabled={isReadOnly} dictation={dictationFor('odontologicos')} value={activeData.odontologicos || ''} onChange={e=>setDraft('general', 'odontologicos', e.target.value)} />
                                </div>
                            </div>
                            <div className="space-y-4">
                                <h4 className="text-[11px] font-black uppercase text-[#5E554E] border-b border-[#D9D2C7]/50 pb-1">3. Examen Físico</h4>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <InputField textarea label="Examen Extraoral" disabled={isReadOnly} dictation={dictationFor('extraoral')} value={activeData.extraoral || ''} onChange={e=>setDraft('general', 'extraoral', e.target.value)} />
                <InputField textarea label="Examen Intraoral" disabled={isReadOnly} dictation={dictationFor('intraoral')} value={activeData.intraoral || ''} onChange={e=>setDraft('general', 'intraoral', e.target.value)} />
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <InputField textarea label="Examen de Oclusión" disabled={isReadOnly} dictation={dictationFor('oclusion')} value={activeData.oclusion || ''} onChange={e=>setDraft('general', 'oclusion', e.target.value)} />
                <InputField textarea label="Periodonto Inicial" disabled={isReadOnly} dictation={dictationFor('periodonto')} value={activeData.periodonto || ''} onChange={e=>setDraft('general', 'periodonto', e.target.value)} />
                                </div>
                            </div>
                            <div className="space-y-4 bg-[#FBFAF8] p-5 rounded-[3px] border border-[#D9D2C7]/50">
                                <h4 className="text-[11px] font-black uppercase text-[#46523C] border-b border-[#D9D2C7]/50 pb-1">4. Conclusión</h4>
                <InputField textarea label="Diagnóstico Clínico Integral" disabled={isReadOnly} dictation={dictationFor('diagnostico')} value={activeData.diagnostico || ''} onChange={e=>setDraft('general', 'diagnostico', e.target.value)} />
                <InputField textarea label="Plan de Tratamiento" disabled={isReadOnly} dictation={dictationFor('plan')} value={activeData.plan || ''} onChange={e=>setDraft('general', 'plan', e.target.value)} />
                            </div>
                        </>
                    )}

                    {(isReadOnly ? viewingForm.type === 'cirugia' : activeFormType === 'cirugia') && (
                        <>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                <div className="space-y-1">
                                    <label className="text-[11px] font-black uppercase text-[#5E554E] ml-1">ASA</label>
                                    <select className="w-full p-3.5 rounded-md border border-[#D9D2C7]/70 bg-[#FBFAF8] font-bold outline-none text-sm" disabled={isReadOnly} value={activeData.asa || ''} onChange={e=>setDraft('cirugia', 'asa', e.target.value)}>
                                        <option value="">Seleccione...</option><option value="I">ASA I</option><option value="II">ASA II</option><option value="III">ASA III</option>
                                    </select>
                                </div>
                                <InputField label="Presión Art." placeholder="120/80" disabled={isReadOnly} value={activeData.pa || ''} onChange={e=>setDraft('cirugia', 'pa', e.target.value)} />
                                <InputField label="Frec. Card." placeholder="Lpm" disabled={isReadOnly} value={activeData.fc || ''} onChange={e=>setDraft('cirugia', 'fc', e.target.value)} />
                                <InputField label="HGT" placeholder="mg/dl" disabled={isReadOnly} value={activeData.hgt || ''} onChange={e=>setDraft('cirugia', 'hgt', e.target.value)} />
                            </div>
                            <InputField textarea label="Sistemática Radiográfica" disabled={isReadOnly} value={activeData.rx || ''} onChange={e=>setDraft('cirugia', 'rx', e.target.value)} />
                            <div className="space-y-4 bg-[#D3A9A0]/5 p-5 rounded-[3px] border border-[#D3A9A0]/20">
                                <InputField textarea label="Diagnóstico Quirúrgico" disabled={isReadOnly} value={activeData.diagnostico || ''} onChange={e=>setDraft('cirugia', 'diagnostico', e.target.value)} />
                                <InputField textarea label="Paso a paso (Técnica)" disabled={isReadOnly} value={activeData.tecnica || ''} onChange={e=>setDraft('cirugia', 'tecnica', e.target.value)} />
                            </div>
                        </>
                    )}

                    {(isReadOnly ? viewingForm.type === 'endodoncia' : activeFormType === 'endodoncia') && (
                        <EndodonticsTab patientId={selectedPatientId} onSave={(data) => setDraft('endodoncia', 'data', data)} />
                    )}

                    {(isReadOnly ? viewingForm.type === 'ortodoncia' : activeFormType === 'ortodoncia') && (
                        <OrthodonticsTab patientId={selectedPatientId} onSave={(data) => setDraft('ortodoncia', 'data', data)} />
                    )}

                    {(isReadOnly ? viewingForm.type === 'implantologia' : activeFormType === 'implantologia') && (
                        <ImplantologyTab patientId={selectedPatientId} onSave={(data) => setDraft('implantologia', 'data', data)} />
                    )}

                    {!isReadOnly && !['general', 'cirugia', 'endodoncia', 'ortodoncia', 'implantologia'].includes(activeFormType) && (
                        <div className="text-center py-16 bg-[#FBFAF8] border-2 border-dashed border-[#D9D2C7] rounded-[3px] flex flex-col items-center gap-3">
                            <FilePlus2 className="text-[#8A7F74]" size={40} strokeWidth={1.5}/>
                            <h3 className="text-xl font-black text-[#241F1B]">Ficha de {currentFormDef.label}</h3>
                            <p className="text-xs font-bold text-[#5E554E] uppercase tracking-widest">Plantilla en desarrollo</p>
                        </div>
                    )}
                </div>

                {!isReadOnly && (
                    <div className="mt-10 flex justify-end border-t border-[#D9D2C7]/40 pt-8">
                        <Button variant="primary" onClick={() => saveFinalForm(activeFormType)} className="flex items-center gap-3 px-8 py-4 bg-[#46523C] text-white rounded-md font-black uppercase tracking-[0.15em] text-xs">
                            <Save size={18} /> CERRAR FICHA DEFINITIVA
                        </Button>
                    </div>
                )}
            </div>

            {/* LISTA HISTORIAL */}
            {!isReadOnly && (
                <div className="pt-8">
                    <div className="flex items-center gap-3 mb-6"><History className="text-[#5E554E]" size={20}/><h4 className="font-black text-xl text-[#241F1B]">Archivo Clínico</h4></div>
                    {history.length === 0 ? (
                        <div className="bg-white border border-[#D9D2C7]/40 rounded-md p-10 text-center"><p className="text-sm font-bold text-[#5E554E]">No hay fichas finalizadas.</p></div>
                    ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {history.map(form => (
                                <div key={form.id} onClick={() => setViewingForm(form)} className="p-5 bg-white border border-[#D9D2C7]/50 rounded-[3px] flex items-start gap-4 cursor-pointer hover:border-[#46523C]">
                                    <div className="p-3 rounded-md bg-[#FBFAF8] text-[#46523C]"><FileText size={20}/></div>
                                    <div className="flex-1"><p className="font-black text-sm text-[#241F1B]">{form.label}</p><p className="text-[11px] font-bold text-[#5E554E] mt-1">{form.date}</p></div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
