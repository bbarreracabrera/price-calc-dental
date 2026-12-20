import React, { useEffect, useState } from 'react';
import { Card, Button } from './UIComponents';
import { ToothSVG } from './ToothSystem';
import { FACE_COLOR_LEGEND } from '../utils/toothLegend';
import { TEETH_UPPER, TEETH_LOWER, TEETH_UPPER_PED, TEETH_LOWER_PED, getLocalDate, fdiLabel } from '../constants';
import { useDialog } from './DialogProvider';
import { diffOdontogramaSnapshot } from '../utils/diffSnapshots';
import { 
    Search, PenTool, LayoutGrid, MousePointer2, ArrowUp, ArrowDown, 
    ArrowLeft, ArrowRight, ArrowLeftRight, X, Check, Circle, 
    Minus, Scissors, Layers, Shield, History, Camera, RotateCcw, Paintbrush
} from 'lucide-react';

// Hallazgos disponibles en el modo pincel: 4 por cara + 3 por pieza completa.
// Los colores de cara deben calzar con FACE_COLORS de ToothSystem.jsx.
const BRUSH_FINDINGS = [
    { id: 'caries', label: 'Caries', color: '#ef4444', scope: 'face' },
    { id: 'filled', label: 'Resina', color: '#60a5fa', scope: 'face' },
    { id: 'sealant', label: 'Sellante', color: '#10b981', scope: 'face' },
    { id: 'veneer', label: 'Carilla', color: '#facc15', scope: 'face' },
    { id: 'crown', label: 'Corona', color: '#eab308', scope: 'tooth' },
    { id: 'endo', label: 'Endodoncia', color: '#dc2626', scope: 'tooth' },
    { id: 'implant', label: 'Implante', color: '#8A9098', scope: 'tooth' },
];

export default function OdontogramTab({
    odontogramMode, setOdontogramMode, odontogramType, setOdontogramType,
    getPatient, selectedPatientId, setToothModalData, setModal, userRole, catalog,
    setQuoteItems, notify, setActiveTab, sessionData, setSessionData,
    savePatientData
}) {
    const { confirm } = useDialog();
    const patient = getPatient(selectedPatientId);
    
    // --- ESTADOS DE LA MÁQUINA DEL TIEMPO ---
    const [activeTool, setActiveTool] = useState('pointer');
    const [viewingSnapshotId, setViewingSnapshotId] = useState(null); // null = Modo en vivo, string = Viendo el pasado

    // --- MODO PINCEL ---
    // Herramienta rápida: se elige un hallazgo en la paleta y cada clic sobre
    // una cara lo pinta sin abrir el modal. Los hallazgos por pieza (corona,
    // endodoncia, implante) se aplican al diente completo con un solo clic.
    // Escape (o elegir otra herramienta) sale del modo.
    const [brushFinding, setBrushFinding] = useState('caries');
    useEffect(() => {
        if (activeTool !== 'brush') return;
        const onKey = (e) => { if (e.key === 'Escape') setActiveTool('pointer'); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [activeTool]);
    const brushFindingInfo = BRUSH_FINDINGS.find(f => f.id === brushFinding) || BRUSH_FINDINGS[0];

    // --- CARGAR DATOS ---
    // Si estamos viendo el pasado, mostramos los dientes de esa foto. Si no, mostramos los actuales.
    const currentTeeth = patient.clinical?.teeth || {};
    const historicalSnapshots = patient.clinical?.odontogramHistory || [];
    
    const viewingSnapshot = viewingSnapshotId 
        ? historicalSnapshots.find(s => s.id === viewingSnapshotId) 
        : null;
        
    const activeTeethData = viewingSnapshot ? viewingSnapshot.teeth : currentTeeth;

    // --- HERRAMIENTAS ---
    const tools = [
        { id: 'pointer', label: 'Ver Detalle', icon: MousePointer2, color: 'text-[#46523C]' },
        { id: 'brush', label: 'Pincel', icon: Paintbrush, color: 'text-[#D3A9A0]' },
        { id: 'caries', label: 'Caries', dot: 'bg-red-500', isFace: true },
        { id: 'filled', label: 'Resina', dot: 'bg-blue-400', isFace: true },
        { id: 'sealant', label: 'Sellante', icon: Shield, color: 'text-[#5F7A61]', isFace: true },
        { id: 'veneer', label: 'Carilla', icon: Layers, color: 'text-[#D9A86C]', isFace: true },
        { id: 'endo', label: 'Endodoncia', icon: Minus, color: 'text-red-600' },
        { id: 'crown', label: 'Corona', icon: Circle, color: 'text-[#9A6E2C]' },
        { id: 'implant', label: 'Implante', icon: ArrowDown, color: 'text-gray-500' },
        { id: 'extract', label: 'Ind. Extracción', icon: Scissors, color: 'text-red-500' },
        { id: 'missing', label: 'Ausente', icon: X, color: 'text-[#5E554E]' },
        { id: 'sano', label: 'Sano / Limpiar', icon: Check, color: 'text-[#5F7A61]' },
        { id: 'extrusion', label: 'Extrusión', icon: ArrowUp, color: 'text-[#46523C]' },
        { id: 'intrusion', label: 'Intrusión', icon: ArrowDown, color: 'text-[#46523C]' },
        { id: 'mesioversion', label: 'Mesioversión', icon: ArrowLeft, color: 'text-[#5E554E]' },
        { id: 'distoversion', label: 'Distoversión', icon: ArrowRight, color: 'text-[#5E554E]' },
        { id: 'diastema', label: 'Diastema', icon: ArrowLeftRight, color: 'text-[#5E554E]' },
    ];

    // --- CLICK EN DIENTE ---
    const handleToothClick = (n, clickedFace = 'o') => {
        // Si estamos viajando en el tiempo, NO permitimos modificar nada. Es modo solo lectura.
        if (viewingSnapshotId) {
            notify("Estás viendo un registro histórico (Solo Lectura). Vuelve al modo en vivo para editar.", "error");
            return;
        }

        const toothData = currentTeeth[n] || {};

        if (activeTool === 'pointer') {
            setToothModalData({ 
                id: n, 
                mode: odontogramMode, 
                ...toothData, 
                faces: toothData.faces || { v: null, l: null, m: null, d: null, o: null }, 
                treatment: toothData.treatment || { name: '', status: 'planned' } 
            });
            setModal('tooth');
            return;
        }

        if (savePatientData) {
            // En modo pincel el hallazgo activo es el elegido en la paleta;
            // fuera del pincel es la herramienta misma.
            const tool = activeTool === 'brush' ? brushFinding : activeTool;
            let updatedTooth = { ...toothData };
            let currentStatus = Array.isArray(updatedTooth.status) ? [...updatedTooth.status] : (updatedTooth.status ? [updatedTooth.status] : []);

            if (tool === 'sano') {
                updatedTooth.status = [];
                updatedTooth.faces = { v: null, l: null, m: null, d: null, o: null };
            } 
            else if (['missing', 'crown', 'endo', 'implant', 'extract'].includes(tool)) {
                if (tool === 'missing') {
                    updatedTooth.status = ['missing']; 
                    updatedTooth.faces = { v: null, l: null, m: null, d: null, o: null }; 
                } else {
                    if (currentStatus.includes('missing')) currentStatus = currentStatus.filter(s => s !== 'missing');
                    if (currentStatus.includes(tool)) currentStatus = currentStatus.filter(s => s !== tool);
                    else currentStatus.push(tool);
                    updatedTooth.status = currentStatus;
                }
            } 
            else if (['extrusion', 'intrusion', 'mesioversion', 'distoversion', 'diastema'].includes(tool)) {
                if (currentStatus.includes('missing')) currentStatus = currentStatus.filter(s => s !== 'missing');
                if (currentStatus.includes(tool)) currentStatus = currentStatus.filter(s => s !== tool);
                else currentStatus.push(tool);
                updatedTooth.status = currentStatus;
            } 
            else if (['caries', 'filled', 'sealant', 'veneer'].includes(tool)) {
                updatedTooth.faces = { ...(updatedTooth.faces || {}), [clickedFace]: tool };
                if (currentStatus.includes('missing')) {
                    currentStatus = currentStatus.filter(s => s !== 'missing');
                    updatedTooth.status = currentStatus;
                }
            }

            savePatientData(selectedPatientId, {
                ...patient,
                clinical: { ...patient.clinical, teeth: { ...currentTeeth, [n]: updatedTooth } }
            });
        }
    };

    // --- MAGIA: GUARDAR FOTO DEL TIEMPO ---
    const handleTakeSnapshot = async () => {
        if (!await confirm("¿Deseas guardar una copia inmutable del Odontograma actual en el historial del paciente?")) return;
        
        const timestamp = new Date().toISOString();
        const dateStr = getLocalDate() + ' ' + new Date().toLocaleTimeString('es-CL', {hour: '2-digit', minute:'2-digit'});
        
        const newSnapshot = {
            id: `od_snap_${timestamp}`,
            date: dateStr,
            timestamp: timestamp,
            teeth: JSON.parse(JSON.stringify(currentTeeth)), // Copia profunda (Desconectada de referencias)
            type: odontogramType
        };

        savePatientData(selectedPatientId, {
            ...patient,
            clinical: {
                ...patient.clinical,
                odontogramHistory: [newSnapshot, ...historicalSnapshots]
            }
        });
        
        notify("📸 Estado del odontograma guardado en el historial clínico.");
    };

    // --- MAGIA: RESTAURAR EL PASADO AL PRESENTE ---
    // Muestra primero un mini-diff legible (qué piezas cambian y cómo) y solo
    // aplica si el dentista confirma. Si no hay diferencias, no hay nada que
    // restaurar y se lo decimos sin abrir el diálogo de confirmación.
    const handleRestoreSnapshot = async (snapshot) => {
        const diff = diffOdontogramaSnapshot(snapshot, currentTeeth);
        if (diff.startsWith('Sin diferencias')) {
            notify('El odontograma actual ya coincide con ese registro; no hay nada que restaurar.', 'info');
            return;
        }
        if (!await confirm(diff, { confirmText: 'Aplicar' })) return;

        savePatientData(selectedPatientId, {
            ...patient,
            clinical: {
                ...patient.clinical,
                teeth: JSON.parse(JSON.stringify(snapshot.teeth))
            }
        });

        setViewingSnapshotId(null); // Volvemos al presente
        notify(`Odontograma restaurado al estado del ${snapshot.date}`);
    };


    const hideScrollStyles = { msOverflowStyle: 'none', scrollbarWidth: 'none', WebkitScrollbarDisplay: 'none' };

    // --- CASILLA INDIVIDUAL DEL ODONTOGRAMA (recuadro rellenable, sin diente dibujado) ---
    const OdontogramCell = ({ n, edgeLabelTop, edgeLabelBottom }) => (
        <div className={`flex shrink-0 flex-col items-center group transition-transform relative pt-4 pb-4 ${!viewingSnapshotId ? 'cursor-pointer hover:scale-105' : ''}`}>
            <span className="absolute top-0 text-[11px] font-black text-[#5E554E] opacity-70 group-hover:opacity-100 transition-opacity">{edgeLabelTop}</span>
            <ToothSVG
                number={n}
                faces={activeTeethData[n]?.faces}
                status={activeTeethData[n]?.status}
                size={52}
                interactive={!viewingSnapshotId}
                onFaceClick={(face) => handleToothClick(n, face)}
            />
            <span className="absolute bottom-0 text-[11px] font-black text-[#5E554E] opacity-70 group-hover:opacity-100 transition-opacity">{edgeLabelBottom}</span>
        </div>
    );

    return (
        <div className="flex flex-col gap-5 animate-in fade-in pb-10 relative">
            
            {/* CONTROLES SUPERIORES */}
            <div className="flex flex-col md:flex-row justify-between items-center gap-4 relative z-10">
                <div className="flex bg-[#FBFAF8] p-1.5 rounded-md border border-[#D9D2C7] shadow-sm w-full md:w-auto">
                    <button onClick={() => {setOdontogramMode('hallazgos'); setViewingSnapshotId(null);}} className={`flex-1 flex items-center justify-center gap-2 px-6 py-2.5 rounded-md text-[11px] font-black uppercase tracking-widest transition-all ${odontogramMode === 'hallazgos' ? 'bg-[#46523C] text-white  shadow-sm' : 'text-[#5E554E] hover:text-[#46523C]'}`}>
                        <Search size={14}/> Diagnóstico
                    </button>
                    <button onClick={() => {setOdontogramMode('tratamientos'); setViewingSnapshotId(null);}} className={`flex-1 flex items-center justify-center gap-2 px-6 py-2.5 rounded-md text-[11px] font-black uppercase tracking-widest transition-all ${odontogramMode === 'tratamientos' ? 'bg-[#D3A9A0] text-white  shadow-sm' : 'text-[#5E554E] hover:text-[#D3A9A0]'}`}>
                        <PenTool size={14}/> Plan
                    </button>
                </div>

                <div className="flex items-center gap-3">
                    <div className="flex bg-white p-1.5 rounded-md border border-[#D9D2C7]/60 shadow-sm w-full md:w-auto">
                        {['adulto', 'pediatrico', 'mixto'].map((type) => (
                            <button key={type} disabled={!!viewingSnapshotId} onClick={() => setOdontogramType(type)} className={`flex-1 px-4 py-2.5 rounded-md text-[11px] font-black uppercase tracking-widest transition-all ${odontogramType === type ? 'bg-[#FBFAF8] text-[#241F1B] border border-[#D9D2C7] shadow-sm' : 'text-[#5E554E] hover:text-[#241F1B]'} ${viewingSnapshotId ? 'opacity-50 cursor-not-allowed' : ''}`}>
                                {type}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* ALERTA DE MODO HISTÓRICO (SÓLO SI ESTAMOS VIENDO EL PASADO) */}
            {viewingSnapshotId && (
                <div className="w-full bg-[#D9A86C]/10 border border-[#D9A86C]/35 p-4 rounded-md flex items-center justify-between shadow-sm animate-in slide-in-from-top">
                    <div className="flex items-center gap-3 text-[#9A6E2C]">
                        <History className="animate-spin-slow" size={20}/>
                        <div>
                            <p className="text-xs font-black uppercase tracking-widest leading-none">Modo Máquina del Tiempo (Solo Lectura)</p>
                            <p className="text-sm font-bold mt-1">Estás viendo el odontograma de: {viewingSnapshot?.date}</p>
                        </div>
                    </div>
                    <button 
                        onClick={() => setViewingSnapshotId(null)} 
                        className="px-4 py-2 bg-[#D9A86C] text-white text-[11px] font-black uppercase tracking-widest rounded-md shadow-sm hover:bg-[#9A6E2C] transition-all"
                    >
                        Volver al Presente
                    </button>
                </div>
            )}

            {/* PALETA DEL MODO PINCEL */}
            {activeTool === 'brush' && (
                <div className="w-full bg-[#D3A9A0]/10 border border-[#D3A9A0]/40 rounded-md px-3 py-2 flex flex-wrap items-center justify-center gap-2 shadow-sm">
                    <span className="text-[10px] font-black uppercase tracking-widest text-[#8A7F74]">Pincel:</span>
                    {BRUSH_FINDINGS.map(f => (
                        <button
                            key={f.id}
                            onClick={() => setBrushFinding(f.id)}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-bold transition-all ${
                                brushFinding === f.id
                                    ? 'bg-[#D3A9A0] text-white shadow-sm scale-105'
                                    : 'bg-white text-[#5E554E] border border-[#D9D2C7]/60 hover:border-[#D3A9A0]'
                            }`}
                        >
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: f.color, opacity: brushFinding === f.id ? 1 : 0.9 }} />
                            {f.label}
                        </button>
                    ))}
                    <span className="text-[10px] font-bold text-[#5E554E] ml-1">
                        {brushFindingInfo.scope === 'face' ? 'Clic sobre una cara para pintarla' : 'Clic sobre el diente para aplicarlo a la pieza completa'}
                        {' '}· Esc para salir
                    </span>
                </div>
            )}

            {/* TOOLBAR SUPERIOR HORIZONTAL (Deshabilitado en modo historia) */}
            <div className={`w-full bg-white p-3 rounded-[3px] border border-[#D9D2C7]/60 shadow-sm flex flex-wrap items-center justify-center gap-2 relative z-10 transition-opacity ${viewingSnapshotId ? 'opacity-50 pointer-events-none' : 'opacity-100'}`}>
                <span className="text-[11px] font-black text-[#5E554E] uppercase tracking-widest mr-2 hidden xl:block">Herramientas:</span>
                
                {tools.map(tool => (
                    <button 
                        key={tool.id}
                        onClick={() => setActiveTool(tool.id)}
                        className={`flex items-center gap-2 px-3 py-2 rounded-md transition-all whitespace-nowrap ${
                            activeTool === tool.id 
                            ? 'bg-[#46523C] text-white  shadow-sm transform scale-105' 
                            : 'bg-[#FBFAF8] text-[#5E554E] hover:bg-white border border-[#D9D2C7]/50 hover:border-[#D9D2C7] hover:shadow-sm'
                        }`}
                    >
                        <div className="flex justify-center shrink-0">
                            {tool.icon && <tool.icon size={14} className={activeTool === tool.id ? 'text-white' : tool.color} />}
                            {tool.dot && <div className={`w-2.5 h-2.5 rounded-full ${tool.dot} ${activeTool === tool.id ? 'border border-white/50' : ''}`}></div>}
                        </div>
                        <span className="text-[11px] font-bold">{tool.label}</span>
                    </button>
                ))}
            </div>

            {/* LIENZO DEL ODONTOGRAMA */}
            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 px-2 text-[11px] font-bold text-[#5E554E]">
                <span className="uppercase tracking-widest text-[10px] font-black text-[#8A7F74]">Leyenda</span>
                {FACE_COLOR_LEGEND.map(f => (
                    <span key={f.key} className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm border border-[#8A7F74]/50" style={{ backgroundColor: f.color }} />
                        {f.label}
                    </span>
                ))}
                <span className="w-full md:w-auto text-[#8A7F74]">Superior: V = vestibular, P = palatino · Inferior: L = lingual, V = vestibular</span>
            </div>
            <Card 
                className={`w-full flex flex-col items-center gap-8 py-10 bg-white border-[#D9D2C7]/40 shadow-sm overflow-x-auto relative ${activeTool === 'brush' ? 'ring-2 ring-[#D3A9A0] ring-offset-2' : ''}`}
                style={{ ...hideScrollStyles, boxShadow: 'inset 0 10px 30px -5px rgba(91,102,81,0.03)' }}
            >
                <div className={`flex flex-col items-center gap-8 w-max px-4 pt-4 ${activeTool === 'brush' ? 'cursor-crosshair' : ''}`} style={hideScrollStyles}>
                    
                    {/* Superior Adulto */}
                    {(odontogramType === 'adulto' || odontogramType === 'mixto') && (
                        <div className="flex gap-1 md:gap-2 flex-nowrap justify-center w-max mx-auto">
                            {TEETH_UPPER.map(n => (
                                <OdontogramCell key={n} n={n} edgeLabelTop="V" edgeLabelBottom="P" />
                            ))}
                        </div>
                    )}
                    
                    {/* Superior Pediátrico */}
                    {(odontogramType === 'pediatrico' || odontogramType === 'mixto') && (
                        <div className="flex gap-2 flex-nowrap justify-center bg-[#D3A9A0]/5 p-6 rounded-[3px] border border-[#D3A9A0]/20 w-max mx-auto">
                            {TEETH_UPPER_PED.map(n => (
                                <OdontogramCell key={n} n={n} edgeLabelTop="V" edgeLabelBottom="P" />
                            ))}
                        </div>
                    )}

                    <div className="w-full h-px bg-[#D9D2C7] my-2"></div>

                    {/* Inferior Pediátrico */}
                    {(odontogramType === 'pediatrico' || odontogramType === 'mixto') && (
                        <div className="flex gap-2 flex-nowrap justify-center bg-[#D3A9A0]/5 p-6 rounded-[3px] border border-[#D3A9A0]/20 w-max mx-auto">
                            {TEETH_LOWER_PED.map(n => (
                                <OdontogramCell key={n} n={n} edgeLabelTop="L" edgeLabelBottom="V" />
                            ))}
                        </div>
                    )}

                    {/* Inferior Adulto */}
                    {(odontogramType === 'adulto' || odontogramType === 'mixto') && (
                        <div className="flex gap-1 md:gap-2 flex-nowrap justify-center w-max mx-auto">
                            {TEETH_LOWER.map(n => (
                                <OdontogramCell key={n} n={n} edgeLabelTop="L" edgeLabelBottom="V" />
                            ))}
                        </div>
                    )}
                </div>
            </Card>

            {/* --- PANEL DE HISTORIAL EVOLUTIVO (LA MÁQUINA DEL TIEMPO) --- */}
            <div className="w-full bg-[#FBFAF8] p-5 rounded-[3px] border border-[#D9D2C7]/60 shadow-inner flex flex-col md:flex-row gap-6">
                
                <div className="flex flex-col items-start gap-3 w-full md:w-1/3">
                    <div>
                        <h3 className="text-sm font-black text-[#241F1B] flex items-center gap-2">
                            <History size={16} className="text-[#D3A9A0]" />
                            Historial del Odontograma
                        </h3>
                        <p className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest mt-1">Línea de tiempo clínica</p>
                    </div>
                    
                    <button 
                        onClick={handleTakeSnapshot}
                        disabled={!!viewingSnapshotId}
                        className={`w-full py-3 flex items-center justify-center gap-2 rounded-md text-[11px] font-black uppercase tracking-widest transition-all ${viewingSnapshotId ? 'bg-gray-200 text-gray-400 cursor-not-allowed' : 'bg-[#D3A9A0] text-white hover:bg-[#b09088]  shadow-sm '}`}
                    >
                        <Camera size={16}/> Guardar Foto Actual
                    </button>
                </div>

                <div className="flex-1 flex gap-3 overflow-x-auto custom-scrollbar pb-2 items-center">
                    {historicalSnapshots.length === 0 ? (
                        <p className="text-xs font-bold text-[#5E554E] italic mx-auto opacity-60">No hay registros históricos guardados aún.</p>
                    ) : (
                        historicalSnapshots.map(snap => (
                            <div 
                                key={snap.id} 
                                onClick={() => setViewingSnapshotId(snap.id === viewingSnapshotId ? null : snap.id)}
                                className={`shrink-0 w-48 p-4 rounded-md border cursor-pointer transition-all ${
                                    viewingSnapshotId === snap.id 
                                    ? 'bg-[#D9A86C]/10 border-[#D9A86C]/45  shadow-sm transform scale-105' 
                                    : 'bg-white border-[#D9D2C7]/50 hover:border-[#D3A9A0] hover:shadow-sm'
                                }`}
                            >
                                <p className="text-[11px] font-black text-[#241F1B] mb-1 leading-tight">{snap.date}</p>
                                <p className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest">Odontograma: {snap.type}</p>
                                {currentTeeth && (
                                    <button
                                        onClick={(e) => { e.stopPropagation(); handleRestoreSnapshot(snap); }}
                                        className="mt-2 w-full flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-[10px] font-black uppercase tracking-widest bg-white text-[#46523C] border border-[#D9D2C7] hover:bg-[#46523C] hover:text-white transition-all"
                                    >
                                        <RotateCcw size={12}/> Restaurar
                                    </button>
                                )}
                            </div>
                        ))
                    )}
                </div>
            </div>

            {/* LISTA DE RESUMEN Y ACCIÓN */}
            <div className="w-full mt-2 space-y-4">
                <div className="flex justify-between items-end border-b border-[#D9D2C7] pb-4">
                    <div>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Clínica</p>
                        <h3 className="text-xl font-black text-[#241F1B] tracking-tight mt-1">Registro de hallazgos {viewingSnapshotId ? '(histórico)' : ''}</h3>
                        <p className="text-[11px] font-bold text-[#8A7F74] mt-1 uppercase tracking-widest">Resumen detallado de la pieza dental</p>
                    </div>
                    {/* El botón de cotizar desaparece si estamos viendo el pasado */}
                    {(userRole === 'admin' || userRole === 'dentist') && !viewingSnapshotId && (
                        <button 
                            onClick={() => {
                                const teeth = currentTeeth || {};
                                const proposedItems = [];
                                [...TEETH_UPPER, ...TEETH_LOWER, ...TEETH_UPPER_PED, ...TEETH_LOWER_PED].forEach(n => {
                                    const tData = teeth[n];
                                    if (tData?.treatment?.name && tData.treatment.status !== 'completed') {
                                        const catalogItem = catalog.find(c => c.name === tData.treatment.name);
                                        proposedItems.push({ 
                                            id: Date.now() + Math.random(), 
                                            name: tData.treatment.name, 
                                            tooth: n.toString(), 
                                            price: catalogItem ? Number(catalogItem.price) : 0 
                                        });
                                    }
                                });

                                if (proposedItems.length === 0) {
                                    notify('No hay tratamientos planificados para importar.', 'info');
                                    return;
                                }

                                // --- MERGE CON ITEMS EXISTENTES (evita duplicados) ---
                                let addedItems = [];
                                setQuoteItems(prev => {
                                    const existingKeys = new Set(prev.map(i => `${i.tooth}|${i.name}`));
                                    const toAdd = proposedItems.filter(i => !existingKeys.has(`${i.tooth}|${i.name}`));
                                    addedItems = toAdd;
                                    return [...prev, ...toAdd];
                                });

                                // Notificación con cantidad real agregada
                                if (addedItems.length > 0) {
                                    notify(`Se importaron ${addedItems.length} tratamientos al presupuesto.`, 'success');
                                } else {
                                    notify('Todos los tratamientos ya están en el presupuesto.', 'info');
                                }

                                // Cambiar a la vista de presupuesto
                                setActiveTab('quote');
                                setSessionData({...sessionData, patientName: patient.personal?.legalName || patient.name, patientId: selectedPatientId});
                            }} 
                            className="flex items-center gap-2 px-6 py-3 bg-[#46523C] text-white text-[11px] font-black uppercase tracking-[0.15em] rounded-md  shadow-sm transition-all"
                        >
                            <LayoutGrid size={16}/> Generar Presupuesto
                        </button>
                    )}
                </div>
                
                {/* Lista de Detalles */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-80 overflow-y-auto custom-scrollbar pr-2">
                    {[...TEETH_UPPER, ...TEETH_LOWER, ...TEETH_UPPER_PED, ...TEETH_LOWER_PED].map(n => {
                        const toothData = activeTeethData[n]; // Usamos activeTeethData para que muestre la info del pasado si corresponde
                        if (!toothData) return null;
                        
                        const renderStatuses = () => {
                            let sArray = Array.isArray(toothData.status) ? [...toothData.status] : [toothData.status];
                            sArray = sArray.filter(Boolean); 
                            
                            if (toothData.faces) {
                                const faceValues = Object.values(toothData.faces);
                                if (faceValues.includes('caries') && !sArray.includes('caries')) sArray.push('caries');
                                if (faceValues.includes('filled') && !sArray.includes('filled')) sArray.push('filled');
                                if (faceValues.includes('sealant') && !sArray.includes('sealant')) sArray.push('sealant');
                                if (faceValues.includes('veneer') && !sArray.includes('veneer')) sArray.push('veneer');
                            }

                            if (sArray.length === 0) return 'Hallazgo Registrado';
                            
                            const names = {
                                missing: 'Ausente', crown: 'Corona', extrusion: 'Extrusión',
                                intrusion: 'Intrusión', mesioversion: 'Mesioversión',
                                distoversion: 'Distoversión', diastema: 'Diastema',
                                caries: 'Caries', filled: 'Resina', endo: 'Endodoncia',
                                implant: 'Implante', extract: 'Ext. Indicada',
                                sealant: 'Sellante', veneer: 'Carilla'
                            };
                            return sArray.map(s => names[s] || s).join(' + ');
                        };

                        const hasContent = toothData.status?.length > 0 || (toothData.faces && Object.values(toothData.faces).some(v => v)) || (toothData.notes?.trim()) || toothData.treatment?.name;
                        
                        if (hasContent) {
                            return (
                                <div key={n} onClick={() => { if(!viewingSnapshotId) { setToothModalData({ id: n, mode: odontogramMode, ...toothData, faces: toothData.faces || { v: null, l: null, m: null, d: null, o: null }, treatment: toothData.treatment || { name: '', status: 'planned' } }); setModal('tooth'); } }} 
                                     className={`group flex gap-4 p-4 bg-white rounded-md border border-[#D9D2C7]/60 transition-all shadow-sm ${!viewingSnapshotId ? 'cursor-pointer hover:border-[#46523C] hover:shadow-sm' : 'opacity-80'}`}>
                                    <div className={`w-12 h-12 shrink-0 rounded-md flex items-center justify-center font-black text-lg transition-colors ${n > 50 ? 'bg-[#D3A9A0]/20 text-[#D3A9A0]' : 'bg-[#46523C]/10 text-[#46523C] group-hover:bg-[#46523C] group-hover:text-white'}`}>
                                        {fdiLabel(n)}
                                    </div>
                                    <div className="flex-1 space-y-2">
                                        <p className="text-sm font-bold text-[#241F1B]">
                                            {renderStatuses()}
                                            {toothData.faces && Object.values(toothData.faces).some(v=>v) && (
                                               <span className="text-[#D3A9A0] ml-2 text-xs">
                                                  (Caras: {Object.entries(toothData.faces).filter(([,v]) => v).map(([k]) => k.toUpperCase()).join(', ')})
                                               </span>
                                            )}
                                        </p>
                                        {toothData.treatment?.name && <p className="text-xs font-medium text-[#5E554E] border-l-2 border-[#D9D2C7] pl-2">{toothData.treatment.name}</p>}
                                    </div>
                                </div>
                            );
                        }
                        return null;
                    })}
                </div>
            </div>
        </div>
    );
}
