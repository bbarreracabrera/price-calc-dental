import React from 'react';
import { CreditCard } from 'lucide-react';
import { Card } from '../UIComponents';
import { inputClass, labelClass } from './ui';

// --- COBROS CON MERCADOPAGO (conectar / desconectar OAuth, cobro al agendar) ---
export function PaymentsSection({
    themeMode, config, updateConfig, mpConnected, handleConnectMP, disconnectMP
}) {
    const requirePayment = config?.require_payment_at_booking === true || config?.require_payment_at_booking === 'true';

    return (
        <Card theme={themeMode} className="p-8">
            <div className="flex items-center gap-2 mb-6 pb-4 border-b border-[#D9D2C7]/50">
                <CreditCard size={16} className="text-[#8A7F74]"/>
                <h3 className="font-black text-xl text-[#241F1B] tracking-tight">Cobros con MercadoPago</h3>
            </div>

            {!mpConnected ? (
                <div className="space-y-4">
                    <p className="text-sm font-bold text-[#5E554E] leading-relaxed">
                        Conecta tu cuenta de MercadoPago para cobrar a pacientes al momento de agendar su hora.
                    </p>
                    <button
                        onClick={handleConnectMP}
                        className="flex items-center gap-3 px-6 py-3.5 bg-[#009ee3] text-white font-black text-[11px] uppercase tracking-widest rounded-2xl hover:bg-[#007ab8] transition-all shadow-lg shadow-[#009ee3]/20"
                    >
                        Conectar MercadoPago
                    </button>
                </div>
            ) : (
                <div className="space-y-5">
                    <div className="flex items-center gap-2 px-4 py-3 bg-[#46523C]/10 border border-[#46523C]/20 rounded-2xl w-fit">
                        <div className="w-2 h-2 rounded-full bg-[#46523C]"></div>
                        <span className="text-sm font-black text-[#46523C]">Cuenta conectada</span>
                    </div>

                    <label className="flex items-center justify-between gap-4 p-5 bg-[#FBFAF8] border border-[#D9D2C7]/50 rounded-2xl cursor-pointer hover:border-[#8A7F74] transition-all">
                        <div>
                            <p className="font-black text-[#241F1B]">Cobro al agendar</p>
                            <p className="text-xs font-bold text-[#5E554E] mt-1">Los pacientes deben pagar para confirmar su hora</p>
                        </div>
                        <div
                            onClick={() => updateConfig({ require_payment_at_booking: !requirePayment })}
                            className={`relative w-12 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${requirePayment ? 'bg-[#46523C]' : 'bg-[#D9D2C7]'}`}
                        >
                            <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-transform ${requirePayment ? 'translate-x-6' : 'translate-x-0.5'}`}/>
                        </div>
                    </label>

                    {requirePayment && (
                        <div>
                            <label className={labelClass}>Monto a cobrar (CLP)</label>
                            <div className="relative">
                                <span className="absolute left-4 top-1/2 -translate-y-1/2 font-black text-[#8A7F74]">$</span>
                                <input
                                    type="number"
                                    value={config?.appointment_price || ''}
                                    onChange={(e) => updateConfig({ appointment_price: Number(e.target.value) })}
                                    className={`${inputClass} pl-8`}
                                    placeholder="Ej: 30000"
                                />
                            </div>
                        </div>
                    )}

                    <button
                        onClick={async () => { await disconnectMP(); updateConfig({ require_payment_at_booking: false }); }}
                        className="text-[11px] font-black uppercase tracking-widest text-[#D3A9A0] hover:text-red-500 transition-colors"
                    >
                        Desconectar cuenta
                    </button>
                </div>
            )}
        </Card>
    );
}
