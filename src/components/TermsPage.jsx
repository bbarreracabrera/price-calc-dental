import React from 'react';
import { ScrollText, ArrowLeft } from 'lucide-react';

// C6: esqueleto de Términos y Condiciones. NO es texto legal definitivo:
// todo el contenido está marcado como borrador pendiente de redline del
// abogado (mismo estado que la Política de Privacidad v0.2).
export default function TermsPage() {
    return (
        <div className="min-h-screen bg-[#FBFAF8] text-[#241F1B] font-sans">
            <div className="max-w-2xl mx-auto px-6 py-12">
                <a
                    href="/"
                    className="inline-flex items-center gap-2 text-xs font-bold text-[#5E554E] hover:text-[#241F1B] mb-10 transition-colors"
                >
                    <ArrowLeft size={14}/> Volver
                </a>

                <div className="flex items-center gap-3 mb-6">
                    <div className="w-10 h-10 bg-[#46523C]/10 rounded-2xl flex items-center justify-center">
                        <ScrollText size={20} className="text-[#46523C]"/>
                    </div>
                    <div>
                        <h1 className="text-2xl font-black tracking-tighter">Términos y Condiciones</h1>
                        <p className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] mt-0.5">Chronoa Solutions</p>
                    </div>
                </div>

                <div className="mb-8 flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-black uppercase tracking-widest bg-amber-100 text-amber-900 border border-amber-300 rounded px-2 py-0.5">
                        Borrador v0.1 · contenido pendiente de redline del abogado
                    </span>
                    <span className="text-[10px] font-bold text-[#8A7F74]">Actualizado: 2026-12-21</span>
                </div>

                <div className="rounded-[3px] border border-amber-300 bg-amber-50 p-5 mb-8">
                    <p className="text-xs font-bold text-amber-900 leading-relaxed">
                        [BORRADOR] Este documento es un esqueleto de trabajo. No está publicado como texto contractual
                        definitivo ni sustituye la revisión legal (Ley 19.496 consumer, Ley 19.628/21.719 de datos,
                        Ley 20.584, responsable de datos de pacientes: la clínica usuaria). No usar con pacientes reales
                        hasta el cierre del gate legal.
                    </p>
                </div>

                <div className="space-y-6 text-sm leading-relaxed text-[#4a3f38]">
                    {[
                        '1. Identificación del responsable y datos de contacto',
                        '2. Objeto del servicio y usuarios (clínica vs paciente)',
                        '3. Cuenta, credenciales y uso aceptable',
                        '4. Tratamiento de datos de pacientes y rol de la clínica como responsable',
                        '5. Disponibilidad, soporte y limitaciones del servicio',
                        '6. Pagos, suscripciones y cobros (MercadoPago)',
                        '7. Propiedad intelectual y datos cargados por la clínica',
                        '8. Terminación, exportación y eliminación de datos',
                        '9. Responsabilidad, ley aplicable y resolución de controversias',
                    ].map((t) => (
                        <section key={t} className="border border-dashed border-[#D9D2C7] rounded-[3px] p-4 bg-white/60">
                            <h2 className="font-black text-[#241F1B] text-sm mb-1">{t}</h2>
                            <p className="text-[11px] font-bold text-[#8A7F74]">[BORRADOR] Contenido pendiente: redline del abogado.</p>
                        </section>
                    ))}
                </div>

                <div className="mt-12 pt-6 border-t border-[#D9D2C7]/50 text-[11px] font-bold text-[#5E554E] uppercase tracking-widest">
                    Chronoa Solutions · Chile · Borrador · no publicado como texto definitivo
                </div>
            </div>
        </div>
    );
}
