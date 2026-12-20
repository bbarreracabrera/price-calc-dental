import React, { useState } from 'react';
import { Stethoscope, Plus, X, Printer, AlertTriangle, Pill, CheckCircle2, ExternalLink, Info, Shield, Download, Save, FileDown, Trash2, History } from 'lucide-react';
import { Card } from './UIComponents';
import { PatientSelect } from './SystemModals';
import { getLocalDate } from '../constants';
import { chequearAlergiaFarmaco } from '../utils/rxAllergies';
import DraftDictationButton from './DraftDictationButton';

export default function PrescriptionView({
    themeMode, patientRecords, getPatient, savePatientData, setPatientRecords,
    rxPatient, setRxPatient, medInput, setMedInput, prescription, setPrescription,
    notify, generatePDF, adminEmail, config = {}, setConfigLocal, saveToSupabase, session
}) {
    const [showLegalInfo, setShowLegalInfo] = useState(false);
    const [tplName, setTplName] = useState('');
    const [savingRx, setSavingRx] = useState(false);

    // C4a: cruce fármaco ↔ alergias del paciente (aviso informativo, no bloquea).
    // Se recalcula mientras se escribe el nombre del fármaco.
    const alertaAlergia = rxPatient && medInput.name && medInput.name.trim()
        ? chequearAlergiaFarmaco(rxPatient, medInput.name)
        : null;

    // C4b: plantillas de receta guardadas en el JSONB de configuración
    // (settings.data.rxTemplates, accesible como config.rxTemplates).
    const rxTemplates = Array.isArray(config?.rxTemplates) ? config.rxTemplates : [];

    const guardarPlantilla = async () => {
        const nombre = tplName.trim();
        if (!nombre) { notify?.('Escribe un nombre para la plantilla', 'error'); return; }
        if (!prescription.length) { notify?.('La receta está vacía: agrega fármacos primero', 'error'); return; }
        const nueva = {
            id: Date.now().toString(),
            name: nombre,
            at: new Date().toISOString(),
            meds: prescription.map(m => ({ name: m.name, dosage: m.dosage })),
        };
        const newConfig = { ...config, rxTemplates: [nueva, ...rxTemplates] };
        setConfigLocal?.(newConfig);
        await saveToSupabase?.('settings', 'general', newConfig);
        setTplName('');
        notify?.(`Plantilla "${nombre}" guardada`);
    };

    const aplicarPlantilla = (tpl) => {
        setPrescription((tpl.meds || []).map(m => ({ name: m.name, dosage: m.dosage })));
        notify?.(`Plantilla "${tpl.name}" aplicada (${(tpl.meds || []).length} fármacos)`);
    };

    const eliminarPlantilla = async (tpl) => {
        const newConfig = { ...config, rxTemplates: rxTemplates.filter(x => x.id !== tpl.id) };
        setConfigLocal?.(newConfig);
        await saveToSupabase?.('settings', 'general', newConfig);
        notify?.(`Plantilla "${tpl.name}" eliminada`);
    };

    // Recetas ya guardadas en la ficha del paciente. El snapshot se crea al
    // imprimir/descargar el PDF; los borradores no se guardan solos.
    const savedPrescriptions = Array.isArray(rxPatient?.clinical?.prescriptions)
        ? rxPatient.clinical.prescriptions
        : [];

    const resetDraft = () => {
        setPrescription?.([]);
        setMedInput?.({ name: '', dosage: '' });
    };

    const guardarRecetaEnFicha = async () => {
        if (!rxPatient || !prescription.length) return rxPatient;
        const meds = prescription
            .map(m => ({ name: String(m.name || '').trim(), dosage: String(m.dosage || '').trim() }))
            .filter(m => m.name);
        if (!meds.length) return rxPatient;

        const hoy = getLocalDate();
        const autor = session?.user?.email || '';
        const previas = Array.isArray(rxPatient.clinical?.prescriptions) ? rxPatient.clinical.prescriptions : [];
        const ultima = previas[0];
        // Evita duplicar el snapshot cuando se imprime y descarga el mismo borrador.
        if (ultima && ultima.date === hoy && (ultima.author || '') === autor
            && JSON.stringify(ultima.meds || []) === JSON.stringify(meds)) {
            return rxPatient;
        }

        const snapshot = {
            id: `rx_${Date.now()}`,
            date: hoy,
            at: new Date().toISOString(),
            author: autor,
            meds,
        };
        const actualizado = {
            ...rxPatient,
            clinical: { ...(rxPatient.clinical || {}), prescriptions: [snapshot, ...previas] },
        };
        setSavingRx(true);
        try {
            await savePatientData?.(rxPatient.id, actualizado);
            setRxPatient?.(actualizado);
            setPatientRecords?.(prev => ({ ...prev, [rxPatient.id]: actualizado }));
            notify?.('Receta guardada en la ficha del paciente');
            return actualizado;
        } catch (error) {
            console.error('[receta] no se pudo guardar en la ficha', error);
            notify?.('No se pudo guardar la receta en la ficha. No se generó el PDF.', 'error');
            return null;
        } finally {
            setSavingRx(false);
        }
    };

    const imprimirReceta = async () => {
        if (savingRx) return;
        const actualizado = await guardarRecetaEnFicha();
        if (actualizado) generatePDF?.('rx', actualizado, { imprimir: true });
    };

    const descargarReceta = async () => {
        if (savingRx) return;
        const actualizado = await guardarRecetaEnFicha();
        if (actualizado) generatePDF?.('rx', actualizado);
    };

    // Radar a prueba de balas para buscar cualquier alerta en la Anamnesis
    const medicalAlerts = (() => {
        if (!rxPatient?.anamnesis) return '';
        const alerts = [];
        if (rxPatient.anamnesis.conditions) {
            const activas = Object.entries(rxPatient.anamnesis.conditions)
                .filter(([, value]) => value === true)
                .map(([key]) => key.toUpperCase());
            if (activas.length > 0) alerts.push(`Condiciones: ${activas.join(', ')}`);
        }
        if (rxPatient.anamnesis.recent) alerts.push(`Nota: ${rxPatient.anamnesis.recent}`);
        if (rxPatient.anamnesis.remote) alerts.push(`Historial: ${rxPatient.anamnesis.remote}`);
        return alerts.join(' | ');
    })();

    const [showSuggestions, setShowSuggestions] = useState(false);
    const commonDosages = [
        "1 comprimido cada 8 horas por 7 días.",
        "1 comprimido cada 12 horas por 5 días.",
        "Tomar 1 hora antes del procedimiento.",
        "En caso de dolor, máximo 1 cada 8 hrs.",
        "1 comprimido cada 6 horas por 5 días.",
        "Enjuague bucal 3 veces al día por 7 días.",
    ];

    return (
        <div className="space-y-6 animate-in fade-in h-full flex flex-col pb-10">
            
            {/* --- ENCABEZADO --- */}
            <div className="flex flex-col md:flex-row justify-between md:items-end gap-6 pb-6 border-b border-[#D9D2C7]/50 shrink-0">
                <div>
                    <div className="flex items-center gap-2 mb-2">
                        <Stethoscope size={14} className="text-[#8A7F74]"/>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Documentos Clínicos</p>
                    </div>
                    <h2 className="text-4xl font-black text-[#241F1B] tracking-tighter">Recetario Clínico</h2>
                    <p className="text-xs font-bold text-[#5E554E] mt-1">Borrador interno para uso del profesional</p>
                </div>
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => setShowLegalInfo(!showLegalInfo)}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-[3px] border border-[#46523C]/30 bg-[#46523C]/5 text-[#46523C] text-[11px] font-black uppercase tracking-widest hover:bg-[#46523C]/10 transition-all"
                    >
                        <Shield size={13}/> Marco Legal
                    </button>
                    <button
                        onClick={() => window.open('https://recetaelectronica.minsal.cl/', '_blank')}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-[3px] bg-[#241F1B] text-white text-[11px] font-black uppercase tracking-widest hover:bg-[#1a1512] transition-all shadow-md"
                    >
                        <ExternalLink size={13}/> Receta Electrónica MINSAL
                    </button>
                    <button 
                        onClick={() => { setPrescription([]); setRxPatient(null); setMedInput({name:'', dosage:''}); }}
                        className="px-4 py-2.5 rounded-[3px] border border-[#D9D2C7] bg-white text-[#5E554E] text-[11px] font-black uppercase tracking-widest hover:bg-[#FBFAF8] hover:text-[#241F1B] transition-all"
                    >
                        Limpiar
                    </button>
                </div>
            </div>

            {/* --- AVISO LEGAL EXPANDIBLE --- */}
            {showLegalInfo && (
                <div className="bg-[#FBFAF8] border border-[#D3A9A0]/30 rounded-[3px] p-6 animate-in slide-in-from-top-2 shrink-0">
                    <div className="flex items-start gap-3 mb-4">
                        <div className="p-2 bg-[#D3A9A0]/10 rounded-[3px] shrink-0">
                            <Shield size={18} className="text-[#46523C]" />
                        </div>
                        <div>
                            <h3 className="font-black text-[#241F1B] text-base mb-1">Marco Legal: Recetas en Chile (Actualizado 2025)</h3>
                            <p className="text-xs font-bold text-[#46523C] leading-relaxed">
                                Según el <strong>Decreto Supremo N°11 del MINSAL (publicado mayo 2025)</strong> y la <strong>Ley 21.267</strong>, en Chile existen dos modalidades válidas:
                            </p>
                        </div>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                        <div className="bg-white rounded-[3px] p-4 border border-[#D3A9A0]/20">
                            <div className="flex items-center gap-2 mb-2">
                                <div className="w-2 h-2 rounded-full bg-[#D9A86C]"></div>
                                <span className="text-[11px] font-black uppercase tracking-widest text-[#241F1B]">Este módulo (Borrador PDF)</span>
                            </div>
                            <p className="text-xs font-bold text-[#5E554E] leading-relaxed">
                                Genera un <strong>documento PDF imprimible</strong> para uso interno y registro clínico. 
                                <strong> No es una receta electrónica oficial</strong> para dispensación en farmacias. 
                                Útil como borrador, copia de respaldo o para tratamientos que no requieren receta retenida.
                            </p>
                        </div>
                        <div className="bg-white rounded-[3px] p-4 border border-[#5F7A61]/20">
                            <div className="flex items-center gap-2 mb-2">
                                <div className="w-2 h-2 rounded-full bg-[#5F7A61]"></div>
                                <span className="text-[11px] font-black uppercase tracking-widest text-[#241F1B]">Receta Electrónica Oficial (MINSAL)</span>
                            </div>
                            <p className="text-xs font-bold text-[#5E554E] leading-relaxed">
                                La plataforma <strong>recetaelectronica.minsal.cl</strong> es el sistema oficial, 
                                <strong> gratuito</strong>, que emite recetas válidas para farmacias. Requiere tu 
                                <strong> Clave Única</strong> para firmar. Aceptada en toda farmacia del país.
                            </p>
                        </div>
                    </div>

                    <div className="flex items-start gap-2 bg-[#D9A86C]/10 border border-[#D9A86C]/35 rounded-[3px] p-3">
                        <Info size={14} className="text-[#9A6E2C] shrink-0 mt-0.5" />
                        <p className="text-[11px] font-bold text-[#9A6E2C] leading-relaxed">
                            <strong>Recomendación para tus pacientes:</strong> Usa este módulo para preparar y revisar la prescripción, 
                            y luego emítela oficialmente en el sistema MINSAL con tu Clave Única. Así el paciente puede retirar 
                            sus medicamentos en cualquier farmacia del país.
                        </p>
                    </div>

                    <button
                        onClick={() => window.open('https://recetaelectronica.minsal.cl/', '_blank')}
                        className="mt-4 w-full flex items-center justify-center gap-2 py-3 bg-[#46523C] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#36402F] transition-all"
                    >
                        <ExternalLink size={14}/> Ir al Sistema Oficial de Receta Electrónica MINSAL
                    </button>
                </div>
            )}

            {/* --- AVISO COMPACTO (siempre visible) --- */}
            {!showLegalInfo && (
                <div className="flex items-center gap-3 bg-[#D9A86C]/10 border border-[#D9A86C]/35 rounded-[3px] px-4 py-3 shrink-0">
                    <Info size={14} className="text-[#9A6E2C] shrink-0" />
                    <p className="text-xs font-bold text-[#9A6E2C] flex-1">
                        Este módulo genera un <strong>borrador PDF para uso interno</strong>. Para recetas válidas en farmacias, usa el sistema oficial gratuito del MINSAL.
                    </p>
                    <button
                        onClick={() => window.open('https://recetaelectronica.minsal.cl/', '_blank')}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-[#241F1B] text-white text-[11px] font-black uppercase tracking-widest rounded-[3px] whitespace-nowrap hover:bg-[#1a1512] transition-all"
                    >
                        <ExternalLink size={11}/> MINSAL
                    </button>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start flex-1">
                
                {/* --- PANEL IZQUIERDO: CONFIGURACIÓN --- */}
                <Card className="lg:col-span-7 space-y-6 rounded-[3px] border border-[#D9D2C7]/60 bg-white p-8 shadow-sm">
                    
                    <div>
                        <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-2 mb-2 block">1. Paciente a recetar</label>
                        <PatientSelect theme={themeMode} patients={patientRecords} placeholder="Buscar o Crear Paciente..." adminEmail={adminEmail} onSelect={(p) => {
                            if (p.id !== rxPatient?.id) resetDraft();
                            if (p.id === 'new') {
                                const newId = "pac_" + Date.now().toString();
                                const nombreReal = p.name;
                                const newPatient = getPatient(newId);
                                newPatient.id = newId;
                                newPatient.name = nombreReal;
                                if (!newPatient.personal) newPatient.personal = {};
                                newPatient.personal.legalName = nombreReal;
                                savePatientData(newId, newPatient);
                                setRxPatient(newPatient);
                                notify("Paciente Creado Exitosamente");
                            } else {
                                setPatientRecords(prev => ({...prev, [p.id]: p}));
                                setRxPatient(p);
                            }
                        }} />
                    </div>

                    {rxPatient && (
                        <div className="animate-in slide-in-from-top-2 pt-4">
                            
                            {/* Tarjeta del Paciente Seleccionado */}
                            <div className="bg-[#FBFAF8] border border-[#D9D2C7]/50 p-5 rounded-[3px] flex items-center justify-between mb-6 shadow-inner">
                                <div className="flex items-center gap-4">
                                    <div className="w-12 h-12 rounded-full bg-[#46523C]/10 text-[#46523C] flex items-center justify-center font-black text-xl border border-[#46523C]/20">
                                        {rxPatient.personal?.legalName?.[0]?.toUpperCase() || '?'}
                                    </div>
                                    <div>
                                        <p className="font-black text-[#241F1B] text-lg leading-none mb-1">{rxPatient.personal?.legalName}</p>
                                        <p className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E]">RUT: {rxPatient.personal?.rut || 'No registrado'}</p>
                                    </div>
                                </div>
                                <div className="text-[#5F7A61] bg-[#5F7A61]/10 p-2 rounded-full"><CheckCircle2 size={20}/></div>
                            </div>

                            {/* Alertas Médicas */}
                            {medicalAlerts && (
                                <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-[3px] flex gap-3 animate-in zoom-in-95 shadow-sm">
                                    <AlertTriangle className="text-red-500 shrink-0 mt-0.5" size={20}/>
                                    <div>
                                        <h4 className="text-[11px] font-black uppercase tracking-widest text-red-600 mb-1">Alerta Médica Activa</h4>
                                        <p className="text-sm font-bold text-red-900">{medicalAlerts}</p>
                                    </div>
                                </div>
                            )}

                            <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-2 mb-2 block border-t border-[#D9D2C7]/50 pt-6">2. Prescripción</label>
                            
                            <div className="space-y-4">
                                <div className="relative">
                                    <Pill className="absolute left-4 top-1/2 -translate-y-1/2 text-[#8A7F74]" size={18}/>
                                    <input 
                                        className="w-full p-4 pl-12 rounded-[3px] bg-white border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors shadow-sm"
                                        placeholder="Nombre del fármaco (ej: Amoxicilina 500mg)"
                                        value={medInput.name} 
                                        onChange={e=>setMedInput({...medInput, name:e.target.value})}
                                        onKeyDown={e => {
                                            if (e.key === 'Enter' && medInput.name) {
                                                setPrescription([...prescription, medInput]);
                                                setMedInput({name:'', dosage:''});
                                            }
                                        }}
                                    />
                                </div>

                                {/* C4a: aviso de alergia (boutique #D3A9A0, NO bloquea: el dentista decide) */}
                                {alertaAlergia && (
                                    <div className="p-3 rounded-[3px] border border-[#D3A9A0] bg-[#D3A9A0]/10 flex items-start gap-2 animate-in fade-in">
                                        <AlertTriangle size={16} className="text-[#D3A9A0] shrink-0 mt-0.5" />
                                        <p className="text-xs font-bold text-[#241F1B] leading-relaxed">
                                            Posible alergia ({alertaAlergia.grupo}): la Anamnesis registra “{alertaAlergia.texto}”. Revisa antes de recetar — puedes continuar si lo consideras seguro.
                                        </p>
                                    </div>
                                )}
                                
                                <div className="relative">
                                    <input 
                                        className="w-full p-4 rounded-[3px] bg-white border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors shadow-sm"
                                        placeholder="Indicaciones y posología..."
                                        value={medInput.dosage} 
                                        onFocus={() => setShowSuggestions(true)}
                                        onBlur={() => setTimeout(()=>setShowSuggestions(false), 200)}
                                        onChange={e=>setMedInput({...medInput, dosage:e.target.value})}
                                    />
                                    {showSuggestions && (
                                        <div className="absolute z-10 w-full mt-2 bg-white border border-[#D9D2C7] rounded-[3px] shadow-pop overflow-hidden animate-in fade-in slide-in-from-top-2">
                                            {commonDosages.map((dosis, idx) => (
                                                <button 
                                                    key={idx} 
                                                    className="w-full text-left px-4 py-3 text-xs font-bold text-[#5E554E] hover:bg-[#FBFAF8] hover:text-[#46523C] border-b border-[#D9D2C7]/30 last:border-0 transition-colors"
                                                    onMouseDown={() => setMedInput({...medInput, dosage: dosis})}
                                                >
                                                    {dosis}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div className="mt-2">
                                    <DraftDictationButton
                                        notify={notify}
                                        field="rx_indications"
                                        label="Dictar indicaciones"
                                        onText={(text) => setMedInput(prev => ({ ...prev, dosage: prev.dosage && prev.dosage.trim() ? `${prev.dosage.trimEnd()} ${text}` : text }))}
                                    />
                                    <span className="ml-2 text-[11px] font-bold text-[#8A7F74]">Borrador; revisa antes de agregar a la receta.</span>
                                </div>

                                <button 
                                    className="w-full py-4 rounded-[3px] font-black text-[11px] uppercase tracking-widest text-white bg-[#241F1B] hover:bg-[#1a1512] shadow-lg shadow-[#241F1B]/20 active:scale-95 transition-all flex items-center justify-center gap-2"
                                    onClick={()=>{
                                        if(medInput.name) {
                                            setPrescription([...prescription, medInput]); 
                                            setMedInput({name:'', dosage:''});
                                        }
                                    }}
                                >
                                    <Plus size={16}/> Agregar a la Receta
                                </button>

                                {/* C4b: plantillas de receta (settings.data.rxTemplates) */}
                                <div className="pt-4 border-t border-[#D9D2C7]/50 space-y-3">
                                    <div className="flex items-center gap-2">
                                        <FileDown size={14} className="text-[#5E554E]"/>
                                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Plantillas de receta</p>
                                        <span className="text-[10px] font-bold text-[#8A7F74]">({rxTemplates.length})</span>
                                    </div>
                                    <div className="flex gap-2">
                                        <input
                                            className="flex-1 p-3 rounded-[3px] bg-white border border-[#D9D2C7] outline-none font-bold text-sm text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-all"
                                            placeholder="Nombre de la plantilla (ej: Post-quirúrgico estándar)"
                                            value={tplName}
                                            onChange={e => setTplName(e.target.value)}
                                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); guardarPlantilla(); } }}
                                        />
                                        <button
                                            onClick={guardarPlantilla}
                                            title="Guardar los fármacos actuales como plantilla"
                                            className="px-4 rounded-[3px] bg-[#46523C] text-white hover:bg-[#36402F] transition-all flex items-center gap-1.5 text-[11px] font-black uppercase tracking-widest shrink-0"
                                        >
                                            <Save size={14}/> Guardar
                                        </button>
                                    </div>
                                    {rxTemplates.length > 0 && (
                                        <div className="space-y-2 max-h-44 overflow-y-auto custom-scrollbar pr-1">
                                            {rxTemplates.map(tpl => (
                                                <div key={tpl.id} className="flex items-center justify-between bg-white border border-[#D9D2C7]/60 rounded-[3px] px-4 py-2.5 hover:border-[#D3A9A0] transition-all">
                                                    <div className="min-w-0 pr-3">
                                                        <p className="text-sm font-black text-[#241F1B] truncate">{tpl.name}</p>
                                                        <p className="text-[10px] font-bold text-[#8A7F74] uppercase tracking-widest">{(tpl.meds || []).length} fármacos</p>
                                                    </div>
                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <button
                                                            onClick={() => aplicarPlantilla(tpl)}
                                                            className="px-3 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest bg-[#46523C]/10 text-[#46523C] border border-[#46523C]/20 hover:bg-[#46523C]/20 transition-all"
                                                        >
                                                            Aplicar
                                                        </button>
                                                        <button
                                                            onClick={() => eliminarPlantilla(tpl)}
                                                            title="Eliminar plantilla"
                                                            className="p-2 text-[#D9D2C7] hover:text-red-500 transition-colors"
                                                        >
                                                            <Trash2 size={14}/>
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {/* Historial de recetas guardadas en la ficha del paciente */}
                                <div className="pt-4 border-t border-[#D9D2C7]/50 space-y-3">
                                    <div className="flex items-center gap-2">
                                        <History size={14} className="text-[#5E554E]"/>
                                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Recetas guardadas en la ficha</p>
                                        <span className="text-[10px] font-bold text-[#8A7F74]">({savedPrescriptions.length})</span>
                                    </div>
                                    {savedPrescriptions.length === 0 ? (
                                        <p className="text-[11px] font-bold text-[#8A7F74]">Aún no hay recetas guardadas para este paciente. Al imprimir o descargar, se guardará una copia en su ficha.</p>
                                    ) : (
                                        <div className="space-y-2 max-h-48 overflow-y-auto custom-scrollbar pr-1">
                                            {savedPrescriptions.slice(0, 10).map(r => (
                                                <div key={r.id || r.at} className="flex items-center justify-between gap-3 bg-white border border-[#D9D2C7]/60 rounded-[3px] px-3 py-2.5">
                                                    <div className="min-w-0">
                                                        <p className="text-[11px] font-black text-[#241F1B]">{r.date || 'Sin fecha'} {(r.meds || []).length ? `· ${(r.meds || []).length} fármaco(s)` : ''}</p>
                                                        <p className="text-[10px] font-bold text-[#8A7F74] truncate">{(r.meds || []).map(m => m.name).join(' · ')}</p>
                                                    </div>
                                                    <button
                                                        onClick={() => {
                                                            setPrescription((r.meds || []).map(m => ({ name: m.name || '', dosage: m.dosage || '' })));
                                                            setMedInput({ name: '', dosage: '' });
                                                            notify?.('Receta cargada al borrador');
                                                        }}
                                                        className="px-3 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest bg-[#46523C]/10 text-[#46523C] border border-[#46523C]/20 hover:bg-[#46523C]/20 transition-all shrink-0"
                                                    >
                                                        Cargar
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </Card>

                {/* --- PANEL DERECHO: VISTA PREVIA --- */}
                <div className="lg:col-span-5 space-y-4">
                    <Card className="rounded-[3px] border border-[#D9D2C7]/60 bg-[#FBFAF8] p-8 shadow-sm flex flex-col min-h-[400px]">
                        <div className="flex justify-between items-center mb-6 border-b border-[#D9D2C7]/50 pb-4">
                            <h3 className="font-black text-xl text-[#241F1B]">Vista Previa</h3>
                            <span className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">{getLocalDate()}</span>
                        </div>
                        
                        <div className="flex-1 space-y-4 max-h-[350px] overflow-y-auto custom-scrollbar pr-2 mb-6">
                            {prescription.length === 0 ? (
                                <div className="text-center py-10 opacity-50 flex flex-col items-center">
                                    <Stethoscope size={32} className="text-[#8A7F74] mb-3"/>
                                    <p className="text-xs font-bold uppercase tracking-widest">Receta en blanco</p>
                                </div>
                            ) : (
                                prescription.map((p,i)=>(
                                    <div key={i} className="p-4 bg-white rounded-[3px] border border-[#D9D2C7]/50 shadow-sm relative group">
                                        <div className="flex items-start gap-3 pr-6">
                                            <div className="w-1.5 h-1.5 rounded-full bg-[#46523C] mt-1.5 shrink-0"></div>
                                            <div>
                                                <p className="font-black text-[#241F1B] text-sm leading-tight mb-1">{p.name}</p>
                                                <p className="text-xs text-[#5E554E] font-medium leading-relaxed">{p.dosage}</p>
                                            </div>
                                        </div>
                                        <button 
                                            className="absolute top-4 right-4 text-[#D9D2C7] hover:text-red-500 transition-colors" 
                                            onClick={()=>setPrescription(prescription.filter((_,idx)=>idx!==i))}
                                        >
                                            <X size={16}/>
                                        </button>
                                    </div>
                                ))
                            )}
                        </div>

                        <div className="pt-6 border-t border-[#D9D2C7]/60 mt-auto space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                            {/* FIX C1: "Imprimir Borrador PDF" solo descargaba. Ahora el
                                botón principal abre el diálogo de impresión del navegador
                                (PDF en pestaña nueva) y se agrega un botón de descarga. */}
                            <button 
                                disabled={prescription.length===0 || !rxPatient || savingRx}
                                onClick={imprimirReceta}
                                className={`py-4 rounded-[3px] font-black text-[11px] uppercase tracking-widest flex items-center justify-center gap-2 transition-all ${
                                    prescription.length === 0 || !rxPatient || savingRx
                                    ? 'bg-[#D9D2C7]/30 text-[#5E554E] cursor-not-allowed' 
                                    : 'bg-[#46523C] text-white hover:bg-[#36402F] shadow-lg shadow-[#46523C]/20 hover:-translate-y-0.5'
                                }`}
                            >
                                <Printer size={18}/> Imprimir Receta
                            </button>
                            <button
                                disabled={prescription.length===0 || !rxPatient || savingRx}
                                onClick={descargarReceta}
                                className={`py-4 rounded-[3px] font-black text-[11px] uppercase tracking-widest flex items-center justify-center gap-2 transition-all ${
                                    prescription.length === 0 || !rxPatient || savingRx
                                    ? 'bg-[#D9D2C7]/30 text-[#5E554E] cursor-not-allowed' 
                                    : 'bg-white border border-[#D9D2C7] text-[#241F1B] hover:bg-[#FBFAF8] shadow-sm'
                                }`}
                            >
                                <Download size={18}/> Descargar PDF
                            </button>
                        </div>
                            <button
                                onClick={() => window.open('https://recetaelectronica.minsal.cl/', '_blank')}
                                className="w-full py-3 rounded-[3px] font-black text-[11px] uppercase tracking-widest flex items-center justify-center gap-2 bg-white border border-[#46523C]/30 text-[#46523C] hover:bg-[#46523C]/5 transition-all"
                            >
                                <ExternalLink size={14}/> Emitir Receta Oficial MINSAL
                            </button>
                        </div>
                    </Card>
                </div>
            </div>
        </div>
    );
}
