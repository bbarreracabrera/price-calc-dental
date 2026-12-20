import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Mail, Phone, MapPin, MessageCircle, User, Briefcase, FileText, HeartPulse, Save, CheckCircle2, Download } from 'lucide-react';
import { InputField } from './UIComponents';
import { formatRUT } from '../constants';
import { validateRUT } from '../utils/rutValidator';
import { supabase } from '../supabase';

export default function PatientPersonalTab({ 
    getPatient, selectedPatientId, savePatientData, sendWhatsApp, config 
}) {
    const patient = getPatient(selectedPatientId);
    const personal = patient.personal || {};

    // ESTADO LOCAL: Permite escribir a la velocidad de la luz sin lag
    const [localData, setLocalData] = useState({
        legalName: personal.legalName || '',
        rut: personal.rut || '',
        birthDate: personal.birthDate || '',
        occupation: personal.occupation || '',
        email: personal.email || '',
        phone: personal.phone || '',
        address: personal.address || '',
        city: personal.city || '',
        commune: personal.commune || '',
        convention: personal.convention || '',
        guardian: personal.guardian || ''
    });

    const [saveStatus, setSaveStatus] = useState('idle'); // idle, saving, saved
    const [rutError, setRutError] = useState('');
    const saveTimeoutRef = useRef(null);
    const localDataRef = useRef(localData);
    const hasUnsavedChanges = useRef(false);
    const patientRef = useRef(patient);

    useEffect(() => { localDataRef.current = localData; }, [localData]);
    useEffect(() => { patientRef.current = patient; }, [patient]);

    useEffect(() => {
        const handleBeforeUnload = (e) => {
            if (hasUnsavedChanges.current) {
                e.preventDefault();
                e.returnValue = 'Tienes cambios sin guardar. ¿Salir igual?';
            }
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, []);

    // SINCRONIZACIÓN: Si cambiamos de paciente en el menú, actualizamos los datos locales
    useEffect(() => {
        // Diferido un tick: evita el setState síncrono dentro del efecto
        // (cascada de renders) manteniendo el mismo resultado tras el montaje
        // y al cambiar de paciente.
        const timer = setTimeout(() => {
            if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
            setLocalData({
                legalName: patient.personal?.legalName || '',
                rut: patient.personal?.rut || '',
                birthDate: patient.personal?.birthDate || '',
                occupation: patient.personal?.occupation || '',
                email: patient.personal?.email || '',
                phone: patient.personal?.phone || '',
                address: patient.personal?.address || '',
                city: patient.personal?.city || '',
                commune: patient.personal?.commune || '',
                convention: patient.personal?.convention || '',
                guardian: patient.personal?.guardian || ''
            });
            setSaveStatus('idle');
        }, 0);
        return () => clearTimeout(timer);
    }, [selectedPatientId, patient.personal]);

    // CAMBIO LOCAL: Actualiza pantalla y programa guardado con debounce
    const handleChange = useCallback((field, value) => {
        setLocalData(prev => {
            const next = { ...prev, [field]: value };
            localDataRef.current = next;

            hasUnsavedChanges.current = true;
            if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
            setSaveStatus('saving');
            saveTimeoutRef.current = setTimeout(() => {
                // Lee el patient MÁS reciente al momento del save para no pisar
                // cambios que otro tab haya hecho en el ínterin
                const current = patientRef.current;
                savePatientData(selectedPatientId, {
                    ...current,
                    personal: { ...current.personal, ...localDataRef.current }
                }, { skipLog: true });
                hasUnsavedChanges.current = false;
                setSaveStatus('saved');
                setTimeout(() => setSaveStatus('idle'), 3000);
            }, 500);

            return next;
        });
    }, [selectedPatientId, savePatientData]);

    // C3: export ARCO de datos del paciente (Ley 19.628 acceso; 21.719
    // portabilidad desde 2027). La reunión del dato la hace la Edge
    // Function patient-data-export (valida tenant/paciente y registra el
    // ejercicio en audit_logs); acá solo se descarga el JSON.
    const [arcoStatus, setArcoStatus] = useState('idle');
    const handleArcoExport = async () => {
        setArcoStatus('exporting');
        try {
            const { data, error } = await supabase.functions.invoke('patient-data-export', {
                body: { patient_id: selectedPatientId },
            });
            if (error || !data) throw error || new Error('sin datos de exportación');
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `arco_${selectedPatientId}_${new Date().toISOString().slice(0, 10)}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            setArcoStatus('done');
        } catch {
            setArcoStatus('error');
        }
    };

    return (
        <div className="space-y-10 animate-in fade-in max-w-5xl mx-auto py-4">
            
            {/* --- BARRA DE ESTADO DE GUARDADO --- */}
            <div className="flex justify-end h-6 -mb-6">
                {saveStatus === 'saving' && <span className="text-[11px] font-bold text-[#9A6E2C] uppercase tracking-widest flex items-center gap-1 animate-pulse"><Save size={14}/> Guardando...</span>}
                {saveStatus === 'saved' && <span className="text-[11px] font-bold text-[#5F7A61] uppercase tracking-widest flex items-center gap-1"><CheckCircle2 size={14}/> Sincronizado</span>}
            </div>

            {/* --- EXPORTACIÓN ARCO (C3) --- */}
            <section>
                <h3 className="text-[11px] font-black text-[#5E554E] uppercase tracking-[0.2em] border-b border-[#D9D2C7]/50 pb-2 mb-4">
                    Datos del Paciente (ARCO)
                </h3>
                <p className="text-xs font-bold text-[#8A7F74] mb-4 max-w-2xl">
                    Descarga en JSON de todo el dato del paciente registrado en la plataforma: ficha, consentimientos, citas,
                    movimientos financieros, trabajos de laboratorio y listado de archivos. El ejercicio del derecho queda
                    registrado en la pista de auditoría. Texto legal definitivo pendiente de redline del abogado.
                </p>
                <div className="flex items-center gap-3">
                    <button
                        onClick={handleArcoExport}
                        disabled={arcoStatus === 'exporting'}
                        className="flex items-center gap-2 px-4 py-2 bg-white border border-[#D9D2C7] text-[#241F1B] font-black text-xs rounded-md hover:border-[#46523C] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        <Download size={14}/>
                        {arcoStatus === 'exporting' ? 'Generando export…' : 'Exportar datos (ARCO)'}
                    </button>
                    {arcoStatus === 'done' && <span className="text-[11px] font-bold text-[#5F7A61] uppercase tracking-widest flex items-center gap-1"><CheckCircle2 size={14}/> Exportado</span>}
                    {arcoStatus === 'error' && <span className="text-[11px] font-bold text-[#9A3C3C] uppercase tracking-widest">No se pudo exportar; reintenta</span>}
                </div>
            </section>

            {/* --- SECCIÓN: IDENTIFICACIÓN --- */}
            <section>
                <h3 className="text-[11px] font-black text-[#5E554E] uppercase tracking-[0.2em] border-b border-[#D9D2C7]/50 pb-2 mb-6">
                    Identificación del Paciente
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <InputField 
                        icon={User}
                        label="Nombre Completo" 
                        value={localData.legalName} 
                        onChange={e => handleChange('legalName', e.target.value)}                     />
                    <div>
                        <InputField
                            icon={FileText}
                            label="RUT / DNI"
                            value={localData.rut}
                            onChange={e => {
                                handleChange('rut', formatRUT(e.target.value));
                                setRutError('');
                            }}
                            onBlur={e => {
                                const val = e.target.value.trim();
                                if (!val) { setRutError(''); return; }
                                if (!validateRUT(val)) {
                                    setRutError('RUT posiblemente inválido (dígito verificador no coincide).');
                                } else {
                                    setRutError('');
                                }
                            }}
                            className={rutError ? 'border-[#D9A86C]' : ''}
                        />
                        {rutError && (
                            <p className="text-[11px] font-bold text-[#9A6E2C] mt-1 ml-1">{rutError}</p>
                        )}
                    </div>
                    <InputField 
                        label="Fecha de Nacimiento" 
                        type="date" 
                        value={localData.birthDate} 
                        onChange={e => handleChange('birthDate', e.target.value)}                     />
                    <InputField 
                        icon={Briefcase}
                        label="Ocupación" 
                        value={localData.occupation} 
                        onChange={e => handleChange('occupation', e.target.value)}                     />
                </div>
            </section>

            {/* --- SECCIÓN: CONTACTO --- */}
            <section>
                <h3 className="text-[11px] font-black text-[#5E554E] uppercase tracking-[0.2em] border-b border-[#D9D2C7]/50 pb-2 mb-6">
                    Información de Contacto
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <InputField 
                        icon={Mail} 
                        label="Correo Electrónico" 
                        value={localData.email} 
                        onChange={e => handleChange('email', e.target.value)}                     />
                    <div className="flex items-end gap-3">
                        <div className="flex-1">
                            <InputField 
                                icon={Phone} 
                                label="Teléfono Móvil" 
                                value={localData.phone} 
                                onChange={e => handleChange('phone', e.target.value)}
                            />
                        </div>
                        {/* Botón WhatsApp Estilo Boutique con Variables */}
                        {localData.phone && (
                            <button 
                                onClick={() => {
                                    // 1. Extraemos los nombres reales
                                    const clinicName = config?.name || 'la clínica';
                                    const patientName = localData.legalName.split(' ')[0] || 'paciente';
                                    
                                    // 2. Traemos la plantilla desde la configuración
                                    let message = config?.wpGreeting || `Hola {paciente}, nos comunicamos de {clinica}...`;
                                    
                                    // 3. Magia: Reemplazamos las variables por los datos reales
                                    message = message.replace(/{paciente}/g, patientName).replace(/{clinica}/g, clinicName);
                                    
                                    // 4. Enviamos a la función constructora de la URL
                                    sendWhatsApp(localData.phone, message);
                                }} 
                                className="h-[52px] px-5 bg-[#46523C]/10 text-[#46523C] border border-[#46523C]/20 rounded-md hover:bg-[#46523C] hover:text-white transition-all flex items-center justify-center shadow-sm group"
                                title="Contactar por WhatsApp"
                            >
                                <MessageCircle size={22} className="group-hover:scale-110 transition-transform"/>
                            </button>
                        )}
                    </div>
                </div>
            </section>

            {/* --- SECCIÓN: UBICACIÓN --- */}
            <section>
                <h3 className="text-[11px] font-black text-[#5E554E] uppercase tracking-[0.2em] border-b border-[#D9D2C7]/50 pb-2 mb-6">
                    Ubicación y Residencia
                </h3>
                <div className="space-y-5">
                    <InputField 
                        icon={MapPin} 
                        label="Dirección Completa" 
                        value={localData.address} 
                        onChange={e => handleChange('address', e.target.value)}                     />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        <InputField 
                            label="Ciudad" 
                            value={localData.city} 
                            onChange={e => handleChange('city', e.target.value)}
                        />
                        <InputField 
                            label="Comuna / Distrito" 
                            value={localData.commune} 
                            onChange={e => handleChange('commune', e.target.value)}
                        />
                    </div>
                </div>
            </section>

            {/* --- SECCIÓN: ADMINISTRACIÓN --- */}
            <section>
                <h3 className="text-[11px] font-black text-[#5E554E] uppercase tracking-[0.2em] border-b border-[#D9D2C7]/50 pb-2 mb-6">
                    Datos Administrativos
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <InputField 
                        icon={HeartPulse}
                        label="Previsión Médica / Seguro" 
                        value={localData.convention} 
                        onChange={e => handleChange('convention', e.target.value)}                     />
                    <InputField 
                        icon={User}
                        label="Apoderado (En caso de menores)" 
                        value={localData.guardian} 
                        onChange={e => handleChange('guardian', e.target.value)}                     />
                </div>
            </section>
            
        </div>
    );
}
