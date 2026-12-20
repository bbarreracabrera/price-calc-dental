import React, { useEffect, useState, useRef } from 'react';
import { Cloud, FlaskConical, LogOut, Building2, Upload, Save, Check, X, Clock3, Loader2, Search, UserPlus, Zap, MessageCircle, Package, Plus, Pencil, Trash2, DollarSign, Clock, LayoutDashboard, Star, KanbanSquare } from 'lucide-react';
import { ConfirmModal } from '../UIComponents';
import { CATALOGO_CATEGORIAS, normalizeCatalogItem, fmtPrecio } from './catalog';
import LabResumenTab from './LabResumenTab';
import LabReputacionTab from './LabReputacionTab';
import LabTenantKanban from './LabTenantKanban';
import { useLabPresence } from './useLabPresence.js';
import NotificationBell from '../NotificationBell';
import { useLabLinkNotifications } from '../../hooks/useRealtimeNotifications';
import LoadingScreen from '../LoadingScreen';
import { isVencida } from '../../utils/subscriptionGuard';
import { setEstadoEnlace } from '../../utils/clinicLabs';
import { validateMagicBytes } from '../../utils/uploadHandlers';

/**
 * Chronoa Lab — Shell del laboratorio (modelo enlazado, Tanda 1)
 * ====================================================================
 * Vista raíz para laboratorios auto-registrados como tenant propio
 * (public.labs). Es INDEPENDIENTE del portal invitado (LabDashboard +
 * team + lab_works): ese flujo sigue intacto para labs invitados.
 *
 * Tanda 1 v1:
 *  - "Mi Laboratorio": perfil editable (nombre, logo, dirección,
 *    horarios, especialidades) → UPDATE de labs.data.
 *  - "Clínicas enlazadas": enlaces clinic_labs del lab con su estado
 *    (pendiente | activa | rechazada). Las acciones de enlace llegan
 *    con L4; acá se lista el estado actual.
 */
const LAB_SPECIALTIES = [
    'Prótesis fija',
    'Prótesis removible',
    'CAD/CAM y fresado',
    'Ortodoncia (aparatos)',
    'Implantes (sobredentaduras)',
    'Estética dental',
    'Zirconio',
    'Ferulización',
];

const ESTADO_STYLE = {
    pendiente: { chip: 'bg-[#D9A86C]/10 text-[#9A6E2C] border-[#D9A86C]/30', label: 'Pendiente' },
    activa:    { chip: 'bg-[#46523C]/10 text-[#46523C] border-[#46523C]/25',  label: 'Activa' },
    rechazada: { chip: 'bg-[#B92323]/10 text-[#B92323] border-[#B92323]/25',   label: 'Rechazada' },
};

// F7/M2: validación de formato de email (el destinatario del enlace es el
// admin_email de la clínica; un typo acá crea enlaces que nunca se pueden
// aceptar). Se valida sobre el valor ya en minúsculas.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function LabShell({ supabase, session, notify, labProfile, setLabProfile }) {
    // T2-3: notificaciones realtime de enlaces (clinic_labs) del lab
    const { notifications, unreadCount, markAllRead, markRead, clearAll } = useLabLinkNotifications(supabase, session);
    const [activeTab, setActiveTab] = useState('perfil');
    const [loading, setLoading] = useState(!labProfile);
    const [saving, setSaving] = useState(false);
    const [uploadingLogo, setUploadingLogo] = useState(false);
    const logoInputRef = useRef(null);

    // Formulario del perfil (fuente: labs.data)
    const [form, setForm] = useState(null);

    // Enlaces clinic_labs del lab
    const [links, setLinks] = useState([]);
    const [linksLoading, setLinksLoading] = useState(true);
    // Solicitud de enlace a una clínica (L4a)
    const [clinicQuery, setClinicQuery] = useState('');
    const [requesting, setRequesting] = useState(false);
    // F7: enlace activa cuya terminación está en confirmación
    const [terminarConfirm, setTerminarConfirm] = useState(null);

    // ── T2-1: catálogo de trabajos del lab (labs.data.catalog) ──────
    const [catalogSearch, setCatalogSearch] = useState('');
    const [catalogCat, setCatalogCat] = useState('all');
    // modal = { item, isNew } · confirmDelete = ítem a eliminar
    const [catalogModal, setCatalogModal] = useState(null);
    const [catalogConfirm, setCatalogConfirm] = useState(null);
    const [catalogSaving, setCatalogSaving] = useState(false);

    // L5: suscripción Lab Pro (labs.data.subscription, escrita por el
    // dispatcher de preapproval de mercadopago-webhook con external_reference
    // 'lab:<admin_email>'). Lab Pro está EN PREPARACIÓN: no se ofrece checkout
    // (el plan real no existe y no se cobra); el CTA es consultar por WhatsApp.
    const subscription = labProfile?.data?.subscription || null;
    const LAB_PRO_WHATSAPP = 'https://wa.me/56932745439?text=' + encodeURIComponent(
        'Hola, quiero consultar por Lab Pro en Chronoa. ¿Cuándo se habilita?'
    );

    const labEmail = session?.user?.email;

    // COMMIT 4: heartbeat de presencia del lab TENANT en labs.data.last_seen
    // (las clínicas enlazadas lo ven aunque el lab no esté invitado al team).
    // El mismo latido cubre el modelo invitado (team.data.last_seen).
    useLabPresence(supabase, labEmail, Boolean(labEmail), { tenant: true });

    // Recarga el tenant propio (vuelta desde MP, refresh, edición externa).
    useEffect(() => {
        if (!labEmail) return;
        let mounted = true;
        supabase
            .from('labs')
            .select('id, admin_email, data')
            .eq('admin_email', labEmail)
            .is('deleted_at', null)
            .maybeSingle()
            .then(({ data, error }) => {
                if (!mounted) return;
                if (error) console.error('[LabShell] error cargando tenant:', error.message);
                if (data) {
                    setLabProfile(data);
                    setForm({ ...(data.data || {}) });
                }
                setLoading(false);
            });
        return () => { mounted = false; };
    }, [labEmail]); // eslint-disable-line react-hooks/exhaustive-deps

    // Form inicial si el perfil ya venía de App.jsx
    useEffect(() => {
        if (labProfile?.data && !form) setForm({ ...labProfile.data });
    }, [labProfile]); // eslint-disable-line react-hooks/exhaustive-deps

    // Enlaces clinic_labs del lab (RLS: lab_admin_email = mi email)
    const loadLinks = async () => {
        if (!labEmail) return;
        setLinksLoading(true);
        const { data, error } = await supabase
            .from('clinic_labs')
            .select('id, admin_email, lab_admin_email, data, created_at')
            .eq('lab_admin_email', labEmail)
            .is('deleted_at', null)
            .order('created_at', { ascending: false });
        if (error) {
            console.error('[LabShell] error clinic_labs:', error.message);
            setLinks([]);
        } else {
            setLinks(data || []);
        }
        setLinksLoading(false);
    };

    useEffect(() => {
        if (activeTab === 'clinicas') loadLinks();
    }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

    // F8/M4: refetch de la suscripción del lab al volver a la pestaña.
    // labs.data.subscription la escribe mercadopago-webhook; si el pago se
    // confirmó mientras el usuario estaba fuera (o el webhook llegó tarde),
    // al volver a visible se recarga el tenant (labProfile) y el guard L6
    // de App.jsx re-evalúa el bloqueo con el dato fresco. No toca el form
    // en edición: setForm solo se llena si estaba vacío.
    useEffect(() => {
        if (!labEmail) return;
        const onVisible = () => {
            if (document.visibilityState !== 'visible') return;
            supabase
                .from('labs')
                .select('id, admin_email, data')
                .eq('admin_email', labEmail)
                .is('deleted_at', null)
                .maybeSingle()
                .then(({ data }) => { if (data) setLabProfile(data); });
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [labEmail]); // eslint-disable-line react-hooks/exhaustive-deps

    // L4a: el lab solicita enlace con una clínica (queda pendiente hasta que
    // la clínica lo acepte). Insert en clinic_labs con requested_by 'lab'.
    const requestClinicLink = async () => {
        // L6: bloqueo unificado — suscripción vencida = escritura bloqueada.
        if (isVencida(subscription)) {
            notify('Suscripción vencida: modo solo lectura. Renueva Lab Pro para hacer cambios.', 'error');
            return;
        }
        const email = clinicQuery.trim().toLowerCase();
        // F7/M2: validación de formato + lowercase. Lowercase además garantiza
        // que el UNIQUE(admin_email, lab_admin_email) y el match con la sesión
        // de la clínica no diverjan por mayúsculas. Invitar a una clínica que
        // aún no está registrada es válido (queda pendiente hasta que exista):
        // no se intenta adivinar "clínicas conocidas".
        if (!EMAIL_RE.test(email)) {
            notify('Ingresa un email válido del administrador de la clínica', 'error');
            return;
        }
        if (email === labEmail) {
            notify('No puedes enlazarte contigo mismo', 'error');
            return;
        }
        setRequesting(true);
        const now = new Date().toISOString();
        // F4/A4: UNIQUE(admin_email, lab_admin_email) — un INSERT sobre una
        // fila existente (aunque esté rechazada) da 23505. Se busca la fila
        // fresca primero: si existe y está rechazada → UPDATE a pendiente
        // (re-solicitud, requested_by pasa a 'lab'); si existe en otro
        // estado → aviso; si no existe → INSERT.
        const { data: existing, error: existingErr } = await supabase
            .from('clinic_labs')
            .select('id, data')
            .eq('admin_email', email)
            .eq('lab_admin_email', labEmail)
            .is('deleted_at', null)
            .maybeSingle();
        if (existingErr) {
            setRequesting(false);
            console.error('[LabShell] error buscando enlace previo:', existingErr.message);
            notify('No se pudo solicitar el enlace: ' + existingErr.message, 'error');
            return;
        }
        let error;
        if (existing) {
            if (existing.data?.estado && existing.data.estado !== 'rechazada') {
                setRequesting(false);
                notify('Ya existe un enlace (o solicitud) con esa clínica', 'info');
                return;
            }
            ({ error } = await supabase
                .from('clinic_labs')
                .update({ data: { ...existing.data, estado: 'pendiente', requested_by: 'lab', at: now } })
                .eq('id', existing.id));
        } else {
            ({ error } = await supabase
                .from('clinic_labs')
                .insert({
                    id: `link_${Date.now()}`,
                    admin_email: email,
                    lab_admin_email: labEmail,
                    data: { estado: 'pendiente', requested_by: 'lab', at: now },
                }));
        }
        setRequesting(false);
        if (error) {
            console.error('[LabShell] error solicitando enlace:', error.message);
            notify('No se pudo solicitar el enlace: ' + error.message, 'error');
            return;
        }
        setClinicQuery('');
        notify('Solicitud de enlace enviada a la clínica');
        loadLinks();
    };

    // L4a: el lab acepta o rechaza una solicitud (o retira la propia).
    // F7: `extra.data` permite adjuntar notas al UPDATE (p. ej.
    // terminado_por: 'terminado_por_lab' al terminar un enlace activa).
    const setLinkEstado = async (linkId, estado, extra = {}) => {
        // L6: bloqueo unificado — suscripción vencida = escritura bloqueada.
        if (isVencida(subscription)) {
            notify('Suscripción vencida: modo solo lectura. Renueva Lab Pro para hacer cambios.', 'error');
            return;
        }
        const link = links.find(l => l.id === linkId);
        if (!link) return;
        // F7/M1: transición validada. requester = 'lab' (esta parte);
        // requested_by de la fila determina el destinatario de la solicitud:
        // solo él puede aceptar (bloquea auto-aceptar) y solo él rechaza una
        // solicitud ajena (el creador puede retirar la propia).
        const check = setEstadoEnlace(link.data?.estado || 'pendiente', estado, 'lab', link.data?.requested_by);
        if (!check.ok) {
            console.warn('[LabShell] transición de enlace bloqueada:', check.motivo);
            notify('Acción no permitida: ' + check.motivo, 'error');
            loadLinks(); // refresca por si el estado local quedó stale
            return;
        }
        const now = new Date().toISOString();
        const { error } = await supabase
            .from('clinic_labs')
            .update({ data: { ...link.data, estado, at: now, ...(extra.data || {}) } })
            .eq('id', linkId);
        if (error) {
            console.error('[LabShell] error actualizando enlace:', error.message);
            notify('No se pudo actualizar el enlace: ' + error.message, 'error');
            return;
        }
        if (extra.data?.terminado_por) {
            notify(`Enlace con ${link.admin_email} terminado. Los trabajos históricos se conservan.`, 'info');
        } else {
            notify(estado === 'activa' ? 'Enlace con la clínica activado' : estado === 'rechazada' ? 'Solicitud rechazada' : 'Enlace actualizado');
        }
        loadLinks();
    };

    // ── F3/A3: persistencia merge-safe de labs.data ───────────────
    // Los saves de perfil/catálogo re-escribían data COMPLETO desde el
    // snapshot labProfile (stale): un save podía REVERTIR la subscription
    // escrita por mercadopago-webhook mientras el formulario estaba
    // abierto. saveLabPatch lee la fila FRESCA justo antes de escribir y
    // aplica SOLO las claves del patch sobre ese snapshot fresco, con
    // preservación explícita de subscription. Defensa en profundidad: el
    // trigger labs_guard_subscription (20261213120000, C1) bloquea la
    // escritura de subscription desde el cliente aunque el patch la
    // incluya.
    const saveLabPatch = async (patch) => {
        const { data: fresh, error: freshErr } = await supabase
            .from('labs')
            .select('id, admin_email, data')
            .eq('admin_email', labEmail)
            .is('deleted_at', null)
            .maybeSingle();
        if (freshErr || !fresh) {
            const err = freshErr || new Error('No se encontró el tenant del laboratorio');
            console.error('[LabShell] error leyendo tenant fresco:', err.message);
            return { data: null, error: err };
        }
        // Merge: claves del patch sobre la fila fresca. subscription (y el
        // resto de claves que el patch no toca) se preservan del servidor.
        const nextData = { ...(fresh.data || {}), ...patch };
        const { data, error } = await supabase
            .from('labs')
            .update({ data: nextData })
            .eq('admin_email', labEmail)
            .select('id, admin_email, data')
            .single();
        if (error) {
            console.error('[LabShell] error guardando labs.data:', error.message);
            return { data: null, error };
        }
        return { data, error: null };
    };

    // ── T2-1: catálogo de trabajos del lab ────────────────────────────
    // Persistencia vía saveLabPatch (merge fresco; nunca reemplaza el
    // resto del JSONB ni la subscription).
    const persistCatalog = async (nextCatalog) => {
        if (isVencida(subscription)) {
            notify('Suscripción vencida: modo solo lectura. Renueva Lab Pro para hacer cambios.', 'error');
            return false;
        }
        const { data, error } = await saveLabPatch({ catalog: nextCatalog });
        if (error) {
            notify('No se pudo guardar el catálogo: ' + error.message, 'error');
            return false;
        }
        setLabProfile(data);
        return true;
    };

    const saveCatalogItem = async (formData) => {
        if (isVencida(subscription)) {
            notify('Suscripción vencida: modo solo lectura. Renueva Lab Pro para hacer cambios.', 'error');
            return;
        }
        if (!formData.nombre?.trim()) {
            notify('El nombre del trabajo es obligatorio', 'error');
            return;
        }
        setCatalogSaving(true);
        const item = normalizeCatalogItem(formData);
        const current = labProfile?.data?.catalog || [];
        const next = formData.id
            ? current.map(c => (c.id === formData.id ? item : c))
            : [...current, item];
        const ok = await persistCatalog(next);
        setCatalogSaving(false);
        if (ok) {
            setCatalogModal(null);
            notify(formData.id ? 'Trabajo actualizado en el catálogo' : 'Trabajo agregado al catálogo');
        }
    };

    const deleteCatalogItem = async () => {
        const item = catalogConfirm;
        if (!item) return;
        setCatalogConfirm(null);
        const ok = await persistCatalog((labProfile?.data?.catalog || []).filter(c => c.id !== item.id));
        if (ok) notify(`"${item.nombre}" eliminado del catálogo`);
    };

    const handleSaveProfile = async () => {
        // L6: bloqueo unificado — suscripción vencida = escritura bloqueada.
        if (isVencida(subscription)) {
            notify('Suscripción vencida: modo solo lectura. Renueva Lab Pro para hacer cambios.', 'error');
            return;
        }
        if (!form?.name?.trim()) {
            notify('El nombre del laboratorio es obligatorio', 'error');
            return;
        }
        setSaving(true);
        const { data, error } = await saveLabPatch({
            name: form.name.trim(),
            rut: form.rut || '',
            phone: form.phone || '',
            address: form.address || '',
            schedule: form.schedule || '',
            logo: form.logo || '',
            specialties: form.specialties || [],
        });
        setSaving(false);
        if (error) {
            console.error('[LabShell] error guardando perfil:', error.message);
            notify('No se pudo guardar el perfil: ' + error.message, 'error');
            return;
        }
        setLabProfile(data);
        setForm({ ...data.data });
        notify('Perfil del laboratorio actualizado');
    };

    // Logo del lab: mismo bucket público clinic-logos, nombre dedicado.
    // Validaciones en línea (tamaño/tipo) alineadas con uploadHandlers.js.
    const handleLogoUpload = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) { notify('El logo es demasiado grande (máximo 5MB)', 'error'); return; }
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
            notify('Solo se permiten imágenes JPG, PNG, WEBP o GIF', 'error');
            return;
        }
        try {
            if (!(await validateMagicBytes(file))) {
                notify('El archivo no es una imagen válida', 'error');
                return;
            }
        } catch (err) {
            console.error('[LabShell] error validando magic bytes del logo:', err);
            notify('No se pudo validar el logo', 'error');
            return;
        }
        setUploadingLogo(true);
        try {
            const fileExt = file.name.split('.').pop();
            const fileName = `lab_logo_${crypto.randomUUID()}.${fileExt}`;
            const { error: uploadError } = await supabase.storage
                .from('clinic-logos')
                .upload(fileName, file, { upsert: true });
            if (uploadError) throw uploadError;
            const { data: { publicUrl } } = supabase.storage.from('clinic-logos').getPublicUrl(fileName);
            setForm(prev => ({ ...prev, logo: publicUrl }));
            notify('Logo cargado. Guarda el perfil para aplicarlo.');
        } catch (err) {
            console.error('[LabShell] error subiendo logo:', err);
            notify('Error subiendo el logo', 'error');
        } finally {
            setUploadingLogo(false);
        }
    };

    const toggleSpecialty = (s) => {
        const cur = form?.specialties || [];
        setForm(prev => ({ ...prev, specialties: cur.includes(s) ? cur.filter(x => x !== s) : [...cur, s] }));
    };

    const handleSignOut = async () => {
        await supabase.auth.signOut();
    };

    if (loading) return <LoadingScreen />;

    const labData = labProfile?.data || {};
    const catalogItems = labData.catalog || [];
    const filteredCatalog = catalogItems.filter(item => {
        const matchesSearch = !catalogSearch ||
            item.nombre?.toLowerCase().includes(catalogSearch.toLowerCase()) ||
            item.material?.toLowerCase().includes(catalogSearch.toLowerCase()) ||
            item.notas?.toLowerCase().includes(catalogSearch.toLowerCase());
        const matchesCat = catalogCat === 'all' || item.categoria === catalogCat;
        return matchesSearch && matchesCat;
    });

    return (
        <div className="min-h-screen flex flex-col">
            {/* ENCABEZADO */}
            <header className="bg-white border-b border-[#D9D2C7]/60 sticky top-0 z-30">
                <div className="max-w-5xl mx-auto px-4 md:px-8 py-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                        {labData.logo ? (
                            <img src={labData.logo} alt="Logo" className="w-10 h-10 rounded-[3px] object-cover border border-[#D9D2C7] shrink-0" />
                        ) : (
                            <div className="w-10 h-10 bg-gradient-to-br from-[#46523C] to-[#241F1B] rounded-[3px] flex items-center justify-center shrink-0 shadow-md shadow-[#241F1B]/10">
                                <Cloud className="text-white" size={20} strokeWidth={2.5} />
                            </div>
                        )}
                        <div className="min-w-0">
                            <p className="text-[10px] font-black uppercase tracking-widest text-[#8A7F74] leading-tight">Chronoa Lab</p>
                            <h1 className="font-black text-[#241F1B] tracking-tight truncate leading-tight">{labData.name || 'Mi Laboratorio'}</h1>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        {/* T2-3: campana de notificaciones de enlaces clínica↔lab */}
                        <NotificationBell
                            notifications={notifications}
                            unreadCount={unreadCount}
                            onMarkAllRead={markAllRead}
                            onMarkRead={markRead}
                            onClearAll={clearAll}
                        />
                        <button
                            onClick={handleSignOut}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-[3px] border border-[#D9D2C7] bg-[#FBFAF8] text-[11px] font-black uppercase tracking-widest text-[#5E554E] hover:text-[#241F1B] hover:border-[#8A7F74] transition-colors"
                            title="Cerrar sesión"
                        >
                            <LogOut size={13} /> <span className="hidden sm:inline">Salir</span>
                        </button>
                    </div>
                </div>
            </header>

            {/* NAVEGACIÓN */}
            <nav className="max-w-5xl mx-auto w-full px-4 md:px-8 pt-6">
                <div className="flex gap-2 bg-[#FBFAF8] p-1.5 rounded-[3px] border border-[#D9D2C7]/50 w-fit overflow-x-auto">
                    <TabBtn active={activeTab === 'perfil'} onClick={() => setActiveTab('perfil')} icon={<FlaskConical size={14} />} label="Mi Laboratorio" activeColor="text-[#46523C] border-[#46523C]/30" />
                    <TabBtn active={activeTab === 'resumen'} onClick={() => setActiveTab('resumen')} icon={<LayoutDashboard size={14} />} label="Resumen" activeColor="text-[#241F1B] border-[#241F1B]/30" />
                    <TabBtn active={activeTab === 'trabajos'} onClick={() => setActiveTab('trabajos')} icon={<KanbanSquare size={14} />} label="Trabajos" activeColor="text-[#46523C] border-[#46523C]/30" />
                    <TabBtn active={activeTab === 'clinicas'} onClick={() => setActiveTab('clinicas')} icon={<Building2 size={14} />} label="Clínicas enlazadas" activeColor="text-[#D3A9A0] border-[#D3A9A0]/30" />
                    <TabBtn active={activeTab === 'reputacion'} onClick={() => setActiveTab('reputacion')} icon={<Star size={14} />} label="Reputación" activeColor="text-[#9A6E2C] border-[#9A6E2C]/30" />
                    <TabBtn active={activeTab === 'catalogo'} onClick={() => setActiveTab('catalogo')} icon={<Package size={14} />} label="Catálogo" activeColor="text-[#46523C] border-[#46523C]/30" />
                    <TabBtn active={activeTab === 'suscripcion'} onClick={() => setActiveTab('suscripcion')} icon={<Zap size={14} />} label="Lab Pro" activeColor="text-[#9A6E2C] border-[#9A6E2C]/30" />
                </div>
            </nav>

            {/* CONTENIDO */}
            <main className="max-w-5xl mx-auto w-full px-4 md:px-8 py-6 flex-1 pb-16">
                {/* ===== MI LABORATORIO (perfil editable) ===== */}
                {activeTab === 'perfil' && (
                    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-2">
                        <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-6 md:p-8 space-y-5">
                            <SectionTitle icon={<FlaskConical size={13} />} text="Perfil del laboratorio" />

                            {/* LOGO */}
                            <div className="flex items-center gap-4">
                                {form?.logo ? (
                                    <img src={form.logo} alt="Logo del lab" className="w-16 h-16 rounded-[3px] object-cover border border-[#D9D2C7]" />
                                ) : (
                                    <div className="w-16 h-16 rounded-[3px] bg-[#FBFAF8] border border-dashed border-[#D9D2C7] flex items-center justify-center">
                                        <FlaskConical size={22} className="text-[#8A7F74]" />
                                    </div>
                                )}
                                <div>
                                    <button
                                        onClick={() => logoInputRef.current?.click()}
                                        disabled={uploadingLogo}
                                        className="flex items-center gap-2 px-4 py-2 rounded-[3px] border border-[#D9D2C7] bg-[#FBFAF8] text-[11px] font-black uppercase tracking-widest text-[#241F1B] hover:border-[#D3A9A0] hover:text-[#241F1B] transition-colors disabled:opacity-50"
                                    >
                                        {uploadingLogo ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                                        {uploadingLogo ? 'Subiendo…' : 'Cambiar logo'}
                                    </button>
                                    <p className="text-[10px] text-[#8A7F74] font-bold mt-1.5">JPG, PNG, WEBP o GIF · máx. 5MB</p>
                                    <input ref={logoInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={handleLogoUpload} />
                                </div>
                            </div>

                            <div className="grid md:grid-cols-2 gap-4">
                                <Field label="Nombre del laboratorio" required>
                                    <input className={inputCls} value={form?.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Ej: Laboratorio Dental Andes" />
                                </Field>
                                <Field label="RUT">
                                    <input className={inputCls} value={form?.rut || ''} onChange={e => setForm({ ...form, rut: e.target.value })} placeholder="77.123.456-7" />
                                </Field>
                                <Field label="Teléfono / WhatsApp">
                                    <input className={inputCls} value={form?.phone || ''} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="+56 9 1234 5678" />
                                </Field>
                                <Field label="Dirección">
                                    <input className={inputCls} value={form?.address || ''} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="Av. Ejemplo 123, Oficina 4" />
                                </Field>
                            </div>

                            <Field label="Horarios de atención">
                                <div className="relative">
                                    <Clock3 size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8A7F74]" />
                                    <input className={`${inputCls} pl-10`} value={form?.schedule || ''} onChange={e => setForm({ ...form, schedule: e.target.value })} placeholder="Lun a Vie 09:00–18:30 · Sáb 09:00–13:00" />
                                </div>
                            </Field>

                            <Field label="Especialidades">
                                <div className="flex flex-wrap gap-2">
                                    {LAB_SPECIALTIES.map(s => {
                                        const on = (form?.specialties || []).includes(s);
                                        return (
                                            <button
                                                key={s}
                                                type="button"
                                                onClick={() => toggleSpecialty(s)}
                                                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-[3px] border text-xs font-bold transition-all ${on ? 'bg-[#241F1B] text-white border-[#241F1B]' : 'bg-[#FBFAF8] text-[#5E554E] border-[#D9D2C7] hover:border-[#8A7F74]'}`}
                                            >
                                                {on ? <Check size={12} /> : null} {s}
                                            </button>
                                        );
                                    })}
                                </div>
                            </Field>

                            <div className="pt-2 flex justify-end">
                                <button
                                    onClick={handleSaveProfile}
                                    disabled={saving || uploadingLogo}
                                    className="flex items-center gap-2 px-6 py-3 bg-[#241F1B] text-white rounded-[3px] text-[11px] font-black uppercase tracking-widest hover:bg-black transition-colors shadow-md shadow-[#241F1B]/10 disabled:opacity-50"
                                >
                                    {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                    Guardar perfil
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* ===== CLÍNICAS ENLACADAS (estado actual) ===== */}
                {activeTab === 'clinicas' && (
                    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2">
                        <SectionTitle icon={<Building2 size={13} />} text="Clínicas enlazadas" />

                        {/* L4a: solicitar enlace con una clínica */}
                        <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-5">
                            <label className={labelCls}>Solicitar enlace con una clínica</label>
                            <div className="flex flex-col sm:flex-row gap-2">
                                <div className="relative flex-1">
                                    <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8A7F74]" />
                                    <input
                                        className={`${inputCls} pl-10`}
                                        placeholder="Email del administrador de la clínica"
                                        value={clinicQuery}
                                        onChange={e => setClinicQuery(e.target.value)}
                                        onKeyDown={e => { if (e.key === 'Enter') requestClinicLink(); }}
                                    />
                                </div>
                                <button
                                    onClick={requestClinicLink}
                                    disabled={requesting}
                                    className="flex items-center justify-center gap-2 px-5 py-3 bg-[#46523C] text-white rounded-[3px] text-[11px] font-black uppercase tracking-widest hover:bg-[#38412f] transition-colors disabled:opacity-50 shrink-0"
                                >
                                    {requesting ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />}
                                    Solicitar enlace
                                </button>
                            </div>
                            <p className="text-[11px] text-[#8A7F74] font-bold mt-2">
                                La clínica recibe la solicitud pendiente y la acepta o rechaza desde su sección de laboratorios.
                            </p>
                        </div>

                        {linksLoading ? (
                            <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-10 text-center text-sm font-bold text-[#5E554E]">
                                Cargando enlaces…
                            </div>
                        ) : links.length === 0 ? (
                            <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-12 text-center">
                                <div className="w-16 h-16 bg-[#FBFAF8] rounded-full flex items-center justify-center text-[#5E554E] mx-auto mb-4">
                                    <Building2 size={28} />
                                </div>
                                <h3 className="font-black text-[#241F1B] text-lg mb-2">Sin clínicas enlazadas todavía</h3>
                                <p className="text-sm text-[#5E554E] max-w-md mx-auto leading-relaxed">
                                    Cuando una clínica te solicite un enlace (o tú lo solicites), aparecerá acá con su estado.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                <p className="text-[11px] uppercase tracking-widest text-[#5E554E] font-black ml-1">
                                    {links.length} {links.length === 1 ? 'clínica enlazada' : 'clínicas enlazadas'}
                                </p>
                                {links.map(link => {
                                    const estado = link.data?.estado || 'pendiente';
                                    const st = ESTADO_STYLE[estado] || ESTADO_STYLE.pendiente;
                                    const pendientePropia = estado === 'pendiente' && link.data?.requested_by === 'clinic';
                                    const pendienteAjena = estado === 'pendiente' && link.data?.requested_by === 'lab';
                                    return (
                                        <div key={link.id} className="bg-white border border-[#D9D2C7] rounded-[3px] p-5 hover:shadow-sm transition-shadow">
                                            <div className="flex items-center justify-between gap-4">
                                                <div className="flex items-center gap-3 min-w-0">
                                                    <div className="w-10 h-10 bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] flex items-center justify-center shrink-0">
                                                        <Building2 size={18} className="text-[#8A7F74]" />
                                                    </div>
                                                    <div className="min-w-0">
                                                        <h3 className="font-black text-[#241F1B] truncate text-sm">{link.admin_email}</h3>
                                                        <p className="text-[10px] text-[#5E554E] uppercase tracking-widest font-bold mt-0.5">
                                                            Solicitud de {link.data?.requested_by === 'lab' ? 'este laboratorio' : 'la clínica'}
                                                            {link.data?.at ? ` · ${new Date(link.data.at).toLocaleDateString('es-CL')}` : ''}
                                                        </p>
                                                    </div>
                                                </div>
                                                <span className={`shrink-0 text-[10px] font-black uppercase tracking-widest px-3 py-1.5 rounded-[3px] border ${st.chip}`}>{st.label}</span>
                                            </div>
                                            {/* L4a: acciones del lab sobre el enlace */}
                                            {pendientePropia && (
                                                <div className="flex gap-2 mt-4 pt-4 border-t border-[#D9D2C7]/50">
                                                    <button
                                                        onClick={() => setLinkEstado(link.id, 'activa')}
                                                        className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-[#46523C] text-white rounded-[3px] text-[11px] font-black uppercase tracking-widest hover:bg-[#38412f] transition-colors"
                                                    >
                                                        <Check size={13} /> Aceptar enlace
                                                    </button>
                                                    <button
                                                        onClick={() => setLinkEstado(link.id, 'rechazada')}
                                                        className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7] rounded-[3px] text-[11px] font-black uppercase tracking-widest hover:text-[#B92323] hover:border-[#B92323]/40 transition-colors"
                                                    >
                                                        <X size={13} /> Rechazar
                                                    </button>
                                                </div>
                                            )}
                                            {pendienteAjena && (
                                                <div className="flex gap-2 mt-4 pt-4 border-t border-[#D9D2C7]/50">
                                                    <button
                                                        onClick={() => setLinkEstado(link.id, 'rechazada')}
                                                        className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7] rounded-[3px] text-[11px] font-black uppercase tracking-widest hover:text-[#B92323] hover:border-[#B92323]/40 transition-colors"
                                                    >
                                                        <X size={13} /> Retirar solicitud
                                                    </button>
                                                </div>
                                            )}
                                            {/* F7: terminar un enlace activa (con confirm boutique) */}
                                            {estado === 'activa' && (
                                                <div className="flex gap-2 mt-4 pt-4 border-t border-[#D9D2C7]/50">
                                                    <button
                                                        onClick={() => setTerminarConfirm(link)}
                                                        className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7] rounded-[3px] text-[11px] font-black uppercase tracking-widest hover:text-[#B92323] hover:border-[#B92323]/40 transition-colors"
                                                        title="Termina el enlace: deja de operar con esta clínica (los trabajos históricos se conservan)"
                                                    >
                                                        <X size={13} /> Terminar enlace
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* ===== TRABAJOS (modelo enlazado: kanban del tenant) ===== */}
                {activeTab === 'trabajos' && (
                    <LabTenantKanban supabase={supabase} session={session} notify={notify} />
                )}

                {/* ===== RESUMEN (T2-2: dashboard del lab) ===== */}
                {activeTab === 'resumen' && (
                    <LabResumenTab supabase={supabase} labEmail={labEmail} labName={labData.name} />
                )}

                {/* ===== REPUTACIÓN (T3-4: evaluaciones de clínicas) ===== */}
                {activeTab === 'reputacion' && (
                    <LabReputacionTab supabase={supabase} labEmail={labEmail} />
                )}

                {/* ===== CATÁLOGO DE TRABAJOS (T2-1) ===== */}
                {activeTab === 'catalogo' && (
                    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2">
                        <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-5">
                            <div className="flex items-start justify-between gap-4 flex-wrap mb-4">
                                <div>
                                    <SectionTitle icon={<Package size={13} />} text="Catálogo de trabajos" />
                                    <p className="text-[11px] text-[#8A7F74] font-bold mt-1.5">
                                        Lo que ve la clínica al crear un trabajo enlazado: nombre, material, precio y plazo estimado.
                                    </p>
                                </div>
                                <button
                                    onClick={() => setCatalogModal({ item: null, isNew: true })}
                                    className="flex items-center gap-1.5 px-4 py-2.5 bg-[#241F1B] text-white rounded-[3px] text-[11px] font-black uppercase tracking-widest hover:bg-black transition-colors shadow-sm"
                                >
                                    <Plus size={14} /> Nuevo trabajo
                                </button>
                            </div>

                            {/* Búsqueda + filtro por categoría */}
                            <div className="flex flex-col sm:flex-row gap-2 mb-4">
                                <div className="relative flex-1">
                                    <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8A7F74]" />
                                    <input
                                        className={`${inputCls} pl-10`}
                                        placeholder="Buscar por nombre, material o nota…"
                                        value={catalogSearch}
                                        onChange={e => setCatalogSearch(e.target.value)}
                                    />
                                </div>
                                <select
                                    className={`${inputCls} sm:w-56`}
                                    value={catalogCat}
                                    onChange={e => setCatalogCat(e.target.value)}
                                >
                                    <option value="all">Todas las categorías</option>
                                    {CATALOGO_CATEGORIAS.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                                </select>
                            </div>

                            {filteredCatalog.length === 0 ? (
                                <div className="border-2 border-dashed border-[#D9D2C7] bg-[#FBFAF8] rounded-[3px] p-10 text-center">
                                    <Package size={28} className="text-[#D3A9A0] mx-auto mb-3" />
                                    <h3 className="font-black text-[#241F1B] text-base mb-1">
                                        {catalogItems.length === 0 ? 'Catálogo vacío' : 'Sin resultados'}
                                    </h3>
                                    <p className="text-xs text-[#5E554E] font-bold max-w-sm mx-auto">
                                        {catalogItems.length === 0
                                            ? 'Agrega los trabajos que ofreces (coronas, bridges, prótesis…): tus clínicas enlazadas los verán al crear una orden.'
                                            : 'Ajusta la búsqueda o el filtro de categoría.'}
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    <p className="text-[11px] uppercase tracking-widest text-[#5E554E] font-black ml-1">
                                        {filteredCatalog.length} trabajo{filteredCatalog.length !== 1 ? 's' : ''}
                                    </p>
                                    {filteredCatalog.map(item => (
                                        <div key={item.id} className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 bg-white border border-[#D9D2C7]/60 rounded-[3px] hover:border-[#46523C] transition-colors">
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <p className="font-black text-[#241F1B] text-sm truncate">{item.nombre}</p>
                                                    <span className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-[3px] bg-[#46523C]/10 text-[#46523C] border border-[#46523C]/20">
                                                        {CATALOGO_CATEGORIAS.find(c => c.id === item.categoria)?.label || item.categoria}
                                                    </span>
                                                </div>
                                                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-[11px] font-bold text-[#5E554E]">
                                                    {item.material && <span>Material: {item.material}</span>}
                                                    <span className="flex items-center gap-1"><Clock size={11} /> {item.duracion_estimada_dias} día{item.duracion_estimada_dias === 1 ? '' : 's'}</span>
                                                    {item.precio > 0 && <span className="text-[#241F1B]">{fmtPrecio(item.precio)}</span>}
                                                </div>
                                                {item.notas && <p className="text-[11px] text-[#8A7F74] font-bold mt-1 truncate" title={item.notas}>{item.notas}</p>}
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <button
                                                    onClick={() => setCatalogModal({ item, isNew: false })}
                                                    className="p-2 text-[#5E554E] hover:text-[#46523C] hover:bg-[#FBFAF8] rounded-[3px] transition-colors"
                                                    title="Editar"
                                                >
                                                    <Pencil size={15} />
                                                </button>
                                                <button
                                                    onClick={() => setCatalogConfirm(item)}
                                                    className="p-2 text-[#D9D2C7] hover:text-[#B92323] hover:bg-[#B92323]/5 rounded-[3px] transition-colors"
                                                    title="Eliminar"
                                                >
                                                    <Trash2 size={15} />
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* ===== LAB PRO (L5: suscripción MercadoPago) ===== */}
                {activeTab === 'suscripcion' && (
                    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-2">
                        <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-6 md:p-8 space-y-5">
                            <SectionTitle icon={<Zap size={13} />} text="Suscripción Lab Pro" />
                            <div className="flex items-start justify-between gap-4 flex-wrap">
                                <div className="space-y-2">
                                    <p className="text-2xl font-black tracking-tight text-[#241F1B]">
                                        Lab Pro
                                        <span className="ml-2 text-sm font-bold text-[#8A7F74]">$14.990 CLP / mes + IVA</span>
                                    </p>
                                    <p className="text-sm font-bold text-[#5E554E] max-w-md">
                                        En preparación: incluirá trabajos externos, multi-técnico, materiales y analítica.
                                        Hoy podés usar el plan gratuito (perfil, catálogo, enlaces, reputación y resumen).
                                    </p>
                                </div>
                                {(() => {
                                    const st = {
                                        active:    { chip: 'bg-[#46523C]/10 text-[#46523C] border-[#46523C]/25', label: 'Activa' },
                                        past_due:  { chip: 'bg-[#D9A86C]/10 text-[#9A6E2C] border-[#D9A86C]/30', label: 'Pago pendiente' },
                                        cancelled: { chip: 'bg-[#B92323]/10 text-[#B92323] border-[#B92323]/25', label: 'Cancelada' },
                                    }[subscription?.status] || { chip: 'bg-[#FBFAF8] text-[#5E554E] border-[#D9D2C7]', label: 'Sin suscripción' };
                                    return (
                                        <span className={`shrink-0 text-[10px] font-black uppercase tracking-widest px-3 py-1.5 rounded-[3px] border ${st.chip}`}>{st.label}</span>
                                    );
                                })()}
                            </div>
                            {subscription?.current_period_end && subscription.status === 'active' && (
                                <p className="text-xs font-bold text-[#5E554E]">
                                    Próximo cobro: {new Date(subscription.current_period_end).toLocaleDateString('es-CL')}
                                </p>
                            )}
                            {subscription?.status !== 'active' && (
                                <div className="pt-2 space-y-2">
                                    <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] text-[11px] font-black uppercase tracking-widest text-[#5E554E]">
                                        <Clock3 size={14} /> Próximamente · cobro no habilitado
                                    </div>
                                    <p className="text-xs font-bold text-[#5E554E] max-w-lg">
                                        Lab Pro está en preparación y no se cobra hasta habilitar sus funciones. Si querés que te avisemos, escribinos.
                                    </p>
                                    <a
                                        href={LAB_PRO_WHATSAPP}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-8 py-3.5 bg-[#241F1B] text-white rounded-[3px] text-[11px] font-black uppercase tracking-widest hover:bg-[#38302B] transition-colors"
                                    >
                                        <MessageCircle size={14} /> Consultar por WhatsApp
                                    </a>
                                </div>
                            )}
                            <div className="pt-4 border-t border-[#D9D2C7]/50">
                                <p className="text-[11px] font-bold text-[#8A7F74] leading-relaxed">
                                    Cuando Lab Pro se habilite, el pago se procesará con MercadoPago (suscripción recurrente) y el estado se actualizará automáticamente con la notificación del pago. Hasta entonces no hay ningún cargo ni checkout activo.
                                </p>
                            </div>
                        </div>
                    </div>
                )}
            </main>

            {/* T2-1: modal boutique de alta/edición de ítem del catálogo */}
            {catalogModal && (
                <CatalogItemModal
                    modal={catalogModal}
                    saving={catalogSaving}
                    onClose={() => setCatalogModal(null)}
                    onSave={saveCatalogItem}
                />
            )}

            {/* T2-1: confirmación de eliminación */}
            {catalogConfirm && (
                <ConfirmModal
                    title="Eliminar del catálogo"
                    message={`¿Eliminar "${catalogConfirm.nombre}"? Las clínicas dejarán de verlo al crear trabajos.`}
                    confirmLabel="Eliminar"
                    danger
                    onConfirm={deleteCatalogItem}
                    onCancel={() => setCatalogConfirm(null)}
                />
            )}

            {/* F7: confirmación boutique de "Terminar enlace" (activa → rechazada
                con nota terminado_por: 'terminado_por_lab' en data) */}
            {terminarConfirm && (
                <ConfirmModal
                    title="Terminar enlace"
                    message={`¿Terminar el enlace con ${terminarConfirm.admin_email}? Los trabajos históricos se conservan.`}
                    confirmLabel="Terminar enlace"
                    danger
                    onConfirm={() => {
                        const link = terminarConfirm;
                        setTerminarConfirm(null);
                        setLinkEstado(link.id, 'rechazada', { data: { terminado_por: 'terminado_por_lab' } });
                    }}
                    onCancel={() => setTerminarConfirm(null)}
                />
            )}
        </div>
    );
}

const inputCls = "w-full p-3.5 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] text-sm focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors";
const labelCls = "text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-1 mb-2 block";

function SectionTitle({ icon, text }) {
    return (
        <div className="flex items-center gap-2">
            <span className="text-[#46523C]">{icon}</span>
            <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">{text}</p>
        </div>
    );
}

function Field({ label, required = false, children }) {
    return (
        <div>
            <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-1 mb-2 block">
                {label} {required && <span className="text-[#D3A9A0]">*</span>}
            </label>
            {children}
        </div>
    );
}

function TabBtn({ active, onClick, icon, label, activeColor }) {
    return (
        <button
            onClick={onClick}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-[3px] font-black text-[11px] uppercase tracking-widest transition-all whitespace-nowrap ${active ? `bg-white shadow-sm border ${activeColor}` : 'text-[#5E554E] hover:text-[#241F1B]'}`}
        >
            {icon} {label}
        </button>
    );
}

// ── T2-1: modal de alta/edición de un ítem del catálogo ────────────────
// Boutique: tinta #241F1B, foco #D3A9A0, rounded-[3px], lucide icons.
function CatalogItemModal({ modal, saving, onClose, onSave }) {
    const editing = modal.item;
    const [form, setForm] = useState(() => ({
        id: editing?.id || null,
        nombre: editing?.nombre || '',
        categoria: editing?.categoria || 'corona',
        material: editing?.material || '',
        precio: editing?.precio != null ? String(editing.precio) : '',
        duracion_estimada_dias: editing?.duracion_estimada_dias != null ? String(editing.duracion_estimada_dias) : '',
        notas: editing?.notas || '',
    }));

    const set = (k) => (e) => setForm(prev => ({ ...prev, [k]: e.target.value }));

    return (
        <div className="fixed inset-0 z-[150] bg-[#241F1B]/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200" onClick={onClose}>
            <div
                className="w-full max-w-lg bg-white border border-[#D9D2C7]/50 rounded-[3px] shadow-2xl p-7 animate-in zoom-in-95 duration-200 overflow-y-auto max-h-[90vh] custom-scrollbar"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex justify-between items-center mb-5 pb-4 border-b border-[#D9D2C7]/50">
                    <div>
                        <h3 className="font-black text-xl text-[#241F1B] tracking-tight flex items-center gap-2">
                            <Package className="text-[#D3A9A0]" size={20} />
                            {editing ? 'Editar trabajo' : 'Nuevo trabajo del catálogo'}
                        </h3>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mt-1">Lo verán tus clínicas enlazadas</p>
                    </div>
                    <button onClick={onClose} className="p-2 text-[#5E554E] hover:bg-[#FBFAF8] hover:text-[#241F1B] rounded-[3px] transition-all">
                        <X size={18} />
                    </button>
                </div>

                <div className="space-y-4">
                    <div>
                        <label className={labelCls}>Nombre del trabajo *</label>
                        <input className={inputCls} placeholder="Ej: Corona zirconio unitaria" value={form.nombre} onChange={set('nombre')} />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label className={labelCls}>Categoría</label>
                            <select className={inputCls} value={form.categoria} onChange={set('categoria')}>
                                {CATALOGO_CATEGORIAS.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className={labelCls}>Material</label>
                            <input className={inputCls} placeholder="Ej: Zirconio monocromo" value={form.material} onChange={set('material')} />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label className={labelCls}>Precio sugerido</label>
                            <div className="relative">
                                <DollarSign size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8A7F74]" />
                                <input type="number" min="0" className={`${inputCls} pl-10`} placeholder="0" value={form.precio} onChange={set('precio')} />
                            </div>
                        </div>
                        <div>
                            <label className={labelCls}>Plazo estimado (días)</label>
                            <div className="relative">
                                <Clock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8A7F74]" />
                                <input type="number" min="0" className={`${inputCls} pl-10`} placeholder="Ej: 7" value={form.duracion_estimada_dias} onChange={set('duracion_estimada_dias')} />
                            </div>
                        </div>
                    </div>

                    <div>
                        <label className={labelCls}>Notas para la clínica</label>
                        <textarea className={`${inputCls} resize-none h-20`} placeholder="Ej: Incluye prueba de estructura…" value={form.notas} onChange={set('notas')} />
                    </div>

                    <div className="flex gap-3 pt-2">
                        <button
                            onClick={onClose}
                            className="px-5 py-3 rounded-[3px] font-black text-[11px] uppercase tracking-widest text-[#5E554E] bg-[#FBFAF8] border border-[#D9D2C7] hover:text-[#241F1B] transition-colors"
                        >
                            Cancelar
                        </button>
                        <button
                            onClick={() => onSave(form)}
                            disabled={saving}
                            className="flex-1 py-3 rounded-[3px] font-black text-[11px] uppercase tracking-widest text-white bg-[#241F1B] hover:bg-black shadow-md shadow-[#241F1B]/15 transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
                        >
                            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                            Guardar en el catálogo
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
