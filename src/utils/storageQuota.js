// Cupo de almacenamiento clínico por paciente. Es una cuota de producto
// (1 GB por defecto); el bloqueo real en Storage se complementará cuando se
// defina el plan de capacidad y, si corresponde, el cobro por excedente.

export const DEFAULT_PATIENT_STORAGE_MB = 1024;
export const BYTES_PER_MB = 1024 * 1024;

const keyOf = (entry) => entry?.path || entry?.id || entry?.url || null;

// images y files contienen el mismo archivo en los flujos actuales; se cuenta
// una sola vez por path/id. Los archivos antiguos sin `size` suman 0 hasta que
// se completo su metadata.
export function patientStorageBytes(patient) {
    const seen = new Map();
    for (const entry of [...(patient?.images || []), ...(patient?.files || [])]) {
        const key = keyOf(entry);
        if (!key) continue;
        const bytes = Number(entry.size) || 0;
        if (!seen.has(key) || bytes > (seen.get(key) || 0)) seen.set(key, bytes);
    }
    return [...seen.values()].reduce((total, bytes) => total + bytes, 0);
}

export function storageQuotaLimitBytes(quotaMb = DEFAULT_PATIENT_STORAGE_MB) {
    return Math.max(1, Number(quotaMb) || DEFAULT_PATIENT_STORAGE_MB) * BYTES_PER_MB;
}

export function storagePercentUsed(patient, quotaMb = DEFAULT_PATIENT_STORAGE_MB) {
    const limit = storageQuotaLimitBytes(quotaMb);
    return Math.min(100, Math.round((patientStorageBytes(patient) / limit) * 100));
}

export function canStoreFile(patient, incomingBytes, quotaMb = DEFAULT_PATIENT_STORAGE_MB) {
    return patientStorageBytes(patient) + Math.max(0, Number(incomingBytes) || 0) <= storageQuotaLimitBytes(quotaMb);
}

export function formatStorage(bytes) {
    const value = Math.max(0, Number(bytes) || 0);
    if (value >= BYTES_PER_MB * 1024) {
        return `${(value / (BYTES_PER_MB * 1024)).toLocaleString('es-CL', { maximumFractionDigits: 2 })} GB`;
    }
    return `${(value / BYTES_PER_MB).toLocaleString('es-CL', { maximumFractionDigits: 1 })} MB`;
}
