import React from 'react';
import { getRaoSvg } from './adapter.js';

// Vista anatómica no interactiva (beta). El editor por caras sigue siendo
// ToothSVG; este componente se usa solo con VITE_ODONTOGRAM_ANATOMY=true.
export default function RAOTooth({ fdi, view = 'lateral', size = 160, className = '' }) {
    const result = getRaoSvg(fdi, view);
    if (!result) {
        return <div className={`flex items-center justify-center text-[11px] font-bold text-[#8A7F74] ${className}`} style={{ width: size, height: size }}>Sin vista anatómica</div>;
    }
    return (
        <div
            className={`rao-tooth ${className}`}
            style={{ width: size, height: Math.round(size * 1.35), transform: result.mirror ? 'scaleX(-1)' : undefined }}
            title={`Anatomía RAO · ${result.template}${result.mirror ? ' (espejada)' : ''}`}
            dangerouslySetInnerHTML={{ __html: result.svg }}
        />
    );
}
