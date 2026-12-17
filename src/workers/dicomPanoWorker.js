/**
 * dicomPanoWorker.js — V4: muestreo volumétrico oblicuo fuera del hilo principal.
 * Recibe una copia CUANTIZADA a 8 bits del volumen (quantizeVolume, V2) para no
 * duplicar los ~250 MB del Float32Array HU; de-quantiza cada muestra a HU
 * (resolución ~16 HU con el rango completo, suficiente para umbral de hueso y
 * display; la medición HU exacta sigue disponible en el MPR principal).
 */
import { suggestCurveColumns, sampleOblique, sampleStrip, quantizeVolume } from '../utils/dicomCore.js';

let g = null; // { grid, dims, spacing, huMin, huMax }

self.onmessage = (e) => {
    const msg = e.data;
    if (!msg || typeof msg !== 'object') return;
    const { type, id } = msg;
    try {
        if (type === 'init') {
            g = { grid: msg.grid, dims: msg.dims, spacing: msg.spacing, huMin: msg.huMin, huMax: msg.huMax };
            self.postMessage({ type: 'ready' });
            return;
        }
        if (!g) throw new Error('worker sin volumen');
        const deq = (v) => (v / 255) * (g.huMax - g.huMin) + g.huMin;

        if (type === 'suggest') {
            const thQ = ((msg.threshold ?? 350) - g.huMin) / (g.huMax - g.huMin) * 255;
            const cands = suggestCurveColumns(g.grid, g.dims, {
                threshold: thQ, z0: msg.z0, z1: msg.z1, zStep: msg.zStep, minWeight: ((msg.minWeight ?? 0) - g.huMin) / (g.huMax - g.huMin) * 255,
            });
            self.postMessage({ type: 'result', id, kind: 'suggest', cands }, [cands.buffer]);
            return;
        }
        if (type === 'section') {
            const r = sampleOblique(g.grid, g.dims, g.spacing, { ...msg.o, outside: 0 });
            for (let i = 0; i < r.data.length; i++) r.data[i] = deq(r.data[i]);
            self.postMessage({ type: 'result', id, kind: 'section', w: r.w, h: r.h, stepMm: r.stepMm, data: r.data }, [r.data.buffer]);
            return;
        }
        if (type === 'strip') {
            const r = sampleStrip(g.grid, g.dims, g.spacing, { ...msg.o, outside: 0 });
            for (let i = 0; i < r.data.length; i++) r.data[i] = deq(r.data[i]);
            self.postMessage({ type: 'result', id, kind: 'strip', w: r.w, h: r.h, stepMm: r.stepMm, data: r.data }, [r.data.buffer]);
            return;
        }
    } catch (err) {
        self.postMessage({ type: 'error', id, kind: type, message: String(err?.message || err) });
    }
};

// quantizeVolume se importa para paridad con el hilo principal (misma función)
void quantizeVolume;
