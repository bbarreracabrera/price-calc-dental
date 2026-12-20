/**
 * Firmas de archivo comprobables en cliente (sin FileReader) para poder
 * testearlas en Node. La validación real de servidor sigue siendo el bucket
 * de Storage; esto endurece el flujo del navegador y evita fail-open.
 */
export const MAGIC_CHECK_MIME_TYPES = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'application/pdf',
];

export const BLOCKED_UPLOAD_MIME_TYPES = [
    'text/html',
    'application/xhtml+xml',
    'image/svg+xml',
    'text/javascript',
    'application/javascript',
    'application/x-javascript',
];

export const BLOCKED_UPLOAD_EXTENSIONS = ['html', 'htm', 'xhtml', 'svg', 'js', 'mjs'];

/** Bloquea tipos ejecutables/activos incluso cuando el MIME declarado es genérico. */
export function isBlockedUpload(fileName, mimeType) {
    const ext = String(fileName || '').split('.').pop().toLowerCase();
    return BLOCKED_UPLOAD_EXTENSIONS.includes(ext) ||
        BLOCKED_UPLOAD_MIME_TYPES.includes(String(mimeType || '').toLowerCase());
}

export function hasSafeFileSignature(bytes, mimeType) {
    if (!bytes || typeof bytes.length !== 'number' || bytes.length < 4) return false;

    const text = new TextDecoder('utf-8', { fatal: false })
        .decode(bytes.slice(0, 256))
        .trimStart()
        .toLowerCase();

    // Rechazar SVG/XML/script sin importar el MIME declarado por el navegador.
    if (text.startsWith('<svg') || text.startsWith('<?xml') || text.includes('<script')) {
        return false;
    }

    switch (mimeType) {
        case 'image/jpeg':
            return bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF;
        case 'image/png':
            if (bytes.length < 8) return false;
            return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47 &&
                bytes[4] === 0x0D && bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A;
        case 'image/webp': {
            if (bytes.length < 12) return false;
            const isRiff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
            const isWebp = bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
            return isRiff && isWebp;
        }
        case 'image/gif':
            return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
        case 'application/pdf':
            return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
        default:
            return false;
    }
}
