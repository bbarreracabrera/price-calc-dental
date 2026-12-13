import React, { useEffect, useState } from 'react';
import { Cloud, FlaskConical, LogOut } from 'lucide-react';
import LoadingScreen from '../LoadingScreen';

/**
 * Shining Cloud Labs — Shell del laboratorio (modelo enlazado, Tanda 1)
 * ====================================================================
 * Vista raíz para laboratorios auto-registrados como tenant propio
 * (public.labs). Es INDEPENDIENTE del portal invitado (LabDashboard +
 * team + lab_works): ese flujo sigue intacto para labs invitados.
 *
 * Tanda 1 v1: pestañas "Mi Laboratorio" (perfil) y "Clínicas enlazadas"
 * (clinic_labs), más acceso al portal de producción (kanban existente).
 */
export default function LabShell({ supabase, session, labProfile, setLabProfile }) {
    const [activeTab, setActiveTab] = useState('perfil');
    const [loading, setLoading] = useState(!labProfile);

    // Recarga el tenant propio (vuelta desde MP, refresh, edición externa).
    useEffect(() => {
        if (!session?.user?.email) return;
        let mounted = true;
        supabase
            .from('labs')
            .select('id, admin_email, data')
            .eq('admin_email', session.user.email)
            .is('deleted_at', null)
            .maybeSingle()
            .then(({ data, error }) => {
                if (!mounted) return;
                if (error) console.error('[LabShell] error cargando tenant:', error.message);
                if (data) setLabProfile(data);
                setLoading(false);
            });
        return () => { mounted = false; };
    }, [session?.user?.email]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleSignOut = async () => {
        await supabase.auth.signOut();
    };

    if (loading) return <LoadingScreen />;

    const labData = labProfile?.data || {};

    return (
        <div className="min-h-screen flex flex-col">
            {/* ENCABEZADO */}
            <header className="bg-white border-b border-[#D9D2C7]/60 sticky top-0 z-30">
                <div className="max-w-5xl mx-auto px-4 md:px-8 py-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 bg-gradient-to-br from-[#46523C] to-[#241F1B] rounded-[3px] flex items-center justify-center shrink-0 shadow-md shadow-[#241F1B]/10">
                            <Cloud className="text-white" size={20} strokeWidth={2.5} />
                        </div>
                        <div className="min-w-0">
                            <p className="text-[10px] font-black uppercase tracking-widest text-[#8A7F74] leading-tight">Shining Cloud Labs</p>
                            <h1 className="font-black text-[#241F1B] tracking-tight truncate leading-tight">{labData.name || 'Mi Laboratorio'}</h1>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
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
                    <TabBtn active={activeTab === 'clinicas'} onClick={() => setActiveTab('clinicas')} icon={<Cloud size={14} />} label="Clínicas enlazadas" activeColor="text-[#D3A9A0] border-[#D3A9A0]/30" />
                </div>
            </nav>

            {/* CONTENIDO */}
            <main className="max-w-5xl mx-auto w-full px-4 md:px-8 py-6 flex-1">
                {activeTab === 'perfil' && (
                    <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-8 text-center">
                        <FlaskConical size={32} className="text-[#46523C] mx-auto mb-3" />
                        <h2 className="font-black text-[#241F1B] text-lg">Perfil del laboratorio</h2>
                        <p className="text-sm text-[#5E554E] mt-1">Sección en construcción (Tanda 1, ítem L3).</p>
                    </div>
                )}
                {activeTab === 'clinicas' && (
                    <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-8 text-center">
                        <Cloud size={32} className="text-[#D3A9A0] mx-auto mb-3" />
                        <h2 className="font-black text-[#241F1B] text-lg">Clínicas enlazadas</h2>
                        <p className="text-sm text-[#5E554E] mt-1">Sección en construcción (Tanda 1, ítem L4).</p>
                    </div>
                )}
            </main>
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
