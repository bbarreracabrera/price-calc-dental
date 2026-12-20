import React, { useState, useEffect } from 'react';
import { Star, Zap, CheckCircle2, Lock, MessageCircle, Clock3 } from 'lucide-react';

// Reloj encapsulado en helper de módulo: la vigencia del trial se evalúa al
// renderizar con la hora actual, igual que antes.
const ahoraMs = () => Date.now();

// Contacto comercial (mismo número publicado en la landing de laboratorios).
const WHATSAPP_LAB_PRO = 'https://wa.me/56932745439?text=' + encodeURIComponent(
    'Hola, quiero consultar por Lab Pro en Chronoa. ¿Cuándo se habilita?'
);

/**
 * Banner de suscripción Lab Pro (portal del laboratorio invitado).
 *
 * IMPORTANTE (P2 QA / decisión de producto): Lab Pro está EN PREPARACIÓN.
 * - El precio de referencia es $14.990 + IVA/mes (igual que la landing).
 * - NO se muestra ni enlaza un checkout de MercadoPago: el plan todavía no
 *   tiene un ID real y su enlace llevaba a un pago inválido; no se cobra.
 * - Los CTA de pago se reemplazaron por "Consultar por WhatsApp".
 * Cuando se habilite el cobro habrá que crear el plan real y volver a cablear
 * el checkout en este componente.
 */
export default function LabSubscriptionBanner({ supabase, labEmail }) {
    const [subscription, setSubscription] = useState(null);
    const [loading, setLoading] = useState(true);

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

    // Si ya es Pro (suscripción histórica activa), mostrar badge discreto.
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

    // Si está en trial (histórico): informar sin botón de pago.
    if (isTrial) {
        const daysLeft = Math.ceil(
            (new Date(subscription.trial_ends_at).getTime() - ahora) / (1000 * 60 * 60 * 24)
        );
        return (
            <div className="bg-[#D9A86C]/10 border border-[#D9A86C]/25 rounded-[3px] p-5">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div className="space-y-1">
                        <div className="flex items-center gap-2">
                            <Zap size={14} className="text-[#9A6E2C]" />
                            <span className="text-[11px] font-black uppercase tracking-widest text-[#9A6E2C]">Trial Pro — {daysLeft} días restantes</span>
                        </div>
                        <p className="text-xs text-[#9A6E2C] font-medium">
                            Estás probando Lab Pro. El cobro automático aún no está habilitado: no se realizará ningún cargo mientras el plan siga en preparación.
                        </p>
                    </div>
                    <a
                        href={WHATSAPP_LAB_PRO}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 flex items-center gap-1.5 px-4 py-2 bg-[#9A6E2C] text-white rounded-[3px] text-[11px] font-black uppercase tracking-widest hover:bg-[#7A5A22] transition-colors"
                    >
                        <MessageCircle size={12} /> Consultar
                    </a>
                </div>
            </div>
        );
    }

    // Plan Free — Lab Pro en preparación: precio de referencia y contacto, sin pago.
    return (
        <div className="bg-[#241F1B] rounded-[3px] p-6 text-white relative overflow-hidden">
            <div className="absolute top-0 right-0 p-6 opacity-5 pointer-events-none">
                <Star size={120} />
            </div>
            <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                        <Lock size={14} className="text-[#D3A9A0]" />
                        <span className="text-[11px] font-black uppercase tracking-widest text-[#D3A9A0]">Plan Gratuito</span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#D9A86C]/20 text-[#E9C89B] text-[10px] font-black uppercase tracking-widest">
                            <Clock3 size={10} /> Lab Pro · en preparación
                        </span>
                    </div>
                    <h3 className="text-lg font-black">Lab Pro — $14.990 + IVA/mes</h3>
                    <p className="text-xs font-bold text-white/70 max-w-xl">
                        Las funciones Pro están en preparación y <span className="text-white">no se cobran hasta habilitarse</span>. Hoy usás el plan gratuito.
                    </p>
                    <div className="flex flex-wrap gap-x-6 gap-y-2">
                        {[
                            'Trabajos externos, multi-técnico y materiales: en preparación',
                            'Analítica de producción: en preparación',
                        ].map((f, i) => (
                            <div key={i} className="flex items-center gap-1.5 text-[11px] font-bold text-white/60">
                                <CheckCircle2 size={10} className="text-[#D3A9A0]" /> {f}
                            </div>
                        ))}
                    </div>
                </div>
                <a
                    href={WHATSAPP_LAB_PRO}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 flex items-center gap-2 px-6 py-3 bg-white text-[#241F1B] rounded-[3px] font-black text-xs uppercase tracking-widest hover:bg-[#FBFAF8] transition-colors shadow-lg"
                >
                    <MessageCircle size={14} />
                    Consultar por WhatsApp
                </a>
            </div>
        </div>
    );
}
