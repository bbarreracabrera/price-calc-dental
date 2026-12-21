// src/utils/smileStyles.js

/**
 * Biblioteca de Estilos de Sonrisa basada en Visagismo
 * Formas dentales de referencia para la comunicación visual de la simulación
 *
 * Los estilos describen características morfológicas (forma, bordes,
 * contactos, proporciones) y funcionan como guías editables de comunicación:
 * no atribuyen rasgos de personalidad ni prometen resultados clínicos.
 *
 * Incluye siluetas dentales para dibujo en canvas (coordenadas relativas 0-1)
 */

export const SMILE_STYLES = {
    OVAL: {
        id: 'oval',
        name: 'Oval',
        emoji: '◯',
        color: '#8B7355',
        colorHex: '#D4A574',
        description: 'Arcos redondeados: centrales dominantes y laterales delicados',

        visual: {
            dominantCentrals: true,
            roundedCusps: true,
            delicateLaterals: true,
            smileLineShape: 'round',
            archShape: 'round'
        },

        personality: null,

        clinical: {
            centralWidth: 'Ancho',
            lateralWidth: 'Estrecho',
            canineWidth: 'Moderado',
            incisorEdge: 'Redondeado',
            contactPoints: 'Suaves'
        },

        proposal: {
            title: 'Forma oval de referencia',
            description: 'Guía de forma con centrales anchos, laterales delicados, bordes incisales redondeados y contactos suaves. Sirve para comunicar la simulación visual; no predice el resultado clínico.',
            benefits: [],
            idealFor: ''
        },

        proportions: {
            theory: 'GOLDEN',
            pdi: 0.78,
            description: 'Proporción Áurea con PDI ideal (78%)'
        },

        // --- SILUETAS DENTALES (coordenadas relativas 0-1) ---
        toothShapes: {
            central: [
                { x: 0.40, y: 0.00 },
                { x: 0.45, y: 0.05 },
                { x: 0.50, y: 0.12 },
                { x: 0.50, y: 0.30 },
                { x: 0.48, y: 0.55 },
                { x: 0.45, y: 0.75 },
                { x: 0.40, y: 0.85 },
                { x: 0.35, y: 0.90 },
                { x: 0.30, y: 0.92 },
                { x: 0.20, y: 0.94 },
                { x: 0.15, y: 0.90 },
                { x: 0.10, y: 0.80 },
                { x: 0.08, y: 0.70 },
                { x: 0.10, y: 0.50 },
                { x: 0.15, y: 0.30 },
                { x: 0.20, y: 0.15 },
                { x: 0.25, y: 0.05 },
                { x: 0.30, y: 0.00 }
            ],
            lateral: [
                { x: 0.35, y: 0.00 },
                { x: 0.40, y: 0.05 },
                { x: 0.45, y: 0.12 },
                { x: 0.45, y: 0.30 },
                { x: 0.43, y: 0.55 },
                { x: 0.40, y: 0.75 },
                { x: 0.35, y: 0.85 },
                { x: 0.28, y: 0.90 },
                { x: 0.22, y: 0.92 },
                { x: 0.18, y: 0.90 },
                { x: 0.12, y: 0.82 },
                { x: 0.10, y: 0.70 },
                { x: 0.12, y: 0.50 },
                { x: 0.15, y: 0.30 },
                { x: 0.20, y: 0.15 },
                { x: 0.25, y: 0.05 },
                { x: 0.30, y: 0.00 }
            ],
            canine: [
                { x: 0.30, y: 0.00 },
                { x: 0.35, y: 0.05 },
                { x: 0.40, y: 0.15 },
                { x: 0.42, y: 0.30 },
                { x: 0.40, y: 0.50 },
                { x: 0.35, y: 0.70 },
                { x: 0.28, y: 0.85 },
                { x: 0.20, y: 0.92 },
                { x: 0.12, y: 0.88 },
                { x: 0.08, y: 0.75 },
                { x: 0.10, y: 0.55 },
                { x: 0.15, y: 0.35 },
                { x: 0.20, y: 0.20 },
                { x: 0.25, y: 0.08 },
                { x: 0.28, y: 0.00 }
            ],
            premolar: [
                { x: 0.30, y: 0.00 },
                { x: 0.35, y: 0.08 },
                { x: 0.38, y: 0.20 },
                { x: 0.38, y: 0.40 },
                { x: 0.35, y: 0.60 },
                { x: 0.30, y: 0.75 },
                { x: 0.22, y: 0.85 },
                { x: 0.15, y: 0.88 },
                { x: 0.10, y: 0.82 },
                { x: 0.08, y: 0.70 },
                { x: 0.10, y: 0.50 },
                { x: 0.15, y: 0.30 },
                { x: 0.20, y: 0.15 },
                { x: 0.25, y: 0.05 },
                { x: 0.28, y: 0.00 }
            ],
            molar: [
                { x: 0.35, y: 0.00 },
                { x: 0.40, y: 0.10 },
                { x: 0.42, y: 0.25 },
                { x: 0.42, y: 0.45 },
                { x: 0.38, y: 0.65 },
                { x: 0.30, y: 0.80 },
                { x: 0.22, y: 0.88 },
                { x: 0.15, y: 0.85 },
                { x: 0.10, y: 0.75 },
                { x: 0.08, y: 0.60 },
                { x: 0.10, y: 0.40 },
                { x: 0.15, y: 0.25 },
                { x: 0.22, y: 0.10 },
                { x: 0.28, y: 0.02 },
                { x: 0.32, y: 0.00 }
            ]
        }
    },

    TRIANGULAR: {
        id: 'triangular',
        name: 'Triangular',
        emoji: '△',
        color: '#FF6B9D',
        colorHex: '#FF8AB9',
        description: 'Línea de sonrisa ascendente y ejes convergentes',

        visual: {
            ascendantSmileLine: true,
            convergingAxis: true,
            inclinedCusps: true,
            smileLineShape: 'ascending',
            archShape: 'triangular'
        },

        personality: null,

        clinical: {
            centralWidth: 'Moderado',
            lateralWidth: 'Estrecho',
            canineWidth: 'Prominente',
            incisorEdge: 'Angulado',
            contactPoints: 'Agudos'
        },

        proposal: {
            title: 'Forma triangular de referencia',
            description: 'Guía de forma con bordes incisales angulados, caninos prominentes, línea de sonrisa ascendente y contactos agudos. Sirve para comunicar la simulación visual; no predice el resultado clínico.',
            benefits: [],
            idealFor: ''
        },

        proportions: {
            theory: 'RED',
            pdi: 0.75,
            description: 'RED Proportion con PDI moderno (75%)'
        },

        // --- SILUETAS DENTALES (más angulosas) ---
        toothShapes: {
            central: [
                { x: 0.35, y: 0.00 },
                { x: 0.40, y: 0.02 },
                { x: 0.45, y: 0.08 },
                { x: 0.48, y: 0.20 },
                { x: 0.50, y: 0.40 },
                { x: 0.48, y: 0.60 },
                { x: 0.42, y: 0.80 },
                { x: 0.35, y: 0.90 },
                { x: 0.25, y: 0.95 },
                { x: 0.15, y: 0.95 },
                { x: 0.08, y: 0.85 },
                { x: 0.05, y: 0.70 },
                { x: 0.05, y: 0.50 },
                { x: 0.08, y: 0.30 },
                { x: 0.12, y: 0.15 },
                { x: 0.20, y: 0.05 },
                { x: 0.28, y: 0.00 }
            ],
            lateral: [
                { x: 0.30, y: 0.00 },
                { x: 0.35, y: 0.03 },
                { x: 0.40, y: 0.10 },
                { x: 0.43, y: 0.25 },
                { x: 0.42, y: 0.45 },
                { x: 0.38, y: 0.65 },
                { x: 0.30, y: 0.80 },
                { x: 0.22, y: 0.88 },
                { x: 0.14, y: 0.88 },
                { x: 0.08, y: 0.78 },
                { x: 0.05, y: 0.60 },
                { x: 0.08, y: 0.40 },
                { x: 0.12, y: 0.25 },
                { x: 0.18, y: 0.12 },
                { x: 0.25, y: 0.03 },
                { x: 0.30, y: 0.00 }
            ],
            canine: [
                { x: 0.25, y: 0.00 },
                { x: 0.30, y: 0.05 },
                { x: 0.38, y: 0.18 },
                { x: 0.42, y: 0.35 },
                { x: 0.40, y: 0.55 },
                { x: 0.32, y: 0.75 },
                { x: 0.22, y: 0.88 },
                { x: 0.12, y: 0.90 },
                { x: 0.06, y: 0.78 },
                { x: 0.08, y: 0.60 },
                { x: 0.12, y: 0.40 },
                { x: 0.18, y: 0.22 },
                { x: 0.22, y: 0.08 },
                { x: 0.25, y: 0.00 }
            ],
            premolar: [
                { x: 0.25, y: 0.00 },
                { x: 0.30, y: 0.05 },
                { x: 0.35, y: 0.15 },
                { x: 0.38, y: 0.35 },
                { x: 0.35, y: 0.55 },
                { x: 0.28, y: 0.70 },
                { x: 0.18, y: 0.80 },
                { x: 0.10, y: 0.78 },
                { x: 0.06, y: 0.65 },
                { x: 0.08, y: 0.45 },
                { x: 0.12, y: 0.28 },
                { x: 0.18, y: 0.15 },
                { x: 0.22, y: 0.05 },
                { x: 0.25, y: 0.00 }
            ],
            molar: [
                { x: 0.30, y: 0.00 },
                { x: 0.35, y: 0.08 },
                { x: 0.40, y: 0.20 },
                { x: 0.42, y: 0.40 },
                { x: 0.38, y: 0.60 },
                { x: 0.30, y: 0.75 },
                { x: 0.20, y: 0.82 },
                { x: 0.12, y: 0.78 },
                { x: 0.08, y: 0.65 },
                { x: 0.10, y: 0.45 },
                { x: 0.15, y: 0.28 },
                { x: 0.22, y: 0.15 },
                { x: 0.28, y: 0.05 },
                { x: 0.30, y: 0.00 }
            ]
        }
    },

    RECTANGULAR: {
        id: 'rectangular',
        name: 'Rectangular',
        emoji: '▭',
        color: '#FFD700',
        colorHex: '#FFA500',
        description: 'Centrales dominantes con borde incisal recto',

        visual: {
            dominantCentrals: true,
            flatIncisalEdge: true,
            aggressiveCusps: true,
            smileLineShape: 'vertical',
            archShape: 'rectangular'
        },

        personality: null,

        clinical: {
            centralWidth: 'Muy Ancho',
            lateralWidth: 'Moderado',
            canineWidth: 'Ancho',
            incisorEdge: 'Recto',
            contactPoints: 'Amplios'
        },

        proposal: {
            title: 'Forma rectangular de referencia',
            description: 'Guía de forma con centrales muy anchos, borde incisal recto, líneas de sonrisa verticales y contactos amplios. Sirve para comunicar la simulación visual; no predice el resultado clínico.',
            benefits: [],
            idealFor: ''
        },

        proportions: {
            theory: 'CHU',
            pdi: 0.80,
            description: 'Teoría Chu con PDI clásico (80%)'
        },

        // --- SILUETAS DENTALES (rectas, cuadradas) ---
        toothShapes: {
            central: [
                { x: 0.35, y: 0.00 },
                { x: 0.45, y: 0.00 },
                { x: 0.50, y: 0.02 },
                { x: 0.50, y: 0.15 },
                { x: 0.48, y: 0.35 },
                { x: 0.48, y: 0.60 },
                { x: 0.45, y: 0.80 },
                { x: 0.42, y: 0.90 },
                { x: 0.35, y: 0.95 },
                { x: 0.20, y: 0.95 },
                { x: 0.12, y: 0.90 },
                { x: 0.08, y: 0.80 },
                { x: 0.05, y: 0.60 },
                { x: 0.05, y: 0.35 },
                { x: 0.08, y: 0.15 },
                { x: 0.12, y: 0.05 },
                { x: 0.20, y: 0.00 },
                { x: 0.30, y: 0.00 }
            ],
            lateral: [
                { x: 0.30, y: 0.00 },
                { x: 0.40, y: 0.00 },
                { x: 0.45, y: 0.03 },
                { x: 0.45, y: 0.20 },
                { x: 0.43, y: 0.45 },
                { x: 0.40, y: 0.70 },
                { x: 0.35, y: 0.85 },
                { x: 0.28, y: 0.92 },
                { x: 0.18, y: 0.92 },
                { x: 0.10, y: 0.85 },
                { x: 0.08, y: 0.70 },
                { x: 0.08, y: 0.45 },
                { x: 0.10, y: 0.20 },
                { x: 0.15, y: 0.08 },
                { x: 0.22, y: 0.02 },
                { x: 0.28, y: 0.00 }
            ],
            canine: [
                { x: 0.25, y: 0.00 },
                { x: 0.35, y: 0.00 },
                { x: 0.40, y: 0.05 },
                { x: 0.42, y: 0.20 },
                { x: 0.42, y: 0.50 },
                { x: 0.38, y: 0.75 },
                { x: 0.30, y: 0.88 },
                { x: 0.20, y: 0.92 },
                { x: 0.12, y: 0.88 },
                { x: 0.08, y: 0.75 },
                { x: 0.08, y: 0.50 },
                { x: 0.10, y: 0.25 },
                { x: 0.15, y: 0.10 },
                { x: 0.20, y: 0.02 },
                { x: 0.25, y: 0.00 }
            ],
            premolar: [
                { x: 0.25, y: 0.00 },
                { x: 0.32, y: 0.00 },
                { x: 0.38, y: 0.05 },
                { x: 0.40, y: 0.20 },
                { x: 0.40, y: 0.45 },
                { x: 0.35, y: 0.70 },
                { x: 0.28, y: 0.85 },
                { x: 0.18, y: 0.88 },
                { x: 0.10, y: 0.82 },
                { x: 0.08, y: 0.65 },
                { x: 0.08, y: 0.40 },
                { x: 0.12, y: 0.20 },
                { x: 0.18, y: 0.08 },
                { x: 0.22, y: 0.02 },
                { x: 0.25, y: 0.00 }
            ],
            molar: [
                { x: 0.28, y: 0.00 },
                { x: 0.35, y: 0.00 },
                { x: 0.42, y: 0.05 },
                { x: 0.45, y: 0.20 },
                { x: 0.45, y: 0.50 },
                { x: 0.38, y: 0.75 },
                { x: 0.28, y: 0.85 },
                { x: 0.18, y: 0.85 },
                { x: 0.10, y: 0.75 },
                { x: 0.08, y: 0.55 },
                { x: 0.10, y: 0.30 },
                { x: 0.15, y: 0.12 },
                { x: 0.22, y: 0.05 },
                { x: 0.25, y: 0.00 }
            ]
        }
    },

    SQUARE: {
        id: 'square',
        name: 'Cuadrado',
        emoji: '▢',
        color: '#87CEEB',
        colorHex: '#4A90E2',
        description: 'Piezas uniformes con disposición horizontal',

        visual: {
            lackOfDominance: true,
            divergingAxis: true,
            horizontalArrangement: true,
            smileLineShape: 'horizontal',
            archShape: 'square'
        },

        personality: null,

        clinical: {
            centralWidth: 'Moderado',
            lateralWidth: 'Similar',
            canineWidth: 'Similar',
            incisorEdge: 'Horizontal',
            contactPoints: 'Uniformes'
        },

        proposal: {
            title: 'Forma cuadrada de referencia',
            description: 'Guía de forma con anchos similares entre centrales, laterales y caninos, bordes incisales horizontales y contactos uniformes. Sirve para comunicar la simulación visual; no predice el resultado clínico.',
            benefits: [],
            idealFor: ''
        },

        proportions: {
            theory: 'PDI',
            pdi: 0.82,
            description: 'PDI personalizado (82%) para máxima armonía'
        },

        // --- SILUETAS DENTALES (cuadradas, uniformes) ---
        toothShapes: {
            central: [
                { x: 0.35, y: 0.00 },
                { x: 0.45, y: 0.00 },
                { x: 0.50, y: 0.02 },
                { x: 0.50, y: 0.20 },
                { x: 0.48, y: 0.45 },
                { x: 0.48, y: 0.65 },
                { x: 0.45, y: 0.82 },
                { x: 0.40, y: 0.92 },
                { x: 0.32, y: 0.95 },
                { x: 0.22, y: 0.95 },
                { x: 0.15, y: 0.92 },
                { x: 0.10, y: 0.82 },
                { x: 0.08, y: 0.65 },
                { x: 0.08, y: 0.45 },
                { x: 0.10, y: 0.20 },
                { x: 0.15, y: 0.08 },
                { x: 0.22, y: 0.02 },
                { x: 0.30, y: 0.00 }
            ],
            lateral: [
                { x: 0.30, y: 0.00 },
                { x: 0.40, y: 0.00 },
                { x: 0.45, y: 0.03 },
                { x: 0.45, y: 0.20 },
                { x: 0.43, y: 0.45 },
                { x: 0.43, y: 0.65 },
                { x: 0.38, y: 0.82 },
                { x: 0.30, y: 0.90 },
                { x: 0.20, y: 0.92 },
                { x: 0.12, y: 0.88 },
                { x: 0.08, y: 0.75 },
                { x: 0.08, y: 0.50 },
                { x: 0.10, y: 0.28 },
                { x: 0.15, y: 0.12 },
                { x: 0.22, y: 0.05 },
                { x: 0.28, y: 0.00 }
            ],
            canine: [
                { x: 0.25, y: 0.00 },
                { x: 0.35, y: 0.00 },
                { x: 0.40, y: 0.05 },
                { x: 0.42, y: 0.25 },
                { x: 0.42, y: 0.50 },
                { x: 0.38, y: 0.72 },
                { x: 0.30, y: 0.85 },
                { x: 0.20, y: 0.88 },
                { x: 0.12, y: 0.82 },
                { x: 0.08, y: 0.68 },
                { x: 0.08, y: 0.45 },
                { x: 0.10, y: 0.25 },
                { x: 0.15, y: 0.10 },
                { x: 0.20, y: 0.02 },
                { x: 0.25, y: 0.00 }
            ],
            premolar: [
                { x: 0.25, y: 0.00 },
                { x: 0.32, y: 0.00 },
                { x: 0.38, y: 0.05 },
                { x: 0.40, y: 0.25 },
                { x: 0.40, y: 0.50 },
                { x: 0.35, y: 0.70 },
                { x: 0.28, y: 0.82 },
                { x: 0.18, y: 0.85 },
                { x: 0.10, y: 0.78 },
                { x: 0.08, y: 0.60 },
                { x: 0.08, y: 0.40 },
                { x: 0.12, y: 0.20 },
                { x: 0.18, y: 0.08 },
                { x: 0.22, y: 0.02 },
                { x: 0.25, y: 0.00 }
            ],
            molar: [
                { x: 0.28, y: 0.00 },
                { x: 0.35, y: 0.00 },
                { x: 0.42, y: 0.05 },
                { x: 0.45, y: 0.25 },
                { x: 0.45, y: 0.55 },
                { x: 0.38, y: 0.75 },
                { x: 0.28, y: 0.85 },
                { x: 0.18, y: 0.85 },
                { x: 0.10, y: 0.72 },
                { x: 0.08, y: 0.50 },
                { x: 0.10, y: 0.30 },
                { x: 0.15, y: 0.12 },
                { x: 0.22, y: 0.05 },
                { x: 0.25, y: 0.00 }
            ]
        }
    }
};

/**
 * Obtiene un estilo por ID
 */
export const getSmileStyle = (styleId) => {
    return Object.values(SMILE_STYLES).find(s => s.id === styleId);
};

/**
 * Obtiene todos los estilos
 */
export const getAllSmileStyles = () => {
    return Object.values(SMILE_STYLES);
};

/**
 * Obtiene la silueta de un tipo de diente para un estilo dado
 * @param {string} styleId - ID del estilo ('oval', 'triangular', etc.)
 * @param {string} toothType - Tipo de diente ('central', 'lateral', 'canine', 'premolar', 'molar')
 * @returns {Array|null} - Array de puntos {x, y} o null si no existe
 */
export const generateStylePresentation = (styleId) => {
    const style = getSmileStyle(styleId);
    if (!style) return null;

    return {
        // Presentación neutral: los estilos son formas de referencia para
        // comunicar una simulación, no rasgos de personalidad ni beneficios
        // clínicos prometidos. No se exponen los textos de marketing antiguos.
        title: style.name,
        description: 'Forma dental de referencia para la simulación visual. Es una guía editable de comunicación, no una recomendación ni una predicción del resultado clínico.',
        personality: null,
        benefits: [],
        idealFor: '',
        disclaimer: 'Simulación 2D de comunicación. No es una predicción del resultado clínico: la forma final depende de la evaluación, el laboratorio y las pruebas clínicas. Las proporciones son guías editables y no universales.',
        clinical: style.clinical,
        proportions: style.proportions,
        visual: style.visual
    };
};

/**
 * Calcula recomendaciones de estilo basadas en características del paciente
 */
