// Compuerta de consentimiento para imágenes clínicas/faciales.
// Un consentimiento cuenta si fue firmado/registrado y su tipo corresponde al
// de imágenes. Los consentimientos generales antiguos no habilitan la subida.
export const IMAGE_CONSENT_KEY = 'imagenes';

export function hasImageConsent(patient) {
    const consents = Array.isArray(patient?.consents) ? patient.consents : [];
    return consents.some((c) => {
        const type = String(c?.type || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const signed = Boolean(c?.signed_at || c?.hash || c?.full_hash);
        return signed && /imagen/i.test(type);
    });
}
