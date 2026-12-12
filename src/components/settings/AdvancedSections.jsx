import React from 'react';
import { FileSignature, Shield, MessageCircle, Ruler, Zap } from 'lucide-react';
import { Card } from '../UIComponents';
import { DENTAL_SENSORS } from '../../utils/sensorData';
import { inputClass, labelClass } from './ui';

// --- PLANTILLAS DE WHATSAPP ---
export function WhatsAppSection({ config, setConfigLocal }) {
    return (
        <Card className="rounded-[2.5rem] border border-[#D9D2C7]/60 bg-white p-8 shadow-sm">
            <h3 className="font-black text-xl text-[#241F1B] mb-6 flex items-center gap-2 border-b border-[#D9D2C7]/50 pb-4">
                <MessageCircle className="text-[#46523C]"/> Plantillas de WhatsApp
            </h3>
            <p className="text-xs text-[#5E554E] font-bold mb-4">Configura los mensajes automáticos. El sistema abrirá WhatsApp Web/App con el texto listo para enviar.</p>

            <div className="bg-[#D3A9A0]/10 p-4 rounded-2xl border border-[#D3A9A0]/30 mb-6 flex items-center gap-3">
                <span className="text-[11px] font-black uppercase tracking-widest text-[#D3A9A0]">Variables mágicas:</span>
                <div className="flex gap-2 flex-wrap">
                    <span className="bg-white px-2 py-1 rounded-md text-[11px] font-bold text-[#241F1B] shadow-sm">{'{paciente}'}</span>
                    <span className="bg-white px-2 py-1 rounded-md text-[11px] font-bold text-[#241F1B] shadow-sm">{'{clinica}'}</span>
                </div>
            </div>

            <div className="space-y-5">
                <div>
                    <label className={labelClass}>Mensaje de Contacto General</label>
                    <textarea
                        className={`${inputClass} resize-none h-24`}
                        placeholder="Hola {paciente}, nos comunicamos de {clinica}..."
                        value={config.wpGreeting || 'Hola {paciente}, nos comunicamos de {clinica}...'}
                        onChange={e=>setConfigLocal({...config, wpGreeting:e.target.value})}
                    />
                </div>
                <div>
                    <label className={labelClass}>Mensaje de Envío de Presupuesto</label>
                    <textarea
                        className={`${inputClass} resize-none h-24`}
                        placeholder="Hola {paciente}, te adjuntamos tu plan de tratamiento..."
                        value={config.wpBudget || 'Hola {paciente}, te enviamos tu presupuesto dental de {clinica}. ¡Quedamos atentos a tus dudas!'}
                        onChange={e=>setConfigLocal({...config, wpBudget:e.target.value})}
                    />
                </div>
                <div>
                    <label className={labelClass}>Mensaje de Recall / Recuperación de Pacientes</label>
                    <textarea
                        className={`${inputClass} resize-none h-24`}
                        placeholder="Hola {nombre}, han pasado más de 6 meses desde tu visita del {fecha}..."
                        value={config.wpRecallTemplate || 'Hola {nombre}, te saludamos de {clinica}. Vemos que ha pasado tiempo desde tu última visita ({fecha}) y nos encantaría agendar tu control. ¿Te envío horarios disponibles?'}
                        onChange={e=>setConfigLocal({...config, wpRecallTemplate:e.target.value})}
                    />
                    <p className="text-[10px] font-bold text-[#8A7F74] mt-1.5">Placeholders disponibles: {'{nombre}'} (primer nombre) y {'{fecha}'} (última visita).</p>
                </div>
            </div>
        </Card>
    );
}

// --- BIOSEGURIDAD Y ESTERILIZACIÓN ---
export function BiosecuritySection({ config, setConfigLocal }) {
    return (
        <Card className="rounded-[2.5rem] border border-[#D9D2C7]/60 bg-white p-8 shadow-sm">
            <h3 className="font-black text-xl text-[#241F1B] mb-6 flex items-center gap-2 border-b border-[#D9D2C7]/50 pb-4">
                <Shield className="text-[#8A7F74]"/> Bioseguridad y Caducidad
            </h3>
            <p className="text-xs text-[#5E554E] font-bold mb-6">Ajusta los tiempos de caducidad del material estéril según el protocolo y tipo de envoltorio de tu clínica (Norma MINSAL).</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                    <label className={labelClass}>Tiempo de Caducidad Estéril</label>
                    <div className="relative">
                        <select
                            className={`${inputClass} cursor-pointer appearance-none`}
                            value={config.sterilizationDays || 30}
                            onChange={e=>setConfigLocal({...config, sterilizationDays: Number(e.target.value)})}
                        >
                            <option value={15}>15 Días (Bolsa de Papel Simple)</option>
                            <option value={30}>30 Días (Manga Mixta Estándar)</option>
                            <option value={60}>60 Días (Manga Mixta Doble)</option>
                            <option value={90}>90 Días (Contenedor Rígido con Filtro)</option>
                            <option value={180}>6 Meses (Empaque Especializado)</option>
                        </select>
                    </div>
                </div>
            </div>
        </Card>
    );
}

// --- INFORMACIÓN LEGAL MINSAL (recetas + tamaño de papel) ---
export function LegalSection({ config, setConfigLocal }) {
    return (
        <Card className="rounded-[2.5rem] border border-[#D9D2C7]/60 bg-white p-8 shadow-sm">
            <div className="flex justify-between items-center mb-6 border-b border-[#D9D2C7]/50 pb-4">
                <h3 className="font-black text-xl text-[#241F1B] flex items-center gap-2"><FileSignature className="text-[#46523C]"/> Información Legal para Recetas</h3>
                <span className="text-[11px] font-black uppercase tracking-widest bg-[#FBFAF8] border border-[#D9D2C7] px-3 py-1 rounded-full text-[#5E554E]">Requisito MINSAL</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-4">
                <div><label className={labelClass}>Registro Minsal (RNPI)</label><input className={inputClass} placeholder="N° de Registro" value={config.rnpi || ''} onChange={e=>setConfigLocal({...config, rnpi:e.target.value})} /></div>
                <div><label className={labelClass}>Universidad de Egreso</label><input className={inputClass} placeholder="Ej: Universidad de Chile" value={config.university || ''} onChange={e=>setConfigLocal({...config, university:e.target.value})} /></div>
                {/* Tamaño de papel de todos los PDF. Antes las coordenadas
                    estaban escritas a mano sobre 210 mm de ancho, así que en
                    Carta (215,9 mm) todo salía descuadrado a la izquierda. */}
                <div>
                    <label className={labelClass}>Tamaño de papel de los documentos</label>
                    <select
                        className={inputClass}
                        value={config.paperFormat || 'a4'}
                        onChange={e=>setConfigLocal({...config, paperFormat: e.target.value})}
                    >
                        <option value="a4">A4 — 210 × 297 mm</option>
                        <option value="carta">Carta — 216 × 279 mm</option>
                    </select>
                </div>
            </div>
        </Card>
    );
}

// --- MEDICIÓN RADIOGRÁFICA (sensor intraoral) ---
export function RadiologySection({ config, setConfigLocal }) {
    return (
        <Card className="rounded-[2.5rem] border border-[#D9D2C7]/60 bg-white p-8 shadow-sm">
            <div className="flex items-center gap-2 mb-6 pb-4 border-b border-[#D9D2C7]/50">
                <Ruler size={16} className="text-[#8A7F74]"/>
                <h3 className="font-black text-xl text-[#241F1B] tracking-tight">Medición Radiográfica</h3>
            </div>

            <div className="space-y-6">
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 flex gap-3">
                    <Zap size={18} className="text-emerald-600 shrink-0 mt-0.5"/>
                    <div>
                        <p className="font-black text-emerald-900 text-sm mb-1">Medición automática en milímetros</p>
                        <p className="text-xs font-bold text-emerald-800 leading-relaxed">Selecciona el modelo de sensor radiográfico que usa tu clínica. La regla del visor calculará automáticamente las medidas en mm sin necesidad de calibración manual.</p>
                    </div>
                </div>

                <div>
                    <label className={labelClass}>Modelo de Sensor Intraoral</label>
                    <select
                        value={config.sensorModel || ''}
                        onChange={(e) => setConfigLocal({...config, sensorModel: e.target.value})}
                        className={inputClass}
                    >
                        <option value="">-- Selecciona tu sensor --</option>
                        {DENTAL_SENSORS.map(sensor => (
                            <option key={sensor.id} value={sensor.id}>
                                {sensor.name} ({sensor.activeWidth}x{sensor.activeHeight}mm)
                            </option>
                        ))}
                    </select>
                    <p className="text-[11px] font-bold text-[#5E554E] mt-2 ml-1">Si no encuentras tu modelo exacto, selecciona el tamaño genérico más cercano.</p>
                </div>

                {config.sensorModel && (
                    <div className="bg-[#FBFAF8] border border-[#D9D2C7] rounded-2xl p-4">
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-2">Sensor Configurado</p>
                        <p className="font-bold text-[#241F1B]">
                            {DENTAL_SENSORS.find(s => s.id === config.sensorModel)?.name}
                        </p>
                        <p className="text-[11px] text-[#5E554E] mt-1">
                            Área activa: {DENTAL_SENSORS.find(s => s.id === config.sensorModel)?.activeWidth}mm × {DENTAL_SENSORS.find(s => s.id === config.sensorModel)?.activeHeight}mm
                        </p>
                    </div>
                )}
            </div>
        </Card>
    );
}
