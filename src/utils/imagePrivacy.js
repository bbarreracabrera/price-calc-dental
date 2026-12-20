// Elimina metadatos EXIF/GPS de fotografías clínicas antes de subirlas.
// Re-codifica la imagen en canvas y devuelve un File nuevo; no toca DICOM,
// PDF, STL ni GIF (se devuelven tal cual). Si el navegador no puede
// decodificar, se conserva el archivo original (el magic check previo sigue
// aplicando y el bucket es privado).
export async function stripImageMetadata(file) {
    if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) return file;
    if (file.type === 'image/gif') return file;
    if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return file;

    let bitmap;
    try {
        try {
            bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        } catch {
            bitmap = await createImageBitmap(file);
        }
    } catch {
        return file;
    }
    try {
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return file;
        ctx.drawImage(bitmap, 0, 0);
        const type = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? file.type : 'image/jpeg';
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, type === 'image/jpeg' ? 0.92 : undefined));
        if (!blob) return file;
        const ext = type === 'image/png' ? '.png' : type === 'image/webp' ? '.webp' : '.jpg';
        const base = String(file.name || 'imagen').replace(/\.[^.]+$/, '');
        return new File([blob], `${base}${ext}`, { type, lastModified: Date.now() });
    } finally {
        if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    }
}
