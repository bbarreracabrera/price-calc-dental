export const CANCELLED_APPOINTMENT_STATUSES = ['cancelled', 'cancelado', 'cancelada'];

export function isCancelledAppointment(appt) {
    return CANCELLED_APPOINTMENT_STATUSES.includes(String(appt?.status || '').toLowerCase());
}

export function isUpcomingAppointment(appt) {
    const status = String(appt?.status || '').toLowerCase();
    return !isCancelledAppointment(appt) && status !== 'no_asistio';
}
