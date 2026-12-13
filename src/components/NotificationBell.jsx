import React, { useState, useRef, useEffect } from 'react';
import { Bell, X, CheckCheck, Trash2, FlaskConical, Cog, Calendar, Truck, CheckCircle2, Link2, Building2, Star, BellRing, Info } from 'lucide-react';
import { notificationsSupported, getPermissionState, requestNotifyPermission } from '../utils/pushNotify';

const TYPE_ICONS = {
    lab_new: FlaskConical,
    lab_status: Cog,
    appointment_new: Calendar,
    new_order: FlaskConical,
    // T2-3: enlaces clínica↔lab (tabla clinic_labs, realtime)
    lab_link: Link2,      // lado clínica: solicitud / acepta / rechaza el lab
    clinic_link: Building2, // lado lab: solicitud / acepta / rechaza la clínica
    // T3-3: evaluación de clínica a lab (lab_reviews, realtime)
    review_received: Star,
};

// Emojis legados emitidos por useRealtimeNotifications se resuelven a íconos lucide.
const EMOJI_ICONS = {
    '🔬': FlaskConical,
    '⚙️': Cog,
    '📅': Calendar,
    '🚚': Truck,
    '✅': CheckCircle2,
};

const TYPE_COLORS = {
    lab_new: 'bg-[#FBFAF8] border-[#D3A9A0]/20',
    lab_status: 'bg-[#D9A86C]/10 border-[#D9A86C]/25',
    appointment_new: 'bg-[#5F7A61]/10 border-[#5F7A61]/20',
    new_order: 'bg-[#FBFAF8] border-[#D3A9A0]/20',
    lab_link: 'bg-[#FBFAF8] border-[#D3A9A0]/25',
    clinic_link: 'bg-[#5F7A61]/10 border-[#5F7A61]/20',
    review_received: 'bg-[#D9A86C]/10 border-[#D9A86C]/25',
};

function formatRelativeTime(timestamp) {
    const now = new Date();
    const then = new Date(timestamp);
    const diffMs = now - then;
    const diffMin = Math.floor(diffMs / 60000);
    const diffHrs = Math.floor(diffMin / 60);

    if (diffMin < 1) return 'Ahora mismo';
    if (diffMin < 60) return `Hace ${diffMin} min`;
    if (diffHrs < 24) return `Hace ${diffHrs}h`;
    return then.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' });
}

export default function NotificationBell({ notifications = [], unreadCount = 0, onMarkAllRead, onMarkRead, onClearAll }) {
    const [isOpen, setIsOpen] = useState(false);
    const buttonRef = useRef(null);
    const panelRef = useRef(null);
    const [panelPosition, setPanelPosition] = useState({ top: 0, left: 0 });

    // Notificaciones nativas del navegador (Notification API). El permiso se
    // pide SOLO acá, con un botón discreto dentro de la campana: nunca en el
    // primer load de la app. Si el navegador no soporta la API no se muestra
    // nada y todo queda como antes.
    const [perm, setPerm] = useState(() => (notificationsSupported() ? getPermissionState() : 'unsupported'));

    const handleEnableNotifications = async () => {
        const res = await requestNotifyPermission();
        setPerm(res);
    };

    const updatePanelPosition = () => {
        if (buttonRef.current) {
            const rect = buttonRef.current.getBoundingClientRect();
            setPanelPosition({
                top: rect.bottom + 8, // mt-2
                left: rect.left,
            });
        }
    };

    useEffect(() => {
        const handleClickOutside = (e) => {
            if (
                panelRef.current &&
                !panelRef.current.contains(e.target) &&
                !buttonRef.current?.contains(e.target)
            ) {
                setIsOpen(false);
            }
        };

        if (isOpen) {
            updatePanelPosition();
            document.addEventListener('mousedown', handleClickOutside);
            const handleResize = () => updatePanelPosition();
            window.addEventListener('resize', handleResize);
            return () => {
                document.removeEventListener('mousedown', handleClickOutside);
                window.removeEventListener('resize', handleResize);
            };
        }
    }, [isOpen]);

    const handleOpen = () => setIsOpen(prev => !prev);

    return (
        <div className="relative">
            {/* Botón campana */}
            <button
                ref={buttonRef}
                onClick={handleOpen}
                className="relative p-2.5 text-[#5E554E] hover:text-[#241F1B] hover:bg-[#FBFAF8] rounded-[3px] transition-all"
                title="Notificaciones"
            >
                <Bell size={20} />
                {unreadCount > 0 && (
                    <span className="absolute top-1 right-1 w-4 h-4 bg-red-500 text-white text-[11px] font-black rounded-full flex items-center justify-center animate-bounce">
                        {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                )}
            </button>

            {/* Panel de notificaciones */}
            {isOpen && (
                <div
                    ref={panelRef}
                    className="fixed z-50 bg-white border border-[#D9D2C7] rounded-[3px] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200"
                    style={{
                        top: panelPosition.top,
                        left: panelPosition.left,
                        width: 'min(20rem, calc(100vw - 2rem))',
                        maxWidth: 'calc(100vw - 2rem)',
                    }}
                >
                    {/* Header */}
                    <div className="flex items-center justify-between px-5 py-4 border-b border-[#D9D2C7]/50">
                        <div>
                            <h3 className="font-black text-sm text-[#241F1B]">Notificaciones</h3>
                            {unreadCount > 0 && (
                                <p className="text-[11px] text-[#5E554E] font-bold">{unreadCount} sin leer</p>
                            )}
                        </div>
                        <div className="flex items-center gap-1">
                            {unreadCount > 0 && (
                                <button
                                    onClick={onMarkAllRead}
                                    className="p-1.5 text-[#5E554E] hover:text-[#46523C] hover:bg-[#46523C]/10 rounded-[3px] transition-colors"
                                    title="Marcar todas como leídas"
                                >
                                    <CheckCheck size={14} />
                                </button>
                            )}
                            {notifications.length > 0 && (
                                <button
                                    onClick={onClearAll}
                                    className="p-1.5 text-[#5E554E] hover:text-red-500 hover:bg-red-50 rounded-[3px] transition-colors"
                                    title="Limpiar todas"
                                >
                                    <Trash2 size={14} />
                                </button>
                            )}
                            <button
                                onClick={() => setIsOpen(false)}
                                className="p-1.5 text-[#5E554E] hover:text-[#241F1B] hover:bg-[#FBFAF8] rounded-[3px] transition-colors"
                            >
                                <X size={14} />
                            </button>
                        </div>
                    </div>

                    {/* Lista */}
                    <div className="max-h-96 overflow-y-auto custom-scrollbar">
                        {notifications.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-12 px-6 text-center">
                                <Bell size={32} className="text-[#D9D2C7] mb-3" />
                                <p className="text-sm font-bold text-[#5E554E]">Sin notificaciones</p>
                                <p className="text-[11px] text-[#D9D2C7] font-bold mt-1">Las actualizaciones aparecerán aquí en tiempo real</p>
                            </div>
                        ) : (
                            <div className="p-3 space-y-2">
                                {notifications.map((notif) => (
                                    <div
                                        key={notif.id}
                                        className={`flex items-start gap-3 p-3 rounded-[3px] border transition-all cursor-pointer ${notif.read ? 'bg-white border-[#D9D2C7]/50 opacity-60' : TYPE_COLORS[notif.type] || 'bg-[#FBFAF8] border-[#D9D2C7]'}`}
                                        onClick={() => onMarkRead && onMarkRead(notif.id)}
                                    >
                                        <span className="shrink-0 mt-0.5">
                                            {(() => {
                                                const Icon = (typeof notif.icon === 'string' && EMOJI_ICONS[notif.icon]) || TYPE_ICONS[notif.type] || Bell;
                                                return <Icon size={18} className="text-[#46523C]" />;
                                            })()}
                                        </span>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-xs font-black text-[#241F1B] leading-tight">{notif.title}</p>
                                            <p className="text-[11px] text-[#5E554E] font-medium mt-0.5 leading-relaxed line-clamp-2">{notif.body}</p>
                                            <p className="text-[11px] text-[#D9D2C7] font-bold mt-1 uppercase tracking-widest">{formatRelativeTime(notif.timestamp)}</p>
                                        </div>
                                        {!notif.read && (
                                            <div className="w-2 h-2 bg-[#46523C] rounded-full shrink-0 mt-1.5" />
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="px-5 py-3 border-t border-[#D9D2C7]/50 bg-[#FBFAF8]/50 space-y-2.5">
                        <div className="flex items-center gap-1.5">
                            <div className="w-2 h-2 bg-[#5F7A61] rounded-full animate-pulse" />
                            <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Realtime activo · Supabase</p>
                        </div>

                        {/* Notificaciones nativas del navegador: opt-in discreto,
                            solo visible si el navegador soporta la API. */}
                        {perm === 'default' && (
                            <button
                                onClick={handleEnableNotifications}
                                className="w-full flex items-center gap-2 px-3 py-2 bg-white border border-[#D9D2C7] rounded-[3px] text-[11px] font-bold text-[#5E554E] hover:text-[#241F1B] hover:border-[#46523C]/40 transition-all text-left"
                                title="Muestra avisos del navegador cuando la app está abierta en otra pestaña"
                            >
                                <BellRing size={14} className="shrink-0 text-[#46523C]" />
                                Activar notificaciones del navegador
                            </button>
                        )}
                        {perm === 'granted' && (
                            <p className="flex items-center gap-1.5 text-[10.5px] font-bold text-[#46523C]">
                                <BellRing size={12} className="shrink-0" /> Notificaciones del navegador activas
                            </p>
                        )}
                        {perm === 'denied' && (
                            <p className="flex items-start gap-1.5 text-[10.5px] font-semibold text-[#5E554E] leading-relaxed">
                                <Info size={12} className="shrink-0 mt-0.5" />
                                Notificaciones bloqueadas en este navegador. Actívalas desde el candado de la barra de direcciones.
                            </p>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}