import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { Loader, Search, Cloud, Lock, Mail, ArrowRight, FileText, ShieldCheck, Sparkles, AlertCircle, Check, X } from 'lucide-react';
import { supabase } from '../supabase';
import { THEMES } from '../constants';
import { InputField, Button, Card } from './UIComponents';
import LegalText from './LegalText';
import { readInvokeErrorPayload, saasSubscribeUserMessage } from '../utils/saasSubscribeErrors';

// Visores DICOM/STL fuera del chunk principal: se descargan solo al abrir un estudio (carga diferida)
const DicomViewerModal = lazy(() => import('./DicomViewerModal'));
const StlViewerModal = lazy(() => import('./StlViewerModal'));
const ViewerFallback = () => (
    <div className="fixed inset-0 z-[299] bg-black/70 flex items-center justify-center">
        <Loader className="animate-spin text-[#D3A9A0]" size={28} />
    </div>
);

// --- COMPONENTE DE SEGURIDAD: URLS FIRMADAS PARA BUCKET PRIVADO ---
// `dicomFiles`/`stlFiles`/`caseLabel` (opcionales) traen el lote del mismo
// `group` para que el visor muestre la serie/caso completo; si no vienen
// (archivos legacy sin `group`), se mantiene el comportamiento de un archivo.
export const PrivateImage = ({ img, onClick, className, dicomFiles, stlFiles, caseLabel }) => {
    const [dicomOpen, setDicomOpen] = useState(false);
    const [stlOpen, setStlOpen] = useState(false);
    const [signedUrl, setSignedUrl] = useState(null);

    useEffect(() => {
        let isMounted = true; 
        const fetchUrl = async () => {
            const filePath = img.path || img.url;
            if (!filePath) return;

            // Intentar obtener URL firmada (o manejar URL pública si es legacy)
            const { getSecureUrl } = await import('../utils/securityFixes');
            const url = await getSecureUrl('patient-images', filePath);
            
            if (isMounted && url) setSignedUrl(url);
        };
        fetchUrl();
        return () => { isMounted = false; }; 
    }, [img]);

    if (!signedUrl) return <div className="w-full h-full flex items-center justify-center bg-[#FBFAF8] rounded-xl border border-[#D9D2C7]/40"><Loader className="animate-spin text-[#5E554E]" size={20}/></div>;

    // Detectar tipo basado en la extensión del path original o la URL antes de los parámetros
    const getExtension = (path) => {
        if (!path) return '';
        const base = path.split('?')[0];
        return base.split('.').pop().toLowerCase();
    };

    const ext = getExtension(img.path || img.url || signedUrl);
    const isPdf = ext === 'pdf';
    const isImage = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext) || signedUrl.includes('image/');
    // El `kind` persistido manda: cubre carpetas CBCT con cortes sin extensión,
    // `.ima` o DICOM renombrados. La extensión queda como fallback legacy.
    const isDicom = img.kind === 'dicom' || ['dcm', 'dicom', 'ima'].includes(ext);
    const isStl = img.kind === 'stl' || ext === 'stl';
    const isZip = ['zip', 'rar'].includes(ext);

    if (isPdf || isDicom || isStl || isZip || !isImage) {
        const getIcon = () => {
            if (isPdf) return <FileText size={32} className="text-red-400"/>;
            if (isDicom) return <ShieldCheck size={32} className="text-blue-400"/>;
            if (isStl) return <Sparkles size={32} className="text-emerald-400"/>;
            if (isZip) return <Cloud size={32} className="text-amber-400"/>;
            return <FileText size={32} className="text-stone-400"/>;
        };

        const getLabel = () => {
            if (isPdf) return 'Documento PDF';
            if (isDicom) return 'Radiografía DICOM';
            if (isStl) return 'Modelo 3D STL';
            if (isZip) return 'Archivo Comprimido';
            return 'Archivo adjunto';
        };

        return (
            <div className="w-full h-full flex flex-col items-center justify-center cursor-pointer bg-[#FBFAF8] hover:bg-white border border-[#D9D2C7]/40 transition-colors rounded-xl p-4 text-center" onClick={() => (isDicom ? setDicomOpen(true) : isStl ? setStlOpen(true) : window.open(signedUrl, '_blank'))}>
                {getIcon()}
                <span className="text-[11px] font-black mt-2 text-[#241F1B] uppercase tracking-widest">{getLabel()}</span>
                <span className="text-[11px] font-bold mt-1 text-[#5E554E] uppercase tracking-tighter opacity-60">Click para descargar/ver</span>
            {dicomOpen && (
                <Suspense fallback={<ViewerFallback />}>
                    <DicomViewerModal
                        signedUrl={signedUrl}
                        storagePath={img.path || img.url}
                        fileName={(img.path || img.url || '').split('/').pop()}
                        dicomFiles={img.group ? dicomFiles : undefined}
                        activeFileId={img.group ? img.id : undefined}
                        caseLabel={img.group ? caseLabel : undefined}
                        onClose={() => setDicomOpen(false)}
                    />
                </Suspense>
            )}
            {stlOpen && (
                <Suspense fallback={<ViewerFallback />}>
                    <StlViewerModal
                        signedUrl={signedUrl}
                        storagePath={img.path || img.url}
                        fileName={(img.path || img.url || '').split('/').pop()}
                        stlFiles={img.group ? stlFiles : undefined}
                        activeFileId={img.group ? img.id : undefined}
                        caseLabel={img.group ? caseLabel : undefined}
                        onClose={() => setStlOpen(false)}
                    />
                </Suspense>
            )}
        </div>
        );
    }

    return (
        <img 
            src={signedUrl} 
            className={`w-full h-full object-cover cursor-pointer hover:scale-105 transition-transform ${className || ''}`} 
            onClick={() => onClick ? onClick(img) : window.open(signedUrl, '_blank')} 
            alt="Ficha" 
        />
    );
};

// --- PESTAÑA DE TÉRMINOS Y CONDICIONES ---
export const TermsScreen = () => {
    return (
        <div className="p-4 md:p-8 max-w-4xl mx-auto w-full animate-fade-in">
            <Card className="p-6 md:p-10 shadow-xl border border-[#D9D2C7]/40">
                <div className="flex items-center gap-4 mb-8 border-b border-[#D9D2C7]/40 pb-6">
                    <div className="w-12 h-12 bg-[#FBFAF8] border border-[#D9D2C7] text-[#46523C] rounded-[3px] flex items-center justify-center">
                        <FileText size={24} />
                    </div>
                    <div>
                        <h2 className="text-2xl font-black tracking-tight text-[#241F1B]">Términos de Uso y Servicio</h2>
                        <p className="text-sm text-[#5E554E] font-medium mt-1">Última actualización: 28-02-2026</p>
                    </div>
                </div>
                <div className="text-[#5E554E] leading-relaxed">
                    <LegalText isDarkTheme={false} />
                </div>
            </Card>
        </div>
    );
};

// --- EL BUSCADOR INTELIGENTE ---
const normalize = (str) =>
    (str || '').toString().toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[.\-\s]/g, '');

export const PatientSelect = ({ patients, onSelect, placeholder = "Buscar por nombre, RUT, teléfono o email...", adminEmail, onQueryChange, initialValue = '', selectedId }) => {
    const [query, setQuery] = useState(initialValue);

    useEffect(() => {
        if (initialValue) setQuery(initialValue);
    }, [initialValue]);

    // Sincronizar query con el paciente seleccionado si existe
    useEffect(() => {
        if (selectedId && patients[selectedId]) {
            const p = patients[selectedId];
            setQuery(p.personal?.legalName || p.name || '');
        }
    }, [selectedId, patients]);

    const [showResults, setShowResults] = useState(false);
    const [dbResults, setDbResults] = useState([]);
    const [isSearching, setIsSearching] = useState(false);

    useEffect(() => {
        if (query.length < 2) {
            setDbResults([]);
            return;
        }

        const delayDebounceFn = setTimeout(async () => {
            setIsSearching(true);
            try {
                let q = supabase
                    .from('patients')
                    .select('id, data');
                if (adminEmail) q = q.eq('admin_email', adminEmail);
                const { data, error } = await q
                    .is('deleted_at', null)
.or([
                        `data->personal->>legalName.ilike.%${query}%`,
                        `data->personal->>rut.ilike.%${query}%`,
                        `data->personal->>phone.ilike.%${query}%`,
                        `data->personal->>email.ilike.%${query}%`,
                    ].join(','))
                    .limit(10);

                if (error) throw error;
                if (data) {
                    const formatted = data.map(r => ({ ...r.data, id: r.id }));
                    setDbResults(formatted);
                }
            } catch (err) {
                console.error('Error searching patients:', err);
            } finally {
                setIsSearching(false);
            }
        }, 500);

        return () => clearTimeout(delayDebounceFn);
    }, [query, adminEmail]);

    const combinedResults = useMemo(() => {
        if (!query || query.length < 2) return [];
        const q = normalize(query);
        const local = Object.values(patients).filter(p => {
            const personal = p.personal || {};
            return (
                normalize(personal.legalName).includes(q) ||
                normalize(personal.rut).includes(q) ||
                normalize(personal.phone).includes(q) ||
                normalize(personal.email).includes(q) ||
                normalize(personal.nickname).includes(q)
            );
        });
        const all = [...local, ...dbResults];
        const unique = Array.from(new Map(all.map(item => [item.id, item])).values());
        return unique;
    }, [query, patients, dbResults]);

    return (
        <div className="w-full">
            <InputField
                icon={Search}
                placeholder={placeholder}
                value={query}
                onChange={e => { setQuery(e.target.value); setShowResults(true); if (onQueryChange) onQueryChange(e.target.value); }}
                onFocus={() => setShowResults(true)}
            />
            {showResults && query && (
                <div className="mt-2 rounded-[3px] border border-[#D9D2C7]/70 max-h-60 overflow-y-auto shadow-inner bg-white custom-scrollbar transition-all animate-in fade-in slide-in-from-top-2">

                    {isSearching && (
                        <div className="p-4 text-xs text-[#5E554E] font-medium text-center flex items-center justify-center gap-2">
                            <Loader size={14} className="animate-spin"/> Buscando en base de datos...
                        </div>
                    )}

                    {!isSearching && combinedResults.length > 0 ? combinedResults.map(p => (
                        <div
                            key={p.id}
                            onClick={() => { onSelect(p); setQuery(p.personal?.legalName || ''); setShowResults(false); if (onQueryChange) onQueryChange(''); }}
                            className="p-4 hover:bg-[#FBFAF8] cursor-pointer border-b border-[#D9D2C7]/30 last:border-0 flex justify-between items-center group transition-colors"
                        >
                            <div>
                                <p className="font-bold text-sm text-[#241F1B] group-hover:text-[#46523C]">{p.personal?.legalName}</p>
                                {(p.personal?.rut || p.personal?.phone) && (
                                    <p className="text-[11px] font-medium text-[#5E554E] mt-0.5">
                                        {p.personal?.rut && `${p.personal.rut}`}
                                        {p.personal?.rut && p.personal?.phone && ' · '}
                                        {p.personal?.phone}
                                    </p>
                                )}
                            </div>
                            {!patients[p.id] && <span className="text-[11px] bg-[#D9D2C7]/30 text-[#5E554E] border border-[#D9D2C7] px-2 py-0.5 rounded-full font-black tracking-widest shrink-0">NUBE</span>}
                        </div>
                    )) : !isSearching && (
                        <div className="p-4 text-sm text-[#5E554E] text-center">
                            No encontrado. <button className="underline cursor-pointer font-bold ml-1 text-[#D3A9A0] hover:text-[#46523C] transition-colors" onClick={(e)=>{ e.preventDefault(); onSelect({id:'new', name: query}); setShowResults(false); }}>Crear "{query}"</button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

// --- PANTALLA DE AUTENTICACIÓN (DISEÑO PREMIUM + TU LÓGICA) ---
export const AuthScreen = () => {
    const [email, setEmail] = useState(''); 
    const [password, setPassword] = useState(''); 
    const [loading, setLoading] = useState(false); 
    const [msg, setMsg] = useState('');
    const [showSubscribeModal, setShowSubscribeModal] = useState(false);
    const [subscribeEmail, setSubscribeEmail] = useState('');
    const [subscribePlan, setSubscribePlan] = useState(initialSubscribePlan);
    const [subscribeHoneypot, setSubscribeHoneypot] = useState('');
    const [subscribing, setSubscribing] = useState(false);
    const [subscribeMsg, setSubscribeMsg] = useState('');
    const [acceptedTerms, setAcceptedTerms] = useState(false);
    const [showTerms, setShowTerms] = useState(false);
   
    const urlParams = new URLSearchParams(window.location.search);
    const vieneDePago = urlParams.get('pago') === 'exitoso';
    const [isSignUp, setIsSignUp] = useState(vieneDePago);

    // Preselección de plan desde la landing: los CTA "Suscribirme" llegan con
    // ?plan=solo|pro. Si no hay parámetro (o no es válido), se preselecciona
    // el plan base Solo; el usuario siempre puede cambiarlo en el modal.
    const planParam = (urlParams.get('plan') || '').trim().toLowerCase();
    const initialSubscribePlan = planParam === 'solo' || planParam === 'pro' ? planParam : 'solo';
  
    const handleAuth = async (e) => { 
        e.preventDefault(); 

        if (isSignUp && !acceptedTerms) {
            setMsg('Debes aceptar los Términos y Condiciones para crear tu clínica.');
            return;
        }

        setLoading(true); 
        setMsg(''); 
        try { 
            if (isSignUp) {
                // Verificar suscripción activa antes de permitir el registro
                const { data: sub, error: subError } = await supabase
                    .from('saas_subscriptions')
                    .select('status')
                    .eq('clinic_email', email)
                    .eq('status', 'active')
                    .maybeSingle();

                if (subError || !sub) {
                    throw new Error('Debes tener una suscripción activa para registrar tu clínica. Por favor, completa el pago primero.');
                }

                const { error } = await supabase.auth.signUp({ email, password });
                if (error) throw error;
                setMsg('¡Clínica creada! Iniciando sesión...');
                const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
                if (signInError) throw signInError;
            } else {
                const { error } = await supabase.auth.signInWithPassword({ email, password });
                if (error) throw error;
            }
        } catch (error) { 
            setMsg(error.message === 'Invalid login credentials' ? 'Correo o contraseña incorrectos.' : error.message); 
        } finally { 
            setLoading(false); 
        } 
    };
  
    // Suscripción SaaS de clínicas vía MercadoPago (edge function saas-subscribe).
    // El plan viaja como 'solo' | 'pro' y el monto SIEMPRE lo fija el servidor
    // desde su catálogo: aquí nunca se envía un monto ni un plan ID de MP.
    const handleSubscribe = async (e) => {
        e.preventDefault();
        if (subscribeHoneypot) return; // honeypot: bots no pasan
        if (!subscribePlan) {
            setSubscribeMsg('Selecciona un plan (Solo o Pro) para continuar.');
            return;
        }
        setSubscribing(true);
        setSubscribeMsg('');
        try {
            const { data, error } = await supabase.functions.invoke('saas-subscribe', {
                body: {
                    email: subscribeEmail.trim(),
                    plan_type: subscribePlan,
                    website: subscribeHoneypot || undefined,
                },
            });
            let payload = data;
            if (error) {
                // FunctionsHttpError trae la Response en `error.context`; leer
                // el payload del servidor (p. ej. billing_not_enabled) en vez
                // del error genérico de la librería.
                payload = (await readInvokeErrorPayload(error)) ?? data;
                throw new Error(saasSubscribeUserMessage(payload, error.message || 'No se pudo iniciar la suscripción. Intenta más tarde.'));
            }
            if (payload?.error && !payload?.init_point) {
                throw new Error(saasSubscribeUserMessage(payload, 'No se pudo iniciar la suscripción. Intenta más tarde.'));
            }
            if (!payload?.init_point) throw new Error('No se pudo iniciar la suscripción. Intenta más tarde.');
            window.location.href = payload.init_point;
        } catch (error) {
            setSubscribeMsg(error.message || 'No se pudo iniciar la suscripción. Intenta más tarde.');
            setSubscribing(false);
        }
    };

    const handleResetPassword = async (e) => {
        e.preventDefault();
        if (!email) {
            setMsg('Por favor, ingresa tu correo electrónico abajo.');
            return;
        }
        setLoading(true);
        setMsg('Enviando correo...');
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
            redirectTo: window.location.origin, 
        });
        if (error) setMsg("Error: " + error.message);
        else setMsg("¡Te enviamos un enlace al correo!");
        setLoading(false);
    };
   
    return (
        <div className="fixed inset-0 w-full min-h-screen flex bg-[#FBFAF8] font-sans selection:bg-[#D3A9A0] selection:text-white z-[100] overflow-y-auto">
            
            {/* --- PANEL IZQUIERDO (VISUAL Y BRANDING) - Oculto en móviles --- */}
            <div className="hidden lg:flex w-1/2 bg-[#241F1B] relative flex-col justify-between p-12 overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-full opacity-10" style={{ backgroundImage: 'radial-gradient(circle at 2px 2px, white 1px, transparent 0)', backgroundSize: '32px 32px' }}></div>
                <div className="absolute -left-32 -bottom-32 w-96 h-96 bg-[#46523C]/40 rounded-full blur-[100px] pointer-events-none"></div>
                <div className="absolute top-20 right-10 w-64 h-64 bg-[#D3A9A0]/20 rounded-full blur-[80px] pointer-events-none"></div>

                <div className="relative z-10 flex items-center gap-3">
                    <div className="w-10 h-10 bg-white/10 backdrop-blur-md rounded-xl flex items-center justify-center border border-white/20">
                        <Cloud className="text-white" size={20} strokeWidth={2.5} />
                    </div>
                    <span className="font-black text-2xl tracking-tighter text-white">Chronoa<span className="text-[#D9D2C7]">Solutions</span></span>
                </div>

                <div className="relative z-10 max-w-md animate-in fade-in slide-in-from-bottom-8 duration-1000">
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-white/20 bg-white/5 text-white/80 text-[11px] font-black uppercase tracking-[0.2em] mb-6 backdrop-blur-md">
                        <Sparkles size={14} className="text-[#D3A9A0]"/> Entorno Seguro
                    </div>
                    <h1 className="text-4xl lg:text-5xl font-black text-white tracking-tighter mb-6 leading-tight">
                        Tu clínica en la <br/>
                        <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#D9D2C7] to-[#D3A9A0]">bóveda digital.</span>
                    </h1>
                    <p className="text-[#D9D2C7] font-medium text-lg leading-relaxed">
                        Cifrado en tránsito y controles de acceso por rol. La trazabilidad de acciones está en ampliación; no afirmamos certificaciones no acreditadas.
                    </p>
                </div>

                <div className="relative z-10 flex gap-6 text-[#D9D2C7]/60 font-black text-xs uppercase tracking-widest">
                    <span className="flex items-center gap-2"><ShieldCheck size={16}/> MINSAL Ready</span>
                    <span className="flex items-center gap-2"><Lock size={16}/> AES-256</span>
                </div>
            </div>

            {/* --- PANEL DERECHO (FORMULARIO DE ACCESO) --- */}
            <div className="w-full lg:w-1/2 flex flex-col items-center justify-center p-6 sm:p-12 relative min-h-screen">
                
                {/* Botón Volver a la Landing (Útil si el usuario quiere salir de la pantalla completa) */}
                <div className="absolute top-6 right-6 z-20">
                    <button onClick={() => window.location.reload()} className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] hover:text-[#241F1B] transition-colors">
                        Volver al inicio
                    </button>
                </div>

                <div className="w-full max-w-md animate-in fade-in zoom-in-95 duration-500">
                    
                    <div className="text-center lg:text-left mb-8">
                        <div className="lg:hidden flex items-center justify-center gap-2 mb-6">
                            <div className="w-12 h-12 bg-[#241F1B] rounded-xl flex items-center justify-center shadow-md">
                                <Cloud className="text-white" size={24} strokeWidth={2.5} />
                            </div>
                        </div>

                        {isSignUp ? (
                            <>
                                <h2 className="text-3xl font-black text-[#241F1B] tracking-tighter mb-3">Registra tu Clínica</h2>
                                <p className="text-[#5E554E] text-sm font-medium mb-8">Completa tus datos para activar tu espacio de trabajo seguro.</p>
                            </>
                        ) : (
                            <>
                                <h2 className="text-3xl font-black text-[#241F1B] tracking-tighter mb-2">
                                    Bienvenido de vuelta.
                                </h2>
                                <p className="text-[#5E554E] font-medium">
                                    Ingresa tus credenciales para acceder.
                                </p>
                            </>
                        )}
                    </div>

                    {vieneDePago && (
                        <div className="mb-6 p-4 bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] flex items-start gap-3 shadow-sm">
                            <AlertCircle size={18} className="text-[#46523C] shrink-0 mt-0.5"/>
                            <p className="text-xs font-bold text-[#5E554E] leading-relaxed">
                                Crea el correo y contraseña con el que administrarás tu clínica a partir de hoy.
                            </p>
                        </div>
                    )}

                    <form onSubmit={handleAuth} className="space-y-5">
                        
                        {msg && (
                            <div className={`p-4 rounded-[3px] text-xs font-bold text-center border ${msg.includes('Error') || msg.includes('incorrectos') || msg.includes('Debes') ? 'bg-red-50 text-red-600 border-red-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}>
                                {msg}
                            </div>
                        )}

                        <div className="space-y-1.5">
                            <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-1">Correo Electrónico</label>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                                    <Mail size={18} className="text-[#D9D2C7] group-focus-within:text-[#D3A9A0] transition-colors"/>
                                </div>
                                <input
                                    type="email"
                                    required
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    placeholder="doctor@clinica.cl"
                                    className="w-full pl-11 pr-4 py-4 bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] text-[#241F1B] font-medium placeholder:text-[#D9D2C7] focus:bg-white focus:outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                                />
                            </div>
                        </div>

                        <div className="space-y-1.5">
                            <div className="flex justify-between items-center ml-1">
                                <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Contraseña</label>
                                {!isSignUp && (
                                    <button type="button" onClick={handleResetPassword} disabled={loading} className="text-[11px] font-black uppercase tracking-widest text-[#D3A9A0] hover:text-[#241F1B] transition-colors">
                                        ¿Olvidaste tu clave?
                                    </button>
                                )}
                            </div>
                            <div className="relative group">
                                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                                    <Lock size={18} className="text-[#D9D2C7] group-focus-within:text-[#D3A9A0] transition-colors"/>
                                </div>
                                <input
                                    type="password"
                                    required
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder="••••••••"
                                    minLength={6}
                                    className="w-full pl-11 pr-4 py-4 bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] text-[#241F1B] font-medium placeholder:text-[#D9D2C7] focus:bg-white focus:outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                                />
                            </div>
                        </div>

                        {/* --- CASILLA DE TÉRMINOS Y CONDICIONES (solo al registrar) --- */}
                        {isSignUp && (
                            <div className="flex items-start gap-3 pt-1">
                                <button
                                    type="button"
                                    onClick={() => setAcceptedTerms(!acceptedTerms)}
                                    aria-pressed={acceptedTerms}
                                    className={`mt-0.5 w-5 h-5 shrink-0 rounded-[3px] border flex items-center justify-center transition-colors ${acceptedTerms ? 'bg-[#46523C] border-[#46523C]' : 'bg-white border-[#D9D2C7] hover:border-[#46523C]/50'}`}
                                >
                                    {acceptedTerms && <Check size={12} className="text-white" strokeWidth={3.5} />}                            
                                </button>
                                <p className="text-xs font-medium text-[#5E554E] leading-relaxed">
                                    He leído y acepto los{' '}
                                    <button
                                        type="button"
                                        onClick={() => setShowTerms(true)}
                                        className="font-black text-[#46523C] underline decoration-[#46523C]/30 underline-offset-2 hover:text-[#241F1B] transition-colors"
                                    >
                                        Términos y Condiciones
                                    </button>
                                    {' '}del servicio.
                                </p>
                            </div>
                        )}

                        <button 
                            type="submit" 
                            disabled={loading || (isSignUp && !acceptedTerms)}
                            className="w-full py-4 mt-4 bg-[#241F1B] text-white font-black text-xs uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {loading ? (
                                <span className="animate-pulse flex items-center gap-2"><Loader size={16} className="animate-spin"/> Procesando...</span>
                            ) : (
                                <>
                                    {isSignUp ? 'Crear Clínica Digital' : 'Acceder al Sistema'} <ArrowRight size={16}/>
                                </>
                            )}
                        </button>
                    </form>

                    {!vieneDePago && (
                        <div className="mt-8 text-center border-t border-[#D9D2C7]/40 pt-6">
                            <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-3">
                                ¿Aún no tienes tu clínica en la nube?
                            </p>
                            <button 
                                onClick={(e) => { e.preventDefault(); setSubscribeMsg(''); setSubscribeEmail(''); setSubscribePlan(initialSubscribePlan); setShowSubscribeModal(true); }}
                                className="w-full px-6 py-3.5 rounded-[3px] border border-[#D9D2C7] text-[#5E554E] hover:text-[#241F1B] hover:border-[#241F1B]/40 transition-colors text-xs font-black uppercase tracking-widest bg-[#FBFAF8]"
                            >
                                Suscribirse
                            </button>
                            
                            <p className="text-xs font-bold text-[#5E554E] mt-6">
                                O <button onClick={() => setIsSignUp(!isSignUp)} className="text-[#46523C] hover:text-[#241F1B] transition-colors font-black underline decoration-[#46523C]/30 underline-offset-4">
                                    {isSignUp ? "inicia sesión aquí" : "crea una cuenta manual"}
                                </button>
                            </p>
                        </div>
                    )}

                </div>
            </div>

            {/* --- MODAL DE TÉRMINOS Y CONDICIONES --- */}
            {showTerms && (
                <div className="fixed inset-0 z-[200] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowTerms(false)}>
                    <div className="bg-white rounded-[3px] shadow-pop max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 md:p-8 relative custom-scrollbar" onClick={e => e.stopPropagation()}>
                        <button onClick={() => setShowTerms(false)} className="absolute top-5 right-5 p-1.5 text-[#5E554E] hover:text-[#241F1B] hover:bg-[#FBFAF8] rounded-[3px] transition-colors">
                            <X size={20} />
                        </button>
                        <h2 className="text-xl font-black text-[#241F1B] tracking-tight mb-6 pr-8">Términos y Condiciones</h2>
                        <LegalText />
                        <button
                            onClick={() => { setAcceptedTerms(true); setShowTerms(false); }}
                            className="w-full mt-8 py-4 bg-[#241F1B] text-white font-black text-xs uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-colors"
                        >
                            Entendido, acepto los términos
                        </button>
                    </div>
                </div>
            )}
            {/* --- MINI-MODAL DE SUSCRIPCIÓN (SaaS clínicas) --- */}
            {showSubscribeModal && (
                <div className="fixed inset-0 z-[200] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => !subscribing && setShowSubscribeModal(false)}>
                    <div className="bg-white rounded-[3px] shadow-pop max-w-md w-full p-6 md:p-8 relative" onClick={e => e.stopPropagation()}>
                        <button onClick={() => !subscribing && setShowSubscribeModal(false)} className="absolute top-5 right-5 p-1.5 text-[#5E554E] hover:text-[#241F1B] hover:bg-[#FBFAF8] rounded-[3px] transition-colors">
                            <X size={20} />
                        </button>
                        <div className="flex items-center gap-3 mb-2">
                            <div className="w-10 h-10 bg-[#FBFAF8] border border-[#D9D2C7] text-[#46523C] rounded-[3px] flex items-center justify-center">
                                <Cloud size={20} strokeWidth={2.5} />
                            </div>
                <h2 className="text-xl font-black text-[#241F1B] tracking-tight">Suscríbete a Chronoa Solutions</h2>
                        </div>
                        <p className="text-xs font-medium text-[#5E554E] mb-6 leading-relaxed">
                            Elige tu plan e ingresa el correo con el que administrarás tu clínica. Te llevaremos a MercadoPago para completar el pago de tu suscripción.
                        </p>
                        <form onSubmit={handleSubscribe} className="space-y-4">
                            {/* Honeypot anti-bots: campo oculto para humanos */}
                            <input
                                type="text"
                                name="website"
                                tabIndex={-1}
                                autoComplete="off"
                                value={subscribeHoneypot}
                                onChange={(e) => setSubscribeHoneypot(e.target.value)}
                                className="hidden"
                                aria-hidden="true"
                            />
                            {/* Plan: el monto/ID real lo deriva el servidor desde su
                                catálogo (saas-subscribe); aquí sólo se elige la clave. */}
                            <div className="space-y-1.5">
                                <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-1">Plan</label>
                                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Plan de suscripción">
                                    {[
                                        { id: 'solo', name: 'Chronoa Solo', price: '$11.990', note: 'Dentista que atiende solo' },
                                        { id: 'pro', name: 'Chronoa Pro', price: '$29.990', note: 'Clínicas que automatizan' },
                                    ].map((p) => (
                                        <button
                                            key={p.id}
                                            type="button"
                                            role="radio"
                                            aria-checked={subscribePlan === p.id}
                                            disabled={subscribing}
                                            onClick={() => { setSubscribePlan(p.id); setSubscribeMsg(''); }}
                                            className={`text-left p-3 rounded-[3px] border transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                                                subscribePlan === p.id
                                                    ? 'border-[#46523C] bg-[#46523C]/5 ring-2 ring-[#46523C]/20'
                                                    : 'border-[#D9D2C7] bg-[#FBFAF8] hover:border-[#8A7F74]'
                                            }`}
                                        >
                                            <span className="flex items-center justify-between gap-2">
                                                <span className="text-[11px] font-black uppercase tracking-widest text-[#241F1B]">{p.name}</span>
                                                {subscribePlan === p.id && <Check size={14} className="text-[#46523C]" />}
                                            </span>
                                            <span className="block mt-1 font-black text-sm text-[#241F1B]">
                                                {p.price} <span className="text-[10px] font-bold text-[#5E554E]">CLP/mes</span>
                                            </span>
                                            <span className="block mt-1 text-[10px] font-bold text-[#5E554E]">{p.note}</span>
                                        </button>
                                    ))}
                                </div>
                                <p className="text-[11px] font-bold text-[#8A7F74] leading-snug ml-1">
                                    Precio de referencia del catálogo vigente. El monto final se muestra en MercadoPago antes de confirmar.
                                </p>
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-1">Correo Electrónico</label>
                                <div className="relative group">
                                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                                        <Mail size={18} className="text-[#D9D2C7] group-focus-within:text-[#D3A9A0] transition-colors"/>
                                    </div>
                                    <input
                                        type="email"
                                        required
                                        value={subscribeEmail}
                                        onChange={(e) => setSubscribeEmail(e.target.value)}
                                        placeholder="doctor@clinica.cl"
                                        disabled={subscribing}
                                        className="w-full pl-11 pr-4 py-4 bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] text-[#241F1B] font-medium placeholder:text-[#D9D2C7] focus:bg-white focus:outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors disabled:opacity-60"
                                    />
                                </div>
                            </div>
                            {subscribeMsg && (
                                <div className="p-3 rounded-[3px] text-xs font-bold text-center border bg-red-50 text-red-600 border-red-200">
                                    {subscribeMsg}
                                </div>
                            )}
                            {!subscribePlan && !subscribeMsg && (
                                <p className="text-[11px] font-bold text-[#8A7F74] text-center">Selecciona Solo o Pro para continuar.</p>
                            )}
                            <button 
                                type="submit" 
                                disabled={subscribing || !subscribePlan}
                                className="w-full py-4 bg-[#241F1B] text-white font-black text-xs uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {subscribing ? (
                                    <span className="animate-pulse flex items-center gap-2"><Loader size={16} className="animate-spin"/> Conectando con MercadoPago...</span>
                                ) : (
                                    <>Continuar al pago <ArrowRight size={16}/></>
                                )}
                            </button>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};
