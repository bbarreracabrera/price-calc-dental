// Estado persistente del proyecto DSD 2D dentro de patient.dsdProject.
// projectImages son referencias a imágenes de la ficha con su etiqueta y slot
// guiado; currentImageId y labels permiten retomar el trabajo en otra sesión.
//
// Compatibilidad: los proyectos antiguos (sin `dsdSlot`/`slot`) se normalizan
// deduciendo el slot desde su etiqueta o nombre; el resto de sus campos se
// conserva tal cual. `labels` sigue existiendo para las etiquetas libres.

import { resolveImageSlot } from './dsdImages.js';

export function normalizeDsdProject(raw, defaultLabels = []) {
    const projectImages = Array.isArray(raw?.projectImages)
        ? raw.projectImages
            .filter(img => img && (img.url || img.path))
            .map(img => {
                const slotId = resolveImageSlot(img);
                if (img.dsdSlot === slotId && img.slot === slotId) return img;
                return { ...img, dsdSlot: slotId, slot: slotId };
            })
        : [];
    const labels = Array.isArray(raw?.labels) && raw.labels.length
        ? raw.labels
        : [...defaultLabels];
    const rawCurrent = raw?.currentImageId;
    const currentImageId = projectImages.some(img => String(img.id) === String(rawCurrent))
        ? rawCurrent
        : (projectImages[0]?.id ?? null);
    return { projectImages, currentImageId, labels };
}

export function buildDsdProject({ projectImages = [], currentImageId = null, labels = [], updatedAt } = {}) {
    return {
        projectImages: Array.isArray(projectImages) ? projectImages : [],
        currentImageId: currentImageId ?? null,
        labels: Array.isArray(labels) ? labels : [],
        updatedAt: updatedAt || new Date().toISOString(),
    };
}
