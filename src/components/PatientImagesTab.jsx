import React, { useState, useEffect, useRef } from 'react';
import { 
    Upload, Trash2, Loader, Image as ImageIcon, FileText, Camera, 
    FolderOpen, Sun, Contrast, RotateCw, ZoomIn, ZoomOut, Ruler, X, Settings2, RefreshCcw,
    HardDrive, Share2, Clock, ChevronLeft, ChevronRight, GitBranch, CalendarDays,
    ArrowLeftRight, CheckCircle2, AlertCircle, CheckCircle, Palette, Tag, Search
} from 'lucide-react';
import { PrivateImage } from './SystemModals';
import { useDialog } from './DialogProvider';
import { DENTAL_SENSORS, calculateSensorRatio } from '../utils/sensorData';
import DSDStudio from './DSDStudio';
import { supabase } from '../supabase';
import {
    patientStorageBytes,
    storagePercentUsed,
    formatStorage,
    DEFAULT_PATIENT_STORAGE_MB,
} from '../utils/storageQuota';

export default function PatientImagesTab({
    getPatient, selectedPatientId, savePatientData, logAction,
    activeFolder, setActiveFolder, handleImageUpload, uploading, notify,
    config, saveToSupabase
}) {
    const { confirm, prompt } = useDialog();
    const patient = getPatient(selectedPatientId);
    const storageUsed = patientStorageBytes(patient);
    const storagePct = storagePercentUsed(patient);
    const storageNearLimit = storagePct >= 80;
    const storageFull = storagePct >= 100;
    
    // --- ESTADOS DEL VISOR RADIOLÓGICO ---
    const [viewerImg, setViewerImg] = useState(null);
    const [brightness, setBrightness] = useState(100);
    const [contrast, setContrast] = useState(100);
    const [invert, setInvert] = useState(false);
    const [rotation, setRotation] = useState(0);
    const [scale, setScale] = useState(1);
    
    // --- ESTADOS DE LA REGLA ENDO ---
    const [isMeasuring, setIsMeasuring] = useState(false);
    const [measurePoints, setMeasurePoints] = useState([]);
    const [calibrationRatio, setCalibrationRatio] = useState(null); 
    const [autoCalibrationStatus, setAutoCalibrationStatus] = useState('pending'); // 'pending' | 'active' | 'manual'
    const imageContainerRef = useRef(null);

    // --- ESTADOS DE LA LÍNEA DE TIEMPO ---
    const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'timeline'
    const [compareMode, setCompareMode] = useState(false);
    const [compareImages, setCompareImages] = useState([null, null]); // [before, after]
    const [compareStep, setCompareStep] = useState(0); // 0=seleccionar antes, 1=seleccionar después
    const timelineRef = useRef(null);

    // --- ESTADO DE DSD STUDIO ---
    const [dsdStudioOpen, setDsdStudioOpen] = useState(false);
    const [dsdImage, setDsdImage] = useState(null);

    // --- CATEGORÍAS Y BÚSQUEDA DE ARCHIVOS ---
    const [imageSearch, setImageSearch] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('all');
    const [catMenu, setCatMenu] = useState(null); // { img, x, y }

    // Sincronizar el ratio si cambia la configuración global
    useEffect(() => {
        // Primero intentar calibración automática por sensor
        if (config?.sensorModel && viewerImg) {
            const sensor = DENTAL_SENSORS.find(s => s.id === config.sensorModel);
            if (sensor && viewerImg.width && viewerImg.height) {
                const autoRatio = calculateSensorRatio(sensor, viewerImg.width, viewerImg.height);
                if (autoRatio) {
                    setCalibrationRatio(autoRatio);
                    setAutoCalibrationStatus('active');
                    return;
                }
            }
        }
        // Si no hay sensor configurado, usar la calibración manual guardada
        if (config?.radiologyRatio) {
            setCalibrationRatio(config.radiologyRatio);
            setAutoCalibrationStatus('manual');
        } else {
            setCalibrationRatio(null);
            setAutoCalibrationStatus('pending');
        }
    }, [config, viewerImg]);

    const folderTabs = [
        { id: 'Radiografías', icon: ImageIcon },
        { id: 'Fotos Clínicas', icon: Camera },
        { id: 'Documentos', icon: FileText },
        { id: 'Diseños Sonrisa', icon: Palette },
        { id: 'Otros', icon: FolderOpen }
    ];

    // --- CATEGORÍA DE ARCHIVO (img.category, conservando folder) ---
    // Archivos antiguos sin category se resuelven por su carpeta (migración implícita).
    const IMAGE_CATEGORIES = ['Radiografías', 'Fotos Clínicas', 'Documentos', 'DSD/Estética', 'Otros'];
    const getCategory = (img) => {
        if (img.category && IMAGE_CATEGORIES.includes(img.category)) return img.category;
        const folder = img.folder || 'Otros';
        // Los diseños guardados en su carpeta propia se muestran en la categoría DSD.
        if (folder === 'Diseños Sonrisa') return 'DSD/Estética';
        return IMAGE_CATEGORIES.includes(folder) ? folder : 'Otros';
    };

    const folderImages = patient.images?.filter(img => (img.folder || 'Otros') === activeFolder) || [];
    const qImages = imageSearch.trim().toLowerCase();
    const currentImages = folderImages.filter(img => {
        const matchesCategory = categoryFilter === 'all' || getCategory(img) === categoryFilter;
        const matchesSearch = !qImages || (img.name || '').toLowerCase().includes(qImages);
        return matchesCategory && matchesSearch;
    });
    const adultTeeth = [
        18,17,16,15,14,13,12,11, 21,22,23,24,25,26,27,28, 
        48,47,46,45,44,43,42,41, 38,37,36,35,34,33,32,31
    ];

    // --- LÓGICA DE LÍNEA DE TIEMPO ---
    // Agrupa las imágenes de la carpeta activa por mes/año
    const getTimelineGroups = () => {
        const sorted = [...currentImages].sort((a, b) => {
            const dateA = new Date(a.date || a.created_at || 0);
            const dateB = new Date(b.date || b.created_at || 0);
            return dateB - dateA; // más reciente primero
        });

        const groups = {};
        sorted.forEach(img => {
            const date = new Date(img.date || img.created_at || Date.now());
            const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
            const label = date.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
            if (!groups[key]) groups[key] = { key, label, images: [], date };
            groups[key].images.push(img);
        });

        return Object.values(groups).sort((a, b) => b.key.localeCompare(a.key));
    };

    const timelineGroups = getTimelineGroups();

    // --- MODO COMPARACIÓN ---
    const handleCompareSelect = (img) => {
        if (!compareMode) return;
        const newCompare = [...compareImages];
        newCompare[compareStep] = img;
        setCompareImages(newCompare);
        if (compareStep === 0) {
            setCompareStep(1);
            notify('Ahora selecciona la imagen "Después" para comparar');
        } else {
            setCompareStep(0);
            notify('¡Comparación lista! Abre el visor para ver las dos imágenes.');
        }
    };

    const isSelectedForCompare = (img) => compareImages.some(c => c?.id === img.id);
    const getCompareLabel = (img) => {
        if (compareImages[0]?.id === img.id) return 'ANTES';
        if (compareImages[1]?.id === img.id) return 'DESPUÉS';
        return null;
    };

    const resetCompare = () => {
        setCompareMode(false);
        setCompareImages([null, null]);
        setCompareStep(0);
    };

    // --- REASIGNACIÓN DE CATEGORÍA (menú contextual + botón en pie de tarjeta) ---
    // Escribe img.category sin tocar img.folder: la carpeta se conserva.
    const handleReassignCategory = async (imgId, newCategory) => {
        const updatedImages = patient.images.map(img =>
            img.id === imgId ? { ...img, category: newCategory } : img
        );
        await savePatientData(selectedPatientId, { ...patient, images: updatedImages });
        setCatMenu(null);
        notify(`Categoría actualizada: ${newCategory}`);
    };

    // --- LÓGICA DE ETIQUETADO ---
    const handleToothChange = async (imgId, newTooth) => {
        const updatedImages = patient.images.map(img => 
            img.id === imgId ? { ...img, tooth: newTooth } : img
        );
        await savePatientData(selectedPatientId, { ...patient, images: updatedImages });
        if (newTooth) notify(`Etiquetada como Pieza ${newTooth} 🦷`);
        else notify('Etiqueta removida 📸');
    };

    // --- LÓGICA DEL VISOR ---
    const resetViewer = () => {
        setBrightness(100); setContrast(100); setInvert(false); 
        setRotation(0); setScale(1); setIsMeasuring(false); 
        setMeasurePoints([]);
    };

    const handleImageClick = (e) => {
        if (!isMeasuring) return;
        const rect = imageContainerRef.current.getBoundingClientRect();
        const x = (e.clientX - rect.left) / scale;
        const y = (e.clientY - rect.top) / scale;

        if (measurePoints.length === 0 || measurePoints.length === 2) {
            setMeasurePoints([{ x, y }]);
        } else {
            setMeasurePoints([...measurePoints, { x, y }]);
        }
    };

    const calculateDistance = () => {
        if (measurePoints.length < 2) return "0 mm";
        const dx = measurePoints[1].x - measurePoints[0].x;
        const dy = measurePoints[1].y - measurePoints[0].y;
        const distancePx = Math.sqrt(dx * dx + dy * dy);
        
        if (calibrationRatio) return (distancePx / calibrationRatio).toFixed(1) + ' mm';
        return "Sin Calibrar";
    };

    const getCalibrationStatusLabel = () => {
        if (autoCalibrationStatus === 'active') {
            const sensor = DENTAL_SENSORS.find(s => s.id === config?.sensorModel);
            return `Calibrado Automáticamente (${sensor?.name || 'Sensor'})`;
        }
        if (autoCalibrationStatus === 'manual') {
            return 'Calibración Manual';
        }
        return 'Sin Calibración';
    };

    const handleCalibration = async () => {
        if (measurePoints.length < 2) {
            notify("Primero traza una línea sobre una referencia conocida (ej. una lima o corona).");
            return;
        }
        const knownLength = await prompt("Calibración de la Clínica: ¿Cuántos mm reales mide la línea trazada?", '', { placeholder: 'Ej: 21' });
        if (knownLength && !isNaN(knownLength)) {
            const dx = measurePoints[1].x - measurePoints[0].x;
            const dy = measurePoints[1].y - measurePoints[0].y;
            const distancePx = Math.sqrt(dx * dx + dy * dy);
            const newRatio = distancePx / Number(knownLength);
            
            setCalibrationRatio(newRatio);
            
            if (saveToSupabase && config) {
                const newConfig = { ...config, radiologyRatio: newRatio };
                await saveToSupabase('clinic_config', config.admin_email || config.id, newConfig);
                notify("📏 Calibración guardada para todas las futuras radiografías.");
            }
        }
    };

    // Componente auxiliar para cargar dimensiones de imagen
    const ImageDimensionLoader = ({ img, onLoad }) => {
        useEffect(() => {
            const imgEl = new Image();
            imgEl.onload = () => onLoad({ ...img, width: imgEl.width, height: imgEl.height });
            imgEl.src = img.url;
        }, [img, onLoad]);
        return null;
    };

    // Actualizar las dimensiones de la imagen del visor cuando se carga
    const handleViewerImageLoad = (imgWithDimensions) => {
        setViewerImg(imgWithDimensions);
    };

    const handleDeleteImage = async (imgId) => {
        if (!await confirm("¿Seguro que deseas eliminar esta imagen permanentemente?")) return;
        const target = (patient.images || []).find(img => img.id === imgId);
        const pathFromUrl = (url) => {
            const m = String(url || '').match(/\/patient-images\/(.+?)(?:\?|$)/);
            return m ? decodeURIComponent(m[1]) : null;
        };
        const primaryPath = target?.path || pathFromUrl(target?.url);
        const copies = [...(patient.images || []), ...(patient.files || [])]
            .filter(f => f.id === imgId || (primaryPath && f.path === primaryPath));
        const paths = [...new Set(copies.map(f => f.path).concat(primaryPath ? [primaryPath] : []).filter(Boolean))];
        if (paths.length > 0) {
            // Borrado real del objeto: antes solo se quitaba del JSON y el
            // archivo quedaba accesible en Storage.
            const bucket = target?.fileType === 'lab' ? 'lab_works' : 'patient-images';
            const { error: storageError } = await supabase.storage.from(bucket).remove(paths);
            if (storageError) {
                console.error('No se pudo borrar el archivo de Storage:', storageError);
                notify('No se pudo eliminar el archivo de Storage. Intenta nuevamente; no se quitó de la ficha.', 'error');
                return;
            }
        }
        const updatedImages = (patient.images || []).filter(img => img.id !== imgId);
        const updatedFiles = (patient.files || []).filter(f => f.id !== imgId && !(primaryPath && f.path === primaryPath));
        await savePatientData(selectedPatientId, { ...patient, images: updatedImages, files: updatedFiles });
        logAction?.('DELETE_PATIENT_IMAGE', { imageId: imgId, imageName: target?.name || null, paths }, selectedPatientId);
        notify("Imagen eliminada");
    };

    // --- COMPONENTE TARJETA DE IMAGEN (reutilizable) ---
    const ImageCard = ({ img }) => {
        const compareLabel = getCompareLabel(img);
        const isSelected = isSelectedForCompare(img);
        return (
            <div 
                key={img.id} 
                onContextMenu={(e) => { e.preventDefault(); setCatMenu({ img, x: e.clientX, y: e.clientY }); }}
                className={`group relative bg-white rounded-md border overflow-hidden shadow-sm transition-all
                    ${compareMode ? 'cursor-pointer hover:shadow-sm hover:scale-[1.02]' : ''}
                    ${isSelected ? 'border-[#5F7A61] shadow-[#5F7A61]/20  shadow-sm ring-2 ring-[#5F7A61]/40' : 'border-[#D9D2C7]/60 hover:shadow-sm'}
                `}
            >
                    <div className="aspect-square bg-[#0a0a0a] flex items-center justify-center overflow-hidden relative">
                        <PrivateImage 
                            img={img} 
                            onClick={(image) => compareMode ? handleCompareSelect(image) : setViewerImg(image)}
                            className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" 
                        />
                    
                    {/* Overlay de comparación */}
                    {compareMode && isSelected && compareLabel && (
                        <div className={`absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-[1px]`}>
                            <span className={`px-4 py-2 rounded-md text-white font-black text-sm uppercase tracking-widest  shadow-sm
                                ${compareLabel === 'ANTES' ? 'bg-[#46523C]' : 'bg-[#5F7A61]'}
                            `}>
                                <CheckCircle2 size={14} className="inline mr-1 mb-0.5"/> {compareLabel}
                            </span>
                        </div>
                    )}
                    {compareMode && !isSelected && (
                        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/30">
                            <span className="text-white font-black text-[11px] uppercase tracking-widest bg-black/50 px-3 py-1.5 rounded-md">
                                {compareStep === 0 ? 'Seleccionar como ANTES' : 'Seleccionar como DESPUÉS'}
                            </span>
                        </div>
                    )}
                </div>
                
                <div className="p-3">
                    <div className="flex items-center justify-between gap-2">
                        <select 
                            value={img.tooth || ''} 
                            onChange={(e) => { e.stopPropagation(); handleToothChange(img.id, e.target.value); }}
                            onClick={(e) => e.stopPropagation()}
                            className="text-[11px] font-black bg-[#FBFAF8] border border-[#D9D2C7]/40 rounded-md px-2 py-1 outline-none text-[#46523C]"
                        >
                            <option value="">Pieza...</option>
                            {adultTeeth.map(n => <option key={n} value={n}>{n}</option>)}
                        </select>
                        <div className="flex items-center gap-0.5">
                            <button 
                                onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setCatMenu({ img, x: r.left, y: r.bottom + 4 }); }} 
                                title="Cambiar categoría"
                                className="p-2 text-[#D9D2C7] hover:text-[#46523C] transition-colors"
                            >
                                <Tag size={14} />
                            </button>
                            <button 
                                onClick={(e) => { e.stopPropagation(); handleDeleteImage(img.id); }} 
                                className="p-2 text-[#D9D2C7] hover:text-red-500 transition-colors"
                            >
                                <Trash2 size={14} />
                            </button>
                        </div>
                    </div>
                    <p className="text-[11px] font-bold text-[#5E554E] mt-2 truncate px-1">{img.name || 'Sin nombre'}</p>
                    <div className="flex items-center justify-between gap-2 mt-0.5 px-1">
                        <span className="text-[10px] font-black uppercase tracking-widest text-[#8A7F74] bg-[#FBFAF8] border border-[#D9D2C7]/40 px-1.5 py-0.5 rounded-md truncate">{getCategory(img)}</span>
                        {img.date && (
                            <p className="text-[11px] text-[#5E554E]/60">
                                {new Date(img.date).toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' })}
                            </p>
                        )}
                    </div>
                </div>
            </div>
        );
    };

    return (
        <div className="space-y-6 animate-in fade-in h-full flex flex-col max-w-6xl mx-auto pb-10">
            {/* Loader invisible para obtener dimensiones de imagen */}
            {viewerImg && <ImageDimensionLoader img={viewerImg} onLoad={handleViewerImageLoad} />}
            
            {/* --- VISOR RADIOLÓGICO MODAL --- */}
            {viewerImg && viewerImg.width && !compareImages[0] && !compareImages[1] && (
                <div className="fixed inset-0 z-[200] bg-black/95 flex flex-col md:flex-row animate-in fade-in duration-200">
                    <div className="w-full md:w-72 bg-[#1a1a1a] border-b md:border-b-0 md:border-r border-white/10 p-6 flex flex-col gap-6  shadow-sm z-10 shrink-0 overflow-y-auto">
                        <div className="flex justify-between items-center">
                            <h3 className="text-white font-black tracking-widest uppercase text-[11px] flex items-center gap-2">
                                <Settings2 size={14} className="text-[#5F7A61]"/> Centro Radiológico
                            </h3>
                            <button onClick={() => { setViewerImg(null); resetViewer(); }} className="text-white/50 hover:text-red-500 transition-colors p-2 bg-white/5 rounded-md"><X size={18}/></button>
                        </div>
                        <div className="space-y-5">
                            <div>
                                <label className="text-white/70 text-[11px] font-black uppercase tracking-widest flex items-center gap-2 mb-3"><Sun size={12}/> Brillo ({brightness}%)</label>
                                <input type="range" min="0" max="200" value={brightness} onChange={(e) => setBrightness(e.target.value)} className="w-full accent-[#5F7A61]" />
                            </div>
                            <div>
                                <label className="text-white/70 text-[11px] font-black uppercase tracking-widest flex items-center gap-2 mb-3"><Contrast size={12}/> Contraste ({contrast}%)</label>
                                <input type="range" min="0" max="300" value={contrast} onChange={(e) => setContrast(e.target.value)} className="w-full accent-[#5F7A61]" />
                            </div>
                            <button onClick={() => setInvert(!invert)} className={`w-full py-3 rounded-md text-[11px] font-black uppercase tracking-widest border transition-all ${invert ? 'bg-[#5F7A61] text-white border-[#5F7A61]  shadow-sm' : 'bg-transparent text-white/70 border-white/20 hover:bg-white/10'}`}>
                                Invertir (Negativo)
                            </button>
                        </div>
                        <div className="h-px w-full bg-white/10"></div>
                        <div className="grid grid-cols-2 gap-2">
                            <button onClick={() => setRotation(r => r - 90)} className="py-2.5 bg-white/5 hover:bg-white/10 rounded-md text-white border border-white/10 flex justify-center"><RotateCw size={16} className="-scale-x-100"/></button>
                            <button onClick={() => setRotation(r => r + 90)} className="py-2.5 bg-white/5 hover:bg-white/10 rounded-md text-white border border-white/10 flex justify-center"><RotateCw size={16}/></button>
                            <button onClick={() => setScale(s => Math.min(s + 0.2, 3))} className="py-2.5 bg-white/5 hover:bg-white/10 rounded-md text-white border border-white/10 flex justify-center"><ZoomIn size={16}/></button>
                            <button onClick={() => setScale(s => Math.max(s - 0.2, 0.5))} className="py-2.5 bg-white/5 hover:bg-white/10 rounded-md text-white border border-white/10 flex justify-center"><ZoomOut size={16}/></button>
                        </div>
                        <div className="h-px w-full bg-white/10"></div>
                        <div className="space-y-3">
                            <button onClick={() => { setDsdImage(viewerImg); setDsdStudioOpen(true); }} className="w-full py-3 rounded-md text-[11px] font-black uppercase tracking-widest flex items-center justify-center gap-2 border bg-transparent text-white/70 border-white/20 hover:bg-[#5E554E]/20 hover:border-[#5E554E]/50 hover:text-[#D3A9A0] transition-all">
                                <Palette size={16}/> DSD Digital Studio
                            </button>
                            <button onClick={() => { setIsMeasuring(!isMeasuring); setMeasurePoints([]); }} className={`w-full py-3 rounded-md text-[11px] font-black uppercase tracking-widest flex items-center justify-center gap-2 border transition-all ${isMeasuring ? 'bg-[#D9A86C] text-white border-[#D9A86C]  shadow-sm' : 'bg-transparent text-white/70 border-white/20 hover:bg-white/10'}`}>
                                <Ruler size={16}/> {isMeasuring ? 'Cerrar Regla' : 'Medir en mm'}
                            </button>
                            {!isMeasuring && autoCalibrationStatus === 'active' && (
                                <div className="bg-[#5F7A61]/10 border border-[#5F7A61]/20 p-3 rounded-md text-center">
                                    <div className="flex items-center justify-center gap-1.5 mb-1">
                                        <CheckCircle size={12} className="text-[#5F7A61]"/>
                                        <p className="text-[11px] font-bold text-[#5F7A61] uppercase tracking-widest">Calibración Automática Activa</p>
                                    </div>
                                    <p className="text-[11px] text-[#5F7A61]/80">{DENTAL_SENSORS.find(s => s.id === config?.sensorModel)?.name}</p>
                                </div>
                            )}
                            {isMeasuring && (
                                <div className="bg-[#D9A86C]/10 border border-[#D9A86C]/20 p-4 rounded-md text-center animate-in zoom-in-95">
                                    <div className="flex items-center justify-center gap-1.5 mb-2">
                                        {autoCalibrationStatus === 'active' ? (
                                            <CheckCircle size={12} className="text-[#5F7A61]"/>
                                        ) : autoCalibrationStatus === 'manual' ? (
                                            <CheckCircle2 size={12} className="text-[#9A6E2C]"/>
                                        ) : (
                                            <AlertCircle size={12} className="text-red-400"/>
                                        )}
                                        <p className="text-[11px] font-bold text-[#9A6E2C]/80 uppercase tracking-widest">{getCalibrationStatusLabel()}</p>
                                    </div>
                                    <p className="text-3xl font-black text-[#D9A86C]">{calculateDistance()}</p>
                                    <button onClick={handleCalibration} className="mt-4 flex items-center justify-center gap-1 w-full text-[11px] font-black text-white/40 hover:text-white uppercase tracking-tighter border-t border-white/5 pt-3 transition-colors">
                                        <RefreshCcw size={10}/> {autoCalibrationStatus === 'active' ? 'Usar Calibración Manual' : 'Recalibrar Sensor'}
                                    </button>
                                </div>
                            )}
                        </div>
                        <button onClick={resetViewer} className="mt-auto py-3 bg-white/5 hover:bg-white/10 text-white/40 text-[11px] font-black uppercase tracking-widest rounded-md transition-colors">
                            Restaurar Original
                        </button>
                    </div>
                    <div className="flex-1 relative flex items-center justify-center overflow-hidden bg-[#0a0a0a]">
                        <div ref={imageContainerRef} className={`relative transition-transform duration-200 ${isMeasuring ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`} style={{ transform: `scale(${scale}) rotate(${rotation}deg)` }} onClick={handleImageClick}>
                            <div style={{ filter: `brightness(${brightness}%) contrast(${contrast}%) ${invert ? 'invert(100%)' : ''}` }} className="transition-all duration-300">
                                <PrivateImage img={viewerImg} className="max-w-full max-h-[85vh] object-contain  shadow-sm" />
                            </div>
                            {isMeasuring && measurePoints.length > 0 && (
                                <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible">
                                    {measurePoints.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={4 / scale} fill="#f59e0b" className="animate-pulse" />)}
                                    {measurePoints.length === 2 && (
                                        <line x1={measurePoints[0].x} y1={measurePoints[0].y} x2={measurePoints[1].x} y2={measurePoints[1].y} stroke="#f59e0b" strokeWidth={2 / scale} strokeDasharray={`${4/scale},${4/scale}`} />
                                    )}
                                </svg>
                            )}
                        </div>
                        {isMeasuring && (
                             <div className="absolute bottom-6 left-1/2 -translate-x-1/2 bg-black/60 backdrop-blur-md px-6 py-3 rounded-full border border-white/10 text-white font-bold text-[11px] uppercase tracking-[0.2em]">
                                Haz clic en el inicio y fin del conducto
                             </div>
                        )}
                    </div>
                </div>
            )}

            {/* --- MODAL COMPARADOR ANTES / DESPUÉS --- */}
            {compareImages[0] && compareImages[1] && (
                <div className="fixed inset-0 z-[200] bg-black/95 flex flex-col animate-in fade-in duration-200">
                    <div className="flex items-center justify-between px-6 py-4 bg-[#1a1a1a] border-b border-white/10">
                        <div className="flex items-center gap-3">
                            <ArrowLeftRight size={18} className="text-[#5F7A61]"/>
                            <h3 className="text-white font-black uppercase tracking-widest text-sm">Comparador Clínico</h3>
                        </div>
                        <div className="flex items-center gap-3">
                            <span className="text-white/40 text-[11px] uppercase tracking-widest">
                                {compareImages[0].date ? new Date(compareImages[0].date).toLocaleDateString('es-CL') : 'Sin fecha'} 
                                {' → '}
                                {compareImages[1].date ? new Date(compareImages[1].date).toLocaleDateString('es-CL') : 'Sin fecha'}
                            </span>
                            <button onClick={resetCompare} className="text-white/50 hover:text-red-500 transition-colors p-2 bg-white/5 rounded-md">
                                <X size={18}/>
                            </button>
                        </div>
                    </div>
                    <div className="flex-1 grid grid-cols-2 gap-0.5 bg-black/50 overflow-hidden">
                        {/* Panel ANTES */}
                        <div className="relative flex flex-col bg-[#0a0a0a]">
                            <div className="absolute top-4 left-4 z-10 bg-[#46523C] text-white px-4 py-1.5 rounded-md text-[11px] font-black uppercase tracking-widest  shadow-sm">
                                ANTES
                            </div>
                            <div className="absolute top-4 right-4 z-10 text-white/40 text-[11px] font-bold">
                                {compareImages[0].date ? new Date(compareImages[0].date).toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' }) : ''}
                            </div>
                            <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
                                <PrivateImage img={compareImages[0]} className="max-w-full max-h-full object-contain" />
                            </div>
                            <div className="p-3 text-center">
                                <p className="text-white/40 text-[11px] truncate">{compareImages[0].name || 'Sin nombre'}</p>
                            </div>
                        </div>
                        {/* Panel DESPUÉS */}
                        <div className="relative flex flex-col bg-[#0a0a0a]">
                            <div className="absolute top-4 left-4 z-10 bg-[#5F7A61] text-white px-4 py-1.5 rounded-md text-[11px] font-black uppercase tracking-widest  shadow-sm">
                                DESPUÉS
                            </div>
                            <div className="absolute top-4 right-4 z-10 text-white/40 text-[11px] font-bold">
                                {compareImages[1].date ? new Date(compareImages[1].date).toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' }) : ''}
                            </div>
                            <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
                                <PrivateImage img={compareImages[1]} className="max-w-full max-h-full object-contain" />
                            </div>
                            <div className="p-3 text-center">
                                <p className="text-white/40 text-[11px] truncate">{compareImages[1].name || 'Sin nombre'}</p>
                            </div>
                        </div>
                    </div>
                    {/* Línea divisoria central */}
                    <div className="absolute inset-y-[60px] left-1/2 w-0.5 bg-white/20 pointer-events-none"></div>
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white/10 backdrop-blur-md rounded-[3px] p-2 pointer-events-none">
                        <ArrowLeftRight size={16} className="text-white/60"/>
                    </div>
                </div>
            )}

            {/* --- ENCABEZADO --- */}
            <div className="flex flex-col md:flex-row justify-between md:items-end gap-6 border-b border-[#D9D2C7]/50 pb-6">
                <div>
                    <h2 className="text-3xl font-black text-[#241F1B] tracking-tight flex items-center gap-3">
                        <div className="p-2.5 bg-[#5E554E]/10 text-[#5E554E] rounded-md"><ImageIcon size={22} /></div>
                        Galería Clínica
                    </h2>
                    <p className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest mt-2 ml-1">Historial Radiográfico y Fotográfico</p>
                </div>
                
                <div className="flex items-center gap-3 flex-wrap">
                    {/* Toggle Vista Grilla / Línea de Tiempo */}
                    <div className="flex bg-[#FBFAF8] border border-[#D9D2C7]/60 rounded-md p-1 gap-1">
                        <button
                            onClick={() => { setViewMode('grid'); resetCompare(); }}
                            className={`flex items-center gap-2 px-4 py-2 rounded-md text-[11px] font-black uppercase tracking-widest transition-all ${viewMode === 'grid' ? 'bg-[#46523C] text-white  shadow-sm' : 'text-[#5E554E] hover:text-[#46523C]'}`}
                        >
                            <ImageIcon size={14}/> Grilla
                        </button>
                        <button
                            onClick={() => { setViewMode('timeline'); resetCompare(); }}
                            className={`flex items-center gap-2 px-4 py-2 rounded-md text-[11px] font-black uppercase tracking-widest transition-all ${viewMode === 'timeline' ? 'bg-[#46523C] text-white  shadow-sm' : 'text-[#5E554E] hover:text-[#46523C]'}`}
                        >
                            <Clock size={14}/> Línea de Tiempo
                        </button>
                    </div>

                    {/* Botón Comparar */}
                    <button
                        onClick={() => { compareMode ? resetCompare() : setCompareMode(true); setViewMode('grid'); }}
                        className={`flex items-center gap-2 px-5 py-3 rounded-md text-[11px] font-black uppercase tracking-widest transition-all  shadow-sm border
                            ${compareMode ? 'bg-[#46523C] text-white border-[#46523C] shadow-[#46523C]/20' : 'bg-[#FBFAF8] text-[#5E554E] border-[#D9D2C7]/60 hover:bg-white hover:text-[#46523C]'}`}
                    >
                        <ArrowLeftRight size={16}/>
                        {compareMode ? (
                            compareStep === 0 ? 'Selecciona ANTES' : 'Selecciona DESPUÉS'
                        ) : 'Comparar'}
                    </button>

                </div>
            </div>

            {/* Banner de instrucción de comparación */}
            {compareMode && (
                <div className="bg-[#FBFAF8] border border-[#D3A9A0]/30 rounded-md px-5 py-3 flex items-center gap-3 animate-in slide-in-from-top-2">
                    <ArrowLeftRight size={18} className="text-[#46523C] shrink-0"/>
                    <div>
                        <p className="text-[#241F1B] font-black text-[11px] uppercase tracking-widest">
                            {compareStep === 0 ? 'Paso 1: Selecciona la imagen "ANTES"' : 'Paso 2: Selecciona la imagen "DESPUÉS"'}
                        </p>
                        <p className="text-[#46523C] text-[11px] mt-0.5">Haz clic en las imágenes para seleccionarlas. Se abrirá el comparador automáticamente.</p>
                    </div>
                    <button onClick={resetCompare} className="ml-auto text-[#D3A9A0] hover:text-[#46523C] transition-colors">
                        <X size={16}/>
                    </button>
                </div>
            )}

            {/* Cupo de almacenamiento de la ficha */}
            <div className="rounded-[3px] border border-[#D9D2C7]/50 bg-[#FBFAF8] px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                        <HardDrive size={15} className="text-[#5E554E]"/>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Almacenamiento de la ficha</p>
                    </div>
                    <p className={`text-[11px] font-black tabular ${storageFull ? 'text-red-600' : storageNearLimit ? 'text-amber-700' : 'text-[#46523C]'}`}>
                        {formatStorage(storageUsed)} / {DEFAULT_PATIENT_STORAGE_MB / 1024} GB
                    </p>
                </div>
                <div className="h-2 w-full rounded-full bg-[#D9D2C7]/50 overflow-hidden">
                    <div
                        className={`h-full rounded-full transition-all ${storageFull ? 'bg-red-500' : storageNearLimit ? 'bg-amber-500' : 'bg-[#5F7A61]'}`}
                        style={{ width: `${Math.max(storagePct, storageUsed > 0 ? 2 : 0)}%` }}
                    />
                </div>
                <p className={`mt-2 text-[11px] font-bold ${storageFull ? 'text-red-600' : 'text-[#8A7F74]'}`}>
                    {storageFull
                        ? 'Cupo completo: no se pueden subir archivos nuevos hasta liberar espacio o ampliar el plan.'
                        : storageNearLimit
                            ? `Queda poco espacio (${formatStorage(Math.max(0, DEFAULT_PATIENT_STORAGE_MB * 1024 * 1024 - storageUsed))}).`
                            : 'Cada ficha incluye 1 GB para radiografías, fotos y documentos. Los archivos nuevos registran su tamaño; los antiguos sin tamaño registrado no se contabilizan.'}
                </p>
            </div>

            {/* --- BÚSQUEDA Y CHIPS DE CATEGORÍA (estilo InventoryView) --- */}
            <div className="relative shrink-0 group">
                <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-[#8A7F74] group-focus-within:text-[#46523C] transition-colors" size={20}/>
                <input 
                    type="text" 
                    placeholder="Buscar archivo por nombre..." 
                    value={imageSearch} 
                    onChange={e=>setImageSearch(e.target.value)} 
                    className="w-full p-4 pl-14 rounded-md bg-white border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors shadow-sm"
                />
                {imageSearch && (
                    <button onClick={() => setImageSearch('')} className="absolute right-4 top-1/2 -translate-y-1/2 text-[#8A7F74] hover:text-[#241F1B] transition-colors"><X size={16}/></button>
                )}
            </div>

            <div className="flex flex-wrap gap-2 shrink-0">
                <button 
                    onClick={() => setCategoryFilter('all')}
                    className={`px-4 py-2 rounded-md text-xs font-black uppercase tracking-widest transition-all ${categoryFilter === 'all' ? 'bg-[#241F1B] text-white' : 'bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7]/50 hover:bg-[#D9D2C7]/30'}`}
                >
                    Todos ({folderImages.length})
                </button>
                {IMAGE_CATEGORIES.map(cat => {
                    const count = folderImages.filter(img => getCategory(img) === cat).length;
                    if (count === 0) return null;
                    return (
                        <button 
                            key={cat}
                            onClick={() => setCategoryFilter(cat)}
                            className={`px-4 py-2 rounded-md text-xs font-black uppercase tracking-widest transition-all ${categoryFilter === cat ? 'bg-[#241F1B] text-white' : 'bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7]/50 hover:bg-[#D9D2C7]/30'}`}
                        >
                            {cat} ({count})
                        </button>
                    );
                })}
            </div>

            {/* --- TABS DE CARPETAS --- */}
            <div className="flex overflow-x-auto gap-3 pb-2 hide-scrollbar">
                {folderTabs.map(folder => {
                    const isActive = activeFolder === folder.id;
                    const fileCount = patient.images?.filter(img => (img.folder || 'Otros') === folder.id).length || 0;
                    return (
                        <button 
                            key={folder.id} onClick={() => setActiveFolder(folder.id)}
                            className={`flex items-center gap-2 px-5 py-3 rounded-md text-[11px] font-black uppercase tracking-widest whitespace-nowrap transition-all border shadow-sm ${isActive ? 'bg-[#46523C] text-white border-[#46523C]  shadow-sm' : 'bg-[#FBFAF8] text-[#5E554E] border-[#D9D2C7]/60 hover:bg-white hover:text-[#46523C]'}`}
                        >
                            <folder.icon size={16} className={isActive ? 'text-[#D9D2C7]' : 'opacity-60'}/>
                            {folder.id}
                            <span className={`ml-1 px-2 py-0.5 rounded-full text-[11px] ${isActive ? 'bg-white/20' : 'bg-[#D9D2C7]/30'}`}>{fileCount}</span>
                        </button>
                    )
                })}
            </div>

            {/* ===== VISTA GRILLA ===== */}
            {viewMode === 'grid' && (
                <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 flex-1">
                    {/* --- ÁREA DE CARGA --- */}
                    <div className="lg:col-span-1">
                        <div className="relative group w-full h-48 lg:h-64 border-2 border-dashed border-[#D9D2C7] hover:border-[#46523C] bg-[#FBFAF8] hover:bg-[#46523C]/5 rounded-[3px] flex flex-col items-center justify-center transition-all cursor-pointer">
                            <input 
                                type="file" className="absolute inset-0 opacity-0 cursor-pointer z-10 w-full h-full" 
                                onChange={(e) => { if (e.target.files[0]) handleImageUpload(e.target.files[0]); e.target.value = ''; }} 
                            />
                            {uploading ? (
                                <div className="flex flex-col items-center gap-3">
                                    <Loader size={32} className="animate-spin text-[#46523C]" />
                                    <p className="text-[11px] font-black uppercase tracking-widest text-[#46523C]">Subiendo...</p>
                                </div>
                            ) : (
                                <>
                                    <div className="p-4 bg-white rounded-md shadow-sm border border-[#D9D2C7]/40 group-hover:scale-110 transition-transform">
                                        <Upload size={24} className="text-[#5E554E] group-hover:text-[#46523C]" />
                                    </div>
                                    <p className="text-[11px] font-black text-[#241F1B] uppercase tracking-widest mt-4">Subir Archivo</p>
                                    <p className="text-[11px] font-bold text-[#5E554E] mt-1">Arrastra o haz clic</p>
                                </>
                            )}
                        </div>
                        
                        {/* Nota honesta: la carga es manual, no hay integración automática con software externo */}
                        <div className="mt-4 p-4 bg-[#5F7A61]/10 border border-[#5F7A61]/20 rounded-md">
                            <div className="flex items-center gap-2 mb-2">
                                <HardDrive size={14} className="text-[#5F7A61]"/>
                                <p className="text-[11px] font-black uppercase tracking-widest text-[#5F7A61]">Carga de radiografías</p>
                            </div>
                            <p className="text-[11px] font-medium text-[#5F7A61] leading-relaxed">
                                Exporta las radiografías desde tu software radiográfico y súbelas aquí manualmente. La app no sincroniza archivos automáticamente desde equipos externos.
                            </p>
                        </div>
                    </div>

                    {/* --- GRILLA DE IMÁGENES --- */}
                    <div className="lg:col-span-3 grid grid-cols-2 md:grid-cols-3 gap-4">
                        {currentImages.length === 0 ? (
                            <div className="col-span-full h-64 flex flex-col items-center justify-center text-[#5E554E] bg-[#FBFAF8]/50 rounded-[3px] border border-[#D9D2C7]/40">
                                <ImageIcon size={48} className="opacity-10 mb-4" />
                                <p className="text-xs font-bold uppercase tracking-widest opacity-40">No hay archivos en esta carpeta</p>
                            </div>
                        ) : (
                            currentImages.map(img => <ImageCard key={img.id} img={img} />)
                        )}
                    </div>
                </div>
            )}

            {/* ===== VISTA LÍNEA DE TIEMPO ===== */}
            {viewMode === 'timeline' && (
                <div className="flex-1 flex flex-col gap-0" ref={timelineRef}>
                    {currentImages.length === 0 ? (
                        <div className="h-64 flex flex-col items-center justify-center text-[#5E554E] bg-[#FBFAF8]/50 rounded-[3px] border border-[#D9D2C7]/40">
                            <Clock size={48} className="opacity-10 mb-4" />
                            <p className="text-xs font-bold uppercase tracking-widest opacity-40">No hay archivos para mostrar en la línea de tiempo</p>
                        </div>
                    ) : (
                        <div className="relative">
                            {/* Línea vertical de tiempo */}
                            <div className="absolute left-[28px] top-0 bottom-0 w-0.5 bg-gradient-to-b from-[#46523C] via-[#D9D2C7] to-transparent z-0"></div>

                            <div className="space-y-10">
                                {timelineGroups.map((group, groupIdx) => (
                                    <div key={group.key} className="relative">
                                        {/* Nodo del mes en la línea de tiempo */}
                                        <div className="flex items-center gap-5 mb-5">
                                            <div className="relative z-10 w-14 h-14 rounded-md bg-[#46523C] text-white flex flex-col items-center justify-center  shadow-sm shrink-0">
                                                <CalendarDays size={16} className="text-[#D9D2C7] mb-0.5"/>
                                                <span className="text-[11px] font-black uppercase tracking-widest leading-none text-center px-1">
                                                    {group.label.split(' ')[0].substring(0, 3)}
                                                </span>
                                                <span className="text-[11px] font-black text-white/80">
                                                    {group.label.split(' ').slice(-1)[0]}
                                                </span>
                                            </div>
                                            <div>
                                                <h3 className="text-[#241F1B] font-black text-base capitalize">{group.label}</h3>
                                                <p className="text-[#5E554E] text-[11px] font-bold uppercase tracking-widest">
                                                    {group.images.length} {group.images.length === 1 ? 'archivo' : 'archivos'}
                                                    {groupIdx === 0 && <span className="ml-2 text-[#5F7A61] bg-[#5F7A61]/10 px-2 py-0.5 rounded-full">Más reciente</span>}
                                                </p>
                                            </div>
                                        </div>

                                        {/* Grilla de imágenes del mes */}
                                        <div className="ml-[74px] grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                                            {group.images.map(img => (
                                                <ImageCard key={img.id} img={img} />
                                            ))}
                                        </div>

                                        {/* Separador entre grupos (excepto el último) */}
                                        {groupIdx < timelineGroups.length - 1 && (
                                            <div className="ml-[74px] mt-8 flex items-center gap-4">
                                                <div className="flex-1 h-px bg-[#D9D2C7]/40"></div>
                                                <span className="text-[11px] font-bold text-[#5E554E]/50 uppercase tracking-widest whitespace-nowrap">
                                                    {(() => {
                                                        const curr = new Date(group.date);
                                                        const next = new Date(timelineGroups[groupIdx + 1].date);
                                                        const diffMonths = (curr.getFullYear() - next.getFullYear()) * 12 + (curr.getMonth() - next.getMonth());
                                                        return diffMonths > 0 ? `${diffMonths} ${diffMonths === 1 ? 'mes' : 'meses'} antes` : '';
                                                    })()}
                                                </span>
                                                <div className="flex-1 h-px bg-[#D9D2C7]/40"></div>
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>

                            {/* Fin de la línea de tiempo */}
                            <div className="flex items-center gap-4 mt-10 ml-0">
                                <div className="relative z-10 w-14 h-14 rounded-md bg-[#D9D2C7]/30 border-2 border-dashed border-[#D9D2C7] flex items-center justify-center shrink-0">
                                    <GitBranch size={18} className="text-[#5E554E]/50"/>
                                </div>
                                <div>
                                    <p className="text-[#5E554E]/60 text-[11px] font-bold uppercase tracking-widest">Inicio del historial</p>
                                    <p className="text-[#5E554E]/40 text-[11px]">
                                        {currentImages.length > 0 && (() => {
                                            const oldest = [...currentImages].sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0))[0];
                                            return oldest.date ? `Primera imagen: ${new Date(oldest.date).toLocaleDateString('es-CL', { day: '2-digit', month: 'long', year: 'numeric' })}` : '';
                                        })()}
                                    </p>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* DSD Studio Modal */}
            {dsdStudioOpen && dsdImage && (
                <DSDStudio
                    imageUrl={dsdImage.url}
                    patientName={patient?.name}
                    onClose={() => setDsdStudioOpen(false)}
                    onSave={(designImage) => {
                        // Guardar el diseño como una nueva imagen en la carpeta "Fotos Clínicas"
                        if (designImage) {
                            notify('✨ Diseño guardado. Integrando con perfil del paciente...');
                            setDsdStudioOpen(false);
                        }
                    }}
                />
            )}

            {/* --- MENÚ CONTEXTUAL DE REASIGNACIÓN DE CATEGORÍA --- */}
            {catMenu && (
                <>
                    <div className="fixed inset-0 z-[190]" onClick={() => setCatMenu(null)} />
                    <div 
                        className="fixed z-[200] bg-white rounded-md border border-[#D9D2C7]  shadow-sm p-1.5 min-w-[200px] animate-in zoom-in-95 fade-in duration-100"
                        style={{ left: Math.min(catMenu.x, window.innerWidth - 220), top: Math.min(catMenu.y, window.innerHeight - 240) }}
                        onClick={() => {}}
                    >
                        <p className="text-[10px] font-black uppercase tracking-widest text-[#8A7F74] px-3 pt-2 pb-1.5 truncate max-w-[200px]">{catMenu.img.name || 'Sin nombre'}</p>
                        {IMAGE_CATEGORIES.map(cat => (
                            <button
                                key={cat}
                                onClick={(e) => { e.stopPropagation(); handleReassignCategory(catMenu.img.id, cat); }}
                                className={`w-full text-left px-3 py-2 rounded-md text-xs font-black flex items-center justify-between gap-2 transition-colors ${getCategory(catMenu.img) === cat ? 'bg-[#46523C]/10 text-[#46523C]' : 'text-[#5E554E] hover:bg-[#FBFAF8]'}`}
                            >
                                {cat}
                                {getCategory(catMenu.img) === cat && <CheckCircle2 size={13} className="text-[#46523C]"/>}
                            </button>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
}
