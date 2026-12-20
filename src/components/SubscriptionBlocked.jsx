import React, { useState } from 'react';
import { Toaster } from 'react-hot-toast';
import { Lock, Loader2, RefreshCw, Eye, Cloud } from 'lucide-react';
import { BILLING_DISABLED_MESSAGE, isBillingNotEnabled, readInvokeErrorPayload } from '../utils/saasSubscribeErrors';

/**
 * Chronoa Lab — Pantalla de bloqueo por suscripción vencida (L6)
 * ====================================================================
 * Pantalla boutique compartida por clínicas y labs. Regla de lectura
 * mínima definida en Tanda 1: los datos/fichas siguen VISIBLES en modo
 * solo lectura (el botón secundario entra al workspace con el guard de
 * escritura activo); la ESCRITURA queda bloqueada hasta renovar.
 *
 * CTA "Renovar": mismo patrón de suscripción que clínicas — invoca
 * saas-subscribe (con entity_type='lab' si el bloqueado es un lab) y
 * redirige al checkout de MercadoPago (init_point).
 */
export default function SubscriptionBlocked({ kind = 'clinic', email, subscription, supabase, onEnterReadOnly }) {
    const [renewing, setRenewing] = useState(false);
    const [error, setError] = useState('');

    const esLab = kind === 'lab';
    const status = subscription?.status || 'vencida';
    const statusLabel = {
        past_due: 'Pago pendiente / en mora',
        cancelled: 'Suscripción cancelada',
        vencida: 'Período vencido',
    }[status] || 'Período vencido';

    const handleRenew = async () => {
        if (renewing) return;
        setRenewing(true);
        setError('');
        try {
            const body = { email };
            if (esLab) body.entity_type = 'lab';
            const { data, error: fnError } = await supabase.functions.invoke('saas-subscribe', { body });
            // billing_not_enabled es un estado temporario (cobro apagado), no
            // una falla: mostrar el mensaje específico y no el genérico.
            const errPayload = fnError ? ((await readInvokeErrorPayload(fnError)) ?? data) : data;
            if (isBillingNotEnabled(errPayload)) {
                setError(BILLING_DISABLED_MESSAGE);
                setRenewing(false);
                return;
            }
            if (fnError) throw fnError;
            if (!data?.init_point) throw new Error('No se pudo iniciar la renovación. Intenta más tarde.');
            window.location.href = data.init_point;
        } catch (err) {
            console.error('[SubscriptionBlocked] error saas-subscribe:', err?.message || err);
            setError('No se pudo iniciar la renovación. Intenta más tarde.');
            setRenewing(false);
        }
    };

    return (
        <div className="min-h-screen bg-[#FBFAF8] text-[#2A2421] font-sans flex items-center justify-center p-6">
            {/* F8/M4: Toaster propio — el aviso de pago registrado (?pago=exitoso)
                también debe verse mientras el bloqueo sigue activo. */}
            <Toaster position="bottom-center" />
            <div className="w-full max-w-md bg-white border border-[#D9D2C7] rounded-[3px] shadow-md shadow-[#241F1B]/5 p-8 md:p-10 text-center space-y-6 animate-in fade-in slide-in-from-bottom-2">
                <div className="w-16 h-16 rounded-[3px] bg-[#B92323]/10 border border-[#B92323]/20 flex items-center justify-center mx-auto">
                    <Lock size={26} className="text-[#B92323]" />
                </div>

                <div className="space-y-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-[#8A7F74] flex items-center justify-center gap-1.5">
                        <Cloud size={12} /> Chronoa {esLab ? 'Labs' : 'Dental'}
                    </p>
                    <h1 className="text-2xl font-black tracking-tight text-[#241F1B]">Suscripción vencida</h1>
                    <p className="text-sm font-bold text-[#5E554E] leading-relaxed">
                        {statusLabel}. Tu cuenta sigue activa y tus datos intactos, pero en
                        modo <strong>solo lectura</strong> hasta que renueves el plan.
                    </p>
                </div>

                <div className="bg-[#FBFAF8] border border-[#D9D2C7]/60 rounded-[3px] p-4 text-left space-y-1.5">
                    <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Cuenta</p>
                    <p className="text-sm font-bold text-[#241F1B] break-all">{email}</p>
                    {subscription?.current_period_end || subscription?.next_billing_date ? (
                        <p className="text-xs font-bold text-[#8A7F74]">
                            Fin del último período: {new Date(subscription.current_period_end || subscription.next_billing_date).toLocaleDateString('es-CL')}
                        </p>
                    ) : null}
                </div>

                <div className="space-y-3">
                    <button
                        onClick={handleRenew}
                        disabled={renewing}
                        className="w-full flex items-center justify-center gap-2 py-3.5 bg-[#241F1B] text-white rounded-[3px] text-[11px] font-black uppercase tracking-widest hover:bg-[#38302B] transition-colors disabled:opacity-60"
                    >
                        {renewing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                        Renovar
                    </button>
                    {error && <p className="text-xs font-bold text-[#B92323]">{error}</p>}
                    <button
                        onClick={onEnterReadOnly}
                        className="w-full flex items-center justify-center gap-2 py-3 bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7] rounded-[3px] text-[11px] font-black uppercase tracking-widest hover:text-[#241F1B] hover:border-[#8A7F74] transition-colors"
                    >
                        <Eye size={14} /> Ver mis datos en modo lectura
                    </button>
                </div>

                <p className="text-[11px] font-bold text-[#8A7F74] leading-relaxed">
                    El pago se procesa con MercadoPago. Tras renovar, recarga la página: el estado se actualiza automáticamente cuando MercadoPago confirma el cobro.
                </p>
            </div>
        </div>
    );
}

/**
 * Chip flotante del modo solo lectura (visible tras "Ver mis datos en
 * modo lectura"): recuerda el bloqueo y permite renovar sin salir.
 */
export function ReadOnlyChip({ onRenew, renewing }) {
    return (
        <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 bg-[#241F1B] text-white rounded-[3px] pl-3 pr-1.5 py-1.5 shadow-lg shadow-[#241F1B]/30">
            <Lock size={12} className="text-[#D9A86C]" />
            <span className="text-[10px] font-black uppercase tracking-widest">Modo lectura · suscripción vencida</span>
            <button
                onClick={onRenew}
                disabled={renewing}
                className="ml-1 px-2.5 py-1.5 bg-white text-[#241F1B] rounded-[2px] text-[10px] font-black uppercase tracking-widest hover:bg-[#FBFAF8] transition-colors disabled:opacity-60"
            >
                {renewing ? '...' : 'Renovar'}
            </button>
        </div>
    );
}
