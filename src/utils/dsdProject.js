// Estado persistente del proyecto DSD 2D dentro de patient.dsdProject.
// projectImages son referencias a imágenes de la ficha con su etiqueta;
// currentImageId y labels permiten retomar el trabajo en otra sesión.

export function normalizeDsdProject(raw, defaultLabels = []) {
    const projectImages = Array.isArray(raw?.projectImages)
        ? raw.projectImages.filter(img => img && (img.url || img.path))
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
