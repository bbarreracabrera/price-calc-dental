/**
 * useRealtimeNotifications
 * ========================
 * Hook para notificaciones en tiempo real usando Supabase Realtime.
 * 
 * Escucha cambios en:
 * - lab_works: Nuevas órdenes y cambios de estado (clínica ↔ laboratorio)
 * - appointments: Nuevas citas agendadas
 * 
 * Uso:
 *   const { notifications, unreadCount, markAllRead } = useRealtimeNotifications(supabase, session, clinicOwner);
 *
 * Cada notificación también dispara una notificación NATIVA del navegador
 * (src/utils/pushNotify.js) cuando la pestaña NO tiene foco y el usuario
 * otorgó permiso. Ver showNotification: no-op silencioso en caso contrario.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { showNotification } from '../utils/pushNotify';

const MAX_NOTIFICATIONS = 50;

export function useRealtimeNotifications(supabase, session, clinicOwner) {
    const [notifications, setNotifications] = useState([]);
    const channelRef = useRef(null);

    const addNotification = useCallback((notif) => {
        setNotifications(prev => {
            // Evitar duplicados por id
            if (prev.some(n => n.id === notif.id)) return prev;
            return [notif, ...prev].slice(0, MAX_NOTIFICATIONS);
        });
        // Notificación nativa del navegador (solo pestaña sin foco + permiso;
        // no-op silencioso en caso contrario). tag por tipo: reemplaza en vez
        // de apilar duplicados del mismo evento.
        showNotification(notif.title, { body: notif.body, tag: notif.type });
    }, []);

    useEffect(() => {
        if (!session?.user?.email || !clinicOwner) return;

        // Limpiar canal anterior si existe
        if (channelRef.current) {
            supabase.removeChannel(channelRef.current);
        }

        const channel = supabase
            .channel(`clinic-notifications-${clinicOwner}`)

            // ── Cambios en lab_works ────────────────────────────────────
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'lab_works',
                    filter: `admin_email=eq.${clinicOwner}`,
                },
                (payload) => {
                    const { eventType, new: newRecord, old: oldRecord } = payload;
                    const data = newRecord?.data || {};

                    if (eventType === 'INSERT') {
                        addNotification({
                            id: `lab-insert-${newRecord.id}-${Date.now()}`,
                            type: 'lab_new',
                            title: 'Nueva orden técnica creada',
                            body: `Trabajo "${data.workType || 'Sin tipo'}" para ${data.patientName || 'Paciente'} enviado a ${data.labName || 'laboratorio'}.`,
                            timestamp: new Date().toISOString(),
                            read: false,
                            icon: '🔬',
                        });
                    }

                    if (eventType === 'UPDATE') {
                        const oldStatus = oldRecord?.status;
                        const newStatus = newRecord?.status;
                        if (oldStatus !== newStatus) {
                            const statusLabels = {
                                recibido: 'Recibido por el laboratorio',
                                cad_cam: 'En diseño CAD/CAM',
                                ceramica: 'En cerámica',
                                listo: 'Listo para despacho',
                                despachado: 'Despachado',
                            };
                            addNotification({
                                id: `lab-status-${newRecord.id}-${newStatus}-${Date.now()}`,
                                type: 'lab_status',
                                title: `Trabajo actualizado: ${statusLabels[newStatus] || newStatus}`,
                                body: `"${data.workType || 'Trabajo'}" de ${data.patientName || 'Paciente'} — ${statusLabels[newStatus] || newStatus}`,
                                timestamp: new Date().toISOString(),
                                read: false,
                            });
                        }
                    }
                }
            )

            // ── T2-3: enlaces clínica↔lab (clinic_labs) ─────────────
            // INSERT: el lab solicita enlace con la clínica. UPDATE: el lab
            // acepta/rechaza una solicitud pedida por la clínica (la clínica
            // nunca se auto-notifica sus propias acciones).
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'clinic_labs',
                    filter: `admin_email=eq.${clinicOwner}`,
                },
                (payload) => {
                    const { eventType, new: row } = payload;
                    const d = row?.data || {};

                    if (eventType === 'INSERT' && d.requested_by === 'lab' && d.estado === 'pendiente') {
                        addNotification({
                            id: `lablink-ins-${row.id}-${Date.now()}`,
                            type: 'lab_link',
                            title: 'Solicitud de enlace de laboratorio',
                            body: `El laboratorio ${row.lab_admin_email} quiere enlazarse con tu clínica. Acéptalo o recházalo en Ajustes → Laboratorios.`,
                            timestamp: new Date().toISOString(),
                            read: false,
                        });
                    }

                    if (eventType === 'UPDATE' && d.requested_by === 'clinic') {
                        if (d.estado === 'activa') {
                            addNotification({
                                id: `lablink-act-${row.id}-${Date.now()}`,
                                type: 'lab_link',
                                title: 'Enlace con laboratorio activado',
                                body: `El laboratorio ${row.lab_admin_email} aceptó tu solicitud. Ya puedes ver su catálogo al crear trabajos.`,
                                timestamp: new Date().toISOString(),
                                read: false,
                            });
                        }
                        if (d.estado === 'rechazada') {
                            addNotification({
                                id: `lablink-rech-${row.id}-${Date.now()}`,
                                type: 'lab_link',
                                title: 'Solicitud de enlace rechazada',
                                body: `El laboratorio ${row.lab_admin_email} rechazó el enlace con tu clínica.`,
                                timestamp: new Date().toISOString(),
                                read: false,
                            });
                        }
                    }
                }
            )

            // ── Nuevas citas agendadas ───────────────────────────────────
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'appointments',
                    filter: `admin_email=eq.${clinicOwner}`,
                },
                (payload) => {
                    const data = payload.new?.data || {};
                    addNotification({
                        id: `appt-${payload.new?.id}-${Date.now()}`,
                        type: 'appointment_new',
                        title: 'Nueva cita agendada',
                        body: `${data.name || 'Paciente'} — ${data.date || ''} ${data.time || ''}`.trim(),
                        timestamp: new Date().toISOString(),
                        read: false,
                        icon: '📅',
                    });
                }
            )
            .subscribe((status) => {
                if (status === 'SUBSCRIBED') {
                    console.log('[Realtime] Canal de notificaciones activo');
                }
            });

        channelRef.current = channel;

        return () => {
            if (channelRef.current) {
                supabase.removeChannel(channelRef.current);
                channelRef.current = null;
            }
        };
    }, [session?.user?.email, clinicOwner, supabase, addNotification]);

    const unreadCount = notifications.filter(n => !n.read).length;

    const markAllRead = useCallback(() => {
        setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    }, []);

    const markRead = useCallback((id) => {
        setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
    }, []);

    const clearAll = useCallback(() => {
        setNotifications([]);
    }, []);

    return { notifications, unreadCount, markAllRead, markRead, clearAll };
}

/**
 * useLabLinkNotifications (T2-3)
 * ==============================
 * Notificaciones de enlace clínica↔lab para el shell del laboratorio
 * (LabShell, modelo enlazado). Escucha clinic_labs del lab:
 *  - INSERT con requested_by 'clinic': la clínica solicita enlace.
 *  - UPDATE de una solicitud pedida por el lab: la clínica la acepta o
 *    rechaza (el lab nunca se auto-notifica sus propias acciones).
 *
 * Mismo patrón postgres_changes que useRealtimeNotifications.
 */
export function useLabLinkNotifications(supabase, session) {
    const [notifications, setNotifications] = useState([]);
    const channelRef = useRef(null);
    const labEmail = session?.user?.email;

    const addNotification = useCallback((notif) => {
        setNotifications(prev => {
            if (prev.some(n => n.id === notif.id)) return prev;
            return [notif, ...prev].slice(0, MAX_NOTIFICATIONS);
        });
        // Notificación nativa del navegador (ver useRealtimeNotifications).
        showNotification(notif.title, { body: notif.body, tag: notif.type });
    }, []);

    useEffect(() => {
        if (!labEmail) return;

        if (channelRef.current) {
            supabase.removeChannel(channelRef.current);
        }

        const channel = supabase
            .channel(`lab-link-notifications-${labEmail}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'clinic_labs',
                    filter: `lab_admin_email=eq.${labEmail}`,
                },
                (payload) => {
                    const { eventType, new: row } = payload;
                    const d = row?.data || {};

                    if (eventType === 'INSERT' && d.requested_by === 'clinic' && d.estado === 'pendiente') {
                        addNotification({
                            id: `lablink-ins-${row.id}-${Date.now()}`,
                            type: 'clinic_link',
                            title: 'Nueva solicitud de enlace',
                            body: `La clínica ${row.admin_email} quiere enlazarse contigo. Acéptala o recházala en Clínicas enlazadas.`,
                            timestamp: new Date().toISOString(),
                            read: false,
                        });
                    }

                    if (eventType === 'UPDATE' && d.requested_by === 'lab') {
                        if (d.estado === 'activa') {
                            addNotification({
                                id: `lablink-act-${row.id}-${Date.now()}`,
                                type: 'clinic_link',
                                title: 'Enlace con clínica activado',
                                body: `La clínica ${row.admin_email} aceptó tu solicitud de enlace.`,
                                timestamp: new Date().toISOString(),
                                read: false,
                            });
                        }
                        if (d.estado === 'rechazada') {
                            addNotification({
                                id: `lablink-rech-${row.id}-${Date.now()}`,
                                type: 'clinic_link',
                                title: 'Solicitud de enlace rechazada',
                                body: `La clínica ${row.admin_email} rechazó tu solicitud de enlace.`,
                                timestamp: new Date().toISOString(),
                                read: false,
                            });
                        }
                    }
                }
            )

            // ── T3-3/T3-4: evaluaciones recibidas (lab_reviews) ──────
            // INSERT: la clínica evalúa al lab por primera vez. UPDATE:
            // la clínica re-evaluó (su reseña es editable). RLS de
            // lab_reviews permite SELECT a autenticados, así que el
            // realtime entrega la fila con el filtro por lab_admin_email.
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'lab_reviews',
                    filter: `lab_admin_email=eq.${labEmail}`,
                },
                (payload) => {
                    const { eventType, new: row } = payload;
                    if (eventType === 'INSERT') {
                        addNotification({
                            id: `review-ins-${row.id}-${Date.now()}`,
                            type: 'review_received',
                            title: 'Nueva evaluación recibida',
                            body: `La clínica ${row.admin_email} te evaluó con ${row.rating}/5 estrellas.${row.comentario ? ` "${String(row.comentario).slice(0, 80)}"` : ''} Mírala en Reputación.`,
                            timestamp: new Date().toISOString(),
                            read: false,
                        });
                    }
                    if (eventType === 'UPDATE') {
                        addNotification({
                            id: `review-upd-${row.id}-${Date.now()}`,
                            type: 'review_received',
                            title: 'Evaluación actualizada',
                            body: `La clínica ${row.admin_email} actualizó su evaluación: ahora ${row.rating}/5 estrellas.`,
                            timestamp: new Date().toISOString(),
                            read: false,
                        });
                    }
                }
            )
            .subscribe();

        channelRef.current = channel;

        return () => {
            if (channelRef.current) {
                supabase.removeChannel(channelRef.current);
                channelRef.current = null;
            }
        };
    }, [labEmail, supabase, addNotification]);

    const unreadCount = notifications.filter(n => !n.read).length;
    const markAllRead = useCallback(() => setNotifications(prev => prev.map(n => ({ ...n, read: true }))), []);
    const markRead = useCallback((id) => setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n)), []);
    const clearAll = useCallback(() => setNotifications([]), []);

    return { notifications, unreadCount, markAllRead, markRead, clearAll };
}

/**
 * useLabRealtimeNotifications
 * ===========================
 * Versión para el portal de laboratorio.
 * Escucha nuevas órdenes asignadas al laboratorio.
 */
export function useLabRealtimeNotifications(supabase, session) {
    const [notifications, setNotifications] = useState([]);
    const channelRef = useRef(null);
    const labEmail = session?.user?.email;

    const addNotification = useCallback((notif) => {
        setNotifications(prev => {
            if (prev.some(n => n.id === notif.id)) return prev;
            return [notif, ...prev].slice(0, MAX_NOTIFICATIONS);
        });
        // Notificación nativa del navegador (ver useRealtimeNotifications).
        showNotification(notif.title, { body: notif.body, tag: notif.type });
    }, []);

    useEffect(() => {
        if (!labEmail) return;

        if (channelRef.current) {
            supabase.removeChannel(channelRef.current);
        }

        const channel = supabase
            .channel(`lab-notifications-${labEmail}`)
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'lab_works',
                    filter: `lab_email=eq.${labEmail}`,
                },
                (payload) => {
                    const data = payload.new?.data || {};
                    addNotification({
                        id: `lab-new-${payload.new?.id}-${Date.now()}`,
                        type: 'new_order',
                        title: '¡Nueva orden recibida!',
                        body: `${data.workType || 'Trabajo'} para ${data.patientName || 'Paciente'} — Entrega: ${data.expectedDate || 'Sin fecha'}`,
                        timestamp: new Date().toISOString(),
                        read: false,
                        icon: '🔬',
                    });
                }
            )
            .subscribe();

        channelRef.current = channel;

        return () => {
            if (channelRef.current) {
                supabase.removeChannel(channelRef.current);
                channelRef.current = null;
            }
        };
    }, [labEmail, supabase, addNotification]);

    const unreadCount = notifications.filter(n => !n.read).length;
    const markAllRead = useCallback(() => setNotifications(prev => prev.map(n => ({ ...n, read: true }))), []);
    const markRead = useCallback((id) => setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n)), []);

    return { notifications, unreadCount, markAllRead, markRead };
}
