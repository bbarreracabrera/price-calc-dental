/**
 * PanoCrossPanel (V4) — panel dedicado de cross-sections perpendiculares a la
 * curva panorámica: canvas 2D con la sección oblicua (ventana HU del visor),
 * navegación por la curva (slider + flechas, paso fijo 5 mm) y medición por
 * corte (2 clicks, mm reales sobre la grilla del corte). La advertencia HU es
 * texto fijo de la UI: los HU de CBCT no son densidad absoluta.
 */
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { ChevronLeft, ChevronRight, Layers } from 'lucide-react';
import { applyWindowLUT } from '../utils/dicomCore';

const MEASURE = '#7FC8A9';

export default function PanoCrossPanel({ section, index, maxIndex, posMm, wc, ww, invert, onIndex }) {
    const canvasRef = useRef(null);
    const viewRef = useRef(null); // { scale, ox, oy, w, h }
    const [measures, setMeasures] = useState([]); // { a, b, mm, idx } (idx = corte)
    const [pending, setPending] = useState(null); // { p, idx }

    // --- Dibujo ---
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth || 200;
        const h = canvas.clientHeight || 200;
        if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, w, h);
        if (!section?.data?.length) {
            ctx.fillStyle = 'rgba(217,210,199,0.4)';
            ctx.font = 'bold 10px ui-sans-serif, system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('CALCULANDO CORTE...', w / 2, h / 2);
            viewRef.current = null;
            return;
        }
        const { w: gw, h: gh, data, stepMm } = section;
        const off = document.createElement('canvas');
        off.width = gw; off.height = gh;
        const img = off.getContext('2d').createImageData(gw, gh);
        applyWindowLUT(data, gw * gh, img.data, wc, ww, invert);
        off.getContext('2d').putImageData(img, 0, 0);

        const fit = Math.min(w / gw, h / gh);
        const dw = gw * fit, dh = gh * fit;
        const dx = (w - dw) / 2, dy = (h - dh) / 2;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(off, dx, dy, dw, dh);
        viewRef.current = { scale: fit, ox: dx, oy: dy, w, h, gw, gh, stepMm };

        // escala mm (barra inferior)
        ctx.strokeStyle = 'rgba(217,210,199,0.5)';
        ctx.lineWidth = 1;
        const barMm = 10;
        const barPx = barMm / stepMm * fit;
        ctx.beginPath(); ctx.moveTo(10, h - 12); ctx.lineTo(10 + barPx, h - 12); ctx.stroke();
        ctx.fillStyle = 'rgba(217,210,199,0.7)';
        ctx.font = 'bold 9px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('10 mm', 10, h - 16);

        // mediciones (mm reales: grilla cuadrada stepMm)
        const X = (c) => dx + (c + 0.5) * fit;
        const drawM = (m, live) => {
            ctx.strokeStyle = MEASURE; ctx.fillStyle = MEASURE; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(X(m.a[0]), X(m.a[1])); ctx.lineTo(X(m.b ? m.b[0] : m.cur[0]), X(m.b ? m.b[1] : m.cur[1])); ctx.stroke();
            for (const p of [m.a, m.b || m.cur]) { ctx.beginPath(); ctx.arc(X(p[0]), X(p[1]), 3, 0, Math.PI * 2); ctx.fill(); }
            if (m.b) {
                const mx = (X(m.a[0]) + X(m.b[0])) / 2, my = (X(m.a[1]) + X(m.b[1])) / 2;
                const label = `${m.mm.toFixed(1)} mm`;
                ctx.font = 'bold 11px ui-sans-serif, system-ui, sans-serif';
                const tw = ctx.measureText(label).width + 8;
                ctx.fillStyle = 'rgba(11,10,9,0.85)';
                ctx.fillRect(mx - tw / 2, my - 20, tw, 15);
                ctx.fillStyle = MEASURE;
                ctx.fillText(label, mx - tw / 2 + 4, my - 8);
            } else if (live) {
                ctx.font = 'bold 10px ui-sans-serif, system-ui, sans-serif';
                ctx.fillText('click en el segundo punto…', 10, 14);
            }
        };
        for (const m of measures) if (m.idx === index) drawM(m, false);
        if (pending && pending.idx === index) drawM({ a: pending.p, cur: pending.p }, true);
    }, [section, wc, ww, invert, measures, pending, index]);

    const onClick = useCallback((e) => {
        const view = viewRef.current;
        const canvas = canvasRef.current;
        if (!view || !section?.data?.length) return;
        const rect = canvas.getBoundingClientRect();
        const c = [
            (e.clientX - rect.left - view.ox) / view.scale - 0.5,
            (e.clientY - rect.top - view.oy) / view.scale - 0.5,
        ];
        if (c[0] < -1 || c[1] < -1 || c[0] > view.gw || c[1] > view.gh) return;
        if (pending && pending.idx !== index) { setPending(null); return; } // cambió el corte
        if (pending) {
            const mm = Math.hypot(c[0] - pending.p[0], c[1] - pending.p[1]) * view.stepMm;
            setMeasures((ms) => [...ms, { a: pending.p, b: c, mm, idx: index }]);
            setPending(null);
        } else {
            setPending({ p: c, idx: index });
        }
    }, [pending, section, index]);

    return (
        <div className="h-[230px] shrink-0 border-t border-[#3a332e] bg-[#1B1714] flex min-h-0">
            <div className="flex-1 min-w-0 relative">
                <canvas ref={canvasRef} onClick={onClick} className="absolute inset-0 w-full h-full cursor-crosshair" style={{ touchAction: 'none' }} />
                <div className="absolute top-1.5 left-2 pointer-events-none select-none">
                    <span className="text-[10px] font-black uppercase tracking-widest text-[#D3A9A0]/90">Cross-section</span>
                    {section?.data?.length && (
                        <span className="text-[10px] font-bold text-white/50 ml-2">{posMm.toFixed(0)} mm a lo largo de la curva</span>
                    )}
                </div>
                <div className="absolute bottom-1.5 left-2 pointer-events-none select-none text-[9px] font-bold text-[#E8C468]/80 uppercase tracking-widest">
                    HU orientativo, no diagnóstico (CBCT)
                </div>
            </div>
            <div className="w-44 shrink-0 border-l border-[#3a332e] p-2 flex flex-col gap-1.5">
                <div className="flex items-center gap-1.5 text-[#D3A9A0]">
                    <Layers size={12} />
                    <span className="text-[10px] font-black uppercase tracking-widest">Corte {index + 1}/{maxIndex + 1}</span>
                </div>
                <div className="flex items-center gap-1">
                    <button
                        onClick={() => onIndex(Math.max(0, index - 1))}
                        disabled={index <= 0}
                        className="p-1 rounded-[3px] text-[#D9D2C7]/70 hover:text-white hover:bg-white/10 disabled:opacity-30"
                        aria-label="Corte anterior"
                    >
                        <ChevronLeft size={14} />
                    </button>
                    <input
                        type="range" min={0} max={Math.max(0, maxIndex)} value={Math.min(index, maxIndex)}
                        onChange={(e) => onIndex(parseInt(e.target.value, 10))}
                        className="flex-1 accent-[#D3A9A0] h-1"
                    />
                    <button
                        onClick={() => onIndex(Math.min(maxIndex, index + 1))}
                        disabled={index >= maxIndex}
                        className="p-1 rounded-[3px] text-[#D9D2C7]/70 hover:text-white hover:bg-white/10 disabled:opacity-30"
                        aria-label="Corte siguiente"
                    >
                        <ChevronRight size={14} />
                    </button>
                </div>
                {measures.length > 0 && (
                    <div className="space-y-0.5 overflow-y-auto text-[10px] font-bold text-[#7FC8A9] flex-1">
                        {measures.slice().reverse().map((m, i) => (<p key={i}>{m.mm.toFixed(2)} mm</p>))}
                    </div>
                )}
                {measures.length > 0 && (
                    <button onClick={() => setMeasures([])} className="px-1.5 py-0.5 rounded-[3px] text-[9px] font-black uppercase tracking-widest text-[#7FC8A9]/80 hover:text-[#7FC8A9] hover:bg-white/10 self-start">
                        Borrar med.
                    </button>
                )}
                <p className="text-[9px] font-bold text-[#D9D2C7]/40 uppercase tracking-wider leading-relaxed">
                    Click ×2: medir en el corte
                </p>
            </div>
        </div>
    );
}
