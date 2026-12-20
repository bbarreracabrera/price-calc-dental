import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { X, Copy, Check, ExternalLink, QrCode, Loader2, MessageCircle, AlertCircle } from 'lucide-react';
import { supabase } from '../supabase';
import { saldoPendienteRegistro } from '../utils/quoteBalances';

const ERRORES = {
    mp_not_connected: 'MercadoPago no está conectado para la clínica. El admin debe conectarlo en Ajustes.',
    sin_saldo: 'La cuenta ya no tiene saldo pendiente.',
    monto_invalido: 'El monto debe ser un entero mayor a 0 y no superar el saldo pendiente.',
    idempotency_conflict: 'Ese intento ya se usó con otro monto. Genera nuevamente el link.',
    mp_error: 'MercadoPago no respondió correctamente. Intenta de nuevo en unos minutos.',
};

export default function CxcPaymentModal({ record, onClose, notify, sendWhatsApp, getPatientPhone, patientRecords = {}, onRefresh }) {
    const [amount, setAmount] = useState('');
    const [link, setLink] = useState(null);
    const [qr, setQr] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [copied, setCopied] = useState(false);
    const [latestRecord, setLatestRecord] = useState(null);
    const [checking, setChecking] = useState(false);
    const [refreshMsg, setRefreshMsg] = useState('');
    const [acreditado, setAcreditado] = useState(false);

    useEffect(() => {
        if (!record) return;
        setAmount(String(Math.max(0, Math.round(saldoPendienteRegistro(record)))));
        setLink(null);
        setQr('');
        setError('');
        setCopied(false);
        setLoading(false);
        setLatestRecord(null);
        setChecking(false);
        setRefreshMsg('');
        setAcreditado(false);
    }, [record]);

    useEffect(() => {
        let active = true;
        if (!link?.init_point) {
            setQr('');
            return undefined;
        }
        QRCode.toDataURL(link.init_point, { width: 240, margin: 1, color: { dark: '#241F1B', light: '#FFFFFF' } })
            .then((url) => { if (active) setQr(url); })
            .catch(() => { if (active) setQr(''); });
        return () => { active = false; };
    }, [link]);

    if (!record) return null;

    const pending = Math.max(0, Math.round(saldoPendienteRegistro(record)));
    const latestPending = Math.max(0, Math.round(saldoPendienteRegistro(latestRecord || record)));
    const patientId = record.patientId || Object.keys(patientRecords).find(k => patientRecords[k]?.personal?.legalName === record.patientName);

    const generate = async () => {
        if (loading) return;
        const n = Number(amount);
        if (!Number.isInteger(n) || n <= 0 || n > pending) {
            setError(ERRORES.monto_invalido);
            return;
        }
        setError('');
        setLoading(true);
        setLink(null);
        try {
            const { data, error: invokeError } = await supabase.functions.invoke('create-cxc-payment', {
                body: { financial_id: record.id, amount: n, idempotency_key: crypto.randomUUID() },
            });
            if (invokeError || !data?.init_point) {
                let code = data?.error || '';
                try {
                    const body = await invokeError?.context?.json?.();
                    code = body?.error || code;
                } catch { /* respuesta sin JSON */ }
                setError(ERRORES[code] || 'No se pudo generar el link de pago. Revisa tu conexión e intenta de nuevo.');
                return;
            }
            setLink(data);
        } catch (err) {
            console.error('Error generando link MP:', err);
            setError('No se pudo generar el link de pago. Revisa tu conexión e intenta de nuevo.');
        } finally {
            setLoading(false);
        }
    };

    const copyLink = async () => {
        try {
            await navigator.clipboard.writeText(link.init_point);
            setCopied(true);
            notify?.('Link de pago copiado');
            setTimeout(() => setCopied(false), 2000);
        } catch {
            setError('No se pudo copiar. Selecciona el link manualmente.');
        }
    };

    const shareWhatsApp = () => {
        if (!sendWhatsApp || !link) return;
        const msg = `Hola ${record.patientName || ''}, te compartimos el link para pagar $${Number(link.amount).toLocaleString('es-CL')} con MercadoPago: ${link.init_point}`;
        sendWhatsApp(getPatientPhone?.(patientId, record.patientName), msg);
    };

    const checkPayment = async () => {
        if (checking) return;
        setChecking(true);
        setRefreshMsg('');
        try {
            const { data: row, error: readError } = await supabase
                .from('financials')
                .select('id, data, boleta_emitida, boleta_fecha')
                .eq('id', record.id)
                .maybeSingle();
            if (readError || !row) {
                setRefreshMsg('No se pudo consultar el estado. Intenta nuevamente.');
                return;
            }
            const updated = {
                ...record,
                ...(row.data || {}),
                id: row.id,
                boleta_emitida: row.boleta_emitida,
                boleta_fecha: row.boleta_fecha,
            };
            setLatestRecord(updated);
            const nowPending = Math.max(0, Math.round(saldoPendienteRegistro(updated)));
            if (nowPending < pending) {
                setAcreditado(true);
                setRefreshMsg(`Pago acreditado. Saldo actual: $${nowPending.toLocaleString('es-CL')}.`);
                onRefresh?.();
                notify?.('Pago acreditado en la cuenta');
            } else {
                setRefreshMsg('Aún no aparece el pago. Si el paciente pagó recién, espera unos segundos e intenta otra vez.');
            }
        } catch (err) {
            console.error('Error consultando estado del pago:', err);
            setRefreshMsg('No se pudo consultar el estado. Intenta nuevamente.');
        } finally {
            setChecking(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[210] bg-[#241F1B]/60 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4">
            <div className="bg-white rounded-[3px] w-full md:max-w-lg p-6 max-h-[95vh] overflow-y-auto shadow-2xl">
                <div className="flex justify-between items-start border-b border-[#D9D2C7]/50 pb-4 mb-5">
                    <div>
                        <h3 className="text-xl font-black text-[#241F1B] flex items-center gap-2">
                            <QrCode size={20} className="text-[#5F7A61]"/> Cobrar con MercadoPago
                        </h3>
                        <p className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest mt-1">
                            {record.patientName} · saldo ${pending.toLocaleString('es-CL')}
                        </p>
                    </div>
                    <button onClick={onClose} className="p-1 text-[#5E554E] hover:text-[#241F1B] transition-colors" aria-label="Cerrar">
                        <X size={20}/>
                    </button>
                </div>

                {!link && (
                    <>
                        <label htmlFor="cxc-mp-amount" className="block text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-2">
                            Monto a cobrar (CLP)
                        </label>
                        <input
                            id="cxc-mp-amount"
                            type="number"
                            min="1"
                            max={pending}
                            step="1"
                            value={amount}
                            onChange={(e) => { setAmount(e.target.value); setError(''); }}
                            className="w-full h-12 rounded-[3px] border border-[#D9D2C7] px-4 text-lg font-black text-[#241F1B] outline-none focus:border-[#5F7A61]"
                        />
                        <p className="mt-2 text-[11px] font-bold text-[#8A7F74]">
                            Puedes cobrar el saldo total o una parte (por ejemplo, una cuota propia). Cada pago aprobado queda como abono; el saldo se recalcula solo.
                        </p>
                        <button
                            onClick={generate}
                            disabled={loading}
                            className="mt-5 w-full py-3.5 bg-[#241F1B] hover:bg-[#1a1512] disabled:opacity-60 text-white font-black text-xs uppercase tracking-widest rounded-[3px] flex items-center justify-center gap-2 transition-colors"
                        >
                            {loading ? <><Loader2 size={16} className="animate-spin"/> Generando link…</> : 'Generar link / QR de pago'}
                        </button>
                    </>
                )}

                {link && (
                    <>
                        <div className="flex flex-col items-center text-center">
                            {qr
                                ? <img src={qr} alt="Código QR para pagar con MercadoPago" className="w-56 h-56 border border-[#D9D2C7] rounded-[3px] p-2 bg-white"/>
                                : <div className="w-56 h-56 border border-dashed border-[#D9D2C7] rounded-[3px] flex items-center justify-center text-[11px] font-bold text-[#8A7F74]">QR no disponible; usa el link de abajo.</div>}
                            <p className="mt-4 text-3xl font-black text-[#241F1B] tracking-tighter">${Number(link.amount).toLocaleString('es-CL')}</p>
                            <p className="mt-1 text-[11px] font-bold text-[#8A7F74]">
                                Link válido hasta {new Date(link.expires_at).toLocaleDateString('es-CL', { day: '2-digit', month: 'short', year: 'numeric' })}. El paciente paga en MercadoPago; el abono se registra cuando el pago es aprobado.
                            </p>
                        </div>
                        <button onClick={copyLink} className="mt-4 w-full py-2.5 border border-[#D9D2C7] hover:border-[#46523C] text-[11px] font-black uppercase tracking-widest rounded-[3px] flex items-center justify-center gap-2">
                            {copied ? <Check size={15}/> : <Copy size={15}/>} {copied ? 'Link copiado' : 'Copiar link de pago'}
                        </button>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                            <a href={link.init_point} target="_blank" rel="noopener noreferrer" className="py-2.5 border border-[#D9D2C7] hover:border-[#46523C] text-[11px] font-black uppercase tracking-widest rounded-[3px] flex items-center justify-center gap-2">
                                <ExternalLink size={15}/> Abrir link
                            </a>
                            <button onClick={shareWhatsApp} className="py-2.5 bg-[#46523C] hover:bg-[#36402F] text-white text-[11px] font-black uppercase tracking-widest rounded-[3px] flex items-center justify-center gap-2">
                                <MessageCircle size={15}/> Enviar por WhatsApp
                            </button>
                        </div>
                        <button onClick={() => { setLink(null); setQr(''); setError(''); }} className="mt-3 w-full py-2 text-[11px] font-bold text-[#5E554E] underline">
                            Cobrar otro monto
                        </button>
                        <button
                            onClick={checkPayment}
                            disabled={checking}
                            className={`mt-4 w-full py-3 border text-[11px] font-black uppercase tracking-widest rounded-[3px] flex items-center justify-center gap-2 disabled:opacity-60 ${acreditado ? 'border-[#5F7A61] bg-[#5F7A61]/10 text-[#46523C]' : 'border-[#D9D2C7] hover:border-[#46523C] text-[#241F1B]'}`}
                        >
                            {checking ? <><Loader2 size={15} className="animate-spin"/> Consultando…</> : acreditado ? `Pago acreditado · saldo $${latestPending.toLocaleString('es-CL')}` : 'Actualizar estado del pago'}
                        </button>
                        {refreshMsg && (
                            <p className={`mt-2 text-[11px] font-bold text-center ${acreditado ? 'text-[#46523C]' : 'text-[#8A7F74]'}`}>{refreshMsg}</p>
                        )}
                        <p className="mt-2 text-[11px] font-bold text-[#8A7F74] text-center">
                            ¿Ya pagó y no se refleja? Actualiza Deudores en unos segundos; si persiste, revisa el pago en MercadoPago.
                        </p>
                    </>
                )}

                {error && (
                    <div className="mt-4 flex items-start gap-2 p-3 rounded-[3px] bg-red-50 border border-red-100 text-[11px] font-bold text-red-700">
                        <AlertCircle size={15} className="shrink-0 mt-0.5"/> <span>{error}</span>
                    </div>
                )}
            </div>
        </div>
    );
}
