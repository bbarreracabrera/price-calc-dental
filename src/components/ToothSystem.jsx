import React from 'react';
import { fdiLabel } from '../constants';

// =====================================================================================
// MOTOR ANATÓMICO REALISTA v2
// Coronas con curvas suaves (no polígonos rectos) + raíces cónicas independientes
// (múltiples raíces divergentes en molares, raíz única afilada en el resto).
// Mantiene el mismo viewBox 100x120 y la misma firma de retorno { isUpper, isLeft,
// crown, root, n } para no romper nada que ya consuma estos datos — pero ahora
// también expone `roots` (array) para quien quiera dibujar raíces múltiples.
// =====================================================================================

// Genera un cono de raíz suave entre la cervical (baseY) y el ápice (apexY).
// bow > 0 curva la raíz hacia la derecha, bow < 0 hacia la izquierda (divergencia).
const buildRoot = (cx, baseY, apexY, halfWidth, bow = 0) => {
    const midY = baseY + (apexY - baseY) * 0.55;
    return `M ${cx - halfWidth},${baseY} ` +
        `C ${cx - halfWidth * 0.55 + bow},${baseY + (apexY - baseY) * 0.3} ${cx - halfWidth * 0.12 + bow},${midY} ${cx + bow * 0.6},${apexY} ` +
        `C ${cx + halfWidth * 0.12 + bow},${midY} ${cx + halfWidth * 0.55 + bow},${baseY + (apexY - baseY) * 0.3} ${cx + halfWidth},${baseY} Z`;
};

// Se comparte con PerioChart y ToothSVG; se mantiene en este módulo por compatibilidad.
// eslint-disable-next-line react-refresh/only-export-components
export const getDetailedAnatomy = (number) => {
    const n = parseInt(number, 10);
    const isDeciduous = n >= 51 && n <= 85;
    const isUpper = (n >= 11 && n <= 28) || (n >= 51 && n <= 65);
    const isLeft = (n >= 21 && n <= 28) || (n >= 31 && n <= 38) || (n >= 61 && n <= 65) || (n >= 71 && n <= 75);
    const lastDigit = n % 10;

    const isIncisor = lastDigit === 1 || lastDigit === 2;
    const isCanine = lastDigit === 3;
    const isMolar = lastDigit >= 6 || (isDeciduous && (lastDigit === 4 || lastDigit === 5));
    const isPremolar = !isMolar && (lastDigit === 4 || lastDigit === 5);

    let crown, roots;

    // Cervical line: y=25 for uppers (root grows upward into negative y),
    // y≈75 for lowers (root grows downward past y=100).
    const cervY = isUpper ? 25 : 75;
    const dir = isUpper ? -1 : 1; // sign for "away from crown" direction

    if (isIncisor) {
        crown = isUpper
            ? "M 14,25 C 11,52 11,78 19,90 Q 50,100 81,90 C 89,78 89,52 86,25 Q 50,17 14,25 Z"
            : "M 17,8 Q 50,1 83,8 C 89,26 89,50 81,68 Q 50,78 19,68 C 11,50 11,26 17,8 Z";
        roots = [buildRoot(50, cervY, cervY + dir * 60, 17)];
    } else if (isCanine) {
        crown = isUpper
            ? "M 12,25 C 9,50 11,74 19,84 L 50,99 L 81,84 C 89,74 91,50 88,25 Q 50,15 12,25 Z"
            : "M 15,10 L 50,-3 L 85,10 C 90,28 90,52 82,70 Q 50,80 18,70 C 10,52 10,28 15,10 Z";
        roots = [buildRoot(50, cervY, cervY + dir * 78, 16)];
    } else if (isPremolar) {
        crown = isUpper
            ? "M 8,25 C 5,53 7,80 18,90 Q 34,96 50,90 Q 66,96 82,90 C 93,80 95,53 92,25 Q 50,14 8,25 Z"
            : "M 10,9 Q 50,0 90,9 C 94,28 92,52 84,68 Q 66,76 50,70 Q 34,76 16,68 C 8,52 6,28 10,9 Z";
        roots = [buildRoot(50, cervY, cervY + dir * 50, 20)];
    } else if (isMolar) {
        crown = isUpper
            ? "M 4,25 C 1,54 3,84 16,94 Q 50,103 84,94 C 97,84 99,54 96,25 Q 78,15 50,18 Q 22,15 4,25 Z"
            : "M 6,9 Q 50,-1 94,9 C 98,26 98,52 89,70 Q 78,80 50,77 Q 22,80 11,70 C 2,52 2,26 6,9 Z";
        roots = isDeciduous || isUpper
            // molares superiores (y temporales): 3 raíces divergentes
            ? [
                buildRoot(28, cervY, cervY + dir * 42, 12, dir * -6),
                buildRoot(50, cervY, cervY + dir * 46, 11, 0),
                buildRoot(72, cervY, cervY + dir * 42, 12, dir * 6),
            ]
            // molares inferiores: 2 raíces divergentes (mesial / distal)
            : [
                buildRoot(34, cervY, cervY + dir * 48, 15, dir * -5),
                buildRoot(66, cervY, cervY + dir * 48, 15, dir * 5),
            ];
    } else {
        crown = isUpper
            ? "M 4,25 C 2,55 4,88 20,96 Q 50,102 80,96 C 96,88 98,55 96,25 Q 50,14 4,25 Z"
            : "M 6,9 Q 50,0 94,9 C 98,28 96,52 89,70 Q 50,80 11,70 C 4,52 2,28 6,9 Z";
        roots = [buildRoot(50, cervY, cervY + dir * 55, 18)];
    }

    return { isUpper, isLeft, isMolar, isPremolar, isCanine, isIncisor, crown, root: roots[0], roots, n };
};

// =====================================================================================
// DIENTE DEL ODONTOGRAMA v3 — anatomía real + zonas clínicas
// Antes: un recuadro cuadrado dividido en 5 zonas, sin silueta. Ahora el diente
// se dibuja con getDetailedAnatomy (corona y raíces diferenciadas por tipo:
// incisivo, canino, premolar y molar) y las 5 zonas clínicas (V/M/D/O/L) se
// recortan CON clipPath a la corona, así el hallazgo pinta el diente y no un
// recuadro. Gradiente sutil para dar volumen, hallazgos por cara y por pieza,
// ausente limpio (diente atenuado con contorno punteado + etiqueta, sin cruz),
// y foco rosado #D3A9A0 en hover/selección.
// =====================================================================================


// Poste de implante simplificado (mismo diseño que el del periodontograma,
// duplicado aquí para no crear un import circular PerioChart <-> ToothSystem).
function ImplantPostMini({ isUpper }) {
    const cervY = isUpper ? 25 : 75;
    const dir = isUpper ? -1 : 1;
    const collarEndY = cervY + dir * 8;
    const apexY = cervY + dir * 58;
    const threadCount = 6;
    const span = Math.abs(apexY - collarEndY) - 6;
    return (
        <g>
            <rect x={42} y={Math.min(cervY, collarEndY)} width={16} height={8} rx={2} fill="#A9AFB6" stroke="#8A9098" strokeWidth={0.8} />
            <path d={`M 40,${collarEndY} L 60,${collarEndY} L 53,${apexY} Q 50,${apexY + dir * 4} 47,${apexY} Z`} fill="#B8BEC4" stroke="#8A9098" strokeWidth={0.8} />
            {Array.from({ length: threadCount }).map((_, i) => {
                const y1 = collarEndY + dir * (5 + (span / threadCount) * i);
                return <line key={i} x1={41} y1={y1} x2={59} y2={y1 + dir * 3} stroke="#8A9098" strokeWidth={0.8} />;
            })}
        </g>
    );
}

// Polígonos de las 5 zonas clínicas, en coordenadas relativas a la corona.
// Se recortan al contorno anatómico con clipPath, así que pueden ser
// generosos: el recorte los ajusta a la forma real del diente.
const faceZones = (isUpper, leftFaceId, rightFaceId) => {
    const top = isUpper ? 16 : 2;
    const bot = isUpper ? 98 : 76;
    const yA = top + (bot - top) * 0.3;
    const yB = top + (bot - top) * 0.7;
    return [
        { id: 'v', points: `0,${top} 100,${top} 100,${yA} 0,${yA}` },
        { id: 'o', points: `28,${yA} 72,${yA} 72,${yB} 28,${yB}` },
        { id: 'l', points: `0,${yB} 100,${yB} 100,${bot} 0,${bot}` },
        { id: leftFaceId, points: `0,${yA} 28,${yA} 28,${yB} 0,${yB}` },
        { id: rightFaceId, points: `72,${yA} 100,${yA} 100,${yB} 72,${yB}` },
    ];
};

const FACE_COLORS = {
    caries: '#ef4444',
    filled: '#60a5fa',
    sealant: '#10b981',
    veneer: '#facc15',
};

export const ToothSVG = ({ number, faces, status, size = 42, interactive = false, activeFace = 'o', onFaceClick, showNumber = true }) => {
    const statusArr = Array.isArray(status) ? status : (status ? [status] : []);

    const isMissing = statusArr.includes('missing');
    const isCrown = statusArr.includes('crown');
    const isExtracting = statusArr.includes('extract');
    const isEndo = statusArr.includes('endo');
    const isImplant = statusArr.includes('implant');
    const movementStatus = ['extrusion', 'intrusion', 'mesioversion', 'distoversion', 'diastema'].find(s => statusArr.includes(s));

    const { crown, roots, isUpper } = getDetailedAnatomy(number);

    const num = parseInt(number, 10);
    // Cuadrantes derechos: permanentes 1 y 4, temporales 5 y 8 (notación FDI)
    const isRightQuadrant = (num >= 11 && num <= 18) || (num >= 41 && num <= 48) || (num >= 51 && num <= 55) || (num >= 81 && num <= 85);
    const leftFaceId = isRightQuadrant ? 'd' : 'm';
    const rightFaceId = isRightQuadrant ? 'm' : 'd';

    // IDs únicos por instancia (los IDs de SVG son globales al documento).
    const uid = React.useId().replace(/:/g, '');
    const clipId = `tooth-clip-${uid}`;
    const gradId = `tooth-grad-${uid}`;

    // Geometría de la corona para bandas y overlays.
    const cervY = isUpper ? 25 : 75;
    const dir = isUpper ? -1 : 1;
    const top = isUpper ? 16 : 2;
    const bot = isUpper ? 98 : 76;

    const getFaceFill = (faceId) => {
        const f = faces?.[faceId];
        if (f && FACE_COLORS[f]) return FACE_COLORS[f];
        // Foco rosado #D3A9A0: cara activa (selección) y hover usan la misma tinta
        if (interactive && faceId === activeFace) return '#D3A9A044';
        return 'transparent';
    };

    const movementStyle = {
        extrusion: { color: '#06b6d4', label: '↑' },
        intrusion: { color: '#06b6d4', label: '↓' },
        mesioversion: { color: '#a855f7', label: '←' },
        distoversion: { color: '#a855f7', label: '→' },
        diastema: { color: '#5E554E', label: '↔' },
    }[movementStatus] || {};

    const handleClick = (faceId) => (e) => {
        if (interactive && onFaceClick) {
            e.stopPropagation();
            onFaceClick(faceId);
        }
    };

    // Raíces: implante sustituye toda la raíz; ausente no dibuja nada fuerte.
    const renderRoots = () => {
        if (isImplant && !isMissing) return <ImplantPostMini isUpper={isUpper} />;
        return roots.map((r, i) => (
            <path
                key={i}
                d={r}
                fill={isMissing ? 'none' : '#F7F4EF'}
                stroke={isMissing ? '#5E554E' : '#E4D9CB'}
                strokeWidth={1.5}
                strokeDasharray={isMissing ? '4 3' : undefined}
                opacity={isMissing ? 0.35 : 1}
            />
        ));
    };

    return (
        <div
            className={`relative flex flex-col items-center justify-center rounded-md transition-all ${
                interactive ? 'hover:ring-2 hover:ring-[#D3A9A0]/60 hover:ring-offset-1' : ''
            }`}
            style={{ width: size, height: size }}
        >
            <svg
                viewBox={isUpper ? '0 -50 100 152' : '0 -4 100 152'}
                className="w-full h-full overflow-visible"
            >
                <defs>
                    <clipPath id={clipId}><path d={crown} /></clipPath>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#FFFFFF" />
                        <stop offset="55%" stopColor="#FDFCFA" />
                        <stop offset="100%" stopColor="#F1ECE3" />
                    </linearGradient>
                </defs>

                {/* Raíces (o implante) detrás de la corona */}
                <g opacity={isMissing ? 0.5 : 1}>{renderRoots()}</g>

                {/* Corona con gradiente sutil */}
                <path
                    d={crown}
                    fill={isMissing ? 'none' : `url(#${gradId})`}
                    stroke={isMissing ? '#5E554E' : '#3D332B'}
                    strokeWidth={2}
                    strokeDasharray={isMissing ? '5 4' : undefined}
                    opacity={isMissing ? 0.4 : 1}
                />

                {/* Corona total: contorno dorado punteado sobre la corona anatómica */}
                {isCrown && !isMissing && (
                    <path d={crown} fill="none" stroke="#eab308" strokeWidth={3} strokeDasharray="6 4" />
                )}

                {/* 5 zonas clínicas recortadas a la corona */}
                {!isMissing && (
                    <g clipPath={`url(#${clipId})`}>
                        {faceZones(isUpper, leftFaceId, rightFaceId).map(z => (
                            <polygon
                                key={z.id}
                                points={z.points}
                                fill={getFaceFill(z.id)}
                                stroke="#D9D2C7"
                                strokeWidth={1.2}
                                className={interactive ? 'cursor-pointer hover:fill-[#D3A9A0]/25 transition-all' : 'pointer-events-none'}
                                onClick={handleClick(z.id)}
                            />
                        ))}
                    </g>
                )}

                {/* Endodoncia: conducto desde corona hacia el ápice */}
                {isEndo && !isMissing && (
                    <line
                        x1={50} y1={isUpper ? bot - 6 : top + 6}
                        x2={50} y2={cervY + dir * 52}
                        stroke="#dc2626" strokeWidth={4} strokeLinecap="round" strokeDasharray="7 4"
                    />
                )}

                {/* Extracción indicada: tache fino sobre la corona */}
                {isExtracting && !isMissing && (
                    <g stroke="#ef4444" strokeWidth={3.5} strokeLinecap="round" opacity={0.85}>
                        <line x1={top + 4 < 20 ? 22 : 22} y1={top + 4} x2={78} y2={bot - 4} />
                        <line x1={78} y1={top + 4} x2={22} y2={bot - 4} />
                    </g>
                )}

                {/* Movimiento dental: insignia junto a la corona */}
                {movementStatus && !isMissing && (
                    <g>
                        <circle cx={88} cy={isUpper ? top + 10 : top + 10} r={11} fill={movementStyle.color} stroke="#FFFFFF" strokeWidth={2} />
                        <text x={88} y={isUpper ? top + 15 : top + 15} textAnchor="middle" fontSize={14} fontWeight={900} fill="#FFFFFF">{movementStyle.label}</text>
                    </g>
                )}
            </svg>
            {showNumber && (
                <span className={`text-[11px] font-bold mt-1 ${isMissing ? 'text-[#5E554E]/50' : 'text-[#241F1B]'}`}>
                    {fdiLabel(number)}
                    {isMissing && <span className="block text-[8px] font-black uppercase tracking-widest text-center text-[#5E554E]/60 leading-none mt-0.5">Ausente</span>}
                </span>
            )}
        </div>
    );
};

// =====================================================================================
// DIENTE PARA PERIODONTOGRAMA (modo continuo) — ahora con:
//  - Sangrado (BOP) en cada uno de los 3 puntos de sondaje
//  - Pus en cada uno de los 3 puntos de sondaje
//  - Badge de movilidad (grado I / II / III) bajo el diente
//  - Icono de furca (grado I / II / III) sobre la zona de bifurcación radicular
//
// Estructura de datos real (confirmada contra useVoiceAssistant.js):
//   bop_v / bop_l : [bool, bool, bool]   (Distal, Centro, Mesial)
//   pus_v / pus_l : [bool, bool, bool]
//   mobility: 0 | 1 | 2 | 3    (grado único por diente, Miller)
//   furcation: 0 | 1 | 2 | 3   (grado único por diente, no por cara)
// =====================================================================================
export const Tooth = ({ number, status, onClick, perioData, perioFace = 'v' }) => {
    const { isUpper, crown, roots, isMolar } = getDetailedAnatomy(number);
    const isMissing = Array.isArray(status) ? status.includes('missing') : status === 'missing';

    if (isMissing) return <div className="w-[45px] h-24 opacity-10 bg-gray-200" />;

    const bop = perioData?.[`bop_${perioFace}`] || [false, false, false];       // <-- AJUSTAR NOMBRE DE CAMPO
    const pus = perioData?.[`pus_${perioFace}`] || [false, false, false];       // <-- AJUSTAR NOMBRE DE CAMPO
    const mobility = perioData?.mobility || 0;
    const furcationGrade = perioData?.furcation || 0; // grado único por diente, no por cara

    // Posiciones X de los 3 puntos de sondaje (Distal, Centro, Mesial) sobre la línea
    // gingival del diente individual, alineadas con la lógica de renderPerioRow del PerioTab.
    const pointX = [22, 50, 78];
    const gumY = isUpper ? 27 : 73;

    const mobilityColor = mobility === 1 ? '#f59e0b' : mobility === 2 ? '#f97316' : mobility === 3 ? '#dc2626' : null;
    const mobilityLabel = mobility > 0 ? 'I'.repeat(mobility) : null;

    return (
        <div onClick={onClick} className="w-[45px] h-24 relative group cursor-pointer transition-transform hover:scale-105 z-10">
            <svg viewBox="0 0 100 120" className="w-full h-full overflow-visible drop-shadow-sm">
                {roots.map((r, i) => (
                    <path key={i} d={r} fill="#F7F4EF" stroke="#E4D9CB" strokeWidth="1.5" />
                ))}
                <path d={crown} fill="#FFFFFF" stroke="#3D332B" strokeWidth="2" />

                {/* Furca: sólo molares, icono en forma de "Y" sobre la zona de bifurcación */}
                {isMolar && furcationGrade > 0 && (
                    <g transform={`translate(50, ${isUpper ? 22 : 78})`}>
                        <path
                            d="M -7,-6 L 0,2 L 7,-6 M 0,2 L 0,10"
                            stroke={furcationGrade >= 3 ? '#dc2626' : furcationGrade === 2 ? '#f97316' : '#f59e0b'}
                            strokeWidth="3"
                            strokeLinecap="round"
                            fill="none"
                        />
                    </g>
                )}

                {/* Sangrado y pus en cada uno de los 3 puntos de sondaje */}
                {pointX.map((x, idx) => (
                    <g key={idx}>
                        {bop[idx] && (
                            <circle cx={x} cy={gumY} r="4.5" fill="#ef4444" stroke="#FFFFFF" strokeWidth="1" className="animate-pulse" />
                        )}
                        {pus[idx] && (
                            <circle
                                cx={x}
                                cy={gumY + (isUpper ? 9 : -9)}
                                r="3.5"
                                fill="#eab308"
                                stroke="#FFFFFF"
                                strokeWidth="1"
                            />
                        )}
                    </g>
                ))}
            </svg>

            {/* Badge de movilidad */}
            {mobilityLabel && (
                <div
                    className={`absolute left-1/2 -translate-x-1/2 ${isUpper ? '-bottom-4' : '-top-4'} px-1.5 py-[1px] rounded-full text-[11px] font-black text-white shadow-sm`}
                    style={{ backgroundColor: mobilityColor }}
                    title={`Movilidad grado ${mobility}`}
                >
                    {mobilityLabel}
                </div>
            )}
        </div>
    );
};

export const HygieneCell = ({ tooth, data = {}, onChange }) => {
    return (
        <div className="flex flex-col items-center gap-1 p-1">
            <span className="text-[11px] font-black opacity-40">{tooth}</span>
            <div className="w-8 h-8 rounded-full border-2 border-[#D9D2C7] relative rotate-45 overflow-hidden bg-white">
                <div className="grid grid-cols-2 grid-rows-2 w-full h-full">
                    <button onClick={() => onChange('v')} className={`border-[0.5px] border-[#D9D2C7] ${data.v ? 'bg-red-500' : 'bg-white'}`} />
                    <button onClick={() => onChange('m')} className={`border-[0.5px] border-[#D9D2C7] ${data.m ? 'bg-red-500' : 'bg-white'}`} />
                    <button onClick={() => onChange('d')} className={`border-[0.5px] border-[#D9D2C7] ${data.d ? 'bg-red-500' : 'bg-white'}`} />
                    <button onClick={() => onChange('l')} className={`border-[0.5px] border-[#D9D2C7] ${data.l ? 'bg-red-500' : 'bg-white'}`} />
                </div>
            </div>
        </div>
    );
};
