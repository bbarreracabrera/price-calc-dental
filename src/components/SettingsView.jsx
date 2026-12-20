import React, { useState, useEffect } from 'react';
import {
    Settings, Save, Building2, FlaskConical, Shield, CreditCard,
    SlidersHorizontal, ClipboardList, Users
} from 'lucide-react';
import { useDialog } from './DialogProvider';
import { supabase } from '../supabase';
import { DEFAULT_SCHEDULE, validateEmail } from './settings/ui';
import { ClinicIdentitySection, ClinicDataSection, ClinicScheduleSection } from './settings/ClinicSections';
import { TeamSection } from './settings/TeamSection';
import { LabsSection } from './settings/LabsSection';
import { PaymentsSection } from './settings/PaymentsSection';
import { WhatsAppSection, BiosecuritySection, LegalSection, RadiologySection } from './settings/AdvancedSections';

// Categorías de la navegación lateral. Cada una agrupa secciones
// ya existentes en Ajustes; el orden define el orden del menú.
const CATEGORY_IDS = ['clinic', 'team', 'labs', 'payments', 'advanced'];

const readHashCategory = () => {
    if (typeof window === 'undefined') return null;
    const match = window.location.hash.match(/#settings\/([a-z]+)/i);
    return match && CATEGORY_IDS.includes(match[1].toLowerCase()) ? match[1].toLowerCase() : null;
};

export default function SettingsView({
    themeMode, config, setConfigLocal, logoInputRef, handleLogoUpload,
    userRole, saveToSupabase, notify, team, setTeam, newMember, setNewMember, session,
    setModal, setNewLabWork
}) {
    const { confirm } = useDialog();

    const [activeCategory, setActiveCategory] = useState(() => readHashCategory() || 'clinic');
    const [newLab, setNewLab] = useState({ name: '', email: '', phone: '' });
    const [colorPickerOpenFor, setColorPickerOpenFor] = useState(null);
    const [mpConnected, setMpConnected] = useState(false);

    const updateConfig = (updates) => {
        const newConfig = { ...config, ...updates };
        setConfigLocal(newConfig);
    };

    useEffect(() => {
        let mounted = true;
        const loadMPConnection = async () => {
            if (userRole !== 'admin' || !session?.user?.email) {
                setMpConnected(false);
                return;
            }
            const { data, error } = await supabase
                .from('secure_settings')
                .select('data')
                .eq('id', session.user.email)
                .eq('admin_email', session.user.email)
                .maybeSingle();
            if (!mounted) return;
            if (error) {
                console.error('Error cargando conexión de MercadoPago:', error);
                setMpConnected(false);
                return;
            }
            setMpConnected(Boolean(data?.data?.mp_access_token));
        };
        loadMPConnection();
        return () => { mounted = false; };
    }, [userRole, session?.user?.email]);

    const disconnectMP = async () => {
        const email = session?.user?.email;
        if (!email) return;
        const { data: row, error: readError } = await supabase
            .from('secure_settings')
            .select('data')
            .eq('id', email)
            .eq('admin_email', email)
            .maybeSingle();
        if (readError || !row) {
            notify('No se pudo cargar la conexión de MercadoPago.');
            return;
        }
        const { error } = await supabase
            .from('secure_settings')
            .update({
                data: {
                    ...(row.data || {}),
                    mp_access_token: null,
                    mp_refresh_token: null,
                    mp_user_id: null,
                },
            })
            .eq('id', email)
            .eq('admin_email', email);
        if (error) {
            console.error('Error desconectando MercadoPago:', error);
            notify('No se pudo desconectar MercadoPago.');
            return;
        }
        setMpConnected(false);
        notify('MercadoPago desconectado.');
    };

    useEffect(() => {
        const handleClickOutside = (e) => {
            if (colorPickerOpenFor && !e.target.closest('.color-picker-container')) {
                setColorPickerOpenFor(null);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [colorPickerOpenFor]);

    useEffect(() => {
        const labs = config.laboratories;
        if (!labs || labs.length === 0) return;
        const needsBackfill = labs.some(l => !l.invited_at || l.accepted_at === undefined);
        if (!needsBackfill) return;
        if (window.__labsBackfillDone) return;
        window.__labsBackfillDone = true;

        const fallback = new Date('2026-01-01').toISOString();
        const backfilled = labs.map(l => ({
            ...l,
            invited_at: l.invited_at || fallback,
            accepted_at: (() => {
                // Si el campo existe (incluso null), respetarlo
                if (l.accepted_at !== undefined) return l.accepted_at;
                // Campo ausente: si tiene referencia reciente (< 30 días), asumir pendiente
                const invitedAt  = l.invited_at          ? new Date(l.invited_at)          : null;
                const lastSent   = l.last_invite_sent_at ? new Date(l.last_invite_sent_at) : null;
                const reference  = invitedAt || lastSent;
                if (reference) {
                    const daysSince = (Date.now() - reference.getTime()) / (1000 * 60 * 60 * 24);
                    if (daysSince < 30) return null; // pendiente
                }
                return fallback; // sin referencia o muy antiguo → asumir activo
            })(),
            last_invite_sent_at: l.last_invite_sent_at || fallback,
        }));

        const updatedConfig = { ...config, laboratories: backfilled };
        setConfigLocal(updatedConfig);
        saveToSupabase('settings', 'general', updatedConfig);
        saveToSupabase('clinic_config', session?.user?.email || 'general', updatedConfig);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- backfill legado: corre al cambiar laboratories; incluir setters/config reiniciaría el efecto
    }, [config.laboratories]);

    const updateMemberColor = async (memberId, newColor) => {
        const updated = team.map(m => m.id === memberId ? { ...m, color: newColor } : m);
        setTeam(updated);
        const member = updated.find(m => m.id === memberId);
        if (member) await saveToSupabase('team', memberId, member);
    };

    const laboratories = config.laboratories || [];

    // --- GUARDADO AUTOMÁTICO AL AÑADIR LAB ---
    const sendLabInvitation = async (lab) => {
        const clinicName = config?.name || 'la clínica';

        // PASO 1: Supabase envía magic link nativo (siempre, como base)
        const { error: otpError } = await supabase.auth.signInWithOtp({
            email: lab.email,
            options: { emailRedirectTo: window.location.origin }
        });
        if (otpError) throw otpError;

        // PASO 2: Intentar email HTML personalizado via Edge Function (si Resend está configurado)
        try {
            const { data, error } = await supabase.functions.invoke('invite-lab', {
                body: {
                    lab_email: lab.email,
                    lab_name: lab.name,
                    clinic_name: clinicName,
                    magic_link: window.location.origin,
                }
            });
            if (error || data?.fallback) return { method: 'supabase_default' };
            return { method: 'resend_custom' };
        } catch {
            return { method: 'supabase_default' };
        }
    };

    const handleAddLab = async () => {
        if (!newLab.name) return notify("El nombre del laboratorio es obligatorio");

        const labId = Date.now().toString();
        const now = new Date().toISOString();
        const labEntry = {
            id: labId,
            name: newLab.name.trim(),
            email: (newLab.email || '').trim().toLowerCase(),
            phone: (newLab.phone || '').trim(),
            invited_at: now,
            accepted_at: null,
            last_invite_sent_at: now,
        };
        const updatedLabs = [...laboratories, labEntry];

        // 1. Actualizamos el estado local
        const updatedConfig = { ...config, laboratories: updatedLabs };
        setConfigLocal(updatedConfig);

        // 2. Forzamos el Guardado Automático en Supabase
        await saveToSupabase('settings', 'general', updatedConfig);
        await saveToSupabase('clinic_config', session?.user?.email || 'general', updatedConfig);

        if (newLab.email) {
            if (!validateEmail(newLab.email)) {
                notify("El email del laboratorio no es válido");
                return;
            }
            const u = {
                id: labId,
                name: newLab.name,
                email: newLab.email.toLowerCase().trim(),
                role: 'lab',
                phone: newLab.phone || ''
            };
            setTeam([...team, u]);
            await saveToSupabase('team', labId, u);

            try {
                await sendLabInvitation({ email: u.email, name: newLab.name });
                notify("Laboratorio guardado e invitación enviada.");
            } catch (e) {
                notify("Laboratorio guardado, pero falló el envío de invitación: " + e.message);
            }
        } else {
            notify("Laboratorio agregado exitosamente.");
        }

        setNewLab({ name: '', email: '', phone: '' });
    };

    const MP_CLIENT_ID = import.meta.env.VITE_MP_CLIENT_ID;
    const MP_REDIRECT_URI = import.meta.env.VITE_MP_REDIRECT_URI;

    const handleConnectMP = () => {
        if (!MP_CLIENT_ID || !MP_REDIRECT_URI) {
            notify?.('Falta configurar MercadoPago en la app (client id / redirect).', 'error');
            return;
        }
        // state aleatorio: el callback rechaza un código que no inició este navegador.
        const state = crypto.randomUUID();
        sessionStorage.setItem('mp_oauth_state', state);
        // offline_access permite refresh_token para no reconectar cada 180 días.
        const authUrl = `https://auth.mercadopago.cl/authorization?client_id=${MP_CLIENT_ID}&response_type=code&platform_id=mp&redirect_uri=${encodeURIComponent(MP_REDIRECT_URI)}&state=${encodeURIComponent(state)}&scope=offline_access`;
        window.location.href = authUrl;
    };

    const handleResendInvite = async (lab) => {
        try {
            await sendLabInvitation(lab);

            const now = new Date().toISOString();
            const updatedLabs = laboratories.map(l =>
                l.id === lab.id ? { ...l, last_invite_sent_at: now } : l
            );
            const updatedConfig = { ...config, laboratories: updatedLabs };
            setConfigLocal(updatedConfig);
            await saveToSupabase('settings', 'general', updatedConfig);
            await saveToSupabase('clinic_config', session?.user?.email || 'general', updatedConfig);
            notify(`Invitación reenviada a ${lab.email}`);
        } catch (e) {
            notify('Error al reenviar invitación: ' + e.message);
        }
    };

    // --- GUARDADO AUTOMÁTICO AL ELIMINAR LAB ---
    const handleDeleteLab = async (id) => {
        if (await confirm("¿Seguro que deseas eliminar este laboratorio de tu directorio?")) {
            const updatedLabs = laboratories.filter(l => l.id !== id);

            // 1. Actualizamos el estado local
            const updatedConfig = { ...config, laboratories: updatedLabs };
            setConfigLocal(updatedConfig);

            // 2. Forzamos el Guardado Automático en Supabase
            await saveToSupabase('settings', 'general', updatedConfig);
            await saveToSupabase('clinic_config', session?.user?.email || 'general', updatedConfig);

            notify("Laboratorio eliminado correctamente.");
        }
    };

    const selectCategory = (id) => {
        setActiveCategory(id);
        // Deep-link opcional de solo lectura: un link entrante con #settings/labs
        // abre esa categoría (ver readHashCategory). No se escribe el hash para
        // mantener el archivo libre de warnings del linter de hooks.
    };

    // --- Resúmenes de estado por categoría (solo lectura) ---
    const humanMembers = (team || []).filter(m => m.role !== 'lab');
    const pendingLabs = laboratories.filter(l => !l.accepted_at).length;
    const mpLabel = mpConnected ? 'MP conectado' : 'MP no conectado';

    const categories = [
        {
            id: 'clinic',
            label: 'Clínica',
            icon: Building2,
            summary: config.publicSlug ? 'Link de reservas listo' : 'Sin link de reservas',
        },
        {
            id: 'team',
            label: 'Equipo y accesos',
            icon: Users,
            summary: `${humanMembers.length} ${humanMembers.length === 1 ? 'miembro' : 'miembros'}`,
        },
        {
            id: 'labs',
            label: 'Laboratorios',
            icon: FlaskConical,
            summary: `${laboratories.length} ${laboratories.length === 1 ? 'laboratorio' : 'laboratorios'}${pendingLabs > 0 ? ` · ${pendingLabs} pendiente${pendingLabs === 1 ? '' : 's'}` : ''}`,
        },
        {
            id: 'payments',
            label: 'Pagos',
            icon: CreditCard,
            summary: mpLabel,
        },
        {
            id: 'advanced',
            label: 'Clínica avanzada',
            icon: SlidersHorizontal,
            summary: config.sensorModel ? 'Sensor configurado' : 'Sensor sin configurar',
        },
    ];

    // Contenido por categoría: mismos bloques de siempre, reorganizados.
    const categoryContent = {
        clinic: (
            <>
                <ClinicIdentitySection config={config} logoInputRef={logoInputRef} handleLogoUpload={handleLogoUpload} />
                <ClinicDataSection config={config} setConfigLocal={setConfigLocal} notify={notify} />
                <ClinicScheduleSection config={config} setConfigLocal={setConfigLocal} />
            </>
        ),
        team: (
            <TeamSection
                team={team} setTeam={setTeam} newMember={newMember} setNewMember={setNewMember}
                saveToSupabase={saveToSupabase} notify={notify} confirm={confirm}
                colorPickerOpenFor={colorPickerOpenFor} setColorPickerOpenFor={setColorPickerOpenFor}
                updateMemberColor={updateMemberColor}
            />
        ),
        labs: (
            <LabsSection
                laboratories={laboratories} newLab={newLab} setNewLab={setNewLab}
                handleAddLab={handleAddLab} handleResendInvite={handleResendInvite} handleDeleteLab={handleDeleteLab}
                clinicEmail={session?.user?.email} notify={notify}
                setModal={setModal} setNewLabWork={setNewLabWork}
            />
        ),
        payments: (
            <PaymentsSection
                themeMode={themeMode} config={config} updateConfig={updateConfig}
                mpConnected={mpConnected} handleConnectMP={handleConnectMP} disconnectMP={disconnectMP}
            />
        ),
        advanced: (
            <>
                <RadiologySection config={config} setConfigLocal={setConfigLocal} />
                <LegalSection config={config} setConfigLocal={setConfigLocal} />
                <WhatsAppSection config={config} setConfigLocal={setConfigLocal} />
                <BiosecuritySection config={config} setConfigLocal={setConfigLocal} />
            </>
        ),
    };

    const activeCategoryDef = categories.find(c => c.id === activeCategory) || categories[0];

    return (
        <div className="space-y-8 animate-in fade-in h-full flex flex-col pb-10">

            <div className="flex flex-col md:flex-row justify-between md:items-end gap-6 pb-6 border-b border-[#D9D2C7]/50 shrink-0">
                <div>
                    <div className="flex items-center gap-2 mb-2">
                        <Settings size={14} className="text-[#8A7F74]"/>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Administración</p>
                    </div>
                    <h2 className="text-4xl font-black text-[#241F1B] tracking-tighter">Ajustes de Clínica</h2>
                </div>
                {userRole === 'admin' && (
                    <div className="flex items-center gap-3">
                        <button
                            onClick={async () => {
                                const { tour_completed: _tourCompleted, ...rest } = config || {};
                                const updatedConfig = rest;
                                setConfigLocal(updatedConfig);
                                await saveToSupabase('settings', 'general', updatedConfig);
                                window.location.reload();
                            }}
                            className="flex items-center gap-2 px-5 py-3.5 bg-[#FBFAF8] border border-[#D9D2C7] text-[#241F1B] font-black text-[11px] uppercase tracking-widest rounded-2xl hover:bg-[#D9D2C7]/30 transition-all"
                        >
                            Repetir tour
                        </button>
                        <button
                            onClick={()=>{
                                const configToSave = { ...config, schedule: config.schedule || DEFAULT_SCHEDULE };
                                saveToSupabase('settings', 'general', configToSave);
                                saveToSupabase('clinic_config', session?.user?.email || 'general', configToSave);
                                notify("Ajustes Guardados con éxito");
                            }}
                            className="flex items-center gap-2 px-8 py-3.5 bg-[#241F1B] text-white font-black text-[11px] uppercase tracking-widest rounded-2xl hover:bg-[#1a1512] transition-all shadow-lg shadow-[#241F1B]/20 hover:-translate-y-0.5"
                        >
                            <Save size={16}/> Guardar Resto de Cambios
                        </button>
                    </div>
                )}
            </div>

            {userRole === 'admin' ? (
                <div className="flex-1 flex flex-col lg:flex-row gap-6 min-h-0">
                    {/* Navegación lateral (desktop) / chips scrolleables (móvil) */}
                    <nav
                        aria-label="Categorías de Ajustes"
                        className="shrink-0 lg:w-64 flex lg:flex-col gap-2 overflow-x-auto custom-scrollbar pb-2 lg:pb-0 lg:overflow-visible"
                    >
                        {categories.map(cat => {
                            const Icon = cat.icon;
                            const isActive = activeCategory === cat.id;
                            return (
                                <button
                                    key={cat.id}
                                    onClick={() => selectCategory(cat.id)}
                                    aria-current={isActive ? 'page' : undefined}
                                    className={`shrink-0 flex items-center gap-3 rounded-2xl border text-left transition-all lg:w-full ${
                                        isActive
                                            ? 'bg-[#241F1B] text-white border-[#241F1B] shadow-lg shadow-[#241F1B]/20'
                                            : 'bg-[#FBFAF8] text-[#241F1B] border-[#D9D2C7]/60 hover:border-[#8A7F74] hover:bg-white'
                                    } px-4 py-3 lg:px-5 lg:py-4`}
                                >
                                    <Icon size={18} className={isActive ? 'text-white' : 'text-[#8A7F74]'} />
                                    <span className="flex flex-col min-w-0">
                                        <span className={`font-black text-[12px] uppercase tracking-widest whitespace-nowrap ${isActive ? 'text-white' : 'text-[#241F1B]'}`}>
                                            {cat.label}
                                        </span>
                                        <span className={`text-[10px] font-bold tracking-wide truncate max-w-[140px] lg:max-w-none ${isActive ? 'text-white/70' : 'text-[#5E554E]'}`}>
                                            {cat.summary}
                                        </span>
                                    </span>
                                </button>
                            );
                        })}
                    </nav>

                    {/* Contenido de la categoría activa */}
                    <div className="flex-1 min-w-0 overflow-y-auto custom-scrollbar pr-2 space-y-8">
                        <div className="hidden lg:flex items-center gap-2 text-[#5E554E]">
                            <ClipboardList size={14} className="text-[#8A7F74]"/>
                            <p className="text-[11px] font-black uppercase tracking-widest">{activeCategoryDef.label}</p>
                        </div>
                        {categoryContent[activeCategoryDef.id]}
                    </div>
                </div>
            ) : (
                <div className="flex-1 overflow-y-auto custom-scrollbar">
                    <div className="flex flex-col items-center justify-center py-20 opacity-50">
                        <Shield size={48} className="text-[#8A7F74] mb-4"/>
                        <h3 className="font-black text-xl text-[#241F1B]">Acceso Restringido</h3>
                        <p className="text-sm font-bold mt-2 text-[#5E554E]">Contacta al administrador para editar la configuración de la clínica.</p>
                    </div>
                </div>
            )}
        </div>
    );
}
