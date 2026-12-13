import React from 'react';
import { Star } from 'lucide-react';

/**
 * Tanda 3 Shining Cloud Labs — estrellas de reputación (T3-2 / T3-4)
 * ==================================================================
 * Fila de 5 estrellas lucide según el promedio (redondeo al entero más
 * cercano) + etiqueta opcional "(n evaluaciones)". Paleta boutique:
 * llenas #D9A86C (ámbar del sistema), vacías #D9D2C7 (hairline).
 *
 * value: promedio (0-5). count: número de evaluaciones (opcional).
 * Con count === 0 renderiza el texto "Sin evaluaciones" en gris.
 */
export default function StarRating({ value = 0, count = null, size = 13, className = '' }) {
    const rounded = Math.round(Number(value) || 0);
    return (
        <span className={`inline-flex items-center gap-1.5 ${className}`}>
            <span className="inline-flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map(i => (
                    <Star
                        key={i}
                        size={size}
                        className={i <= rounded ? 'text-[#D9A86C] fill-[#D9A86C]' : 'text-[#D9D2C7] fill-[#D9D2C7]'}
                        strokeWidth={1.5}
                    />
                ))}
            </span>
            {count != null && (
                <span className="text-[10px] font-bold text-[#5E554E]">
                    {count === 0
                        ? 'Sin evaluaciones'
                        : `${String(value).replace('.', ',')} (${count} ${count === 1 ? 'evaluación' : 'evaluaciones'})`}
                </span>
            )}
        </span>
    );
}
