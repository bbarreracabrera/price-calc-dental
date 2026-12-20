import React from 'react';
import { getDetailedAnatomy } from './ToothSystem';
import { fdiLabel } from '../constants';
import { furcationGradeColor, furcationGradeLabel, computeBopStats, bopRiskBand, olearyRiskBand } from '../utils/perioE2';
import {
    getToothPerio,
    getToothStatusFlags,
    parsePerioFlag,
    toggleToothImplant,
    updatePatientPerioTooth,
} from '../utils/perioData';

// ============================================================================
// LEYENDA DE SEVERIDAD DE LA PROFUNDIDAD DE SONDAJE
// Mapeo idéntico al de los marcadores de severidad ya existentes
// (severityMarkerColor / severityClass): verde <4mm, ámbar ≥4mm, rojo ≥6mm.
// ============================================================================
const PD_LEGEND = [
    { label: 'Sano', hint: '< 4 mm', color: '#059669' },
    { label: 'Leve / Moderado', hint: '4–5 mm', color: '#f59e0b' },
    { label: 'Severo', hint: '≥ 6 mm', color: '#dc2626' },
];

export function PdLegend({ className = '' }) {
    return (
        <div className={`flex flex-wrap items-center justify-center gap-4 ${className}`}>
            <span className="text-[10px] font-black uppercase tracking-widest text-[#8A7F74]">Prof. sondaje:</span>
            {PD_LEGEND.map(item => (
                <span key={item.label} className="flex items-center gap-1.5 text-[10px] font-bold text-[#5E554E]">
                    <span className="w-3 h-3 rounded-full inline-block border border-white shadow-sm" style={{ backgroundColor: item.color }} />
                    {item.label}
                    <span className="text-[#8A7F74] font-black">{item.hint}</span>
                </span>
            ))}
        </div>
    );
}

// ============================================================================
// REGLA CALIBRADA — escala vertical de referencia (milímetros 3·6·9) alineada
// con la línea de sondaje del gráfico continuo: la línea base gingival está
// en 50% de la altura y 1 mm = 2.6 px (misma constante SCALE del overlay).
// ============================================================================
export const PERIO_MM_SCALE = 2.6;

function PerioRuler({ align }) {
    // Misma geometría que PerioLineOverlay: baseline al centro, mm hacia arriba
    // (arco superior: el sondaje va hacia arriba) o hacia abajo (arco inferior).
    const mm = [3, 6, 9];
    const ticksUp = align === 'top';
    return (
        <div
            className="relative shrink-0 pointer-events-none select-none"
            style={{ width: 22, height: 78 }}
            aria-hidden="true"
        >
            {/* eje vertical desde la línea base (50%) hacia la punta correspondiente */}
            <div
                className="absolute bg-[#C7BBA8]"
                style={{
                    left: 8, top: '50%', width: 1, height: '50%',
                    transform: ticksUp ? 'translateY(-100%)' : undefined,
                }}
            />
            {mm.map(v => (
                <React.Fragment key={v}>
                    <div
                        className="absolute bg-[#C7BBA8]"
                        style={{
                            left: 5, width: 8, height: 1,
                            [ticksUp ? 'bottom' : 'top']: `${(50 - (v * PERIO_MM_SCALE / 78) * 100).toFixed(2)}%`,
                        }}
                    />
                    <span
                        className="absolute text-[9px] font-black text-[#8A7F74] leading-none"
                        style={{
                            left: 14,
                            [ticksUp ? 'bottom' : 'top']: `calc(${(50 - (v * PERIO_MM_SCALE / 78) * 100).toFixed(2)}% - 4px)`,
                        }}
                    >{v}</span>
                </React.Fragment>
            ))}
            <span
                className="absolute text-[8px] font-black uppercase tracking-widest text-[#C7BBA8]"
                style={{ left: 0, [ticksUp ? 'top' : 'bottom']: 'calc(50% - 7px)' }}
            >mm</span>
        </div>
    );
}

// ============================================================================
// DIENTE — reusa getDetailedAnatomy() de ToothSystem.jsx (mismas curvas y
// raíces múltiples que ya usa el resto de la app) en vez de un motor propio.
// No dibuja sangrado/pus/movilidad/furca encima: esos datos viven en las
// filas de la tabla, así el gráfico se mantiene limpio.
// ============================================================================
function ImplantPost({ isUpper }) {
    const cervY = isUpper ? 25 : 75;
    const dir = isUpper ? -1 : 1;
    const collarEndY = cervY + dir * 8;
    const apexY = cervY + dir * 58;
    const threadCount = 7;
    const span = Math.abs(apexY - collarEndY) - 6;
    return (
        <g>
            <rect x={42} y={Math.min(cervY, collarEndY)} width={16} height={8} rx={2} fill="#A9AFB6" stroke="#8A9098" strokeWidth={0.8} />
            <path
                d={`M 40,${collarEndY} L 60,${collarEndY} L 53,${apexY} Q 50,${apexY + dir * 4} 47,${apexY} Z`}
                fill="#B8BEC4" stroke="#8A9098" strokeWidth={0.8}
            />
            {Array.from({ length: threadCount }).map((_, i) => {
                const y1 = collarEndY + dir * (5 + (span / threadCount) * i);
                return <line key={i} x1={41} y1={y1} x2={59} y2={y1 + dir * 3} stroke="#8A9098" strokeWidth={0.8} />;
            })}
        </g>
    );
}

export function ToothGraphic({ n, hasImplant, missing }) {
    const { crown, roots, isUpper } = getDetailedAnatomy(n);

    if (missing) {
        return (
            <svg viewBox="0 0 100 120" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" className="overflow-visible">
                <path d={crown} fill="none" stroke="#D9D2C7" strokeWidth={2} strokeDasharray="4 4" opacity={0.6} />
            </svg>
        );
    }

    return (
        <svg viewBox="0 0 100 120" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" className="overflow-visible drop-shadow-sm">
            {hasImplant
                ? <ImplantPost isUpper={isUpper} />
                : roots.map((r, i) => <path key={i} d={r} fill="#F7F4EF" stroke="#E4D9CB" strokeWidth={1.5} />)}
            <path d={crown} fill="#FFFFFF" stroke="#3D332B" strokeWidth={2} />
        </svg>
    );
}

// ============================================================================
// GRÁFICO DE LÍNEAS CONTINUO — PD (rojo) y Margen (azul), con relleno de
// bolsa y marcadores de profundidad anómala (≥4mm ámbar, ≥6mm rojo). Mismo
// cálculo que el renderPerioRow original (yMG/yPD según isUpper), adaptado al
// layout de tabla nuevo: un gráfico por cara — Vestibular el suyo, Palatino/
// Lingual el suyo — igual que hacía la app antes del rediseño.
// ============================================================================
function severityMarkerColor(pdVal) {
    if (pdVal >= 6) return '#dc2626';
    if (pdVal >= 4) return '#f59e0b';
    return null;
}

// ============================================================================
// POPOVER DE 6 SITIOS — hover sobre el diente en la fila gráfica muestra los
// 6 sitios de sondaje (3 vestibulares + 3 linguales/palatinos) con PD, MG,
// sangrado y supuración por sitio.
// ============================================================================
function formatSiteNum(v) {
    if (v === '' || v === undefined || v === null || v === '-') return '–';
    const n = parseInt(v, 10);
    return isNaN(n) ? String(v) : n;
}

function ToothSitePopover({ n, perio, align = 'bottom' }) {
    const faceLabel = { v: 'Vestibular', l: 'Lingual' };
    const siteLabel = ['D', 'C', 'M'];
    const rows = ['v', 'l'].map(face => {
        const pd = perio[`pd_${face}`] || ['', '', ''];
        const mg = perio[`mg_${face}`] || ['', '', ''];
        const bop = perio[`bop_${face}`] || [false, false, false];
        const pus = perio[`pus_${face}`] || [false, false, false];
        return { face, pd, mg, bop, pus };
    });
    const hasAny = rows.some(r => r.pd.some(v => v !== '') || r.mg.some(v => v !== ''));
    return (
        <div
            className={`absolute z-50 left-1/2 -translate-x-1/2 w-56 bg-white rounded-md border border-[#D9D2C7] shadow-lg p-2.5 text-left animate-in fade-in ${align === 'top' ? 'top-full mt-2' : 'bottom-full mb-2'}`}
            style={{ pointerEvents: 'none' }}
        >
            <p className="text-[10px] font-black uppercase tracking-widest text-[#46523C] mb-1.5">
                Pieza {fdiLabel(n)} · 6 sitios
            </p>
            {!hasAny ? (
                <p className="text-[10px] text-[#8A7F74] italic">Sin datos de sondaje registrados</p>
            ) : (
                <table className="w-full text-[10px] leading-4">
                    <thead>
                        <tr className="text-[#8A7F74] font-black uppercase tracking-wider">
                            <th className="text-left font-black pr-1">Sitio</th>
                            <th className="text-center font-black">PD</th>
                            <th className="text-center font-black">MG</th>
                            <th className="text-center font-black" title="Sangrado al sondaje">BOP</th>
                            <th className="text-center font-black" title="Supuración">Sup</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(r => r.pd.map((_, idx) => (
                            <tr key={`${r.face}-${idx}`}>
                                <td className="pr-1 font-bold text-[#5E554E] whitespace-nowrap">
                                    {faceLabel[r.face]} {siteLabel[idx]}
                                </td>
                                <td className={`text-center font-bold ${severityClass(r.pd[idx])}`}>{formatSiteNum(r.pd[idx])}</td>
                                <td className="text-center font-bold text-[#5E554E]">{formatSiteNum(r.mg[idx])}</td>
                                <td className="text-center">
                                    {r.bop[idx]
                                        ? <span className="inline-block w-2 h-2 rounded-full bg-red-600" title="Sangrado" />
                                        : <span className="inline-block w-2 h-2 rounded-sm border border-[#D9D2C7]" />}
                                </td>
                                <td className="text-center">
                                    {r.pus[idx]
                                        ? <span className="inline-block w-2 h-2 rounded-sm bg-[#D9A86C]" title="Supuración" />
                                        : <span className="inline-block w-2 h-2 rounded-sm border border-[#D9D2C7]" />}
                                </td>
                            </tr>
                        )))}
                    </tbody>
                </table>
            )}
        </div>
    );
}

function PerioLineOverlay({ teeth, patient, face }) {
    // FIX: la versión anterior estiraba un viewBox angosto-y-alto hasta llenar
    // una fila ancha-y-baja (preserveAspectRatio="none"), lo que aplastaba los
    // círculos de severidad en elipses horizontales (las "rayitas" raras) y,
    // como no distinguía "sin dato" de "vale 0", dibujaba picos artificiales
    // conectando un diente con valor real con el vecino vacío. Ahora se mide
    // el ancho Y el alto reales en píxeles (sin estirar nada, se adapta solo
    // si la fila cambia de altura) y la línea se corta en cada tramo sin
    // datos, en vez de inventar un cero ahí.
    const wrapRef = React.useRef(null);
    const [dims, setDims] = React.useState({ w: 0, h: 0 });

    React.useEffect(() => {
        const el = wrapRef.current;
        if (!el) return;
        const update = () => setDims({ w: el.clientWidth, h: el.clientHeight });
        update();
        const ro = new ResizeObserver(update);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const { w: width, h: H } = dims;
    const BASELINE = H * 0.5;
    const SCALE = 2.6; // px por mm — con más alto disponible, algo más de margen que antes

    const runs = [];
    let current = [];
    if (width > 0 && H > 0) {
        const slot = width / teeth.length;
        teeth.forEach((n, i) => {
            const perio = getToothPerio(patient.clinical.perio, n);
            const mgArr = perio[`mg_${face}`] || ['', '', ''];
            const pdArr = perio[`pd_${face}`] || ['', '', ''];
            const { isUpper } = getDetailedAnatomy(n);
            [0, 1, 2].forEach(idx => {
                const mgRaw = mgArr[idx];
                const pdRaw = pdArr[idx];
                // El adaptador ya convirtió '', '-', null y undefined en ''.
                // Un 0 explícito sí es dato; no se rellena un sitio vacío con 0.
                const hasData = mgRaw !== '' || pdRaw !== '';
                if (!hasData) {
                    if (current.length) { runs.push(current); current = []; }
                    return;
                }
                const x = i * slot + (idx + 0.5) * (slot / 3);
                const mgVal = parseFloat(mgRaw) || 0;
                const pdVal = parseFloat(pdRaw) || 0;
                const yMG = isUpper ? BASELINE + mgVal * SCALE : BASELINE - mgVal * SCALE;
                const yPD = isUpper ? yMG - pdVal * SCALE : yMG + pdVal * SCALE;
                current.push({ x, yMG, yPD, pd: pdVal });
            });
        });
        if (current.length) runs.push(current);
    }

    return (
        <div ref={wrapRef} className="absolute inset-0 pointer-events-none" style={{ zIndex: 5 }}>
            {width > 0 && H > 0 && (
                <svg width={width} height={H} className="overflow-visible">
                    {runs.map((pts, ri) => {
                        if (pts.length < 2) return null; // un solo punto suelto: no hay línea que trazar, solo el marcador (abajo)
                        const pathMG = `M ${pts.map(p => `${p.x},${p.yMG}`).join(' L ')}`;
                        const pathPD = `M ${pts.map(p => `${p.x},${p.yPD}`).join(' L ')}`;
                        const pathFill = `M ${pts.map(p => `${p.x},${p.yMG}`).join(' L ')} L ${[...pts].reverse().map(p => `${p.x},${p.yPD}`).join(' L ')} Z`;
                        return (
                            <g key={ri}>
                                <path d={pathFill} fill="#ef4444" fillOpacity="0.10" />
                                <path d={pathMG} fill="none" stroke="#3b82f6" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                                <path d={pathPD} fill="none" stroke="#ef4444" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                            </g>
                        );
                    })}
                    {runs.flat().map((pt, idx) => {
                        const color = severityMarkerColor(pt.pd);
                        if (!color) return null;
                        return <circle key={idx} cx={pt.x} cy={pt.yPD} r="2.5" fill={color} stroke="#FFFFFF" strokeWidth="1" />;
                    })}
                </svg>
            )}
        </div>
    );
}

// ============================================================================
// FILAS: sitio (3 sub-celdas Distal/Centro/Mesial) vs. solo (1 celda x diente)
// ============================================================================
const SITE_ROWS = ['mg', 'pd', 'sangrado', 'supuracion', 'recesion'];
const isSiteRow = (rt) => SITE_ROWS.includes(rt);

const ROW_LABELS = {
    implante: 'Implante', movilidad: 'Movilidad', furca: 'Furca',
    sangrado: 'Sangrado', supuracion: 'Supuración',
    mg: 'Margen ging.', pd: 'Prof. sondaje', recesion: 'Recesión', nota: 'Nota',
};

function severityClass(v) {
    if (v === null || v === undefined || v === '') return 'text-[#241F1B]';
    const n = parseFloat(v);
    if (n >= 6) return 'text-red-600 font-extrabold';
    if (n >= 4) return 'text-[#9A6E2C] font-bold';
    return 'text-[#5F7A61]';
}

function isMissing(patient, n) {
    return getToothStatusFlags(patient, n).missing;
}

// ============================================================================
// CELDA DE DIENTE CON HOVER — muestra el diente y, al pasar el cursor, un
// popover con los 6 sitios de sondaje (PD/MG/BOP/Sup por sitio).
// ============================================================================
function ToothHoverCell({ n, patient, onToothClick, widthPct, hasImplant, missing, align, face }) {
    const [hover, setHover] = React.useState(false);
    const perio = getToothPerio(patient.clinical.perio, n);
    return (
        <div
            className={`relative flex ${align === 'top' ? 'items-end' : 'items-start'} justify-center transition-opacity ${hover ? 'opacity-100' : 'opacity-90'} cursor-pointer`}
            style={{ width: widthPct, height: '100%', zIndex: hover ? 60 : 10 }}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            onClick={() => onToothClick(n)}
        >
            {hover && !missing && <ToothSitePopover n={n} perio={perio} align={align} />}
            <div
                className="relative"
                style={{ width: 34, height: 68 }}
            >
                <ToothGraphic n={n} hasImplant={hasImplant} missing={missing} />
                {/* Indicador de sangrado (BOP) en la cara mostrada por esta fila */}
                {!missing && (perio[`bop_${face}`] || []).some(Boolean) && (
                    <span
                        className="absolute left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-red-600 border border-white"
                        style={align === 'top' ? { top: -3 } : { bottom: -3 }}
                        title="Sangrado al sondaje"
                    />
                )}
            </div>
        </div>
    );
}
function hasImplantStatus(patient, n) {
    return getToothStatusFlags(patient, n).implant;
}

// ============================================================================
// ESCRITURA DE DATOS — mismo shape que useVoiceAssistant.js (pd_v/pd_l,
// mg_v/mg_l, bop_v/bop_l, pus_v/pus_l, mobility, furcation) para que la
// edición manual y el dictado por voz sean 100% compatibles y nunca se pisen.
// ============================================================================
function updatePerio(patient, savePatientData, selectedPatientId, n, updateFn) {
    // El adaptador normaliza la pieza, copia los arrays, conserva todas las
    // claves desconocidas/legadas y sella schemaVersion. No se reemplaza la
    // pieza ni el resto del paciente.
    const nextPatient = updatePatientPerioTooth(patient, n, updateFn);
    savePatientData(selectedPatientId, nextPatient);
}

function toggleImplant(patient, savePatientData, selectedPatientId, n) {
    // Opera sobre clinical.teeth (no sobre perio); al agregar implant quita
    // 'missing' para no dejar nunca ['missing', 'implant'].
    savePatientData(selectedPatientId, toggleToothImplant(patient, n));
}

// --- Celda numérica editable (PD / MG) ---
function SiteNumberCell({ value, colorClass, bgClass = '', onCommit }) {
    const [local, setLocal] = React.useState(value ?? '');
    React.useEffect(() => { setLocal(value ?? ''); }, [value]);
    const commit = () => {
        if (local === (value ?? '')) return;
        if (local !== '' && !/^-?\d+$/.test(local)) { setLocal(value ?? ''); return; }
        onCommit(local);
    };
    return (
        <input
            type="text" inputMode="numeric"
            value={local}
            onChange={e => setLocal(e.target.value)}
            onBlur={commit}
            onKeyDown={e => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { setLocal(value ?? ''); e.target.blur(); } }}
            className={`block w-full text-center text-[10px] leading-[17px] font-bold bg-transparent outline-none focus:bg-white focus:ring-1 focus:ring-[#46523C] rounded-sm ${colorClass} ${bgClass}`}
            style={{ minWidth: 0 }}
        />
    );
}

function SiteToggleCell({ active, shape, onToggle, title }) {
    return (
        <button onClick={onToggle} title={title} className="w-full h-full flex items-center justify-center">
            {active
                ? <span className={`w-[6px] h-[6px] inline-block ${shape === 'circle' ? 'rounded-full bg-red-600' : 'rounded-sm bg-[#9A6E2C]'}`} />
                : <span className="w-[6px] h-[6px] inline-block rounded-sm border border-[#D9D2C7] opacity-50" />}
        </button>
    );
}

function siteCell(rowType, patient, n, face, idx, keyPrefix, onUpdateTooth) {
    const perio = getToothPerio(patient.clinical.perio, n);
    if (rowType === 'pd') {
        const raw = (perio[`pd_${face}`] || ['', '', ''])[idx];
        // Colores por profundidad (paleta boutique): >=6mm fondo rojo suave,
        // 4–5mm ámbar suave, sin dato fondo base. Mismo criterio que los
        // marcadores de severidad del gráfico.
        const pdNum = parseFloat(raw);
        const pdBg = (raw !== '' && raw !== undefined && raw !== '-' && !isNaN(pdNum))
            ? (pdNum >= 6 ? 'bg-red-100/80' : pdNum >= 4 ? 'bg-[#D9A86C]/25' : 'bg-[#5F7A61]/10')
            : '';
        return (
            <SiteNumberCell key={keyPrefix} value={raw} colorClass={severityClass(raw)} bgClass={pdBg}
                onCommit={(v) => onUpdateTooth(n, d => { const arr = [...(d[`pd_${face}`] || ['', '', ''])]; arr[idx] = v; return { ...d, [`pd_${face}`]: arr }; })}
            />
        );
    }
    if (rowType === 'mg') {
        const raw = (perio[`mg_${face}`] || ['', '', ''])[idx];
        return (
            <SiteNumberCell key={keyPrefix} value={raw} colorClass="text-[#241F1B]"
                onCommit={(v) => onUpdateTooth(n, d => { const arr = [...(d[`mg_${face}`] || ['', '', ''])]; arr[idx] = v; return { ...d, [`mg_${face}`]: arr }; })}
            />
        );
    }
    if (rowType === 'sangrado') {
        const v = (perio[`bop_${face}`] || [false, false, false])[idx];
        return (
            <SiteToggleCell key={keyPrefix} active={v} shape="circle" title="Sangrado al sondaje"
                onToggle={() => onUpdateTooth(n, d => {
                    const arr = [...(d[`bop_${face}`] || [false, false, false])];
                    // La base de edición conserva el crudo (p. ej. "0"/"1" de un
                    // dato viejo): alternamos sobre su lectura booleana, no sobre
                    // la verdad JS de un string (donde !"0" sería false).
                    arr[idx] = !parsePerioFlag(arr[idx]);
                    return { ...d, [`bop_${face}`]: arr };
                })}
            />
        );
    }
    if (rowType === 'recesion') {
        // Fila derivada de SOLO LECTURA (sin campo nuevo): MG negativo = margen
        // apical al CEJ, es decir recesión |MG|. Vacío ≠ 0: sin dato no se
        // muestra número y un MG 0 o positivo no es recesión.
        const raw = (perio[`mg_${face}`] || ['', '', ''])[idx];
        const num = parseFloat(raw);
        const rec = (raw !== '' && raw !== undefined && raw !== null && raw !== '-' && !isNaN(num) && num < 0) ? Math.abs(num) : null;
        const recClass = rec >= 5 ? 'text-red-600 font-extrabold' : rec >= 3 ? 'text-[#9A6E2C] font-bold' : 'text-[#5E554E] font-bold';
        return (
            <span title="Recesión: margen gingival apical al CEJ (MG negativo)" className={`text-[10px] ${rec ? recClass : 'text-[#D9D2C7]'}`}>{rec === null ? '·' : rec}</span>
        );
    }
    if (rowType === 'supuracion') {
        const v = (perio[`pus_${face}`] || [false, false, false])[idx];
        return (
            <SiteToggleCell key={keyPrefix} active={v} shape="square" title="Supuración"
                onToggle={() => onUpdateTooth(n, d => {
                    const arr = [...(d[`pus_${face}`] || [false, false, false])];
                    arr[idx] = !parsePerioFlag(arr[idx]);
                    return { ...d, [`pus_${face}`]: arr };
                })}
            />
        );
    }
    return null;
}

function soloCell(rowType, patient, n, onUpdateTooth, onToggleImplant) {
    const perio = getToothPerio(patient.clinical.perio, n);
    if (rowType === 'implante') {
        const active = hasImplantStatus(patient, n);
        return (
            <button onClick={() => onToggleImplant(n)} title="Implante" className="w-full h-full flex items-center justify-center">
                {active
                    ? <span className="w-[6px] h-[6px] rounded-full bg-[#46523C] inline-block" />
                    : <span className="w-[6px] h-[6px] rounded-full border border-[#D9D2C7] opacity-50 inline-block" />}
            </button>
        );
    }
    if (rowType === 'movilidad') {
        const v = perio.mobility || 0;
        return (
            <button onClick={() => onUpdateTooth(n, d => ({ ...d, mobility: v >= 3 ? 0 : v + 1 }))} title="Click para cambiar grado (0-3)" className="w-full h-full flex items-center justify-center text-[#241F1B]">
                {v}
            </button>
        );
    }
    if (rowType === 'furca') {
        // Furca POR GRADO (Hamp 1975, 0–3, por pieza): decisión del dueño,
        // fuentes en docs/RESEARCH-PERIO-E2.md §1. Ciclo 0→3→0 y color de la
        // paleta boutique por grado.
        const v = perio.furcation || 0;
        const color = furcationGradeColor(v);
        return (
            <button onClick={() => onUpdateTooth(n, d => ({ ...d, furcation: v >= 3 ? 0 : v + 1 }))} title={`${furcationGradeLabel(v)} — click para cambiar`} className="w-full h-full flex items-center justify-center">
                <span className="inline-flex items-center gap-1">
                    <span style={{
                        width: 0, height: 0, display: 'inline-block',
                        borderLeft: '5px solid transparent', borderRight: '5px solid transparent',
                        borderBottom: `8px solid ${color}`,
                    }} />
                    {v > 0 && <span className="text-[9px] font-black leading-none" style={{ color }}>{v}</span>}
                </span>
            </button>
        );
    }
    return null; // 'nota': sin campo de datos todavía — solo layout
}

// ============================================================================
// UN ARCO COMPLETO — UNA sola <table> con table-layout:fixed. Todo (números,
// filas de datos, dientes) vive en la misma tabla/colgroup para que las
// columnas SIEMPRE calcen entre sí, y para que el ancho nunca se dispare por
// el contenido (a diferencia de CSS grid con "1fr", una tabla fixed reparte
// el ancho de forma predecible sin importar qué haya adentro de cada celda).
// ============================================================================
export function PerioArchGrid({ teeth, patient, onToothClick, savePatientData, selectedPatientId, topFace, topRows, topLabel, bottomFace, bottomRows, bottomLabel }) {
    const onUpdateTooth = (n, updateFn) => updatePerio(patient, savePatientData, selectedPatientId, n, updateFn);
    const onToggleImplant = (n) => toggleImplant(patient, savePatientData, selectedPatientId, n);

    // Layout SEPA: encabezado por cuadrantes FDI (1-3 / 2-4 en adulto; 5/6 y
    // 8/7 en temporal). Se deriva de la decena del FDI, sin estado.
    const quadrantGroups = [];
    for (const n of teeth) {
        const q = Math.floor(Number(n) / 10);
        const last = quadrantGroups[quadrantGroups.length - 1];
        if (last && last.q === q) last.count += 1;
        else quadrantGroups.push({ q, count: 1 });
    }

    const dataRow = (rt, face) => (
        <tr key={rt}>
            <td className="h-[17px] text-right pr-1.5 text-[11px] font-bold text-[#5E554E] whitespace-nowrap align-middle bg-white sticky left-0">
                {ROW_LABELS[rt]}
            </td>
            {isSiteRow(rt)
                ? teeth.map(n => [0, 1, 2].map(idx => (
                    <td
                        key={`${rt}-${n}-${idx}`}
                        className={`h-[19px] p-0 text-center bg-[#EEF6EE] border-b border-[#EDE6DB] ${idx === 2 ? 'border-r border-r-[#C7BBA8]' : 'border-r border-r-[#EDE6DB]'}`}
                    >
                        {siteCell(rt, patient, n, face, idx, `${rt}-${n}-${idx}`, onUpdateTooth)}
                    </td>
                )))
                : teeth.map(n => (
                    <td
                        key={`${rt}-${n}`}
                        colSpan={3}
                        className="h-[19px] p-0 text-center bg-[#FBFAF8] border-b border-[#EDE6DB] border-r border-r-[#C7BBA8] text-[11px] font-bold"
                    >
                        {soloCell(rt, patient, n, onUpdateTooth, onToggleImplant)}
                    </td>
                ))}
        </tr>
    );

    const totalCols = 1 + teeth.length * 3;

    const toothPictureRow = (archLabel, teethList, face, align) => (
        <tr>
            <td colSpan={totalCols} className="p-0">
                <div className="flex items-end py-1">
                    <div className="text-right pr-1.5 text-[11px] font-black text-[#8b7d6f] self-center" style={{ width: '7%', flexShrink: 0 }}>{archLabel}</div>
                    {/* Regla calibrada 3-6-9 mm alineada con el gráfico de sondaje */}
                    <PerioRuler align={align} />
                    <div className="flex-1 relative" style={{ height: 78 }}>
                        <PerioLineOverlay teeth={teethList} patient={patient} face={face} />
                        <div className="absolute inset-0 flex justify-between">
                            {teethList.map(n => (
                                <ToothHoverCell
                                    key={n}
                                    n={n}
                                    patient={patient}
                                    onToothClick={onToothClick}
                                    widthPct={`${100 / teethList.length}%`}
                                    hasImplant={hasImplantStatus(patient, n)}
                                    missing={isMissing(patient, n)}
                                    align={align}
                                    face={face}
                                />
                            ))}
                        </div>
                    </div>
                </div>
            </td>
        </tr>
    );

    return (
        <table className="border-collapse" style={{ tableLayout: 'fixed', width: '100%', minWidth: 1020 }}>
            <colgroup>
                <col style={{ width: '7%' }} />
                {teeth.map(n => [0, 1, 2].map(i => <col key={`${n}-${i}`} style={{ width: `${93 / (teeth.length * 3)}%` }} />))}
            </colgroup>
            <tbody>
                <tr>
                    <td className="bg-white sticky left-0" />
                    {quadrantGroups.map((g) => (
                        <td key={`q-${g.q}`} colSpan={g.count * 3} className="h-4 text-center text-[9px] font-black uppercase tracking-[0.25em] text-[#8A7F74] border-r border-r-[#C7BBA8]">
                            Cuadrante {g.q}
                        </td>
                    ))}
                </tr>
                <tr>
                    <td className="bg-white sticky left-0" />
                    {teeth.map(n => (
                        <td key={n} colSpan={3} className="h-4 text-center text-[11px] font-black text-[#46523C] border-r border-r-[#C7BBA8]">
                            {fdiLabel(n)}
                        </td>
                    ))}
                </tr>
                {topRows.map(rt => dataRow(rt, topFace))}
                {toothPictureRow(topLabel, teeth, topFace, 'top')}
                <tr>
                    <td className="p-0 bg-white sticky left-0" />
                    <td colSpan={teeth.length * 3} className="p-0"><div className="h-[2px] bg-[#D4536E] opacity-40" /></td>
                </tr>
                {toothPictureRow(bottomLabel, teeth, bottomFace, 'bottom')}
                {bottomRows.map(rt => dataRow(rt, bottomFace))}
            </tbody>
        </table>
    );
}

// ============================================================================
// PANEL DE RESUMEN PERIO — jerarquía visual clara: BOP % primero (riesgo),
// luego bolsas ≥4mm y O'Leary. Reusa getPerioStats() + el conteo de bolsas
// profundas por sitio (mismo criterio ≥4mm de los marcadores del gráfico).
// ============================================================================
export function PerioSummaryPanel({ stats, patient, teeth }) {
    let bolsas = 0, sitios = 0;
    (teeth || []).forEach(t => {
        if (isMissing(patient, t)) return;
        const perio = getToothPerio(patient.clinical.perio, t);
        [...(perio.pd_v || []), ...(perio.pd_l || [])].forEach(v => {
            if (v !== '' && v !== undefined && v !== '-') sitios++;
            if (parseFloat(v) >= 4) bolsas++;
        });
    });
    const bolsasPct = sitios > 0 ? Math.round((bolsas / sitios) * 100) : 0;
    // E2: BOP y O'Leary se recalculan aquí con los denominadores con fuente
    // (sitios sondados y 4 superficies por pieza presente); si `patient` no
    // está disponible se cae a los stats heredados.
    const bopStats = patient ? computeBopStats(patient, teeth || []) : null;
    const bopPct = bopStats ? bopStats.pct : (stats?.bop ?? 0);
    const bopBand = bopRiskBand(bopPct);
    const oLeary = stats?.plaque ?? 0;
    const oLearyBand = olearyRiskBand(oLeary);

    const bolsasColor = bolsas === 0 ? 'text-[#5F7A61]' : bolsasPct <= 15 ? 'text-[#9A6E2C]' : 'text-red-600';
    const olearyColor = oLearyBand === 'excelente' ? 'text-[#5F7A61]' : oLearyBand === 'aceptable' ? 'text-[#9A6E2C]' : 'text-red-600';
    const bopColorClass = bopBand === 'bajo' ? 'text-[#5F7A61]' : bopBand === 'moderado' ? 'text-[#9A6E2C]' : 'text-red-600';
    const bopBarClass = bopBand === 'bajo' ? 'bg-[#5F7A61]' : bopBand === 'moderado' ? 'bg-[#D9A86C]' : 'bg-red-500';

    return (
        <div className="flex flex-col items-stretch gap-3 bg-[#FBFAF8] border border-[#D9D2C7]/60 rounded-md p-4 shadow-sm">
            {/* 1) BOP %: indicador principal de actividad inflamatoria.
                Denominador con fuente: sitios sondados (Lang & Tonetti 2003). */}
            <div className="flex items-center justify-between gap-4">
                <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-[#5E554E]">Sangrado (BOP)</p>
                    <p className="text-[10px] text-[#8A7F74] font-bold">
                        {bopStats ? `${bopStats.bleeding}/${bopStats.probed} sitios sondados · ` : ''}{'<'}10% bajo · 10–25% moderado · {'>'}25% alto
                    </p>
                </div>
                <p className={`text-3xl font-black ${bopColorClass}`}>
                    {bopPct}%
                </p>
            </div>
            <div className="w-full h-1.5 bg-[#EDE6DB] rounded-full overflow-hidden">
                <div
                    className={`h-full rounded-full ${bopBarClass}`}
                    style={{ width: `${Math.min(100, bopPct)}%` }}
                />
            </div>

            {/* 2) Bolsas ≥4mm y 3) O'Leary: indicadores secundarios */}
            <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="bg-white border border-[#D9D2C7]/60 rounded-md p-3 text-center">
                    <p className="text-[10px] font-black uppercase tracking-widest text-[#5E554E]">Bolsas ≥ 4 mm</p>
                    <p className={`text-2xl font-black mt-1 ${bolsasColor}`}>{bolsas}</p>
                    <p className="text-[10px] text-[#8A7F74] font-bold">{bolsasPct}% de {sitios} sitios sondados</p>
                </div>
                <div className="bg-white border border-[#D9D2C7]/60 rounded-md p-3 text-center">
                    <p className="text-[10px] font-black uppercase tracking-widest text-[#5E554E]">O'Leary</p>
                    <p className={`text-2xl font-black mt-1 ${olearyColor}`}>{oLeary}%</p>
                    <p className="text-[10px] text-[#8A7F74] font-bold">Índice de placa</p>
                </div>
            </div>
        </div>
    );
}
