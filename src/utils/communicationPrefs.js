// Preferencias de comunicación del paciente. Separadas por finalidad.
// Default TODO false: sin evidencia de autorización no se envía nada.
export const DEFAULT_COMMUNICATION_PREFS = {
    emailReminders: false,
    marketingWhatsApp: false,
    marketingEmail: false,
};

export function getCommunicationPrefs(patient) {
    return { ...DEFAULT_COMMUNICATION_PREFS, ...(patient?.communicationPrefs || {}) };
}
