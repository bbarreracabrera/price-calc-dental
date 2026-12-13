import React, { useState, useEffect } from 'react';
import { CalendarDays, Clock, User, Phone, FileText, CheckCircle2, ChevronRight, Stethoscope, ArrowLeft, Mail, CreditCard, Loader, XCircle, Home, AlertTriangle } from 'lucide-react';
import { formatRUT } from '../constants';
import { validateRUT } from '../utils/rutValidator';

// Estado de pago leído de la URL (?pago=success|failure|pending&cancel=<token>):
// las back_urls de MercadoPago devuelven a ESTA reserva en la misma pestaña.
function readReturnParams() {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const pago = params.get('pago');
    const cancel = params.get('cancel');
    if (!pago || !cancel) return null;
    if (!['success', 'failure', 'pending'].includes(pago)) return null;
    return { pago, cancelToken: cancel };
}

export default function PublicBooking({ clinicId, supabase, notify }) {
    const [clinicConfig, setClinicConfig] = useState(null);
    const [adminEmail, setAdminEmail] = useState(null);
    const [loading, setLoading] = useState(true);

    // Vuelta desde MercadoPago (back_urls): ?pago=<success|failure|pending>&cancel=<cancel_token>
    const [returnState, setReturnState] = useState(() => readReturnParams());
    const [returnStatus, setReturnStatus] = useState(null); // status de la cita via payment-status
    const [returnLoading, setReturnLoading] = useState(false);
    const [returnError, setReturnError] = useState(false);
    const [retrying, setRetrying] = useState(false);
    // F12 (A9): la reserva se creó pero el pago no pudo iniciarse. Guardamos
    // appointment_id + cancel_token para la pantalla de reintento.
    const [pagoPendiente, setPagoPendiente] = useState(null); // { apptId, cancelToken }
    const [reintentandoPago, setReintentandoPago] = useState(false);
    const [cancelandoReserva, setCancelandoReserva] = useState(false);
    const [reservaCancelada, setReservaCancelada] = useState(false);

    const [step, setStep] = useState(1);
    const [formData, setFormData] = useState({
        rut: '',
        name: '',
        phone: '',
        email: '',
        reason: '',
        date: '',
        time: ''
    });

    const [honeypot, setHoneypot] = useState('');
    const [lastSubmitTime, setLastSubmitTime] = useState(0);
    const [submitCount, setSubmitCount] = useState(0);
    const [availableTimes, setAvailableTimes] = useState([]);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [acceptedDataPolicy, setAcceptedDataPolicy] = useState(false);
    const [formError, setFormError] = useState('');
    const [rutError, setRutError] = useState('');

    // Normaliza require_payment_at_booking: JSONB puede devolver boolean o string según el origen
    const requirePayment = clinicConfig?.require_payment_at_booking === true || clinicConfig?.require_payment_at_booking === 'true';
    const appointmentPrice = Number(clinicConfig?.appointment_price) || 0;

    const daysMap = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

    useEffect(() => {
        const fetchClinicData = async () => {
            try {
                const { data, error } = await supabase
                    .from('public_clinic_info')
                    .select('admin_email, data')
                    .eq('data->>publicSlug', clinicId)
                    .maybeSingle();

                if (error) throw error;
                if (data) {
                    setClinicConfig(data.data);
                    setAdminEmail(data.admin_email);
                } else {
                    console.warn("No se encontró ninguna clínica con el enlace:", clinicId);
                }
            } catch (err) {
                console.error("Error cargando clínica:", err);
            } finally {
                setLoading(false);
            }
        };

        fetchClinicData();
    }, [clinicId, supabase]);

    // ---------------------------------------------------------------
    // Vuelta desde MercadoPago: consultar el estado de la cita SOLO vía
    // la Edge Function pública payment-status (con el cancel_token). La
    // función devuelve únicamente { status }, nunca datos del paciente.
    // ---------------------------------------------------------------
    useEffect(() => {
        if (!returnState) return;
        let cancelled = false;

        const checkStatus = async () => {
            setReturnLoading(true);
            setReturnError(false);
            try {
                const { data, error } = await supabase.functions.invoke('payment-status', {
                    body: { cancel_token: returnState.cancelToken },
                });
                if (cancelled) return;
                if (error || data?.error || !data?.status) {
                    // Token inválido / cita expirada / rate limit: pantalla de
                    // error genérico, sin filtrar el motivo.
                    setReturnError(true);
                } else {
                    setReturnStatus(data.status);
                }
            } catch (err) {
                console.error('Error consultando estado del pago:', err);
                if (!cancelled) setReturnError(true);
            } finally {
                if (!cancelled) setReturnLoading(false);
            }
        };

        checkStatus();
        return () => { cancelled = true; };
    }, [returnState, supabase]);

    const goHome = () => {
        window.location.href = '/';
    };

    // ---------------------------------------------------------------
    // Reintentar el pago: reinvoca create-payment con el MISMO cancel_token
    // (sigue vigente mientras la cita siga pendiente de pago o rechazada:
    // create-payment la resetea a pending_payment server-side tras un rechazo).
    // ---------------------------------------------------------------
    const retryPayment = async () => {
        if (!returnState?.cancelToken || retrying) return;
        setRetrying(true);
        try {
            const { data: payData, error: payError } = await supabase.functions.invoke('create-payment', {
                body: { cancel_token: returnState.cancelToken },
            });

            if (payError || payData?.error) {
                console.error('Error al reiniciar el pago:', payError || payData?.error);
                if (payData?.error === 'rate_limited') {
                    notify('Demasiados intentos. Espera unos minutos y vuelve a intentarlo.');
                } else {
                    notify('No pudimos iniciar el pago. Vuelve a intentarlo en unos minutos.');
                }
                return;
            }

            if (!payData?.init_point) {
                notify('No pudimos iniciar el pago. Vuelve a intentarlo en unos minutos.');
                return;
            }

            // Redirección en la MISMA pestaña (los back_urls vuelven acá)
            window.location.href = payData.init_point;
        } catch (err) {
            console.error('Error al reiniciar el pago:', err);
            notify('No pudimos iniciar el pago. Vuelve a intentarlo en unos minutos.');
        } finally {
            setRetrying(false);
        }
    };

    // ---------------------------------------------------------------
    // F12 (A9): reintento del pago desde la pantalla de reserva creada.
    // Reinvoca create-payment con appointment_id + cancel_token (ambos
    // soportados por el path anónimo de create-payment; no hace falta
    // re-crear la reserva).
    // ---------------------------------------------------------------
    const reintentarPagoReserva = async () => {
        if (!pagoPendiente || reintentandoPago) return;
        setReintentandoPago(true);
        try {
            const { data: payData, error: payError } = await supabase.functions.invoke('create-payment', {
                body: { appointment_id: pagoPendiente.apptId, cancel_token: pagoPendiente.cancelToken },
            });
            if (payError || payData?.error) {
                console.error('Error al reiniciar el pago:', payError || payData?.error);
                notify?.(payData?.error === 'rate_limited'
                    ? 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo.'
                    : 'No pudimos iniciar el pago. Inténtalo de nuevo en unos minutos.');
                return;
            }
            if (!payData?.init_point) {
                console.error('create-payment no devolvió init_point en el reintento');
                notify?.('No pudimos iniciar el pago. Inténtalo de nuevo en unos minutos.');
                return;
            }
            window.location.href = payData.init_point;
        } catch (err) {
            console.error('Error al reiniciar el pago:', err);
            notify?.('No pudimos iniciar el pago. Inténtalo de nuevo en unos minutos.');
        } finally {
            setReintentandoPago(false);
        }
    };

    // ---------------------------------------------------------------
    // F12 (A9): desistir. Cancela la reserva vía cancel_token (Edge
    // Function cancel-booking) y libera la franja de inmediato, sin
    // esperar las 2 horas del cron de expiración.
    // ---------------------------------------------------------------
    const cancelarReserva = async () => {
        if (!pagoPendiente?.cancelToken || cancelandoReserva) return;
        setCancelandoReserva(true);
        try {
            const { data, error } = await supabase.functions.invoke('cancel-booking', {
                body: { cancel_token: pagoPendiente.cancelToken },
            });
            if (error || data?.error) {
                console.error('Error al cancelar la reserva:', error || data?.error);
                notify?.(data?.error === 'rate_limited'
                    ? 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo.'
                    : 'No pudimos cancelar la reserva. Inténtalo de nuevo en unos minutos.');
                return;
            }
            setReservaCancelada(true);
            setPagoPendiente(null);
        } catch (err) {
            console.error('Error al cancelar la reserva:', err);
            notify?.('No pudimos cancelar la reserva. Inténtalo de nuevo en unos minutos.');
        } finally {
            setCancelandoReserva(false);
        }
    };

    // F12 (A9): volver a reservar desde las pantallas de reintento/cancelación.
    const reservarOtraHora = () => {
        setPagoPendiente(null);
        setReservaCancelada(false);
        setFormError('');
        setFormData((f) => ({ ...f, time: '' }));
        setStep(1);
    };

    const generateTimeSlots = (start, end, selectedDate) => {
        if (!start || !end) return [];
        const slots = [];
        let [startHour, startMin] = start.split(':').map(Number);
        const [endHour, endMin] = end.split(':').map(Number);

        const isToday = selectedDate === new Date().toISOString().split('T')[0];
        const now = new Date();

        let current = new Date();
        current.setHours(startHour, startMin, 0, 0);
        const endLimit = new Date();
        endLimit.setHours(endHour, endMin, 0, 0);

        const SLOT_DURATION_MINS = 30;

        while (current < endLimit) {
            if (isToday && current <= now) {
                current.setMinutes(current.getMinutes() + SLOT_DURATION_MINS);
                continue;
            }
            const startTimeStr = current.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false });
            const next = new Date(current);
            next.setMinutes(next.getMinutes() + SLOT_DURATION_MINS);
            const endTimeStr = next.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false });

            if (next <= endLimit) {
                slots.push({ id: startTimeStr, display: `${startTimeStr} - ${endTimeStr}` });
            }
            current.setMinutes(current.getMinutes() + SLOT_DURATION_MINS);
        }
        return slots;
    };

    const handleDateSelect = async (dateStr) => {
        const year = parseInt(dateStr?.split('-')[0], 10);
        if (!dateStr || year < 2000 || year > 2100) return;

        setFormData({ ...formData, date: dateStr, time: '' });
        if (!clinicConfig?.schedule) return;

        const dateObj = new Date(`${dateStr}T12:00:00`);
        const dayName = daysMap[dateObj.getDay()];
        const dayConfig = clinicConfig.schedule[dayName];

        if (!dayConfig || !dayConfig.active) {
            setAvailableTimes([]);
            return;
        }

        let allSlots = [
            ...generateTimeSlots(dayConfig.start1, dayConfig.end1, dateStr),
            ...generateTimeSlots(dayConfig.start2, dayConfig.end2, dateStr)
        ];

        try {
            const { data: appts, error } = await supabase
                .from('public_appointments_availability')
                .select('time, duration')
                .eq('admin_email', adminEmail)
                .eq('date', dateStr);

            if (error) throw error;

            if (appts && appts.length > 0) {
                const toMins = (t) => { const [h, m] = t.split(':').map(Number); return (h * 60) + m; };
                allSlots = allSlots.filter(slot => {
                    const slotStart = toMins(slot.id);
                    const slotEnd = slotStart + 30;
                    const isOccupied = appts.some(appt => {
                        const apptStart = toMins(appt.time);
                        const apptEnd = apptStart + (Number(appt.duration) || 30);
                        return slotStart < apptEnd && slotEnd > apptStart;
                    });
                    return !isOccupied;
                });
            }
        } catch (err) {
            console.error("Error revisando disponibilidad", err);
        }

        setAvailableTimes(allSlots);
    };

    const startPayment = async (apptId, cancelToken) => {
        const { data: payData, error: payError } = await supabase.functions.invoke(
            'create-payment',
            {
                body: {
                    clinic_email: adminEmail,
                    patient_name: formData.name,
                    patient_email: formData.email || '',
                    amount: appointmentPrice,
                    description: `Reserva ${formData.reason || 'Consulta'} — ${formData.date} ${formData.time}`,
                    appointment_id: apptId,
                    cancel_token: cancelToken, // exigido por el path anónimo de create-payment
                },
            }
        );

        if (payError || payData?.error) {
            console.error('Error al iniciar pago:', payError || payData?.error);
            return false;
        }
        if (!payData?.init_point) {
            console.error('create-payment no devolvió init_point');
            return false;
        }

        // Redirección en la MISMA pestaña: MP es responsive y el flujo vuelve
        // a esta reserva vía back_urls (?pago=...&cancel=...). NO window.open:
        // después de awaits el navegador SIEMPRE bloquea ese popup (PC y móvil).
        window.location.href = payData.init_point;
        return true;
    };

    const handleSubmit = async () => {
        if (honeypot !== '') {
            setStep(4);
            return;
        }

        const now = Date.now();
        if (lastSubmitTime > 0 && now - lastSubmitTime < 5000) {
            setFormError('Por favor espera unos segundos antes de intentar de nuevo.');
            return;
        }
        if (submitCount >= 3) {
            setFormError('Demasiados intentos. Recarga la página o intenta más tarde.');
            return;
        }
        setLastSubmitTime(now);
        setSubmitCount(c => c + 1);

        if (!formData.name || !formData.phone || !formData.date || !formData.time) {
            setFormError("Por favor completa todos los campos requeridos.");
            return;
        }
        setFormError('');

        setIsSubmitting(true);
        try {
            let consentIp = 'unknown';
            try {
                const ipResponse = await fetch('https://api.ipify.org?format=json', {
                    signal: AbortSignal.timeout(3000)
                });
                const { ip } = await ipResponse.json();
                consentIp = ip;
            } catch { /* keep 'unknown' */ }

            // La creación de la cita y del paciente pasa por la Edge Function
            // create-booking (sin login: la protección es rate-limit server-side +
            // validación server-side + honeypot del form). No hay INSERT directo
            // de anon en appointments ni UPSERT en patients.
            const { data: bookingData, error: bookingError } = await supabase.functions.invoke('create-booking', {
                body: {
                    slug: clinicId,
                    patientData: {
                        rut: formData.rut,
                        name: formData.name,
                        phone: formData.phone,
                        email: formData.email,
                    },
                    appointmentData: {
                        date: formData.date,
                        time: formData.time,
                        duration: 30,
                        treatment: formData.reason || 'Consulta General (Agendado Online)',
                        consent: {
                            accepted: acceptedDataPolicy,
                            userAgent: navigator.userAgent,
                            screen: `${window.screen.width}x${window.screen.height}`,
                            language: navigator.language,
                            ip: consentIp,
                        },
                    },
                    honeypot: honeypot,
                },
            });

            // invoke() devuelve error (FunctionsHttpError) para cualquier status
            // distinto de 2xx: el cuerpo JSON del error viene en error.context.
            if (bookingError) {
                let errBody = {};
                try { errBody = await bookingError.context?.json?.() ?? {}; } catch { /* sin cuerpo */ }
                if (errBody?.error === 'rate_limited') throw new Error('RATE_LIMITED');
                if (errBody?.error === 'slot_taken') {
                    // FIX C4: la hora la tomó otra persona (409 server-side):
                    // mensaje claro + refresco de la disponibilidad del día.
                    setFormError('Esa hora acaba de ser tomada por otra persona. Vuelve atrás y elige otro horario disponible.');
                    setFormData((f) => ({ ...f, time: '' }));
                    if (formData.date) handleDateSelect(formData.date);
                    return;
                }
                throw new Error(errBody?.error || 'booking_failed');
            }
            if (bookingData?.error === 'rate_limited') {
                throw new Error('RATE_LIMITED');
            }
            if (bookingData?.error || !bookingData?.ok) {
                throw new Error(bookingData?.error || 'booking_failed');
            }

            const apptId = bookingData.appointmentId;
            const cancelToken = bookingData.cancelToken;

            // FIX C3: la rama la decide la respuesta server-side de create-booking
            // (requiresPayment / status), no el cálculo local del formulario.
            if (bookingData.requiresPayment || bookingData.status === 'pending_payment') {
                const ok = await startPayment(apptId, cancelToken);
                if (!ok) {
                    // F12 (A9): la cita YA está creada ('pending_payment', la
                    // franja está tomada por 2 horas hasta que el cron la
                    // libere): en vez de un error muerto, pantalla de
                    // reintento con appointment_id + cancel_token.
                    setPagoPendiente({ apptId, cancelToken });
                }
                // Con redirección en la misma pestaña, si el pago arrancó el
                // navegador ya está saliendo de esta página.
                return;
            }

            // FIX C3 (b): flujo sin pago: create-booking ya insertó la cita como
            // 'agendado' (server-side). La llamada a 'notify-booking' se elimina:
            // esa Edge Function NO existe en el repo ni desplegada (la invocación
            // fallaba siempre en silencio). Las citas creadas manualmente desde la
            // agenda (ApptModal) tampoco disparan un email automático: la
            // notificación del lado clínica es la aparición de la cita en la
            // agenda en tiempo real (realtime de appointments). Un email
            // automático para el flujo gratis sería un flujo aparte.
            setStep(4);
        } catch (err) {
            const isRateLimited = err?.message === 'RATE_LIMITED' || err?.status === 429 || err?.context?.status === 429;
            if (isRateLimited) {
                setFormError("Demasiadas solicitudes, intenta más tarde.");
            } else {
                setFormError("Hubo un error al agendar tu cita. Por favor intenta nuevamente.");
            }
            console.error(err);
        } finally {
            setIsSubmitting(false);
        }
    };

    if (loading) return <div className="h-screen flex items-center justify-center"><p className="animate-pulse font-bold text-[#8A7F74] uppercase tracking-widest">Conectando con la Clínica...</p></div>;

    // =====================================================================
    // PANTALLA DE VUELTA DESDE MERCADOPAGO (?pago=success|failure|pending&cancel=...)
    // Va ANTES del chequeo de clínica: la confirmación depende solo del
    // cancel_token (payment-status), no de la configuración de la clínica.
    // =====================================================================
    if (returnState) {
        // Estado de carga consultando payment-status
        if (returnLoading) {
            return (
                <div className="min-h-screen bg-[#FBFAF8] flex items-center justify-center p-4 font-sans">
                    <div className="bg-white rounded-[3px] border border-[#D9D2C7] p-10 w-full max-w-md text-center">
                        <Loader size={40} className="animate-spin text-[#8A7F74] mx-auto mb-4" />
                        <p className="font-bold text-[#5E554E] uppercase tracking-widest text-sm">Verificando el estado de tu pago...</p>
                    </div>
                </div>
            );
        }

        // Error consultando el estado (token inválido, cita expirada, etc.)
        if (returnError) {
            return (
                <div className="min-h-screen bg-[#FBFAF8] flex items-center justify-center p-4 font-sans">
                    <div className="bg-white rounded-[3px] border border-[#D9D2C7] p-10 w-full max-w-md text-center">
                        <AlertTriangle size={48} className="text-[#B08968] mx-auto mb-4" />
                        <h2 className="text-2xl font-black text-[#241F1B] mb-2">No pudimos verificar tu pago</h2>
                        <p className="text-[#5E554E] text-sm mb-6">El enlace de retorno no es válido o la reserva ya no está disponible. Si completaste el pago, la clínica se pondrá en contacto contigo.</p>
                        <button
                            onClick={goHome}
                            className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#241F1B] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-colors"
                        >
                            <Home size={16} /> Volver al inicio
                        </button>
                    </div>
                </div>
            );
        }

        // Pago aprobado (o la cita ya quedó agendada: el webhook llegó antes)
        if (returnState.pago === 'success' && returnStatus === 'agendado') {
            return (
                <div className="min-h-screen bg-[#FBFAF8] flex items-center justify-center p-4 font-sans">
                    <div className="bg-white rounded-[3px] border border-[#D9D2C7] p-10 w-full max-w-md text-center">
                        <CheckCircle2 size={48} className="text-[#46523C] mx-auto mb-4" />
                        <h2 className="text-2xl font-black text-[#241F1B] mb-2">¡Pago confirmado!</h2>
                        <p className="text-[#5E554E] text-sm mb-6">Tu cita quedó agendada. Recibirás un correo de confirmación en unos minutos.</p>
                        <button
                            onClick={goHome}
                            className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#241F1B] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-colors"
                        >
                            <Home size={16} /> Volver al inicio
                        </button>
                    </div>
                </div>
            );
        }

        // success pero aún pendiente (el webhook puede tardar unos segundos)
        if (returnState.pago === 'success' && (returnStatus === 'pending_payment' || returnStatus === null)) {
            return (
                <div className="min-h-screen bg-[#FBFAF8] flex items-center justify-center p-4 font-sans">
                    <div className="bg-white rounded-[3px] border border-[#D9D2C7] p-10 w-full max-w-md text-center">
                        <Loader size={40} className="animate-spin text-[#46523C] mx-auto mb-4" />
                        <h2 className="text-2xl font-black text-[#241F1B] mb-2">Estamos confirmando tu pago</h2>
                        <p className="text-[#5E554E] text-sm mb-6">Recibimos el pago y estamos terminando de confirmar tu cita. Este proceso suele tomar segundos; puedes volver a entrar a este enlace en un par de minutos para ver el estado.</p>
                        <button
                            onClick={goHome}
                            className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#241F1B] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-colors"
                        >
                            <Home size={16} /> Volver al inicio
                        </button>
                    </div>
                </div>
            );
        }

        // Pago pendiente (MP todavía está procesándolo)
        if (returnState.pago === 'pending' || (returnState.pago === 'failure' && returnStatus === 'pending_payment')) {
            return (
                <div className="min-h-screen bg-[#FBFAF8] flex items-center justify-center p-4 font-sans">
                    <div className="bg-white rounded-[3px] border border-[#D9D2C7] p-10 w-full max-w-md text-center">
                        <Clock size={48} className="text-[#B08968] mx-auto mb-4" />
                        <h2 className="text-2xl font-black text-[#241F1B] mb-2">Tu pago está pendiente</h2>
                        <p className="text-[#5E554E] text-sm mb-6">MercadoPago está procesando tu pago. Cuando se acredite, tu cita quedará confirmada automáticamente y la clínica será notificada.</p>
                        <button
                            onClick={retryPayment}
                            disabled={retrying}
                            className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#009ee3] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#007ab8] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {retrying ? <><Loader size={16} className="animate-spin" /> Redirigiendo a MercadoPago...</> : <>Reintentar el pago <ChevronRight size={16} /></>}
                        </button>
                        <button
                            onClick={goHome}
                            className="mt-4 text-[11px] font-black uppercase tracking-widest text-[#5E554E] hover:text-[#241F1B] transition-colors"
                        >
                            Volver al inicio
                        </button>
                    </div>
                </div>
            );
        }

        // Pago rechazado/fallido con cita rechazada (o expirada/cancelada)
        const isExpired = returnStatus === 'cancelado';
        return (
            <div className="min-h-screen bg-[#FBFAF8] flex items-center justify-center p-4 font-sans">
                <div className="bg-white rounded-[3px] border border-[#D9D2C7] p-10 w-full max-w-md text-center">
                    <XCircle size={48} className="text-red-500 mx-auto mb-4" />
                    <h2 className="text-2xl font-black text-[#241F1B] mb-2">{isExpired ? 'La reserva expiró' : 'El pago fue rechazado'}</h2>
                    {isExpired ? (
                        <p className="text-[#5E554E] text-sm mb-6">El pago no se completó dentro del tiempo permitido y el horario volvió a estar disponible. Puedes iniciar una nueva reserva.</p>
                    ) : (
                        <p className="text-[#5E554E] text-sm mb-6">MercadoPago rechazó el pago y tu hora no quedó retenida por más tiempo. Puedes intentar pagar de nuevo o iniciar una nueva reserva.</p>
                    )}
                    {!isExpired && (
                        <button
                            onClick={retryPayment}
                            disabled={retrying}
                            className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#009ee3] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#007ab8] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {retrying ? <><Loader size={16} className="animate-spin" /> Redirigiendo a MercadoPago...</> : <>Reintentar el pago <ChevronRight size={16} /></>}
                        </button>
                    )}
                    <button
                        onClick={goHome}
                        className={`w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#241F1B] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-colors ${isExpired ? '' : 'mt-4'}`}
                    >
                        <Home size={16} /> Volver al inicio
                    </button>
                </div>
            </div>
        );
    }

    // =====================================================================
    // F12 (A9): PANTALLA DE PAGO NO INICIADO. La reserva ya existe
    // ('pending_payment': la franja quedó reservada por 2 horas, hasta que
    // el cron de expiración la libere). Permite reintentar el pago con el
    // mismo appointment_id + cancel_token, o cancelar la reserva para
    // liberar la hora de inmediato.
    // =====================================================================
    if (pagoPendiente && !returnState) {
        return (
            <div className="min-h-screen bg-[#FBFAF8] flex items-center justify-center p-4 font-sans">
                <div className="bg-white rounded-[3px] border border-[#D9D2C7] p-10 w-full max-w-md text-center">
                    <AlertTriangle size={48} className="text-[#B08968] mx-auto mb-4" />
                    <h2 className="text-2xl font-black text-[#241F1B] mb-2">Tu reserva quedó guardada</h2>
                    <p className="text-[#5E554E] text-sm mb-6">
                        No pudimos iniciar el pago, pero tu hora quedó reservada por 2 horas (después se libera automáticamente).
                        Reintenta el pago para confirmarla, o cancela la reserva si prefieres otra hora.
                    </p>
                    <button
                        onClick={reintentarPagoReserva}
                        disabled={reintentandoPago}
                        className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#009ee3] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#007ab8] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {reintentandoPago ? <><Loader size={16} className="animate-spin" /> Redirigiendo a MercadoPago...</> : <>Reintentar el pago <ChevronRight size={16} /></>}
                    </button>
                    <button
                        onClick={cancelarReserva}
                        disabled={cancelandoReserva}
                        className="w-full flex items-center justify-center gap-2 px-6 py-3.5 mt-4 border border-[#D9D2C7] text-[#5E554E] font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#FBFAF8] hover:text-[#241F1B] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {cancelandoReserva ? <><Loader size={16} className="animate-spin" /> Cancelando...</> : <>Cancelar reserva</>}
                    </button>
                </div>
            </div>
        );
    }

    // =====================================================================
    // F12 (A9): confirmación de reserva cancelada. La franja ya está libre
    // (status 'cancelado' queda fuera de la vista de disponibilidad).
    // =====================================================================
    if (reservaCancelada && !returnState) {
        return (
            <div className="min-h-screen bg-[#FBFAF8] flex items-center justify-center p-4 font-sans">
                <div className="bg-white rounded-[3px] border border-[#D9D2C7] p-10 w-full max-w-md text-center">
                    <CheckCircle2 size={48} className="text-[#46523C] mx-auto mb-4" />
                    <h2 className="text-2xl font-black text-[#241F1B] mb-2">Reserva cancelada</h2>
                    <p className="text-[#5E554E] text-sm mb-6">Tu hora quedó liberada. Puedes elegir otra cuando quieras.</p>
                    <button
                        onClick={reservarOtraHora}
                        className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#241F1B] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-colors"
                    >
                        <CalendarDays size={16} /> Reservar otra hora
                    </button>
                </div>
            </div>
        );
    }

    if (!clinicConfig || !adminEmail) return <div className="h-screen flex flex-col items-center justify-center p-6 text-center"><h1 className="text-2xl font-black text-[#241F1B] mb-4">Clínica no encontrada</h1><p className="text-[#5E554E]">Asegúrate de que el enlace sea correcto.</p></div>;

    return (
        <div className="min-h-screen bg-[#FBFAF8] flex items-center justify-center p-4 sm:p-6 lg:p-8 font-sans selection:bg-[#D3A9A0] selection:text-white">
            <div className="bg-white rounded-[3px] border border-[#D9D2C7] p-6 sm:p-10 w-full max-w-2xl shadow-panel animate-in fade-in zoom-in-95 duration-500">
                <h1 className="text-3xl font-black text-[#241F1B] tracking-tight mb-6 text-center">Agenda tu Cita en {clinicConfig.name}</h1>

                {step === 1 && (
                    <div className="space-y-6">
                        <div className="flex items-center gap-2 text-[#8A7F74] mb-4">
                            <CalendarDays size={20} />
                            <span className="font-black text-sm uppercase tracking-widest">Paso 1: Elige Fecha y Hora</span>
                        </div>
                        <label className="block text-sm font-bold text-[#5E554E] mb-2">Fecha</label>
                        <input
                            type="date"
                            value={formData.date}
                            onChange={(e) => handleDateSelect(e.target.value)}
                            min={new Date().toISOString().split('T')[0]}
                            className="w-full p-4 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                        />
                        {formData.date && availableTimes.length > 0 && (
                            <div className="mt-4">
                                <label className="block text-sm font-bold text-[#5E554E] mb-2">Hora</label>
                                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3 max-h-60 overflow-y-auto p-2 rounded-[3px] border border-[#D9D2C7] bg-[#FBFAF8]">
                                    {availableTimes.map(slot => (
                                        <button
                                            key={slot.id}
                                            onClick={() => setFormData({ ...formData, time: slot.id })}
                                            className={`px-3 py-2 rounded-[3px] text-xs font-bold transition-colors ${formData.time === slot.id ? 'bg-[#46523C] text-white' : 'bg-white text-[#5E554E] hover:border-[#241F1B]/40 border border-[#D9D2C7]'}`}
                                        >
                                            {slot.id}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        {formData.date && availableTimes.length === 0 && (
                            <p className="text-sm font-bold text-red-500 mt-4">No hay horas disponibles para esta fecha.</p>
                        )}
                        <button
                            onClick={() => setStep(2)}
                            disabled={!formData.date || !formData.time}
                            className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#241F1B] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-colors shadow-none disabled:opacity-50 disabled:cursor-not-allowed mt-6"
                        >
                            Siguiente <ChevronRight size={16} />
                        </button>
                    </div>
                )}

                {step === 2 && (
                    <div className="space-y-6">
                        <button onClick={() => setStep(1)} className="flex items-center gap-2 text-[#8A7F74] mb-4 hover:text-[#241F1B] transition-colors">
                            <ArrowLeft size={16} /> <span className="font-black text-sm uppercase tracking-widest">Volver</span>
                        </button>
                        <div className="flex items-center gap-2 text-[#8A7F74] mb-4">
                            <User size={20} />
                            <span className="font-black text-sm uppercase tracking-widest">Paso 2: Tus Datos</span>
                        </div>
                        <label className="block text-sm font-bold text-[#5E554E] mb-2">Nombre Completo</label>
                        <input
                            type="text"
                            value={formData.name}
                            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                            placeholder="Tu Nombre Completo"
                            className="w-full p-4 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                        />
                        <label className="block text-sm font-bold text-[#5E554E] mb-2">RUT (sin puntos ni guion)</label>
                        <input
                            type="text"
                            value={formData.rut}
                            onChange={(e) => {
                                const rawRut = e.target.value.replace(/[^0-9kK]/g, '');
                                setFormData({ ...formData, rut: rawRut });
                                if (rawRut && !validateRUT(rawRut)) {
                                    setRutError('RUT inválido');
                                } else {
                                    setRutError('');
                                }
                            }}
                            placeholder="Ej: 12345678K"
                            className="w-full p-4 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                        />
                        {rutError && <p className="text-red-500 text-xs mt-1">{rutError}</p>}
                        <label className="block text-sm font-bold text-[#5E554E] mb-2">Teléfono</label>
                        <input
                            type="tel"
                            value={formData.phone}
                            onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                            placeholder="Ej: +56912345678"
                            className="w-full p-4 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                        />
                        {(requirePayment || clinicConfig?.require_email_for_booking === true || clinicConfig?.require_email_for_booking === 'true') && (
                            <>
                                <label className="block text-sm font-bold text-[#5E554E] mb-2">Email (para confirmación)</label>
                                <input
                                    type="email"
                                    value={formData.email}
                                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                    placeholder="tu@correo.com"
                                    className="w-full p-4 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                                />
                            </>
                        )}
                        <label className="block text-sm font-bold text-[#5E554E] mb-2">Motivo de la Cita (opcional)</label>
                        <textarea
                            value={formData.reason}
                            onChange={(e) => setFormData({ ...formData, reason: e.target.value })}
                            placeholder="Ej: Limpieza dental, Evaluación, etc."
                            rows="3"
                            className="w-full p-4 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:bg-white focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                        ></textarea>
                        <div className="flex items-center mt-4">
                            <input
                                type="checkbox"
                                id="dataPolicy"
                                checked={acceptedDataPolicy}
                                onChange={(e) => setAcceptedDataPolicy(e.target.checked)}
                                className="h-4 w-4 accent-[#46523C] focus:ring-[#46523C] border-[#D9D2C7] rounded-[3px]"
                            />
                            <label htmlFor="dataPolicy" className="ml-2 block text-sm text-[#5E554E]">
                                Acepto la política de privacidad y el tratamiento de mis datos.
                            </label>
                        </div>
                        {formError && <p className="text-red-500 text-xs mt-2">{formError}</p>}
                        <input type="text" name="honeypot" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} style={{ display: 'none' }} />
                        <button
                            onClick={handleSubmit}
                            disabled={isSubmitting || !formData.name || !formData.phone || !acceptedDataPolicy || rutError}
                            className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#241F1B] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-colors shadow-none disabled:opacity-50 disabled:cursor-not-allowed mt-6"
                        >
                            {isSubmitting ? <><Loader size={16} className="animate-spin" /> Agendando...</> : <>{requirePayment && appointmentPrice > 0 ? `Pagar $${appointmentPrice.toLocaleString('es-CL')} y Agendar` : 'Agendar Cita'} <ChevronRight size={16} /></>}
                        </button>
                        {requirePayment && appointmentPrice > 0 && (
                            <p className="text-xs font-bold text-[#5E554E] mt-3 text-center">Te llevaremos a MercadoPago para completar el pago y volverás a esta página.</p>
                        )}
                    </div>
                )}

                {step === 4 && (
                    <div className="space-y-6 text-center">
                        <CheckCircle2 size={48} className="text-[#46523C] mx-auto mb-4" />
                        <h2 className="text-2xl font-black text-[#241F1B] mb-2">¡Cita Agendada!</h2>
                        <p className="text-[#5E554E] text-base">
                            Tu hora ha sido agendada con éxito y la clínica ya recibió tu reserva.
                        </p>
                        <button
                            onClick={() => {
                                setStep(1);
                                setFormData({ rut: '', name: '', phone: '', email: '', reason: '', date: '', time: '' });
                                setAcceptedDataPolicy(false);
                            }}
                            className="w-full flex items-center justify-center gap-2 px-6 py-3.5 bg-[#241F1B] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-colors shadow-none mt-6"
                        >
                            Agendar otra cita
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}
