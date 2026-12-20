import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, X, Mic, MicOff, Droplets, Image as ImageIcon, ZoomIn, Ruler, AlertCircle, Circle, Wrench, Scissors, Check } from 'lucide-react';
import { Card } from './UIComponents';
import { ToothSVG } from './ToothSystem';
import { PrivateImage } from './SystemModals'; 
import DraftDictationButton from './DraftDictationButton';
import RAOTooth from '../features/odontogram/anatomy/rao/RAOTooth';
import { stampPerioTooth } from '../utils/perioData';

export default function ToothModal({
    toothModalData, setToothModalData, setModal,
    handlePerioChange, calcNIC,
    isListening, toggleVoice, catalog,
    getPatient, selectedPatientId, savePatientData, notify, goToAdjacentTooth
}) {
    const patient = getPatient(selectedPatientId);
    
    // Visor de radiografías
    const [localZoomImg, setLocalZoomImg] = useState(null);

    const relatedImages = patient.images?.filter(img => img.tooth === toothModalData.id.toString())
        .sort((a, b) => b.id - a.id) || []; 

    const handlePerioToggle = (face, field, index) => {
        setToothModalData(prev => {
            const currentPerio = prev.perio || {};
            const key = `${field}_${face}`; 
            const newArray = [...(currentPerio[key] || [false, false, false])];
            newArray[index] = !newArray[index]; 
            return { ...prev, perio: { ...currentPerio, [key]: newArray } };
        });
    };

    return (
        <div className="fixed inset-0 z-[100] flex justify-end">
            <div className="absolute inset-0 bg-[#241F1B]/40 backdrop-blur-sm" onClick={() => setModal(null)} />

            <Card className="w-full max-w-md h-full relative z-10 shadow-2xl border-l border-[#D9D2C7]/50 flex flex-col animate-in slide-in-from-right duration-300 rounded-none bg-white">
                
                {/* --- ENCABEZADO Y NAVEGACIÓN --- */}
                <div className="p-6 border-b border-[#D9D2C7]/40 flex justify-between items-center bg-[#FBFAF8] shrink-0">
                    <div className="flex items-center gap-3">
                        <button onClick={() => goToAdjacentTooth(-1)} className="p-2 bg-white hover:bg-[#D9D2C7]/30 border border-[#D9D2C7]/50 text-[#5E554E] rounded-[3px] transition-all"><ChevronLeft size={20} /></button>
                        <h3 className="text-3xl font-black tracking-tighter w-20 text-center text-[#241F1B]">{toothModalData.id}</h3>
                        <button onClick={() => goToAdjacentTooth(1)} className="p-2 bg-white hover:bg-[#D9D2C7]/30 border border-[#D9D2C7]/50 text-[#5E554E] rounded-[3px] transition-all"><ChevronRight size={20} /></button>
                    </div>
                    <button onClick={() => setModal(null)} className="p-2 text-[#5E554E] hover:bg-[#D9D2C7]/30 hover:text-[#241F1B] rounded-[3px] transition-all border border-transparent hover:border-[#D9D2C7]/50"><X size={24} /></button>
                </div>

                {/* --- CARRUSEL DE RADIOGRAFÍAS --- */}
                {relatedImages.length > 0 && (
                    <div className="px-6 pt-5 pb-2 bg-white border-b border-[#D9D2C7]/30 shrink-0">
                        <div className="flex justify-between items-end mb-3">
                            <h4 className="text-[11px] font-black uppercase tracking-widest text-[#46523C] flex items-center gap-2">
                                <ImageIcon size={14}/> Historial Radiográfico
                            </h4>
                            <span className="text-[11px] font-bold text-[#5E554E] bg-[#FBFAF8] px-2 py-0.5 rounded-md border border-[#D9D2C7]/50">
                                {relatedImages.length} {relatedImages.length === 1 ? 'Archivo' : 'Archivos'}
                            </span>
                        </div>
                        
                        <div className="flex gap-3 overflow-x-auto custom-scrollbar pb-3 hide-scrollbar">
                            {relatedImages.map(img => {
                                const dateStr = img.created_at ? new Date(img.created_at).toLocaleDateString('es-CL') : 'Histórico';
                                return (
                                    <div 
                                        key={img.id} 
                                        className="relative shrink-0 w-24 h-24 rounded-[3px] overflow-hidden border border-[#D9D2C7] bg-[#FBFAF8] shadow-sm group cursor-pointer hover:border-[#D3A9A0] transition-colors"
                                    >
                                        <div className="w-full h-full object-cover">
                                            <PrivateImage img={img} onClick={setLocalZoomImg} />
                                        </div>
                                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#241F1B]/80 to-transparent p-2 pt-6 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end pointer-events-none">
                                            <ZoomIn size={14} className="text-white mx-auto mb-1"/>
                                            <span className="text-[11px] font-black text-white text-center tracking-widest uppercase">{dateStr}</span>
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    </div>
                )}

                <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar bg-white">
                    
                    {/* --- PERIODONTOGRAMA --- */}
                    {toothModalData.mode === 'perio' && (
                        <div className="p-5 border border-[#D9D2C7]/50 rounded-[3px] bg-[#FBFAF8] shadow-inner animate-in fade-in">
                            <h3 className="text-xs font-black text-[#46523C] uppercase tracking-widest mb-4 border-b border-[#D9D2C7]/50 pb-2 flex items-center justify-between">
                                <span className="flex items-center gap-1.5"><Ruler size={13} /> Sondaje Periodontal</span>
                                <button onClick={() => toggleVoice()} className={`p-2 rounded-[3px] transition-all ${isListening ? 'bg-red-500 text-white animate-pulse shadow-md shadow-red-500/30' : 'bg-white text-[#5E554E] border border-[#D9D2C7]'}`} title="Dictado por Voz">
                                    {isListening ? <MicOff size={14} /> : <Mic size={14} />}
                                </button>
                            </h3>

                            {['v', 'l'].map(face => (
                                <div key={face} className="mb-6 bg-white p-4 rounded-[3px] border border-[#D9D2C7]/50 relative mt-5 shadow-sm">
                                    <h4 className="text-[11px] font-bold text-[#5E554E] uppercase tracking-wider mb-2 text-center absolute -top-3 left-1/2 -translate-x-1/2 bg-[#FBFAF8] px-4 py-1 rounded-full border border-[#D9D2C7]/50">
                                        {face === 'v' ? 'Vestibular' : (parseInt(toothModalData.id) > 30 ? 'Lingual' : 'Palatino')}
                                    </h4>
                                    
                                    <div className="grid grid-cols-4 gap-1 mb-2 mt-4">
                                        <div></div>
                                        <span className="text-[11px] text-center font-black text-[#5E554E] uppercase tracking-widest">Dist</span>
                                        <span className="text-[11px] text-center font-black text-[#5E554E] uppercase tracking-widest">Cent</span>
                                        <span className="text-[11px] text-center font-black text-[#5E554E] uppercase tracking-widest">Mesi</span>
                                    </div>

                                    <div className="space-y-3">
                                        <div className="grid grid-cols-4 gap-1 items-center mb-1">
                                            <span className="text-[11px] font-bold text-right pr-2 text-[#5E554E] leading-tight">BOP<br/><span className="text-[11px] opacity-50">/ PUS</span></span>
                                            {[0, 1, 2].map(idx => (
                                                <div key={`toggles-${face}-${idx}`} className="flex justify-center gap-1">
                                                    <button 
                                                        onClick={() => handlePerioToggle(face, 'bop', idx)}
                                                        className={`w-6 h-6 rounded flex items-center justify-center text-[11px] transition-all ${toothModalData.perio?.[`bop_${face}`]?.[idx] ? 'bg-red-100 border border-red-500 text-red-600 shadow-sm scale-110' : 'bg-[#FBFAF8] border border-[#D9D2C7] opacity-40 hover:opacity-100 grayscale hover:grayscale-0'}`}
                                                        title="Sangrado al Sondaje"
                                                    ><Droplets size={12} /></button>
                                                    <button 
                                                        onClick={() => handlePerioToggle(face, 'pus', idx)}
                                                        className={`w-6 h-6 rounded flex items-center justify-center text-[11px] transition-all ${toothModalData.perio?.[`pus_${face}`]?.[idx] ? 'bg-[#D9A86C]/20 border border-[#D9A86C] text-[#9A6E2C] shadow-sm scale-110' : 'bg-[#FBFAF8] border border-[#D9D2C7] opacity-40 hover:opacity-100 grayscale hover:grayscale-0'}`}
                                                        title="Supuración"
                                                    ><AlertCircle size={12} /></button>
                                                </div>
                                            ))}
                                        </div>

                                        <div className="grid grid-cols-4 gap-1 items-center">
                                            <span className="text-[11px] font-bold text-right pr-2 text-[#5E554E]">Prof.</span>
                                            {[0, 1, 2].map(idx => (
                                                <input key={`pd-${face}-${idx}`} type="text" value={toothModalData.perio?.[`pd_${face}`]?.[idx] ?? ''} onChange={(e) => handlePerioChange(face, 'pd', idx, e.target.value)} className={`w-full h-9 text-center text-sm font-black rounded-[3px] border outline-none transition-colors ${toothModalData.perio?.[`pd_${face}`]?.[idx] >= 4 ? 'border-red-400 text-red-600 bg-red-50' : 'border-[#D9D2C7] bg-[#FBFAF8] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 text-[#241F1B]'}`} />
                                            ))}
                                        </div>

                                        <div className="grid grid-cols-4 gap-1 items-center">
                                            <span className="text-[11px] font-bold text-right pr-2 text-[#5E554E]">Margen</span>
                                            {[0, 1, 2].map(idx => (
                                                <input key={`mg-${face}-${idx}`} type="text" value={toothModalData.perio?.[`mg_${face}`]?.[idx] ?? ''} onChange={(e) => handlePerioChange(face, 'mg', idx, e.target.value)} className="w-full h-9 text-center text-sm font-black rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 outline-none text-[#46523C]" />
                                            ))}
                                        </div>

                                        <div className="grid grid-cols-4 gap-1 items-center mt-3 pt-3 border-t border-[#D9D2C7]/50">
                                            <span className="text-[11px] font-black text-right pr-2 text-[#241F1B]">N.I.C.</span>
                                            {[0, 1, 2].map(idx => {
                                                const nic = calcNIC(toothModalData.perio?.[`pd_${face}`]?.[idx], toothModalData.perio?.[`mg_${face}`]?.[idx]);
                                                return (
                                                    <div key={`nic-${face}-${idx}`} className={`w-full h-8 flex items-center justify-center text-sm font-black rounded-[3px] ${nic >= 4 || nic === '-' ? 'bg-[#D3A9A0]/20 text-[#D3A9A0]' : 'bg-[#46523C]/10 text-[#46523C]'}`}>{nic}</div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>
                            ))}

                            <div className="grid grid-cols-2 gap-3 mt-4">
                                <div className="space-y-1">
                                    <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-1">Movilidad</label>
                                    <select className="w-full p-3 rounded-[3px] bg-white border border-[#D9D2C7] text-xs font-black outline-none text-[#5E554E]" value={toothModalData.perio?.mobility || 0} onChange={(e) => setToothModalData(prev => ({ ...prev, perio: { ...prev.perio, mobility: parseInt(e.target.value) } }))}><option value={0}>Grado 0</option><option value={1}>Grado I</option><option value={2}>Grado II</option><option value={3}>Grado III</option></select>
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-1">Furca (Hamp)</label>
                                    <select className="w-full p-3 rounded-[3px] bg-white border border-[#D9D2C7] text-xs font-black outline-none text-[#5E554E]" value={toothModalData.perio?.furcation || 0} onChange={(e) => setToothModalData(prev => ({ ...prev, perio: { ...prev.perio, furcation: parseInt(e.target.value) } }))}><option value={0}>Grado 0 — sin compromiso</option><option value={1}>Grado I &lt; 3 mm</option><option value={2}>Grado II &gt; 3 mm</option><option value={3}>Grado III through-and-through</option></select>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* --- ODONTOGRAMA Y DETALLE CLINICO --- */}
                    {toothModalData.mode !== 'perio' && (
                        <>
                            <div className="flex bg-[#FBFAF8] p-1.5 rounded-[3px] border border-[#D9D2C7]/50 shadow-sm">
                                <button onClick={() => setToothModalData({...toothModalData, mode: 'hallazgos'})} className={`flex-1 py-2.5 text-[11px] font-black uppercase tracking-widest rounded-[3px] transition-all ${toothModalData.mode === 'hallazgos' ? 'bg-[#46523C] text-white shadow-md' : 'text-[#5E554E] hover:text-[#241F1B]'}`}>Diagnóstico</button>
                                <button onClick={() => setToothModalData({...toothModalData, mode: 'tratamientos'})} className={`flex-1 py-2.5 text-[11px] font-black uppercase tracking-widest rounded-[3px] transition-all ${toothModalData.mode === 'tratamientos' ? 'bg-[#D3A9A0] text-white shadow-md' : 'text-[#5E554E] hover:text-[#241F1B]'}`}>Planificación</button>
                            </div>

                            {toothModalData.mode === 'hallazgos' ? (
                                <div className="space-y-6 animate-in fade-in">
                                    <div className={`flex flex-col items-center py-8 rounded-[3px] border border-[#D9D2C7]/50 bg-[#FBFAF8] shadow-sm`}>
                                            <ToothSVG number={toothModalData.id} faces={toothModalData.faces} status={toothModalData.status} size={140} interactive={true} activeFace={toothModalData.activeFace || 'o'} onFaceClick={(face) => setToothModalData({...toothModalData, activeFace: face})} showNumber={false} />
                                            {import.meta.env.VITE_ODONTOGRAM_ANATOMY === 'true' && (
                                                <details className="mt-4 w-full max-w-[320px] text-left">
                                                    <summary className="cursor-pointer text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Vista anatómica (beta)</summary>
                                                    <div className="mt-3 flex items-start justify-center rounded-[3px] border border-[#D9D2C7]/60 bg-white p-3">
                                                        <RAOTooth fdi={toothModalData.id} view="lateral" size={150} />
                                                    </div>
                                                    <p className="mt-2 text-[10px] font-bold leading-relaxed text-[#8A7F74]">
                                                        Arte RAO MIT (Zoltán Dul). Es una referencia visual no interactiva; la edición de caras continúa arriba.
                                                    </p>
                                                </details>
                                            )}
                                        <div className="mt-6 bg-white px-6 py-2 rounded-full border border-[#D9D2C7] shadow-sm">
                                            <p className="text-[11px] font-black text-[#5E554E] uppercase tracking-[0.2em]">Cara: <span className="text-[#46523C] ml-2">{toothModalData.activeFace === 'v' ? 'Vestibular' : toothModalData.activeFace === 'l' ? 'Lingual/Palatino' : toothModalData.activeFace === 'm' ? 'Mesial' : toothModalData.activeFace === 'd' ? 'Distal' : 'Oclusal'}</span></p>
                                        </div>
                                    </div>
                                    
                                    {/* --- BOTONES ENTERPRISE --- */}
                                    <div className="grid grid-cols-2 gap-4">
                                        <div className="space-y-2.5">
                                            <span className="text-[11px] font-black text-[#5E554E] uppercase tracking-widest ml-1 border-b border-[#D9D2C7]/50 pb-1 block">En Cara</span>
                                            <button onClick={() => setToothModalData({...toothModalData, faces: {...toothModalData.faces, [toothModalData.activeFace || 'o']: 'caries'}})} className="w-full p-2.5 bg-red-50 text-red-600 hover:bg-red-500 hover:text-white border border-red-200 rounded-[3px] text-[11px] font-black transition-all shadow-sm"><Circle size={9} className="inline" fill="currentColor" /> CARIES</button>
                                            <button onClick={() => setToothModalData({...toothModalData, faces: {...toothModalData.faces, [toothModalData.activeFace || 'o']: 'filled'}})} className="w-full p-2.5 bg-[#FBFAF8] text-[#46523C] hover:bg-[#46523C] hover:text-white border border-[#D3A9A0]/30 rounded-[3px] text-[11px] font-black transition-all shadow-sm"><Circle size={9} className="inline" fill="currentColor" /> RESINA</button>
                                            <button onClick={() => setToothModalData({...toothModalData, faces: {...toothModalData.faces, [toothModalData.activeFace || 'o']: 'sealant'}})} className="w-full p-2.5 bg-[#5F7A61]/10 text-[#5F7A61] hover:bg-[#46523C] hover:text-white border border-[#5F7A61]/30 rounded-[3px] text-[11px] font-black transition-all shadow-sm">SELLANTE</button>
                                            <button onClick={() => setToothModalData({...toothModalData, faces: {...toothModalData.faces, [toothModalData.activeFace || 'o']: 'veneer'}})} className="w-full p-2.5 bg-[#D9A86C]/10 text-[#9A6E2C] hover:bg-[#D9A86C] hover:text-white border border-[#D9A86C]/35 rounded-[3px] text-[11px] font-black transition-all shadow-sm">CARILLA</button>
                                            <button onClick={() => setToothModalData({...toothModalData, faces: {...toothModalData.faces, [toothModalData.activeFace || 'o']: null}})} className="w-full p-2.5 bg-[#FBFAF8] text-[#5E554E] hover:bg-white hover:text-[#241F1B] border border-[#D9D2C7] rounded-[3px] text-[11px] font-black transition-all shadow-sm"><Circle size={10} className="inline" /> LIMPIAR CARA</button>
                                        </div>
                                        <div className="space-y-2.5">
                                            <span className="text-[11px] font-black text-[#5E554E] uppercase tracking-widest ml-1 border-b border-[#D9D2C7]/50 pb-1 block">En Pieza Entera</span>
                                            <button onClick={() => setToothModalData(prev => ({...prev, status: prev.status?.includes('endo') ? prev.status.filter(s=>s!=='endo') : [...(prev.status||[]), 'endo']}))} className="w-full p-2.5 bg-[#D3A9A0]/10 text-[#B92323] hover:bg-[#B92323] hover:text-white border border-[#D3A9A0]/35 rounded-[3px] text-[11px] font-black transition-all shadow-sm">ENDODONCIA</button>
                                            <button onClick={() => setToothModalData(prev => ({...prev, status: prev.status?.includes('implant') ? prev.status.filter(s=>s!=='implant') : [...(prev.status||[]), 'implant']}))} className="w-full p-2.5 bg-slate-100 text-slate-600 hover:bg-slate-500 hover:text-white border border-slate-300 rounded-[3px] text-[11px] font-black transition-all shadow-sm"><Wrench size={11} className="inline" /> IMPLANTE</button>
                                            <button onClick={() => setToothModalData(prev => ({...prev, status: prev.status?.includes('crown') ? prev.status.filter(s=>s!=='crown') : [...(prev.status||[]), 'crown']}))} className="w-full p-2.5 bg-[#D9A86C]/10 text-[#9A6E2C] hover:bg-[#D9A86C] hover:text-white border border-[#D9A86C]/35 rounded-[3px] text-[11px] font-black transition-all shadow-sm"><Circle size={9} className="inline" fill="currentColor" /> CORONA</button>
                                            <button onClick={() => setToothModalData({...toothModalData, status: ['extract'], faces: {}})} className="w-full p-2.5 bg-red-50 text-red-500 hover:bg-red-500 hover:text-white border border-red-200 rounded-[3px] text-[11px] font-black transition-all shadow-sm"><Scissors size={11} className="inline" /> EXT. INDICADA</button>
                                            <button onClick={() => setToothModalData({...toothModalData, status: ['missing'], faces: {}})} className="w-full p-2.5 bg-[#FBFAF8] text-[#5E554E] hover:bg-[#5E554E] hover:text-white border border-[#D9D2C7] rounded-[3px] text-[11px] font-black transition-all shadow-sm"><X size={11} className="inline" /> AUSENTE</button>
                                            <button onClick={() => setToothModalData({...toothModalData, faces: {v:null,l:null,m:null,d:null,o:null}, status: []})} className="w-full p-2.5 bg-[#5F7A61]/10 text-[#5F7A61] hover:bg-[#46523C] hover:text-white border border-[#5F7A61]/30 rounded-[3px] text-[11px] font-black transition-all shadow-sm"><Check size={11} className="inline" /> SANO / LIMPIAR</button>
                                        </div>
                                    </div>
                                    <div className="pt-2">
                                        <label className="text-[11px] font-black text-[#5E554E] uppercase tracking-widest mb-2 block border-b border-[#D9D2C7]/50 pb-1">Observaciones</label>
                                        <textarea rows="3" className={`w-full p-5 rounded-[3px] border border-[#D9D2C7]/70 bg-[#FBFAF8] outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 font-medium text-sm resize-none`} value={toothModalData.notes || ''} onChange={e => setToothModalData({...toothModalData, notes: e.target.value})} />
                                        <div className="flex flex-wrap items-center gap-3 mt-2">
                                            <DraftDictationButton
                                                notify={notify}
                                                label="Dictar observaciones"
                                                field="tooth_note"
                                                onText={(text) => setToothModalData(prev => ({ ...prev, notes: prev.notes && prev.notes.trim() ? `${prev.notes.trimEnd()} ${text}` : text }))}
                                            />
                                            <span className="text-[11px] font-bold text-[#8A7F74]">Borrador por voz; revisa antes de Guardar Clínica. El audio se procesa para transcribirlo.</span>
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div className="space-y-6 animate-in fade-in">
                                    <div className="w-full bg-[#FBFAF8] p-5 rounded-[3px] border border-[#D9D2C7]/50">
                                        <label className="text-[11px] font-black uppercase tracking-widest mb-2 block ml-1 text-[#5E554E]">Tratamiento Planificado</label>
                                        <input list="catalog-tooth-options" className={`w-full outline-none font-bold text-[#241F1B] text-sm p-4 rounded-[3px] border border-[#D9D2C7] bg-white focus:border-[#D3A9A0] transition-all`} placeholder="Busca en tu arancel..." value={toothModalData.treatment?.name || ''} onChange={e => setToothModalData({...toothModalData, treatment: {...(toothModalData.treatment || {}), name: e.target.value, status: toothModalData.treatment?.status || 'planned'}})} />
                                        <datalist id="catalog-tooth-options">{catalog.map(c => <option key={c.id} value={c.name} />)}</datalist>
                                        <div className="grid grid-cols-2 gap-3 mt-4">
                                            <button onClick={() => setToothModalData({...toothModalData, treatment: {...toothModalData.treatment, status: 'planned'}})} className={`p-3.5 rounded-[3px] border text-[11px] font-black uppercase tracking-widest transition-all ${toothModalData.treatment?.status === 'planned' ? 'bg-[#D3A9A0] border-[#D3A9A0] text-white shadow-md' : 'bg-white text-[#5E554E] border-[#D9D2C7]'}`}>Pendiente</button>
                                            <button onClick={() => setToothModalData({...toothModalData, treatment: {...toothModalData.treatment, status: 'completed'}})} className={`p-3.5 rounded-[3px] border text-[11px] font-black uppercase tracking-widest transition-all ${toothModalData.treatment?.status === 'completed' ? 'bg-[#46523C] border-[#46523C] text-white shadow-md' : 'bg-white text-[#5E554E] border-[#D9D2C7]'}`}>Realizado</button>
                                        </div>
                                    </div>
                                    <button onClick={() => setToothModalData({...toothModalData, treatment: null})} className="w-full p-3 bg-red-50 text-red-500 rounded-[3px] text-[11px] font-bold uppercase tracking-widest border border-red-100 hover:bg-red-500 hover:text-white transition-all shadow-sm">Eliminar Tratamiento</button>
                                </div>
                            )}
                        </>
                    )}
                </div>

                {/* --- BOTÓN DE GUARDADO --- */}
                <div className="p-6 border-t border-[#D9D2C7]/40 bg-[#FBFAF8] shrink-0">
                    <button 
                        onClick={() => {
                            const p = getPatient(selectedPatientId); 
                            
                            const updatedTeeth = {...p.clinical?.teeth, [toothModalData.id]: {
                                id: toothModalData.id,
                                status: toothModalData.status, 
                                faces: toothModalData.faces, 
                                notes: toothModalData.notes, 
                                treatment: toothModalData.treatment 
                            }}; 
                            
                            // P0: guardar desde odontograma (mode hallazgos/brush)
                            // NO debe borrar el periodontograma de la pieza.
                            // E2: la pieza se sella con stampPerioTooth para
                            // que la escritura del modal siempre lleve
                            // schemaVersion y nunca degrade versiones futuras.
                            const updatedPerio = toothModalData.mode === 'perio'
                                ? { ...(p.clinical?.perio || {}), [toothModalData.id]: stampPerioTooth(toothModalData.perio || {}) }
                                : { ...(p.clinical?.perio || {}) };
                            
                            savePatientData(selectedPatientId, {
                                ...p, 
                                clinical: {
                                    ...p.clinical, 
                                    teeth: updatedTeeth,
                                    perio: updatedPerio
                                }
                            }); 
                            
                            setModal(null); 
                            notify("Datos clínicos guardados con éxito");
                        }}
                        className="w-full py-4 bg-[#241F1B] text-white font-black uppercase tracking-[0.2em] rounded-[3px] hover:bg-[#1a1512] transition-all shadow-lg active:scale-95 flex items-center justify-center gap-2"
                    >
                        Guardar Clínica
                    </button>
                </div>
            </Card>

            {/* --- VISOR ZOOM DE RADIOGRAFÍAS --- */}
            {localZoomImg && (
                <div className="fixed inset-0 z-[200] bg-[#2A2421]/95 backdrop-blur-md flex flex-col items-center justify-center p-4 cursor-pointer animate-in fade-in" onClick={()=>setLocalZoomImg(null)}>
                    <img src={localZoomImg} className="max-w-full max-h-[85%] rounded-[3px] shadow-2xl border border-white/10 animate-in zoom-in-95" alt="Radiografía Ampliada" />
                    <span className="mt-6 px-6 py-2 rounded-full bg-white/10 text-white font-bold text-xs uppercase tracking-widest backdrop-blur-sm border border-white/20">
                        Cerrar Radiografía
                    </span>
                </div>
            )}

        </div>
    );
}
