import React, { useState } from 'react';
import { FileSignature, Printer, FileText, CheckCircle2, FileX, PenTool, ShieldCheck } from 'lucide-react';
import { SignaturePad } from './UIComponents';
import { CONSENT_TEMPLATES } from '../constants';
import { getCommunicationPrefs, DEFAULT_COMMUNICATION_PREFS } from '../utils/communicationPrefs';
import { supabase } from '../supabase';

export default function PatientConsentTab({
    getPatient, selectedPatientId, savePatientData,
    modal, setModal, consentTemplate, setConsentTemplate,
    consentText, setConsentText, generatePDF, session, notify
}) {
    const patient = getPatient(selectedPatientId);
    const signedConsents = patient?.consents || [];
    const commPrefs = getCommunicationPrefs(patient);
    const [hasSignature, setHasSignature] = useState(false);
    const [isSigning, setIsSigning] = useState(false);

    // C4: representante legal de menores. Mapeo legal corregido contra la
    // GUIA-REVISION-ABOGADO (§1.3, §2.3): hoy (Ley 20.584 art. 14) el
    // consentimiento en salud de un menor lo otorgan sus padres o su
    // representante legal; para el dato personal, el art. 16 quáter NO es
    // texto vigente de la Ley 19.628: lo introduce la Ley 21.719 y rige
    // desde el 15-10-2027 (menores de 14: representante; adolescentes de
    // 14-17 consienten como adultos, salvo datos sensibles de menores de
    // 16, que requieren autorización del representante). El umbral <18 de
    // esta UI es más conservador que el de la ley nueva (16): decisión
    // pendiente del abogado (ver docs/CAMBIOS-CUMPLIMIENTO.md).
    const [manualMinor, setManualMinor] = useState(false);
    const [representative, setRepresentative] = useState({ nombre: '', rut: '', relacion: '', verificado: false });

    const calcularEdad = (fecha) => {
        if (!fecha) return null;
        const bd = new Date(fecha);
        if (isNaN(bd.getTime())) return null;
        const hoy = new Date();
        let edad = hoy.getFullYear() - bd.getFullYear();
        const m = hoy.getMonth() - bd.getMonth();
        if (m < 0 || (m === 0 && hoy.getDate() < bd.getDate())) edad--;
        return edad;
    };
    const edadPaciente = calcularEdad(patient?.personal?.birthDate);
    const esMenor = edadPaciente !== null && edadPaciente < 18;
    const requiresRepresentative = esMenor || manualMinor;
    const repCompleto = !requiresRepresentative || (
        representative.nombre.trim() !== '' &&
        representative.rut.trim() !== '' &&
        representative.relacion.trim() !== '' &&
        representative.verificado === true
    );

    const handleSignConsent = async () => {
        setIsSigning(true);
        try {
            const signatureData = SignaturePad.getSignature?.();

            if (!hasSignature || !signatureData) {
                if (notify) notify('Por favor firma antes de continuar');
                return;
            }

            const textToHash = consentText + signatureData;
            const encoder = new TextEncoder();
            const hashBuffer = await crypto.subtle.digest('SHA-256', encoder.encode(textToHash));
            const hashHex = Array.from(new Uint8Array(hashBuffer))
                .map(b => b.toString(16).padStart(2, '0')).join('');

            // IP server-side SIN terceros: la captura la Edge Function
            // consent-register desde los encabezados del request (Ley
            // 19.628). El navegador ya no consulta servicios externos de
            // IP. Si la función falla, el registro no se guarda (igual que
            // hoy: fail-closed; nunca un consentimiento sin registro).
            const newConsent = {
                id: `consent_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                type: CONSENT_TEMPLATES[consentTemplate]?.title || consentTemplate,
                text: consentText,
                signature: signatureData,
                date: new Date().toLocaleDateString('es-CL'),
                signed_at: new Date().toISOString(),
                signed_by: patient?.personal?.legalName || 'Paciente',
                patient_rut: patient?.personal?.rut || '',
                ip_address: null,
                user_agent: navigator.userAgent.substring(0, 200),
                ip_source: 'server_edge',
                hash: hashHex.substring(0, 32),
                full_hash: hashHex,
                clinic_email: session?.user?.email || '',
                representative: requiresRepresentative ? { ...representative, verificado: true } : null,
            };

            // Firma contra la Edge Function: valida tenant/paciente y llama
            // la RPC server-side con la IP real del request (sin terceros).
            let serverConsentId = null;
            try {
                const { data: reg, error: consentError } = await supabase.functions.invoke('consent-register', {
                    body: {
                        patient_id: selectedPatientId,
                        type: newConsent.type,
                        text: consentText,
                        full_hash: hashHex,
                        signature: signatureData,
                        client_signed_at: newConsent.signed_at,
                        ...(requiresRepresentative ? {
                            representative: {
                                nombre: representative.nombre.trim(),
                                rut: representative.rut.trim(),
                                relacion: representative.relacion.trim(),
                                verificado: true,
                            },
                        } : {}),
                    },
                });
                if (consentError || !reg?.consent_id) throw consentError || new Error('sin id de registro');
                serverConsentId = reg.consent_id;
            } catch {
                if (notify) notify('No se pudo registrar el consentimiento en el servidor. No se guardó; reintenta.', 'error');
                return;
            }

            newConsent.server_record_id = serverConsentId;
            savePatientData(selectedPatientId, {
                ...patient,
                consents: [newConsent, ...signedConsents],
            });

            setHasSignature(false);
            if (notify) notify('Consentimiento firmado y guardado con registro en servidor');
            setModal(null);
        } finally {
            setIsSigning(false);
        }
    };

    const setCommPref = (key, value) => {
        savePatientData(selectedPatientId, {
            ...patient,
            communicationPrefs: {
                ...commPrefs,
                [key]: value,
                updatedAt: new Date().toISOString(),
                source: 'patient_consent_tab',
            },
        });
        notify?.(value ? 'Autorización de comunicación registrada' : 'Preferencia de comunicación desactivada');
    };

    return (
        <div className="space-y-8 animate-in fade-in max-w-4xl mx-auto pb-10">

            {/* --- ENCABEZADO --- */}
            <div className="border-b border-[#D9D2C7]/50 pb-6">
                <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Documentos</p>
                <h2 className="text-4xl font-black text-[#241F1B] tracking-tighter mt-1">Consentimientos informados</h2>
                <p className="text-xs font-bold text-[#8A7F74] mt-2">Documentación legal y firmas, Ley 19.799.</p>
            </div>

            {modal !== 'sign' && (
                <div className="rounded-[3px] border border-[#D9D2C7]/70 bg-white p-6">
                    <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Comunicaciones</p>
                    <h3 className="font-black text-xl text-[#241F1B] mt-1">Autorizaciones de contacto</h3>
                    <p className="text-xs font-bold text-[#8A7F74] mt-2 max-w-2xl">
                        No vienen marcadas. Marca solo lo que el paciente autorizó expresamente; puedes pedirle que revoque en cualquier momento.
                        Los recordatorios de cita y el marketing (recall, promociones) son autorizaciones separadas. Sin autorización, el envío automático se bloquea.
                    </p>
                    <div className="mt-5 grid gap-3 sm:grid-cols-3">
                        {[
                            ['emailReminders', 'Recordatorios de cita por email'],
                            ['marketingWhatsApp', 'Marketing / recall por WhatsApp'],
                            ['marketingEmail', 'Marketing por email'],
                        ].map(([key, label]) => (
                            <label key={key} className="flex items-start gap-3 rounded-[3px] border border-[#D9D2C7]/70 bg-[#FBFAF8] p-4 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={commPrefs[key] === true}
                                    onChange={(e) => setCommPref(key, e.target.checked)}
                                    className="mt-0.5 h-4 w-4 accent-[#46523C]"
                                />
                                <span className="text-xs font-bold text-[#241F1B] leading-snug">{label}</span>
                            </label>
                        ))}
                    </div>
                    <p className="text-[11px] font-bold text-[#8A7F74] mt-3">
                        Registro: {commPrefs.updatedAt ? new Date(commPrefs.updatedAt).toLocaleString('es-CL') : 'sin registro'} · fuente: {commPrefs.source || 'sin especificar'}.
                        El envío de marketing masivo por email y el link de baja en recordatorios aún están pendientes.
                    </p>
                </div>
            )}

            {/* --- ÁREA PRINCIPAL --- */}
            {modal === 'sign' ? (
                <div className="space-y-6 animate-in slide-in-from-bottom-2">
                    <div className="flex justify-between items-center">
                        <h3 className="font-black text-xl text-[#241F1B]">{CONSENT_TEMPLATES[consentTemplate]?.title}</h3>
                        <button onClick={() => setModal(null)} className="px-4 py-2 bg-[#FBFAF8] text-[#5E554E] hover:text-[#241F1B] border border-[#D9D2C7]/50 rounded-md text-[11px] font-bold uppercase tracking-widest transition-colors">
                            Cancelar
                        </button>
                    </div>

                    {/* Texto del Consentimiento */}
                    <div className="bg-[#FBFAF8] border border-[#D9D2C7]/60 rounded-md p-6 shadow-inner focus-within:border-[#46523C]/30 transition-colors">
                        <textarea
                            className="w-full h-64 bg-transparent text-sm leading-relaxed outline-none resize-none text-[#241F1B] font-medium custom-scrollbar pr-4"
                            value={consentText}
                            onChange={(e) => setConsentText(e.target.value)}
                            placeholder="Redacte o ajuste el consentimiento aquí..."
                        />
                    </div>

                    {/* Representante legal de menores (Ley 20.584 art. 14; Ley 21.719 art. 16 quáter, rige 15-10-2027). */}
                    <div className="bg-[#FBFAF8] border border-[#D9D2C7]/60 rounded-md p-6 shadow-sm">
                        <div className="flex flex-wrap justify-between items-center gap-3 mb-3">
                            <h4 className="text-[11px] font-black uppercase tracking-widest text-[#46523C] flex items-center gap-2">
                                <ShieldCheck size={14}/> Representante legal (menores)
                            </h4>
                            {!esMenor && (
                                <label className="flex items-center gap-2 text-[11px] font-bold text-[#5E554E] cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={manualMinor}
                                        onChange={(e) => setManualMinor(e.target.checked)}
                                        className="h-4 w-4 accent-[#46523C]"
                                    />
                                    Paciente menor de edad / incapaz (marcar manualmente)
                                </label>
                            )}
                        </div>
                        {esMenor && (
                            <p className="text-[11px] font-bold text-[#9A6E2C] mb-2">
                                Detectado por fecha de nacimiento (edad: {edadPaciente} años). El consentimiento debe firmarlo su representante legal.
                            </p>
                        )}
                        {requiresRepresentative && (
                            <div className="space-y-3">
                                <div className="grid gap-3 sm:grid-cols-3">
                                    <input
                                        value={representative.nombre}
                                        onChange={(e) => setRepresentative({ ...representative, nombre: e.target.value })}
                                        placeholder="Nombre completo del representante"
                                        className="px-3 py-2 border border-[#D9D2C7] rounded-md text-sm bg-white focus:outline-none focus:border-[#46523C]"
                                    />
                                    <input
                                        value={representative.rut}
                                        onChange={(e) => setRepresentative({ ...representative, rut: e.target.value })}
                                        placeholder="RUT del representante"
                                        className="px-3 py-2 border border-[#D9D2C7] rounded-md text-sm bg-white focus:outline-none focus:border-[#46523C]"
                                    />
                                    <select
                                        value={representative.relacion}
                                        onChange={(e) => setRepresentative({ ...representative, relacion: e.target.value })}
                                        className="px-3 py-2 border border-[#D9D2C7] rounded-md text-sm bg-white focus:outline-none focus:border-[#46523C]"
                                    >
                                        <option value="">Relación con el paciente…</option>
                                        {['Madre', 'Padre', 'Tutor legal', 'Cuidador', 'Otro'].map((r) => (
                                            <option key={r} value={r}>{r}</option>
                                        ))}
                                    </select>
                                </div>
                                <label className="flex items-start gap-2 text-[11px] font-bold text-[#5E554E] cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={representative.verificado}
                                        onChange={(e) => setRepresentative({ ...representative, verificado: e.target.checked })}
                                        className="mt-0.5 h-4 w-4 accent-[#46523C]"
                                    />
                                    Verifiqué la identidad y el parentesco del representante (sin esta casilla no se puede firmar).
                                </label>
                            </div>
                        )}
                    </div>

                    {/* Pad de Firma */}
                    <div className="bg-white border border-[#D9D2C7]/60 rounded-md p-6 shadow-sm">
                        <div className="mb-4">
                            <h4 className="text-[11px] font-black uppercase tracking-widest text-[#46523C] flex items-center gap-2">
                                <PenTool size={14}/> Firma del Paciente / Apoderado
                            </h4>
                            <p className="text-[11px] text-[#5E554E] font-medium mt-1">Por favor, firme dentro del recuadro utilizando el cursor o su dedo.</p>
                        </div>

                        <SignaturePad onSignatureChange={setHasSignature} />

                        <div className="flex gap-3 mt-5">
                            <button
                                onClick={handleSignConsent}
                                disabled={isSigning || !hasSignature || !repCompleto}
                                className="flex-1 py-3.5 bg-[#46523C] hover:bg-[#36402F] text-white font-black text-sm rounded-md transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-sm flex items-center justify-center gap-2"
                            >
                                {isSigning ? (
                                    <><span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />Guardando firma...</>
                                ) : 'Confirmar y guardar firma'}
                            </button>
                            <button
                                onClick={() => setModal(null)}
                                className="px-6 py-3.5 bg-[#FBFAF8] border border-[#D9D2C7] text-[#241F1B] font-black text-sm rounded-md hover:bg-[#D9D2C7]/30 transition-colors"
                            >
                                Cancelar
                            </button>
                        </div>
                    </div>
                </div>
            ) : (
                // Modo selección de plantilla
                <div className="space-y-6">
                    <h3 className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] border-b border-[#D9D2C7]/50 pb-2">
                        Plantillas Disponibles
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
                        {Object.entries(CONSENT_TEMPLATES).map(([key, tpl]) => (
                            <button
                                key={key}
                                onClick={() => { setConsentTemplate(key); setConsentText(tpl.text); setModal('sign'); }}
                                className="group flex flex-col items-center justify-center p-8 bg-white border border-[#D9D2C7]/60 hover:border-[#46523C] rounded-md transition-all shadow-sm hover:shadow-sm text-center"
                            >
                                <div className="w-14 h-14 bg-[#FBFAF8] rounded-md flex items-center justify-center group-hover:bg-[#46523C]/10 group-hover:scale-110 transition-all duration-300 border border-[#D9D2C7]/50 mb-4">
                                    <FileText className="text-[#5E554E] group-hover:text-[#46523C] transition-colors" size={24}/>
                                </div>
                                <span className="font-black text-sm text-[#241F1B] group-hover:text-[#46523C] transition-colors line-clamp-2">
                                    {tpl.title}
                                </span>
                                <span className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest mt-2">Crear Nuevo</span>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* --- ARCHIVO DE CONSENTIMIENTOS FIRMADOS --- */}
            {modal !== 'sign' && (
                <div className="pt-8">
                    <h3 className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] border-b border-[#D9D2C7]/50 pb-2 mb-6 flex items-center gap-2">
                        <CheckCircle2 size={14}/> Archivo Legal (Firmados)
                    </h3>
                    <p className="mb-5 -mt-2 text-[11px] font-bold leading-relaxed text-[#8A7F74]">
                        “Registro con hash” significa que el navegador calculó un SHA-256 del texto y la firma en el momento de firmar.
                        No acredita autenticidad por sí mismo ni sustituye una firma electrónica avanzada: el hash se calcula en el navegador y, al firmar, se guarda además una copia append-only en el servidor con sello de tiempo (signed_at).
                        Antes de usar estos consentimientos como prueba legal se requiere revisión del abogado y endurecer el registro.
                    </p>

                    {signedConsents.length === 0 ? (
                        <div className="text-center py-16 border border-dashed border-[#D9D2C7] bg-[#FBFAF8]/50 rounded-[3px] flex flex-col items-center gap-4">
                            <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center border border-[#D9D2C7]/50 text-[#8A7F74]">
                                <FileX size={28} strokeWidth={1.5}/>
                            </div>
                            <p className="text-sm font-black text-[#241F1B]">No hay consentimientos firmados para este paciente.</p>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {signedConsents.map((c, i) => (
                                <div key={c.id || i} className="bg-white border border-[#D9D2C7]/60 rounded-md p-5 shadow-sm">
                                    <div className="flex justify-between items-start mb-3">
                                        <div className="flex items-start gap-4">
                                            <div className="p-2.5 bg-[#FBFAF8] rounded-md text-[#5E554E] shrink-0">
                                                <FileSignature size={20}/>
                                            </div>
                                            <div>
                                                <p className="font-black text-sm text-[#241F1B]">{c.type}</p>
                                                <p className="text-[11px] font-bold text-[#5E554E] mt-0.5">
                                                    Firmado el {c.signed_at
                                                        ? new Date(c.signed_at).toLocaleString('es-CL')
                                                        : (c.date || '—')}
                                                </p>
                                            </div>
                                        </div>
                                        {c.hash && (
                                            <div className="flex items-center gap-1.5 text-amber-800 text-[11px] font-black bg-amber-50 px-2.5 py-1 rounded-[3px] border border-amber-300 shrink-0" title="El hash se calcula en el navegador sobre texto y firma; no es firma electrónica avanzada ni prueba de autenticidad.">
                                                <ShieldCheck size={11}/> Registro con hash (no verificado)
                                            </div>
                                        )}
                                    </div>

                                    {c.hash && (
                                        <p className="text-[11px] font-mono text-[#8A7F74] mb-3 bg-[#FBFAF8] px-3 py-1.5 rounded-md border border-[#D9D2C7]/50 break-all">
                                            Hash: {c.hash}
                                        </p>
                                    )}

                                    <div className="flex items-center justify-between">
                                        {c.signature && (
                                            <div className="bg-[#FBFAF8] p-1.5 rounded-md border border-[#D9D2C7]/50 h-10 w-20 flex items-center justify-center">
                                                <img src={c.signature} className="max-h-full max-w-full object-contain opacity-80 mix-blend-multiply" alt="Firma"/>
                                            </div>
                                        )}
                                        <button
                                            onClick={() => generatePDF('consent', c)}
                                            className="ml-auto flex items-center gap-2 px-4 py-2 bg-[#241F1B] hover:bg-[#1a1512] text-white rounded-md text-xs font-bold transition-colors"
                                        >
                                            <Printer size={13}/> Descargar PDF
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
