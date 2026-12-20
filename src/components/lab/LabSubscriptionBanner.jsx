import React, { useState, useEffect } from 'react';
import { Star, Zap, ArrowRight, CheckCircle2, Lock } from 'lucide-react';

// Reloj encapsulado en helper de módulo: la vigencia del trial se evalúa al
// renderizar con la hora actual, igual que antes.
const ahoraMs = () => Date.now();

/**
 * Banner de suscripción Lab Pro.
 * Muestra el plan actual del laboratorio y CTA para upgrade.
 */
export default function LabSubscriptionBanner({ supabase, labEmail }) {
    const [subscription, setSubscription] = useState(null);
    const [loading, setLoading] = useState(true);

    // URL del plan Lab Pro en MercadoPago (Preapproval Plan)
    // Configurable vía VITE_MP_LAB_PLAN_URL; si no, placeholder a reemplazar
    // con el preapproval_plan_id real creado en el dashboard de MercadoPago.
    const MP_LAB_PRO_URL = import.meta.env.VITE_MP_LAB_PLAN_URL || 'https://www.mercadopago.cl/subscriptions/checkout?preapproval_plan_id=LAB_PRO_PLAN_ID';

    useEffect(() => {
        if (!labEmail) return;
        supabase
            .from('lab_subscriptions')
            .select('plan_type, status, monthly_fee, next_billing_date, trial_ends_at')
            .eq('lab_email', labEmail)
            .maybeSingle()
            .then(({ data }) => {
                setSubscription(data);
                setLoading(false);
            });
    }, [labEmail, supabase]);

    if (loading) return null;

    const isPro = subscription?.plan_type === 'pro' && subscription?.status === 'active';
    const ahora = ahoraMs();
    const isTrial = subscription?.trial_ends_at && new Date(subscription.trial_ends_at) > new Date(ahora);

    // Si ya es Pro, mostrar badge discreto
    if (isPro) {
        return (
            <div className="flex items-center gap-2 px-4 py-2 bg-[#5F7A61]/10 border border-[#5F7A61]/20 rounded-[3px]">
                <Star size={14} className="text-[#5F7A61] fill-[#5F7A61]" />
                <span className="text-[11px] font-black uppercase tracking-widest text-[#5F7A61]">Lab Pro Activo</span>
                {subscription?.next_billing_date && (
                    <span className="text-[11px] text-[#5F7A61] font-bold ml-2">
                        · Próximo cobro: {new Date(subscription.next_billing_date).toLocaleDateString('es-CL')}
                    </span>
                )}
            </div>
        );
    }

    // Si está en trial
    if (isTrial) {
        const daysLeft = Math.ceil(
            (new Date(subscription.trial_ends_at).getTime() - ahora) / (1000 * 60 * 60 * 24)
        );
        return (
            <div className="bg-[#D9A86C]/10 border border-[#D9A86C]/25 rounded-[3px] p-5">
                <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                        <div className="flex items-center gap-2">
                            <Zap size={14} className="text-[#9A6E2C]" />
                            <span className="text-[11px] font-black uppercase tracking-widest text-[#9A6E2C]">Trial Pro — {daysLeft} días restantes</span>
                        </div>
                        <p className="text-xs text-[#9A6E2C] font-medium">Estás probando Lab Pro. Activa tu suscripción para no perder el acceso.</p>
                    </div>
                    <a
                        href={MP_LAB_PRO_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 flex items-center gap-1.5 px-4 py-2 bg-[#9A6E2C] text-white rounded-[3px] text-[11px] font-black uppercase tracking-widest hover:bg-[#7A5A22] transition-colors"
                    >
                        Activar <ArrowRight size={12} />
                    </a>
                </div>
            </div>
        );
    }

    // Plan Free — mostrar CTA para upgrade
    return (
        <div className="bg-[#241F1B] rounded-[3px] p-6 text-white relative overflow-hidden">
            <div className="absolute top-0 right-0 p-6 opacity-5 pointer-events-none">
                <Star size={120} />
            </div>
            <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="space-y-2">
                    <div className="flex items-center gap-2">
                        <Lock size={14} className="text-[#D3A9A0]" />
                        <span className="text-[11px] font-black uppercase tracking-widest text-[#D3A9A0]">Plan Gratuito</span>
                    </div>
                    <h3 className="text-lg font-black">Lab Pro — $14.990/mes (funciones Pro en preparación)</h3>
                    <div className="flex flex-wrap gap-x-6 gap-y-2">
                        {[
                            'Onboarding personalizado',
                            'Soporte prioritario por WhatsApp',
                            'Trabajos externos, multi-técnico y materiales: en preparación',
                        ].map((f, i) => (
                            <div key={i} className="flex items-center gap-1.5 text-[11px] font-bold text-white/60">
                                <CheckCircle2 size={10} className="text-[#D3A9A0]" /> {f}
                            </div>
                        ))}
                    </div>
                </div>
                <a
                    href={MP_LAB_PRO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 flex items-center gap-2 px-6 py-3 bg-white text-[#241F1B] rounded-[3px] font-black text-xs uppercase tracking-widest hover:bg-[#FBFAF8] transition-colors shadow-lg"
                >
                    <Star size={14} className="fill-[#241F1B]" />
                    Upgrade a Pro
                </a>
            </div>
        </div>
    );
}
