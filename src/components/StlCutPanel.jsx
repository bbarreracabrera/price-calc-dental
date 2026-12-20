/**
 * StlCutPanel (V3) — vista 2D del corte: contorno de la sección dibujado en
 * canvas 2D a partir de los segmentos que devuelve el Worker (ya proyectados al
 * plano en mm). Zona sombreada = sección del plano paralelo (espesor); medición
 * sobre la línea de intersección con snap a vértices (±12 px).
 */
import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { stitchSegments } from '../utils/stlCore';

const INK = '#D3A9A0';
const MEASURE = '#7FC8A9';
const EMPTY = [];

export default function StlCutPanel({ result, thickness, onThickness, onClose, scopeNote }) {
    const canvasRef = useRef(null);
    const [measures, setMeasures] = useState([]); // { a:[u,v], b:[u,v], mm, snapped }
    const [pending, setPending] = useState(null); // [u,v]
    const viewRef = useRef(null); // { scale, ox, oy, w, h }

    // Contornos: segmentos -> polilíneas (para trazar, rellenar y snapear)
    const mainLines = useMemo(() => (result?.main2d ? stitchSegments(result.main2d) : []), [result]);
    const bandLines = useMemo(() => (result?.band2d ? stitchSegments(result.band2d) : []), [result]);
    const snapPoints = result?.main2d ? result.main2d : EMPTY;

    // --- Dibujo ---
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth || 320;
        const h = canvas.clientHeight || 400;
        if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#161311';
        ctx.fillRect(0, 0, w, h);

        if (!result || !result.main2d?.length) {
            ctx.fillStyle = 'rgba(217,210,199,0.4)';
            ctx.font = 'bold 10px ui-sans-serif, system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(result ? 'EL PLANO NO CRUZA LA MALLA' : 'CALCULANDO SECCIÓN...', w / 2, h / 2);
            viewRef.current = null;
            return;
        }

        // encuadre: bounds de main + band con margen
        let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
        const acc = [result.main2d, result.band2d].filter(Boolean);
        for (const segs of acc) {
            for (let i = 0; i < segs.length; i += 2) {
                if (segs[i] < minU) minU = segs[i]; if (segs[i] > maxU) maxU = segs[i];
                if (segs[i + 1] < minV) minV = segs[i + 1]; if (segs[i + 1] > maxV) maxV = segs[i + 1];
            }
        }
        const du = Math.max(1e-3, maxU - minU), dv = Math.max(1e-3, maxV - minV);
        const margin = 24;
        const scale = Math.min((w - margin * 2) / du, (h - margin * 2) / dv);
        const ox = (w - du * scale) / 2 - minU * scale;
        const oy = h - (h - dv * scale) / 2 + minV * scale; // v hacia arriba
        viewRef.current = { scale, ox, oy, w, h };
        const X = (u) => ox + u * scale;
        const Y = (v) => oy - v * scale;

        // grid 10 mm (hairline)
        const step = 10;
        const u0 = Math.ceil((minU - 2) / step) * step;
        ctx.strokeStyle = 'rgba(217,210,199,0.07)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let u = u0; u <= maxU + 2; u += step) { ctx.moveTo(X(u), 0); ctx.lineTo(X(u), h); }
        for (let v = Math.ceil((minV - 2) / step) * step; v <= maxV + 2; v += step) { ctx.moveTo(0, Y(v)); ctx.lineTo(w, Y(v)); }
        ctx.stroke();

        // zona sombreada: contorno del plano paralelo (espesor)
        if (thickness > 0 && bandLines.length) {
            ctx.fillStyle = 'rgba(211,169,160,0.13)';
            for (const line of bandLines) {
                if (line.length < 6) continue;
                ctx.beginPath();
                ctx.moveTo(X(line[0]), Y(line[1]));
                for (let i = 2; i < line.length; i += 2) ctx.lineTo(X(line[i]), Y(line[i + 1]));
                ctx.closePath();
                ctx.fill();
            }
            ctx.strokeStyle = 'rgba(211,169,160,0.45)';
            ctx.setLineDash([5, 4]);
            ctx.lineWidth = 1;
            for (const line of bandLines) {
                ctx.beginPath();
                ctx.moveTo(X(line[0]), Y(line[1]));
                for (let i = 2; i < line.length; i += 2) ctx.lineTo(X(line[i]), Y(line[i + 1]));
                ctx.stroke();
            }
            ctx.setLineDash([]);
        }

        // sección principal: hairline tinta
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.5;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        for (const line of mainLines) {
            if (line.length < 4) continue;
            ctx.beginPath();
            ctx.moveTo(X(line[0]), Y(line[1]));
            for (let i = 2; i < line.length; i += 2) ctx.lineTo(X(line[i]), Y(line[i + 1]));
            ctx.stroke();
        }

        // mediciones
        ctx.font = 'bold 12px ui-sans-serif, system-ui, sans-serif';
        const drawMeasure = (m, live) => {
            ctx.strokeStyle = MEASURE;
            ctx.fillStyle = MEASURE;
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(X(m.a[0]), Y(m.a[1])); ctx.lineTo(X(m.b ? m.b[0] : m.cur[0]), Y(m.b ? m.b[1] : m.cur[1])); ctx.stroke();
            for (const p of [m.a, m.b || m.cur]) {
                ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 3.5, 0, Math.PI * 2); ctx.fill();
            }
            if (m.b) {
                const mx = (X(m.a[0]) + X(m.b[0])) / 2, my = (Y(m.a[1]) + Y(m.b[1])) / 2;
                const label = `${m.mm.toFixed(1)} mm${m.snapped ? ' ·snap' : ''}`;
                const tw = ctx.measureText(label).width + 10;
                ctx.fillStyle = 'rgba(11,10,9,0.85)';
                ctx.fillRect(mx - tw / 2, my - 22, tw, 17);
                ctx.fillStyle = MEASURE;
                ctx.fillText(label, mx - tw / 2 + 5, my - 9);
            } else if (live) {
                ctx.fillStyle = 'rgba(127,200,169,0.8)';
                ctx.fillText('click en el segundo punto…', 10, 16);
            }
        };
        for (const m of measures) drawMeasure(m, false);
        if (pending) drawMeasure({ a: pending, cur: pending }, true);
    }, [result, thickness, measures, pending, mainLines, bandLines]);

    // --- Interacción: medir con snap ---
    const toPlane = useCallback((e) => {
        const view = viewRef.current;
        const canvas = canvasRef.current;
        if (!view || !canvas) return null;
        const rect = canvas.getBoundingClientRect();
        const px = e.clientX - rect.left, py = e.clientY - rect.top;
        let u = (px - view.ox) / view.scale;
        let v = (view.oy - py) / view.scale;
        // snap al vértice más cercano de la sección dentro de 12 px
        let best = null, bestD = 12 / view.scale;
        for (let i = 0; i + 1 < snapPoints.length; i += 2) {
            const d = Math.hypot(snapPoints[i] - u, snapPoints[i + 1] - v);
            if (d < bestD) { bestD = d; best = [snapPoints[i], snapPoints[i + 1]]; }
        }
        return best || [u, v];
    }, [snapPoints]);

    const onClick = useCallback((e) => {
        if (!result || !result.main2d?.length) return;
        const p = toPlane(e);
        if (!p) return;
        if (pending) {
            const mm = Math.hypot(p[0] - pending[0], p[1] - pending[1]);
            setMeasures((ms) => [...ms, { a: pending, b: p, mm, snapped: Number.isFinite(mm) }]);
            setPending(null);
        } else {
            setPending(p);
        }
    }, [pending, result, toPlane]);

    return (
        <div className="w-[340px] xl:w-[400px] shrink-0 border-l border-[#3a332e] bg-[#1B1714] flex flex-col min-h-0">
            <div className="flex items-center gap-2 px-3 py-2 border-b border-[#3a332e] shrink-0">
                <span className="text-[10px] font-black uppercase tracking-widest text-[#D3A9A0]">Sección 2D</span>
                <span className="text-[9px] font-bold uppercase tracking-widest text-[#D9D2C7]/40">plano libre</span>
                <button
                    onClick={onClose}
                    className="ml-auto px-2 py-0.5 rounded-[3px] text-[9px] font-black uppercase tracking-widest text-[#D9D2C7]/60 hover:text-white hover:bg-white/10"
                >
                    Cerrar
                </button>
            </div>
            {scopeNote && (
                <p className="px-3 py-1.5 border-b border-[#3a332e] text-[9px] font-bold leading-relaxed text-[#D9D2C7]/50">
                    {scopeNote}
                </p>
            )}
            <div className="px-3 py-2 border-b border-[#3a332e] flex items-center gap-2 shrink-0">
                <span className="text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/60 shrink-0">Espesor</span>
                <input
                    type="range" min={0} max={20} step={0.5}
                    value={thickness}
                    onChange={(e) => onThickness(parseFloat(e.target.value))}
                    className="flex-1 accent-[#D3A9A0] h-1"
                />
                <span className="text-[10px] font-bold text-[#D9D2C7]/80 tabular-nums w-12 text-right">{thickness.toFixed(1)} mm</span>
            </div>
            <canvas
                ref={canvasRef}
                onClick={onClick}
                className="flex-1 min-h-0 w-full cursor-crosshair"
                style={{ touchAction: 'none' }}
            />
            <div className="px-3 py-2 border-t border-[#3a332e] shrink-0 space-y-1">
                {measures.length > 0 && (
                    <div className="flex items-center justify-between">
                        <span className="text-[9px] font-black uppercase tracking-widest text-[#D9D2C7]/40">Mediciones</span>
                        <button
                            onClick={() => setMeasures([])}
                            className="px-1.5 py-0.5 rounded-[3px] text-[9px] font-black uppercase tracking-widest text-[#7FC8A9]/80 hover:text-[#7FC8A9] hover:bg-white/10"
                        >
                            Borrar
                        </button>
                    </div>
                )}
                <div className="space-y-0.5 max-h-24 overflow-y-auto">
                    {measures.slice().reverse().map((m, i) => (
                        <p key={i} className="text-[10px] font-bold text-[#7FC8A9]">
                            {m.mm.toFixed(2)} mm{m.snapped ? ' (snap)' : ''}
                        </p>
                    ))}
                </div>
                <p className="text-[9px] font-bold text-[#D9D2C7]/40 uppercase tracking-wider leading-relaxed">
                    Click ×2: medir (snap a vértice ±12 px)
                </p>
            </div>
        </div>
    );
}
