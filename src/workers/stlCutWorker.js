/**
 * stlCutWorker.js — V3 CUT VIEW
 * Web Worker dedicado a la intersección malla-plano del visor STL, para no
 * bloquear el hilo principal en mallas grandes (el corte se recalcula en cada
 * arrastre del gizmo).
 *
 * Mensaje 1: { type: 'init', triangles: Float32Array, count }  (buffer transferido;
 *            el worker lo conserva para todos los cortes posteriores)
 * Mensaje N: { type: 'cut', point, normal, thickness } -> responde
 *            { main: Float32Array, band: Float32Array|null, bandOffset }
 *            main  = sección por el plano (point, normal)
 *            band  = sección por el plano paralelo desplazado thickness*normal
 *                    (zona sombreada del espesor; null si thickness <= 0)
 */
import { sliceMesh } from '../utils/stlCore.js';

let mesh = null; // { triangles, count }

self.onmessage = (e) => {
    const msg = e.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'init') {
        mesh = { triangles: msg.triangles, count: msg.count };
        self.postMessage({ type: 'ready', id: msg.id });
        return;
    }
    if (msg.type === 'cut' && mesh) {
        const { point, normal, thickness = 0, id } = msg;
        try {
            const main = sliceMesh(mesh.triangles, mesh.count, point, normal);
            let band = null;
            if (thickness > 1e-6) {
                band = sliceMesh(
                    mesh.triangles, mesh.count,
                    [point[0] + normal[0] * thickness, point[1] + normal[1] * thickness, point[2] + normal[2] * thickness],
                    normal,
                );
            }
            const transfer = [main.buffer];
            if (band) transfer.push(band.buffer);
            self.postMessage({ type: 'result', id, main, band, bandOffset: thickness }, transfer);
        } catch (err) {
            self.postMessage({ type: 'error', id, message: String(err?.message || err) });
        }
    }
};
