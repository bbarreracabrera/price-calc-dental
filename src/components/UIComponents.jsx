import React, { lazy, Suspense, useRef, useState, useEffect } from 'react';
import { BarChart2, Trash2, PenLine } from 'lucide-react';
import DraftDictationButton from './DraftDictationButton';

// --- TARJETA BASE ---
export const Card = ({ children, className = "", onClick, ...props }) => {
    // `theme` se acepta por compatibilidad, pero no se reenvía al DOM.
    const { theme: _theme, ...domProps } = props;
    return (
        <div 
            {...domProps}
            onClick={onClick}
            // Boutique clínico: hairline #D9D2C7, esquina cuadrada (3px), sin sombra decorativa.
            className={`p-6 bg-white rounded-[3px] border border-[#D9D2C7] transition-colors duration-200 relative ${onClick ? 'cursor-pointer hover:border-[#241F1B]/40' : ''} ${className}`}
            style={{ boxShadow: onClick ? '' : '0 10px 25px -5px rgba(91, 102, 81, 0.06)' }}
        >
            {children}
        </div>
    ); 
};

// --- BOTÓN PRINCIPAL ---
export const Button = ({ onClick, children, variant = "primary", className = "", disabled }) => {
    const styles = { 
        // Botón principal: tinta sólida plana (el oliva #46523C queda reservado para estados activos)
        primary: `bg-[#241F1B] hover:bg-[#1a1512] text-white`,
        // Botón secundario: crema plano, hairline que oscurece al hover
        secondary: `bg-[#FBFAF8] text-[#5E554E] hover:text-[#241F1B] border border-[#D9D2C7] hover:border-[#241F1B]/40`,
        danger: `bg-[#B03A2E] hover:bg-[#932E24] text-white`,
        ghost: `bg-transparent text-[#5E554E] hover:bg-[#D9D2C7]/20 hover:text-[#241F1B]`
    }; 
    
    const selectedStyle = styles[variant] || styles.primary;

    return (
        <button 
            disabled={disabled} 
            onClick={onClick} 
            className={`px-6 py-3 rounded-[3px] font-bold transition-colors duration-150 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm ${selectedStyle} ${className}`}
        >
            {children}
        </button>
    ); 
};

// --- INPUT DINÁMICO (CORREGIDO PARA SOPORTAR onBlur Y AUTOGUARDADO) ---
export const InputField = ({ label, icon: Icon, textarea, className="", value, onChange, onBlur, dictation, ...props }) => {
    // `theme` se acepta por compatibilidad, pero no se reenvía al DOM.
    const { theme: _theme, ...domProps } = props;
    return (
        <div className={`w-full flex flex-col gap-1.5 ${className}`}>
            {label && <label className="text-[11px] font-bold uppercase tracking-widest ml-1 text-[#5E554E]">{label}</label>}
            <div className="relative group">
                {/* Icono cambia a Rosa al hacer focus */}
                {Icon && <Icon size={18} className="absolute left-4 top-1/2 transform -translate-y-1/2 text-[#D9D2C7] group-focus-within:text-[#D3A9A0] transition-colors" />}
                {textarea ? 
                    <textarea 
                        {...domProps}
                        value={value}
                        onChange={onChange}
                        onBlur={onBlur} // <-- CLAVE: Exponer el evento onBlur para el auto-guardado
                        rows="3" 
                        className={`w-full py-3 px-4 ${Icon ? 'pl-11' : 'pl-4'} rounded-[3px] border border-[#D9D2C7] bg-[#FBFAF8] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 outline-none transition-colors font-medium text-[#241F1B] resize-none text-sm`}
                    /> : 
                    <input 
                        {...domProps}
                        value={value}
                        onChange={onChange}
                        onBlur={onBlur} // <-- CLAVE: Exponer el evento onBlur para el auto-guardado
                        className={`w-full py-3 px-4 ${Icon ? 'pl-11' : 'pl-4'} rounded-[3px] border border-[#D9D2C7] bg-[#FBFAF8] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 outline-none transition-colors font-medium text-[#241F1B] text-sm`}
                    />
                }
            </div>
            {dictation && !domProps.disabled && (
                <div className="mt-1.5">
                    <DraftDictationButton {...dictation} />
                </div>
            )}
        </div>
    ); 
};

// --- PANEL DE FIRMA DIGITAL ---
export const SignaturePad = ({ onSignatureChange }) => {
    const canvasRef = useRef(null);
    const containerRef = useRef(null);
    const [isDrawing, setIsDrawing] = useState(false);
    const [hasSignature, setHasSignature] = useState(false);

    useEffect(() => {
        const canvas = canvasRef.current;
        const container = containerRef.current;
        if (!canvas || !container) return;

        const resize = () => {
            const rect = container.getBoundingClientRect();
            canvas.width = rect.width;
            canvas.height = 200;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.strokeStyle = '#241F1B';
            ctx.lineWidth = 2;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
        };

        resize();
        window.addEventListener('resize', resize);
        return () => window.removeEventListener('resize', resize);
    }, []);

    const getCoords = (e) => {
        const canvas = canvasRef.current;
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        const clientX = e.touches?.[0]?.clientX ?? e.clientX;
        const clientY = e.touches?.[0]?.clientY ?? e.clientY;
        return { x: (clientX - rect.left) * scaleX, y: (clientY - rect.top) * scaleY };
    };

    const startDrawing = (e) => {
        e.preventDefault();
        setIsDrawing(true);
        const { x, y } = getCoords(e);
        const ctx = canvasRef.current.getContext('2d');
        ctx.beginPath();
        ctx.moveTo(x, y);
    };

    const draw = (e) => {
        if (!isDrawing) return;
        e.preventDefault();
        const { x, y } = getCoords(e);
        const ctx = canvasRef.current.getContext('2d');
        ctx.lineTo(x, y);
        ctx.stroke();
        if (!hasSignature) {
            setHasSignature(true);
            if (onSignatureChange) onSignatureChange(true);
        }
    };

    const stopDrawing = () => setIsDrawing(false);

    const clearSignature = () => {
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        setHasSignature(false);
        if (onSignatureChange) onSignatureChange(false);
    };

    // La firma se expone como método estático (API usada por PatientConsentTab).
    // Se registra en un efecto para no mutar el componente durante el render.
    useEffect(() => {
        SignaturePad.getSignature = () => canvasRef.current?.toDataURL('image/png');
        return () => { delete SignaturePad.getSignature; };
    }, []);

    return (
        <div ref={containerRef} className="relative">
            <div className="border-2 border-dashed border-[#D9D2C7] rounded-[3px] bg-white relative overflow-hidden">
                {!hasSignature && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <p className="text-[#5E554E] text-sm italic inline-flex items-center gap-1.5"><PenLine size={14} /> Firma aquí</p>
                    </div>
                )}
                <canvas
                    ref={canvasRef}
                    className="w-full touch-none cursor-crosshair"
                    style={{ height: 200 }}
                    onMouseDown={startDrawing}
                    onMouseMove={draw}
                    onMouseUp={stopDrawing}
                    onMouseLeave={stopDrawing}
                    onTouchStart={startDrawing}
                    onTouchMove={draw}
                    onTouchEnd={stopDrawing}
                />
            </div>
            {hasSignature && (
                <button
                    onClick={clearSignature}
                    className="mt-2 px-3 py-1.5 bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] text-xs font-bold text-[#241F1B] hover:bg-[#D9D2C7]/30 flex items-center gap-1 transition-colors"
                >
                    <Trash2 size={12} /> Limpiar firma
                </button>
            )}
        </div>
    );
};

// --- GRÁFICO FINANCIERO ---
// Gráfico financiero con carga diferida: recharts solo entra al bundle cuando
// DashboardView monta la gráfica (único consumidor de SimpleLineChart).
const MiniChart = lazy(() => import('./MiniChart'));

export const SimpleLineChart = ({ data }) => {
    if (!data || data.length === 0 || data.every(d => !d.ingresos || d.ingresos === 0)) {
        return (
            <div className="w-full h-[250px] flex flex-col items-center justify-center text-gray-400 border border-gray-100 rounded-[3px] bg-gray-50">
                <BarChart2 size={48} className="mb-4 opacity-20 text-[#9CA3AF]" />
                <p className="text-xs font-black uppercase tracking-widest text-gray-500">Sin datos financieros</p>
                <p className="text-[11px] mt-1 font-medium text-gray-400">Registra tratamientos completados para ver la gráfica</p>
            </div>
        );
    }

    return (
        <Suspense fallback={null}>
            <MiniChart data={data} />
        </Suspense>
    );
};

// --- MODAL DE CONFIRMACIÓN (reemplaza window.confirm) ---
// Uso: <ConfirmModal title="..." message="..." onConfirm={fn} onCancel={fn} danger={bool} />
import { Paperclip } from 'lucide-react';
import { getSecureUrl } from '../utils/securityFixes';

// bucket: nombre EXACTO del bucket de Supabase Storage (no de una tabla de BD).
// Actualmente el único bucket real usado para adjuntos de laboratorio es
// 'lab-work-files' (ver LabWorkModal.jsx, donde se sube el archivo) — no
// 'lab_works', que es el nombre de la tabla en la base de datos.
export const SecureFileLink = ({ bucket, filePath, fileName }) => {
    const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
    const [secureUrl, setSecureUrl] = useState(null);

    useEffect(() => {
        let cancelled = false;
        const fetchSecureLink = async () => {
            if (!filePath) { setStatus('error'); return; }
            setStatus('loading');
            const url = await getSecureUrl(bucket, filePath);
            if (cancelled) return;
            if (url) {
                setSecureUrl(url);
                setStatus('ready');
            } else {
                setStatus('error');
            }
        };
        fetchSecureLink();
        return () => { cancelled = true; };
    }, [bucket, filePath]);

    if (status === 'loading') {
        return (
            <span className="inline-flex items-center gap-1 text-[11px] bg-[#FBFAF8] text-[#5E554E] px-2 py-0.5 rounded-full font-black border border-[#D9D2C7] animate-pulse">
                <Paperclip size={10}/> Cargando...
            </span>
        );
    }

    if (status === 'error') {
        return (
            <span
                className="inline-flex items-center gap-1 text-[11px] bg-red-50 text-red-500 px-2 py-0.5 rounded-full font-black border border-red-200"
                title="El archivo no está disponible en el almacenamiento"
            >
                <Paperclip size={10}/> Archivo no disponible
            </span>
        );
    }

    return (
        <a 
            href={secureUrl} 
            target="_blank" 
            rel="noopener noreferrer" 
            className="inline-flex items-center gap-1 text-[11px] bg-[#FBFAF8] text-[#5E554E] hover:bg-[#D9D2C7]/30 px-2 py-0.5 rounded-full font-black border border-[#D9D2C7] transition-colors"
            title={fileName}
        >
            <Paperclip size={10}/> {fileName || 'Archivo Adjunto'}
        </a>
    );
};

export const ConfirmModal = ({ title, message, onConfirm, onCancel, confirmLabel = 'Confirmar', danger = false }) => {
    return (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4" onClick={onCancel}>
            <div className="absolute inset-0 z-[200] bg-[#241F1B]/40 backdrop-blur-md" />
            <div
                className="relative bg-white rounded-[3px] border border-[#D9D2C7] p-8 max-w-sm w-full animate-in zoom-in-95 duration-200"
                onClick={e => e.stopPropagation()}
            >
                <h3 className="text-xl font-black text-[#241F1B] tracking-tight mb-3">{title}</h3>
                {message && <p className="text-sm text-[#5E554E] font-medium leading-relaxed mb-6">{message}</p>}
                <div className="flex gap-3">
                    <button
                        onClick={onCancel}
                        className="flex-1 py-3 rounded-[3px] border border-[#D9D2C7] text-[11px] font-black uppercase tracking-widest text-[#5E554E] hover:bg-[#FBFAF8] hover:border-[#241F1B]/40 transition-colors"
                    >
                        Cancelar
                    </button>
                    <button
                        onClick={onConfirm}
                        className={`flex-1 py-3 rounded-[3px] text-[11px] font-black uppercase tracking-widest transition-colors ${
                            danger
                                ? 'bg-[#B03A2E] text-white hover:bg-[#932E24]'
                                : 'bg-[#241F1B] text-white hover:bg-[#1a1512]'
                        }`}
                    >
                        {confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    );
};

// --- MODAL DE TEXTO (reemplaza window.prompt) ---
// Uso: <PromptModal message="..." placeholder="..." value={str} onChange={fn} onSubmit={fn} onCancel={fn} />
export const PromptModal = ({ message, placeholder = '', value = '', onChange, onSubmit, onCancel, confirmLabel = 'Confirmar' }) => {
    return (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4" onClick={onCancel}>
            <div className="absolute inset-0 z-[200] bg-[#241F1B]/40 backdrop-blur-md" />
            <div
                className="relative bg-white rounded-[3px] border border-[#D9D2C7] p-8 max-w-sm w-full animate-in zoom-in-95 duration-200"
                onClick={e => e.stopPropagation()}
            >
                <h3 className="text-xl font-black text-[#241F1B] tracking-tight mb-4">{message}</h3>
                <input
                    autoFocus
                    value={value}
                    onChange={e => onChange(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && value.trim()) onSubmit(); if (e.key === 'Escape') onCancel(); }}
                    placeholder={placeholder}
                    className="w-full py-3 px-4 rounded-[3px] border border-[#D9D2C7] bg-[#FBFAF8] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 outline-none transition-colors font-medium text-[#241F1B] mb-6"
                />
                <div className="flex gap-3">
                    <button onClick={onCancel} className="flex-1 py-3 rounded-[3px] border border-[#D9D2C7] text-[11px] font-black uppercase tracking-widest text-[#5E554E] hover:bg-[#FBFAF8] hover:border-[#241F1B]/40 transition-colors">Cancelar</button>
                    <button
                        onClick={onSubmit}
                        disabled={!value.trim()}
                        className="flex-1 py-3 rounded-[3px] bg-[#241F1B] text-white text-[11px] font-black uppercase tracking-widest hover:bg-[#1a1512] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >{confirmLabel}</button>
                </div>
            </div>
        </div>
    );
};
