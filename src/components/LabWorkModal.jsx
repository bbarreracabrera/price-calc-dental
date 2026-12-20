import React, { useState, useEffect } from 'react';
import { X, FlaskConical, Save, DollarSign, UploadCloud, Paperclip, Loader2, Info, Trash2, FileText, Image, File, Package } from 'lucide-react';
import { getLocalDate } from '../constants';
import LabFileGallery from './lab/LabFileGallery';
import { fechaSugerida, fmtPrecio } from './lab/catalog';

// Icono según tipo MIME
function FileIcon({ mimeType, size = 16 }) {
    if (mimeType?.startsWith('image/')) return <Image size={size} className="text-[#46523C]" />;
    if (mimeType === 'application/pdf') return <FileText size={size} className="text-[#5E554E]" />;
    return <File size={size} className="text-[#5E554E]" />;
}

// Formatea bytes a KB/MB
function formatBytes(bytes) {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function LabWorkModal({ 
    newLabWork, setNewLabWork, patientRecords, setModal, clinicOwner,
    labWorks, setLabWorks, supabase, notify,
    catalog = [], 
    financialRecords = [], 
    setFinancialRecords,
    session,
    laboratories = [],
    handleGeneratePDF,
}) {
    // ── T2-1c: LABS ENLAZADOS (clinic_labs activa) + su catálogo ─────
    // La clínica elige (y autocompleta) desde el catálogo del lab con el
    // que tiene enlace ACTIVO. El flujo invitado (directorio config.
    // laboratories) sigue disponible debajo como fallback.
    const [linkedLabs, setLinkedLabs] = useState([]); // [{ admin_email, name, catalog }]

    useEffect(() => {
        if (!clinicOwner) { setLinkedLabs([]); return; }
        let cancelled = false;
        (async () => {
            // 1. Enlaces activos de esta clínica (RLS: admin_email = yo)
            const { data: links, error: linksError } = await supabase
                .from('clinic_labs')
                .select('lab_admin_email, data')
                .eq('admin_email', clinicOwner)
                .is('deleted_at', null);
            if (cancelled) return;
            if (linksError) {
                console.error('[LabWorkModal] error clinic_labs:', linksError.message);
                setLinkedLabs([]);
                return;
            }
            const activos = (links || [])
                .filter(l => l.data?.estado === 'activa')
                .map(l => l.lab_admin_email);
            if (activos.length === 0) { setLinkedLabs([]); return; }
            // 2. Tenant de cada lab enlazado — vía lab_directory (F2/A2):
            // vista SECURITY DEFINER con SOLO columnas comerciales (name,
            // catalog…), nunca labs.data completo (subscription/mp_*).
            const { data: labsRows, error: labsError } = await supabase
                .from('lab_directory')
                .select('admin_email, name, catalog')
                .in('admin_email', activos);
            if (cancelled) return;
            if (labsError) console.error('[LabWorkModal] error labs:', labsError.message);
            setLinkedLabs(labsRows || []);
        })();
        return () => { cancelled = true; };
    }, [clinicOwner, supabase]);

    // Lab enlazado elegido + su catálogo (si tiene)
    const selectedLinkedLab = linkedLabs.find(l => l.name === newLabWork.labName);
    const catalogoLab = selectedLinkedLab?.catalog || [];

    // Aplica un ítem del catálogo: tipo de trabajo + precio sugerido
    // (costo del lab) + fecha prometida sugerida (hoy + duración estimada).
    const aplicarCatalogo = (item) => {
        if (!item) return;
        setNewLabWork({
            ...newLabWork,
            workType: item.nombre || newLabWork.workType,
            expectedDate: fechaSugerida(item.duracion_estimada_dias),
        });
        if (Number(item.precio) > 0) setLabCost(String(item.precio));
    };

    // Estados Financieros
    const [labCost, setLabCost] = useState("");
    const [autoExpense, setAutoExpense] = useState(true); 
    const [patientPrice, setPatientPrice] = useState("");
    const [autoIncome, setAutoIncome] = useState(false); 

    // ── MÚLTIPLES ARCHIVOS ──────────────────────────────────────
    const [uploadedFiles, setUploadedFiles] = useState([]); // [{ path, name, size, mimeType }]

    // Archivos YA PERSISTIDOS en lab_work_files (solo al editar un trabajo existente)
    const [savedFiles, setSavedFiles] = useState([]);
    const [loadingSavedFiles, setLoadingSavedFiles] = useState(false);

    // Cargar archivos persistidos de lab_work_files (RLS: solo la clínica o el lab los ve)
    useEffect(() => {
        if (!newLabWork?.id) { setSavedFiles([]); return; }
        let cancelled = false;
        setLoadingSavedFiles(true);
        supabase
            .from('lab_work_files')
            // Esquema real de la tabla (base_schema.sql): original_name/storage_path/
            // mime_type. Las columnas file_name/file_path/content_type NO existen.
            .select('id, original_name, storage_path, file_size, mime_type, upload_source, created_at')
            .eq('lab_work_id', newLabWork.id)
            .is('deleted_at', null)
            .order('created_at', { ascending: true })
            .then(({ data }) => {
                if (!cancelled) {
                    setSavedFiles(data || []);
                    setLoadingSavedFiles(false);
                }
            });
        return () => { cancelled = true; };
    }, [newLabWork?.id, supabase]);

    // Eliminar archivo ya persistido: soft-delete de la fila + objeto en storage
    // La RLS de lab_work_files limita el borrado a quien subió el archivo o al admin.
    const handleDeleteSavedFile = async (file) => {
        try {
            const { error: dbError } = await supabase
                .from('lab_work_files')
                .update({ deleted_at: new Date().toISOString() })
                .eq('id', file.id);
            if (dbError) throw dbError;

            const { error: storageError } = await supabase.storage.from('lab-work-files').remove([file.storage_path]);
            if (storageError) {
                console.error('No se pudo borrar el objeto del storage:', storageError);
                notify('Archivo ocultado, pero no se pudo borrar del almacenamiento.');
            } else {
                notify('Archivo eliminado.');
            }
            setSavedFiles(prev => prev.filter(f => f.id !== file.id));
        } catch (error) {
            notify(`Error al eliminar: ${error.message}`);
        }
    };
    const [uploading, setUploading] = useState(false);
    const [uploadingIndex, setUploadingIndex] = useState(null);
    const [labNameError, setLabNameError] = useState(false);

    // Campos clínicos
    const [shade, setShade] = useState("");
    const [notes, setNotes] = useState("");

    const inputClass = "w-full p-3.5 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors appearance-none shadow-sm";
    const labelClass = "text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-2 mb-2 block";

    // ── UPLOAD DE UN ARCHIVO ────────────────────────────────────
    const handleFileUpload = async (e) => {
        const files = Array.from(e.target.files);
        if (!files.length) return;

        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            setUploadingIndex(i);
            setUploading(true);
            try {
                // 1. Validar seguridad (Magic Bytes + Extensiones Lab)
                const { validateFileSecurity } = await import('../utils/securityFixes');
                await validateFileSecurity(file, 'lab');

                const fileExt = file.name.split('.').pop().toLowerCase();
                const safeName = `lab_${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
                const filePath = `lab_files/${clinicOwner}/${safeName}`;

                // 2. Subir al bucket privado
                const { error: uploadError } = await supabase.storage
                    .from('lab-work-files') 
                    .upload(filePath, file);

                if (uploadError) throw uploadError;

                // 3. Guardar PATH (nunca URL pública): el bucket es privado y
                // se accede con URLs firmadas temporales.
                setUploadedFiles(prev => [...prev, {
                    path: filePath,
                    name: file.name,
                    size: file.size,
                    mimeType: file.type,
                }]);
                notify(`"${file.name}" adjuntado de forma segura`);
            } catch (error) {
                notify(`Error en "${file.name}": ${error.message}`);
            }
        }
        setUploading(false);
        setUploadingIndex(null);
        // Limpiar input para permitir re-selección del mismo archivo
        e.target.value = '';
    };

    // ── ELIMINAR ARCHIVO DE LA LISTA (antes de guardar) ─────────
    const handleRemoveFile = async (index) => {
        const fileToRemove = uploadedFiles[index];
        try {
            await supabase.storage.from('lab-work-files').remove([fileToRemove.path]);
        } catch { /* Si falla el delete en storage, igual quitamos de la UI */ }
        setUploadedFiles(prev => prev.filter((_, i) => i !== index));
    };

    // ── PDF ORDEN DE LABORATORIO ────────────────────────────────
    // Sale por el pipeline central (generarDocumento): folio, membrete, hash
    // y registro en audit_logs como los demás documentos. El trabajo puede no
    // estar guardado todavía: la orden se arma desde el estado del modal.
    const handleGenerarOrden = async () => {
        // Mismo guard que el guardado: sin laboratorio la orden no tiene
        // destino ni llega al portal del lab.
        if (!newLabWork.labName) {
            setLabNameError(true);
            notify('Selecciona el laboratorio antes de generar la orden.');
            return;
        }
        if (!handleGeneratePDF) return;
        const paciente = newLabWork.patientId ? patientRecords[newLabWork.patientId] : null;
        await handleGeneratePDF('labOrder', {
            paciente,
            trabajo: {
                workType: newLabWork.workType,
                tooth: newLabWork.tooth,
                labName: newLabWork.labName,
                sendDate: newLabWork.sendDate,
                expectedDate: newLabWork.expectedDate,
                shade,
                notes,
            },
        });
    };

    // ── GUARDAR ORDEN ───────────────────────────────────────────
    const handleSave = async () => {
        if (!newLabWork.patientId || !newLabWork.workType || !newLabWork.expectedDate) {
            notify("Completa paciente, tipo de trabajo y fecha de entrega.");
            return;
        }
        // A7: sin labName el insert queda con lab_email null y el trabajo jamás
        // aparece en el portal (useLabData filtra por lab_email). Validación
        // obligatoria con error inline en el campo.
        if (!newLabWork.labName) {
            setLabNameError(true);
            return;
        }
        setLabNameError(false);

        const labId = newLabWork.id || `lab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        let nuevosRegistrosFinancieros = [...financialRecords];
        const autor = session?.user?.email || 'Desconocido';
        
        const selectedLab = laboratories.find(l => l.name === newLabWork.labName);
        // T2-4: si la orden nace desde un lab enlazado (o se elige del grupo
        // "Labs enlazados"), el email viene precargado aunque el lab no esté
        // en el directorio local de la clínica.
        const emailDelLaboratorio = selectedLab?.email || newLabWork.lab_email || null;

        // T2-2: si el tipo de trabajo coincide con un ítem del catálogo del
        // lab enlazado, guardamos el precio sugerido en data.precio para que
        // el dashboard del lab pueda computar su producción del mes.
        const catalogHit = (selectedLinkedLab?.catalog || []).find(c => c.nombre === newLabWork.workType);

        // Compatibilidad legacy: primer archivo en columnas top-level de lab_works
        const firstFile = uploadedFiles[0] || null;

        // Schema híbrido: columnas críticas top-level + resto en data JSONB
        const fullLabData = {
            id: labId,
            lab_email: emailDelLaboratorio,
            admin_email: clinicOwner,
            // Nace 'sent' (enviado por la clínica): el chip 'Recibido por Lab' no debe
            // aparecer al crear, el botón Recibido queda disponible y isLate puede
            // marcar el atraso (LabView: bucket 'sent'). El portal del lab normaliza
            // estados desconocidos ('sent') a 'recibido' en LabDashboard.normalizeStatus.
            status: 'sent',
            // Legacy: mantener file_url / file_name para compatibilidad con JobDetailModal
            file_url: firstFile?.path || null,
            file_name: firstFile?.name || null,
            data: {
                patientId: newLabWork.patientId,
                patientName: newLabWork.patientName,
                workType: newLabWork.workType,
                tooth: newLabWork.tooth,
                labName: newLabWork.labName,
                sendDate: newLabWork.sendDate,
                expectedDate: newLabWork.expectedDate,
                created_by: autor,
                shade,
                notes,
                // Espejo JSONB de status: useClinicData/useLabData priorizan job.data
                status: 'sent',
                file_count: uploadedFiles.length,
                // T2-2: precio del catálogo del lab (si el trabajo coincide con un ítem)
                ...(catalogHit ? { precio: Number(catalogHit.precio) || 0, catalogo_id: catalogHit.id } : {}),
            },
        };

        // 1. Guardar en lab_works
        const { error: labError } = await supabase.from('lab_works').insert([fullLabData]);
        if (labError) { notify("Error al guardar en la nube. Intenta de nuevo."); return; }

        // 2. Registrar cada archivo en lab_work_files (tabla de auditoría y multi-archivo)
        if (uploadedFiles.length > 0) {
            // Esquema real de lab_work_files (base_schema.sql): original_name,
            // storage_path, mime_type y upload_source. Las columnas file_name/
            // file_path/content_type que se usaban antes NO existen en la tabla,
            // así que los adjuntos de la clínica fallaban (y llegaban null al lab).
            const fileRecords = uploadedFiles.map(f => ({
                lab_work_id: labId,
                original_name: f.name,
                storage_path: f.path,
                file_size: f.size,
                mime_type: f.mimeType || 'application/octet-stream',
                upload_source: 'clinic',
                created_by: autor
            }));
            const { error: filesError } = await supabase.from('lab_work_files').insert(fileRecords);
            if (filesError) console.error('Error registrando archivos:', filesError);
        }

        // 3. Transacción Financiera: EGRESO
        if (autoExpense && Number(labCost) > 0 && typeof setFinancialRecords === 'function') {
            const expenseData = {
                id: `exp_${Date.now()}_1`,
                type: 'expense',
                amount: Number(labCost), 
                date: getLocalDate(),
                patientName: newLabWork.patientName || "Laboratorio",
                description: `Costo Lab (${newLabWork.labName || 'Gral'}): ${newLabWork.workType}`,
                created_by: autor 
            };
            const { error: finError1 } = await supabase.from('financials').insert([{ id: expenseData.id, data: expenseData, admin_email: clinicOwner }]);
            if (!finError1) nuevosRegistrosFinancieros.push(expenseData);
        }

        // 4. Transacción Financiera: INGRESO
        if (autoIncome && Number(patientPrice) > 0 && typeof setFinancialRecords === 'function') {
            const incomeData = {
                id: `inc_${Date.now()}_2`,
                type: 'income',
                patientId: newLabWork.patientId,
                patientName: newLabWork.patientName,
                treatment: newLabWork.workType,
                total: Number(patientPrice),
                paid: 0, 
                payments: [],
                date: getLocalDate(),
                created_by: autor 
            };
            const { error: finError2 } = await supabase.from('financials').insert([{ id: incomeData.id, data: incomeData, admin_email: clinicOwner }]);
            if (!finError2) nuevosRegistrosFinancieros.push(incomeData);
        }

        setFinancialRecords(nuevosRegistrosFinancieros);
        const mergedJob = { ...fullLabData, ...(fullLabData.data || {}), id: fullLabData.id, lab_email: fullLabData.lab_email, admin_email: fullLabData.admin_email, status: fullLabData.status };
        setLabWorks([...labWorks, mergedJob]);
        setModal(null);
        notify(`Orden enviada con ${uploadedFiles.length} archivo(s) adjunto(s).`);
    };

    return (
        <div className="fixed inset-0 z-[100] bg-[#241F1B]/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="w-full max-w-3xl bg-white border border-[#D9D2C7]/50 rounded-[3px] shadow-2xl p-8 animate-in zoom-in-95 duration-200 overflow-y-auto max-h-[90vh] custom-scrollbar">
                
                <div className="flex justify-between items-center mb-6 pb-4 border-b border-[#D9D2C7]/50 shrink-0">
                    <div>
                        <h3 className="font-black text-2xl text-[#241F1B] tracking-tight flex items-center gap-2">
                            <FlaskConical className="text-[#D3A9A0]"/> Nueva Orden Técnica
                        </h3>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mt-1">Sincronización con Laboratorio & Finanzas</p>
                    </div>
                    <button onClick={()=>setModal(null)} className="p-2 text-[#5E554E] hover:bg-[#FBFAF8] hover:text-[#241F1B] rounded-[3px] transition-all">
                        <X size={20}/>
                    </button>
                </div>
                
                <div className="space-y-6">
                    {/* Fila 1: Logística de Envío */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                            <label className={labelClass}>1. Paciente</label>
                            <select className={inputClass} value={newLabWork.patientId} onChange={(e) => { const p = Object.values(patientRecords).find(pat => pat.id === e.target.value); if (p) setNewLabWork({...newLabWork, patientId: p.id, patientName: p.personal?.legalName || p.name}); }}>
                                <option value="">Selecciona Paciente...</option>
                                {Object.values(patientRecords).map(p => <option key={p.id} value={p.id}>{p.personal?.legalName || p.name}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className={labelClass}>Laboratorio de Destino</label>
                            <select
                                className={`${inputClass} ${labNameError ? '!border-red-400 ring-4 ring-red-100' : ''}`}
                                value={newLabWork.labName || ""}
                                onChange={e => {
                                    const v = e.target.value;
                                    const linked = linkedLabs.find(l => l.name === v);
                                    setNewLabWork({ ...newLabWork, labName: v, lab_email: linked ? linked.admin_email : null });
                                    if (labNameError) setLabNameError(false);
                                }}
                            >
                                <option value="">Seleccionar laboratorio...</option>
                                {linkedLabs.length > 0 && (
                                    <optgroup label="Labs enlazados (activos)">
                                        {linkedLabs.map(lab => (
                                            <option key={lab.admin_email} value={lab.name || lab.admin_email}>
                                                {lab.name || lab.admin_email}
                                            </option>
                                        ))}
                                    </optgroup>
                                )}
                                {laboratories.length > 0 && (
                                    <optgroup label="Directorio">
                                        {laboratories.map((lab, idx) => <option key={idx} value={lab.name}>{lab.name}</option>)}
                                    </optgroup>
                                )}
                            </select>
                            {labNameError && (
                                <p className="text-[11px] font-black text-red-500 mt-1.5 ml-2">
                                    Selecciona el laboratorio de destino: sin él la orden nunca llega al portal del laboratorio.
                                </p>
                            )}
                        </div>
                    </div>
                    
                    {/* Fila 2: El Trabajo */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                            <label className={labelClass}>2. Tipo de Prótesis/Aparato</label>
                            <input type="text" list="lab-catalog-datalist" placeholder="Ej: Corona Zirconio Oclusal" className={inputClass} value={newLabWork.workType} onChange={e=>setNewLabWork({...newLabWork, workType:e.target.value})}/>
                            {catalogoLab.length > 0 && (
                                <datalist id="lab-catalog-datalist">
                                    {catalogoLab.map(item => <option key={item.id} value={item.nombre} />)}
                                </datalist>
                            )}
                        </div>
                        <div>
                            <label className={labelClass}>Vincular con Mi Catálogo</label>
                            <select className={inputClass} onChange={(e) => { const item = catalog.find(c => c.id === e.target.value); if(item) { setNewLabWork({...newLabWork, workType: item.name || item.data?.name}); setPatientPrice(item.price || item.precio || item.data?.price || ""); } }}>
                                <option value="">Cargar Arancel...</option>
                                {catalog.map(c => <option key={c.id} value={c.id}>{c.name || c.data?.name}</option>)}
                            </select>
                        </div>
                    </div>

                    {/* ── T2-1c: AUTOCOMPLETADO DESDE EL CATÁLOGO DEL LAB ENLAZADO ── */}
                    {catalogoLab.length > 0 && (
                        <div className="p-6 bg-[#46523C]/5 border border-[#46523C]/20 rounded-[3px] space-y-3">
                            <div className="flex items-center gap-2">
                                <Package size={14} className="text-[#46523C]" />
                                <h4 className="text-[11px] font-black uppercase tracking-widest text-[#46523C]">
                                    Catálogo del laboratorio ({catalogoLab.length} trabajo{catalogoLab.length !== 1 ? 's' : ''})
                                </h4>
                            </div>
                            <select
                                className={inputClass}
                                value=""
                                onChange={e => {
                                    const item = catalogoLab.find(c => c.id === e.target.value);
                                    aplicarCatalogo(item);
                                }}
                            >
                                <option value="">Autocompletar desde el catálogo del lab…</option>
                                {catalogoLab.map(item => (
                                    <option key={item.id} value={item.id}>
                                        {item.nombre}{item.material ? ` · ${item.material}` : ''}{Number(item.precio) > 0 ? ` · ${fmtPrecio(item.precio)}` : ''}{item.duracion_estimada_dias ? ` · ${item.duracion_estimada_dias}d` : ''}
                                    </option>
                                ))}
                            </select>
                            <p className="text-[11px] text-[#5E554E] font-bold">
                                Al elegir un trabajo se sugiere el precio del lab y la fecha de entrega estimada; puedes ajustarlos antes de enviar.
                            </p>
                        </div>
                    )}

                    {/* Especificaciones Técnicas */}
                    <div className="p-6 bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] space-y-4">
                        <div className="flex items-center gap-2 mb-2">
                            <Info size={14} className="text-[#D3A9A0]" />
                            <h4 className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Requerimientos Clínicos</h4>
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                            <div className="col-span-1">
                                <label className={labelClass}>Pieza N°</label>
                                <input type="text" placeholder="16" className={`${inputClass}`} value={newLabWork.tooth || ''} onChange={e=>setNewLabWork({...newLabWork, tooth:e.target.value})}/>
                            </div>
                            <div className="col-span-1 md:col-span-3">
                                <label className={labelClass}>Color / Shade</label>
                                <input type="text" placeholder="Ej: A2 / A3.5 / Bleach" className={`${inputClass}`} value={shade} onChange={e=>setShade(e.target.value)}/>
                            </div>
                        </div>
                        <div>
                            <label className={labelClass}>Instrucciones para el Técnico</label>
                            <textarea placeholder="Ej: Dejar póntico en forma de bala, glaseado alto, caracterizar cuello..." className={`${inputClass} resize-none h-24`} value={notes} onChange={e=>setNotes(e.target.value)}/>
                        </div>
                    </div>

                    {/* ── GALERÍA DE ARCHIVOS YA GUARDADOS (solo al editar) ── */}
                    {newLabWork?.id && (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between">
                                <label className={labelClass}>Archivos del Trabajo ({savedFiles.length})</label>
                                <span className="text-[11px] text-[#5E554E] font-bold uppercase tracking-widest">Descargar · Eliminar</span>
                            </div>
                            <LabFileGallery
                                files={savedFiles.map(f => ({
                                    // Esquema real: original_name/storage_path/mime_type
                                    id: f.id,
                                    path: f.storage_path,
                                    name: f.original_name,
                                    size: f.file_size,
                                    mimeType: f.mime_type,
                                }))}
                                loading={loadingSavedFiles}
                                emptyText="Sin archivos"
                                onDelete={handleDeleteSavedFile}
                                onOpen={async (file) => {
                                    // Abrir con URL firmada de 1h del bucket privado.
                                    // NOTA: aquí iría la integración del visor DICOM/STL
                                    // (se hace por separado fuera de esta galería).
                                    const { getSecureUrl } = await import('../utils/securityFixes');
                                    const url = await getSecureUrl('lab-work-files', file.path, 3600);
                                    if (url) window.open(url, '_blank');
                                    else notify('No se pudo generar el acceso seguro al archivo.');
                                }}
                                notify={notify}
                            />
                        </div>
                    )}

                    {/* ── ZONA DE ARCHIVOS MÚLTIPLES ── */}
                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <label className={labelClass}>Archivos Adjuntos ({uploadedFiles.length})</label>
                            <span className="text-[11px] text-[#5E554E] font-bold uppercase tracking-widest">STL · DICOM · ZIP · PDF · Imágenes</span>
                        </div>

                        {/* Zona de drop / click para subir */}
                        <div className="relative bg-[#FBFAF8] border-2 border-dashed border-[#D9D2C7] rounded-[3px] p-5 text-center transition-all hover:border-[#46523C]/50">
                            <input
                                type="file"
                                accept=".dcm,.stl,.pli,.zip,.pdf,.jpg,.jpeg,.png,.webp"
                                multiple
                                onChange={handleFileUpload}
                                disabled={uploading}
                                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
                                title="Clic para adjuntar archivos"
                            />
                            <div className="flex flex-col items-center justify-center gap-2 pointer-events-none">
                                {uploading ? (
                                    <>
                                        <Loader2 className="animate-spin text-[#D3A9A0]" size={28} />
                                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Subiendo archivo {uploadingIndex != null ? uploadingIndex + 1 : ''}...</p>
                                    </>
                                ) : (
                                    <>
                                        <UploadCloud size={28} className="text-[#D3A9A0]"/>
                                        <p className="text-sm font-black text-[#241F1B]">Clic para adjuntar archivos</p>
                                        <p className="text-[11px] text-[#5E554E] font-bold">Puedes seleccionar múltiples archivos a la vez</p>
                                    </>
                                )}
                            </div>
                        </div>

                        {/* Galería de archivos subidos */}
                        {uploadedFiles.length > 0 && (
                            <div className="space-y-2">
                                {uploadedFiles.map((f, idx) => (
                                    <div key={idx} className="flex items-center gap-3 p-3 bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px]">
                                        <div className="p-2 bg-white rounded-[3px] border border-[#D9D2C7] shrink-0">
                                            <FileIcon mimeType={f.mimeType} size={16} />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-xs font-black text-[#241F1B] truncate">{f.name}</p>
                                            <p className="text-[11px] text-[#5E554E] font-bold uppercase tracking-widest">{formatBytes(f.size)} · Almacenado de forma segura</p>
                                        </div>
                                        <button
                                            onClick={() => handleRemoveFile(idx)}
                                            className="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-[3px] transition-colors shrink-0"
                                            title="Eliminar archivo"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                    
                    {/* Fechas */}
                    <div className="grid grid-cols-2 gap-4 border-b border-[#D9D2C7]/50 pb-5">
                        <div>
                            <label className={labelClass}>Fecha de Envío</label>
                            <input type="date" className={inputClass} value={newLabWork.sendDate} onChange={e=>setNewLabWork({...newLabWork, sendDate:e.target.value})}/>
                        </div>
                        <div>
                            <label className={labelClass}>Llegada Esperada</label>
                            <input type="date" className={inputClass} value={newLabWork.expectedDate} onChange={e=>setNewLabWork({...newLabWork, expectedDate:e.target.value})}/>
                        </div>
                    </div>
                   
                    {/* Zona Financiera */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="p-4 bg-[#D9A86C]/5 border border-[#D9A86C]/25 rounded-[3px]">
                            <label className="text-[11px] font-black uppercase tracking-widest text-[#9A6E2C]/80 ml-1 mb-2 block">Costo Lab (Egreso)</label>
                            <div className="relative mb-4">
                                <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9A6E2C]/50" size={16}/>
                                <input type="number" placeholder="0" className={`w-full p-3 pl-9 rounded-[3px] bg-white border border-[#D9A86C]/30 outline-none font-bold text-[#5E554E] focus:border-[#D9A86C] text-sm`} value={labCost} onChange={e=>setLabCost(e.target.value)} />
                            </div>
                            <div className={`flex items-center gap-2 cursor-pointer transition-opacity ${autoExpense && Number(labCost) > 0 ? 'opacity-100' : 'opacity-50'}`} onClick={() => setAutoExpense(!autoExpense)}>
                                <div className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${autoExpense ? 'bg-[#D9A86C] border-[#D9A86C]' : 'bg-white border-[#D9A86C]/40'}`}>
                                    {autoExpense && <div className="w-1.5 h-1.5 bg-white rounded-[1px]" />}
                                </div>
                                <p className="text-[11px] font-black uppercase text-[#9A6E2C]">Registrar como Gasto</p>
                            </div>
                        </div>

                        <div className="p-4 bg-[#46523C]/5 border border-[#46523C]/20 rounded-[3px]">
                            <label className="text-[11px] font-black uppercase tracking-widest text-[#46523C]/60 ml-1 mb-2 block">Venta Paciente (Ingreso)</label>
                            <div className="relative mb-4">
                                <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 text-[#46523C]/40" size={16}/>
                                <input type="number" placeholder="0" className={`w-full p-3 pl-9 rounded-[3px] bg-white border border-[#46523C]/20 outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 text-sm`} value={patientPrice} onChange={e=>setPatientPrice(e.target.value)} />
                            </div>
                            <div className={`flex items-center gap-2 cursor-pointer transition-opacity ${autoIncome && Number(patientPrice) > 0 ? 'opacity-100' : 'opacity-50'}`} onClick={() => setAutoIncome(!autoIncome)}>
                                <div className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${autoIncome ? 'bg-[#46523C] border-[#46523C]' : 'bg-white border-[#D9D2C7]'}`}>
                                    {autoIncome && <div className="w-1.5 h-1.5 bg-white rounded-[1px]" />}
                                </div>
                                <p className="text-[11px] font-black uppercase text-[#241F1B]">Generar Deuda al Paciente</p>
                            </div>
                        </div>
                    </div>

                    <div className="flex gap-3 mt-2">
                        <button
                            className="px-5 py-4 rounded-[3px] font-black text-[11px] uppercase tracking-widest text-[#241F1B] bg-white border border-[#D9D2C7] hover:border-[#46523C] hover:bg-[#46523C]/5 shadow-sm active:scale-95 transition-all flex items-center justify-center gap-2"
                            onClick={handleGenerarOrden}
                            title="Generar la orden en PDF (folio y trazabilidad) para imprimir o enviar al laboratorio"
                        >
                            <FileText size={16}/>
                            PDF ORDEN
                        </button>
                        <button
                            className="flex-1 py-4 rounded-[3px] font-black text-[11px] uppercase tracking-widest text-white bg-[#241F1B] hover:bg-black shadow-xl shadow-[#241F1B]/20 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                            onClick={handleSave}
                            disabled={uploading}
                        >
                            <Save size={16}/>
                            ENVIAR ORDEN TÉCNICA
                            {uploadedFiles.length > 0 && <span className="ml-1 px-2 py-0.5 bg-white/20 rounded-full text-[11px]">{uploadedFiles.length} archivo(s)</span>}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
