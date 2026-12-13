import React, { useState, useEffect } from 'react';
import { supabase } from '../../supabase';
import { Search, FlaskConical, UserPlus, Check, Loader2, X, Plus, Star } from 'lucide-react';
import { getLocalDate } from '../../constants';
import StarRating from '../StarRating';
import LabReviewModal from './LabReviewModal';
import { ConfirmModal } from '../UIComponents';
import { setEstadoEnlace } from '../../utils/clinicLabs';

/**
 * Tanda 1 Shining Cloud Labs — Buscar laboratorio (modelo enlazado, L4b)
 * =====================================================================
 * Búsqueda sobre public.labs (tenant de labs auto-registrados) con el
 * estado del enlace (public.clinic_labs) y acción "Solicitar enlace".
 *
 * NO toca el flujo invitado: el directorio de arriba (settings.data.
 * laboratories + invite-lab) sigue funcionando igual.
 */
const ESTADO_STYLE = {
    pendiente: { chip: 'bg-[#D9A86C]/20 text-[#9A6E2C]', label: 'Pendiente' },
    activa:    { chip: 'bg-[#46523C]/20 text-[#46523C]', label: 'Activa' },
    rechazada: { chip: 'bg-[#B92323]/10 text-[#B92323]', label: 'Rechazada' },
};

// Helpers de ids/timestamps a nivel de módulo (el plugin react-hooks/purity
// marca falsos positivos con new Date()/Date.now() dentro de handlers async
// definidos en el cuerpo del componente).
const nowIso = () => new Date().toISOString();
const newLinkId = () => `link_${Date.now()}`;

export function FindLabsSection({ clinicEmail, notify, setModal, setNewLabWork }) {
    const [query, setQuery] = useState('');
    const [results, setResults] = useState([]);
    const [searching, setSearching] = useState(false);
    const [searched, setSearched] = useState(false);
    const [links, setLinks] = useState([]);
    const [busyId, setBusyId] = useState(null);
    // T3-2: promedio y conteo de evaluaciones por lab (vista lab_ratings)
    const [ratings, setRatings] = useState({});
    // T3-3: lab cuya evaluación está abierta en el modal
    const [reviewLab, setReviewLab] = useState(null);
    // F7: enlace activa cuya terminación está en confirmación
    const [terminarConfirm, setTerminarConfirm] = useState(null);

    // Enlaces actuales de esta clínica (para pintar el estado por lab)
    useEffect(() => {
        if (!clinicEmail) return;
        let mounted = true;
        supabase
            .from('clinic_labs')
            .select('id, admin_email, lab_admin_email, data')
            .eq('admin_email', clinicEmail)
            .is('deleted_at', null)
            .then(({ data, error }) => {
                if (!mounted) return;
                if (error) console.error('[FindLabs] error clinic_labs:', error.message);
                setLinks(data || []);
            });
        return () => { mounted = false; };
    }, [clinicEmail]);

    // T2-3: realtime sobre clinic_labs de esta clínica. Cuando el lab
    // acepta o rechaza una solicitud pedida por la clínica, refresca la
    // lista y dispara un toast (el badge de la campana lo agrega por su
    // lado useRealtimeNotifications con el tipo 'lab_link').
    useEffect(() => {
        if (!clinicEmail) return;
        const channel = supabase
            .channel(`find-labs-${clinicEmail}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'clinic_labs',
                    filter: `admin_email=eq.${clinicEmail}`,
                },
                (payload) => {
                    const { eventType, new: row } = payload;
                    const d = row?.data || {};
                    if (eventType === 'UPDATE' && d.requested_by === 'clinic') {
                        if (d.estado === 'activa') notify(`${d.lab_admin_email || 'El laboratorio'} aceptó el enlace. Ya puedes crear trabajos con su catálogo.`);
                        if (d.estado === 'rechazada') notify(`${d.lab_admin_email || 'El laboratorio'} rechazó el enlace con tu clínica.`, 'error');
                    }
                    supabase
                        .from('clinic_labs')
                        .select('id, admin_email, lab_admin_email, data')
                        .eq('admin_email', clinicEmail)
                        .is('deleted_at', null)
                        .then(({ data }) => setLinks(data || []));
                }
            )
            .subscribe();
        return () => { supabase.removeChannel(channel); };
    }, [clinicEmail, notify]);

    const linkFor = (labEmail) => links.find(l => l.lab_admin_email === labEmail);

    const searchLabs = async () => {
        const q = query.trim().replace(/[,()]/g, '');
        if (q.length < 2) {
            notify('Escribe al menos 2 caracteres para buscar', 'info');
            return;
        }
        setSearching(true);
        // Directorio público de labs (F2/A2): vista lab_directory (SECURITY
        // DEFINER) que proyecta SOLO columnas comerciales — nunca
        // subscription/mp_preapproval_id, que vivían en labs.data y eran
        // expuestos por la antigua policy "Directorio".
        const { data, error } = await supabase
            .from('lab_directory')
            .select('id, admin_email, name, logo, address, schedule, specialties, catalog')
            .or(`name.ilike.%${q}%,admin_email.ilike.%${q}%`)
            .limit(10);
        setSearching(false);
        setSearched(true);
        if (error) {
            console.error('[FindLabs] error búsqueda:', error.message);
            notify('No se pudo buscar laboratorios: ' + error.message, 'error');
            setResults([]);
            return;
        }
        setResults(data || []);
        // T3-2: reputación de los labs del resultado (UNA query extra sobre
        // la vista lab_ratings: promedio + conteo agregados server-side).
        const emails = (data || []).map(l => l.admin_email);
        if (emails.length) {
            const { data: ratingsRows } = await supabase
                .from('lab_ratings')
                .select('lab_admin_email, promedio, conteo')
                .in('lab_admin_email', emails);
            const map = {};
            (ratingsRows || []).forEach(r => { map[r.lab_admin_email] = r; });
            setRatings(map);
        } else {
            setRatings({});
        }
    };

    // Crear o re-activar la solicitud de enlace (requested_by 'clinic')
    const requestLink = async (lab) => {
        if (!clinicEmail) return;
        setBusyId(lab.id);
        const now = nowIso();
        const linkId = newLinkId();
        const existing = linkFor(lab.admin_email);
        let error;
        if (existing) {
            // Rechazada → volver a solicitar (misma fila, vuelve a pendiente)
            ({ error } = await supabase
                .from('clinic_labs')
                .update({ data: { ...existing.data, estado: 'pendiente', requested_by: 'clinic', at: now } })
                .eq('id', existing.id));
        } else {
            ({ error } = await supabase
                .from('clinic_labs')
                .insert({
                    id: linkId,
                    admin_email: clinicEmail,
                    lab_admin_email: lab.admin_email,
                    data: { estado: 'pendiente', requested_by: 'clinic', at: now },
                }));
        }
        setBusyId(null);
        if (error) {
            console.error('[FindLabs] error solicitando enlace:', error.message);
            notify('No se pudo solicitar el enlace: ' + error.message, 'error');
            return;
        }
        notify(`Solicitud de enlace enviada a ${lab.name || lab.admin_email}`);
        const { data: refreshed } = await supabase
            .from('clinic_labs')
            .select('id, admin_email, lab_admin_email, data')
            .eq('admin_email', clinicEmail)
            .is('deleted_at', null);
        setLinks(refreshed || []);
    };

    // La clínica acepta un enlace solicitado por el lab
    const acceptLink = async (lab) => {
        const existing = linkFor(lab.admin_email);
        if (!existing) return;
        // F7/M1: transición validada — pendiente → activa SOLO por el
        // destinatario (requester 'clinic' ≠ requested_by). Bloquea
        // auto-aceptar y estados stale.
        const check = setEstadoEnlace(existing.data?.estado || 'pendiente', 'activa', 'clinic', existing.data?.requested_by);
        if (!check.ok) {
            console.warn('[FindLabs] transición de enlace bloqueada:', check.motivo);
            notify('Acción no permitida: ' + check.motivo, 'error');
            return;
        }
        setBusyId(lab.id);
        const { error } = await supabase
            .from('clinic_labs')
            .update({ data: { ...existing.data, estado: 'activa', at: nowIso() } })
            .eq('id', existing.id);
        setBusyId(null);
        if (error) {
            console.error('[FindLabs] error aceptando enlace:', error.message);
            notify('No se pudo aceptar el enlace: ' + error.message, 'error');
            return;
        }
        notify('Enlace activado');
        setLinks(links.map(l => l.id === existing.id ? { ...l, data: { ...l.data, estado: 'activa' } } : l));
    };

    const rejectLink = async (lab) => {
        const existing = linkFor(lab.admin_email);
        if (!existing) return;
        // F7/M1: transición validada — pendiente → rechazada por la clínica
        // (destinataria de la solicitud del lab).
        const check = setEstadoEnlace(existing.data?.estado || 'pendiente', 'rechazada', 'clinic', existing.data?.requested_by);
        if (!check.ok) {
            console.warn('[FindLabs] transición de enlace bloqueada:', check.motivo);
            notify('Acción no permitida: ' + check.motivo, 'error');
            return;
        }
        setBusyId(lab.id);
        const { error } = await supabase
            .from('clinic_labs')
            .update({ data: { ...existing.data, estado: 'rechazada', at: nowIso() } })
            .eq('id', existing.id);
        setBusyId(null);
        if (error) {
            console.error('[FindLabs] error rechazando enlace:', error.message);
            notify('No se pudo rechazar el enlace: ' + error.message, 'error');
            return;
        }
        notify('Solicitud rechazada');
        setLinks(links.map(l => l.id === existing.id ? { ...l, data: { ...l.data, estado: 'rechazada' } } : l));
    };

    // F7: la clínica termina un enlace activa (con confirm boutique).
    // Estado → 'rechazada' con at nuevo y nota terminado_por:
    // 'terminado_por_clinica' en data; los trabajos históricos se conservan.
    const terminarEnlace = async (lab) => {
        const existing = linkFor(lab.admin_email);
        if (!existing) return;
        // F7/M1: activa → rechazada es una transición válida para cualquiera
        // de las partes (terminar enlace).
        const check = setEstadoEnlace(existing.data?.estado || 'pendiente', 'rechazada', 'clinic', existing.data?.requested_by);
        if (!check.ok) {
            notify('Acción no permitida: ' + check.motivo, 'error');
            return;
        }
        setBusyId(lab.id);
        const { error } = await supabase
            .from('clinic_labs')
            .update({ data: { ...existing.data, estado: 'rechazada', at: nowIso(), terminado_por: 'terminado_por_clinica' } })
            .eq('id', existing.id);
        setBusyId(null);
        if (error) {
            console.error('[FindLabs] error terminando enlace:', error.message);
            notify('No se pudo terminar el enlace: ' + error.message, 'error');
            return;
        }
        notify(`Enlace con ${lab.name || lab.admin_email} terminado. Los trabajos históricos se conservan.`, 'info');
        setLinks(links.map(l => l.id === existing.id ? { ...l, data: { ...l.data, estado: 'rechazada', terminado_por: 'terminado_por_clinica' } } : l));
    };

    // T2-4: nuevo trabajo en un clic — precarga LabWorkModal con este lab
    // (labName + lab_email, override ya soportado por el modal desde T2-1).
    // Guard: sin catálogo del lab abre igual, solo sin autocompletado.
    const startNewWork = (lab) => {
        if (!setModal || !setNewLabWork) return;
        if (!(lab.catalog || []).length) {
            notify(`${lab.name || lab.admin_email} aún no publica su catálogo: se abrirá el formulario sin autocompletado.`, 'info');
        }
        setNewLabWork({
            patientId: '', patientName: '', workType: '', tooth: '',
            labName: lab.name || '',
            lab_email: lab.admin_email,
            sendDate: getLocalDate(), expectedDate: '', status: 'sent', id: null,
        });
        setModal('labWork');
    };

    return (
        <div className="mt-10 pt-8 border-t border-[#D9D2C7]/50">
            <h4 className="font-black text-[#241F1B] mb-1 flex items-center gap-2">
                <Search size={16} className="text-[#46523C]" /> Buscar laboratorio registrado
            </h4>
            <p className="text-xs text-[#5E554E] font-bold mb-4">
                Laboratorios con cuenta propia en Shining Cloud Labs. Solicita el enlace y queda pendiente hasta que ellos lo acepten.
            </p>

            <div className="flex flex-col sm:flex-row gap-2 mb-4">
                <div className="relative flex-1">
                    <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#D9D2C7]" />
                    <input
                        className="w-full pl-10 pr-3 py-3.5 rounded-xl bg-white border border-[#D9D2C7] outline-none font-bold text-sm text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                        placeholder="Nombre o email del laboratorio…"
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') searchLabs(); }}
                    />
                </div>
                <button
                    onClick={searchLabs}
                    disabled={searching}
                    className="px-6 h-[50px] bg-[#241F1B] hover:bg-black text-white rounded-xl font-black text-[11px] uppercase tracking-widest transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                    {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Buscar
                </button>
            </div>

            {searched && results.length === 0 && (
                <p className="text-xs text-[#5E554E] font-bold py-4 text-center border-2 border-dashed border-[#D9D2C7] rounded-2xl bg-[#FBFAF8]">
                    Sin resultados. El laboratorio debe haberse registrado con la opción "Soy laboratorio".
                </p>
            )}

            <div className="space-y-2">
                {results.map(lab => {
                    const link = linkFor(lab.admin_email);
                    const estado = link?.data?.estado;
                    const st = estado ? (ESTADO_STYLE[estado] || ESTADO_STYLE.pendiente) : null;
                    const specialties = Array.isArray(lab.specialties) ? lab.specialties : [];
                    return (
                        <div key={lab.id} className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 bg-white rounded-2xl border border-[#D9D2C7]/40 hover:border-[#46523C] transition-all shadow-sm">
                            <div className="flex items-center gap-3 flex-1 min-w-0">
                                {lab.logo ? (
                                    <img src={lab.logo} alt="" className="w-10 h-10 rounded-xl object-cover border border-[#D9D2C7] shrink-0" />
                                ) : (
                                    <div className="w-10 h-10 rounded-xl bg-[#46523C]/10 flex items-center justify-center text-[#46523C] shrink-0"><FlaskConical size={18} /></div>
                                )}
                                <div className="min-w-0">
                                    <p className="font-black text-[#241F1B] truncate text-sm">{lab.name || lab.admin_email}</p>
                                    <p className="text-[11px] font-bold text-[#5E554E] truncate">{lab.admin_email}{specialties.length ? ` · ${specialties.join(', ')}` : ''}</p>
                                    {/* T3-2: reputación en el directorio */}
                                    <div className="mt-1">
                                        <StarRating
                                            value={ratings[lab.admin_email]?.promedio ?? 0}
                                            count={ratings[lab.admin_email]?.conteo ?? 0}
                                        />
                                    </div>
                                </div>
                            </div>
                            <div className="shrink-0 flex items-center gap-2">
                                {st && (
                                    <span className={`text-[10px] uppercase tracking-widest font-black px-2.5 py-1 rounded-full ${st.chip}`}>{st.label}</span>
                                )}
                                {estado === 'activa' && (
                                    <>
                                        {/* T2-4: nuevo trabajo en un clic con este lab */}
                                        <button
                                            onClick={() => startNewWork(lab)}
                                            disabled={!setModal || !setNewLabWork}
                                            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#241F1B] text-white rounded-lg text-[10px] font-black uppercase tracking-widest hover:bg-[#1a1512] transition-colors disabled:opacity-50"
                                            title="Crear un trabajo precargado con este laboratorio"
                                        >
                                            <Plus size={12} /> Nuevo trabajo
                                        </button>
                                        {/* T3-3: evaluar laboratorio (enlace activa) */}
                                        <button
                                            onClick={() => setReviewLab(lab)}
                                            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#FBFAF8] text-[#241F1B] border border-[#D9D2C7] rounded-lg text-[10px] font-black uppercase tracking-widest hover:border-[#D3A9A0] hover:bg-[#D3A9A0]/10 transition-colors"
                                            title="Evaluar este laboratorio"
                                        >
                                            <Star size={12} /> Evaluar
                                        </button>
                                        {/* F7: terminar el enlace (con confirm boutique) */}
                                        <button
                                            onClick={() => setTerminarConfirm(lab)}
                                            disabled={busyId === lab.id}
                                            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7] rounded-lg text-[10px] font-black uppercase tracking-widest hover:text-[#B92323] hover:border-[#B92323]/40 transition-colors disabled:opacity-50"
                                            title="Termina el enlace: deja de operar con este laboratorio (los trabajos históricos se conservan)"
                                        >
                                            <X size={12} /> Terminar
                                        </button>
                                    </>
                                )}
                                {!estado && (
                                    <button
                                        onClick={() => requestLink(lab)}
                                        disabled={busyId === lab.id}
                                        className="flex items-center gap-1.5 px-3.5 py-2 bg-[#46523C] text-white rounded-lg text-[10px] font-black uppercase tracking-widest hover:bg-[#38412f] transition-colors disabled:opacity-50"
                                    >
                                        {busyId === lab.id ? <Loader2 size={12} className="animate-spin" /> : <UserPlus size={12} />} Solicitar enlace
                                    </button>
                                )}
                                {estado === 'pendiente' && link?.data?.requested_by === 'lab' && (
                                    <span className="flex items-center gap-1.5 text-[10px] font-black text-[#B92323] uppercase tracking-widest px-2.5 py-1 rounded-full bg-[#B92323]/10 border border-[#B92323]/25">
                                        <span className="w-1.5 h-1.5 bg-[#B92323] rounded-full animate-pulse" /> Nueva solicitud
                                    </span>
                                )}
                                {estado === 'pendiente' && link?.data?.requested_by === 'clinic' && (
                                    <span className="text-[10px] font-bold text-[#9A6E2C] uppercase tracking-widest">Esperando al lab</span>
                                )}
                                {estado === 'pendiente' && link?.data?.requested_by === 'lab' && (
                                    <>
                                        <button
                                            onClick={() => acceptLink(lab)}
                                            disabled={busyId === lab.id}
                                            className="flex items-center gap-1 px-3 py-2 bg-[#46523C] text-white rounded-lg text-[10px] font-black uppercase tracking-widest hover:bg-[#38412f] transition-colors disabled:opacity-50"
                                        >
                                            <Check size={12} /> Aceptar
                                        </button>
                                        <button
                                            onClick={() => rejectLink(lab)}
                                            disabled={busyId === lab.id}
                                            className="flex items-center gap-1 px-3 py-2 bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7] rounded-lg text-[10px] font-black uppercase tracking-widest hover:text-[#B92323] hover:border-[#B92323]/40 transition-colors disabled:opacity-50"
                                        >
                                            <X size={12} /> Rechazar
                                        </button>
                                    </>
                                )}
                                {estado === 'rechazada' && (
                                    <button
                                        onClick={() => requestLink(lab)}
                                        disabled={busyId === lab.id}
                                        className="flex items-center gap-1.5 px-3.5 py-2 bg-[#FBFAF8] text-[#241F1B] border border-[#D9D2C7] rounded-lg text-[10px] font-black uppercase tracking-widest hover:border-[#8A7F74] transition-colors disabled:opacity-50"
                                    >
                                        <UserPlus size={12} /> Volver a solicitar
                                    </button>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* T3-3: modal de evaluación del lab (solo enlaces activas).
                LabReviewModal espera la forma labs {data:{name}}: se le pasa
                un shim con los campos de la vista lab_directory (F2). */}
            {reviewLab && (
                <LabReviewModal
                    lab={{ ...reviewLab, data: { name: reviewLab.name, catalog: reviewLab.catalog || [] } }}
                    linkEstado={linkFor(reviewLab.admin_email)?.data?.estado}
                    clinicEmail={clinicEmail}
                    notify={notify}
                    onClose={() => setReviewLab(null)}
                />
            )}

            {/* F7: confirmación boutique de "Terminar" (activa → rechazada con
                nota terminado_por: 'terminado_por_clinica' en data) */}
            {terminarConfirm && (
                <ConfirmModal
                    title="Terminar enlace"
                    message={`¿Terminar el enlace con ${terminarConfirm.name || terminarConfirm.admin_email}? Los trabajos históricos se conservan.`}
                    confirmLabel="Terminar enlace"
                    danger
                    onConfirm={() => {
                        const lab = terminarConfirm;
                        setTerminarConfirm(null);
                        terminarEnlace(lab);
                    }}
                    onCancel={() => setTerminarConfirm(null)}
                />
            )}
        </div>
    );
}
