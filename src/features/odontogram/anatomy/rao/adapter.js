import { resolveRaoTemplate } from './mapping.js';

// Los SVG se vendorizaron sin modificar; Vite los entrega como texto.
const SVGS = import.meta.glob('./measured/*.svg', { eager: true, query: '?raw', import: 'default' });

export function getRaoSvg(fdi, view = 'lateral') {
    const info = resolveRaoTemplate(fdi);
    if (!info) return null;
    const template = view === 'occlusal' ? info.occlusalTemplate : info.template;
    if (!template) return null;
    const raw = SVGS[`./measured/${template}.svg`];
    if (typeof raw !== 'string') return null;
    return {
        svg: raw.replace(/<\?xml[^>]*\?>\s*/i, ''),
        mirror: info.mirror,
        view,
        template,
    };
}
