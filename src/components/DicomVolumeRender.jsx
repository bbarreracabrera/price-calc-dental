/**
 * DicomVolumeRender (V2) — DVR/MIP 3D del CBCT con three.js.
 * Volumen HU cuantizado a Uint8 como Data3DTexture (WebGL2) + raymarching en
 * shader (MIP, DVR hueso/tejido blando, isosuperficie por umbral HU). Sin
 * WebGL2 muestra aviso y no rompe el MPR (el modal solo monta este componente
 * cuando el usuario entra al tab 3D).
 */
import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { quantizeVolume } from '../utils/dicomCore';

const MODES = [
    { id: 'mip', label: 'MIP' },
    { id: 'bone', label: 'Hueso (DVR)' },
    { id: 'soft', label: 'Tejido blando (DVR)' },
    { id: 'iso', label: 'Umbral HU' },
];

const VERT = /* glsl */`
varying vec3 vPos;
void main() {
    vPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */`
precision highp float;
precision highp sampler3D;
uniform sampler3D uVol;
uniform int uMode;       // 0 MIP | 1 DVR | 2 ISO
uniform float uIso;      // umbral HU normalizado 0..1
uniform float uOpacity;  // ganancia de opacidad DVR
uniform vec3 uColor;
uniform vec3 uCamObj;    // cámara en espacio objeto
varying vec3 vPos;

bool intersectBox(vec3 ro, vec3 rd, out float t0, out float t1) {
    vec3 inv = 1.0 / rd;
    vec3 tA = (vec3(-0.5) - ro) * inv;
    vec3 tB = (vec3(0.5) - ro) * inv;
    vec3 tmin = min(tA, tB), tmax = max(tA, tB);
    t0 = max(max(tmin.x, tmin.y), tmin.z);
    t1 = min(min(tmax.x, tmax.y), tmax.z);
    return t1 >= max(t0, 0.0);
}

// gradiente central-difference para sombreado simple en DVR/ISO
vec3 gradient(vec3 p) {
    float e = 0.01;
    vec2 eps = vec2(e, 0.0);
    float c = texture(uVol, p).r;
    return vec3(
        texture(uVol, p + eps.xyy).r - texture(uVol, p - eps.xyy).r,
        texture(uVol, p + eps.yxy).r - texture(uVol, p - eps.yxy).r,
        texture(uVol, p + eps.yyx).r - texture(uVol, p - eps.yyx).r
    ) / (2.0 * e) + vec3(0.0001);
}

void main() {
    vec3 ro = uCamObj + 0.5;
    vec3 rd = normalize(vPos + 0.5 - ro);
    float t0, t1;
    if (!intersectBox(ro, rd, t0, t1)) discard;
    t0 = max(t0, 0.0);
    const int STEPS = 300;
    float dt = (t1 - t0) / float(STEPS);
    vec3 acc = vec3(0.0);
    float accA = 0.0;
    float best = 0.0;
    for (int i = 0; i < STEPS; i++) {
        vec3 p = ro + rd * (t0 + (float(i) + 0.5) * dt);
        float s = texture(uVol, p).r;
        if (uMode == 0) { // MIP
            best = max(best, s);
        } else if (uMode == 2) { // isosuperficie
            if (s >= uIso) {
                vec3 g = normalize(gradient(p));
                float light = clamp(dot(g, normalize(uCamObj - (p - 0.5) * 1.0)), 0.35, 1.0);
                acc = uColor * (0.45 + 0.55 * light);
                accA = 1.0;
                break;
            }
        } else { // DVR con transfer por preset (umbral suave + ganancia)
            float w = smoothstep(uIso, uIso + 0.18, s) * uOpacity;
            if (w > 0.0) {
                vec3 g = normalize(gradient(p) + vec3(0.0001));
                float light = clamp(dot(-g, normalize(rd)), 0.25, 1.0);
                vec3 col = mix(vec3(0.25, 0.22, 0.2), uColor, light);
                acc += (1.0 - accA) * col * w;
                accA += (1.0 - accA) * w;
                if (accA > 0.985) break;
            }
        }
    }
    if (uMode == 0) {
        if (best <= 0.001) discard;
        acc = uColor * (0.35 + 0.65 * best);
        accA = 1.0;
    }
    if (accA <= 0.001) discard;
    gl_FragColor = vec4(acc, accA);
}`;

export default function DicomVolumeRender({ built, onClose3d }) {
    const wrapRef = useRef(null);
    const stateRef = useRef({});
    const [mode, setMode] = useState('mip');
    const [isoHu, setIsoHu] = useState(350);
    const [opacity, setOpacity] = useState(0.35);
    const [glError, setGlError] = useState(false);
    const [glReason, setGlReason] = useState(''); // 'no-webgl2' | 'too-large'

    useEffect(() => {
        if (!built?.ok || !wrapRef.current) return;
        let disposed = false;
        const { dims, spacing } = built;
        try {
            const renderer = new THREE.WebGLRenderer({ antialias: true });
            if (!renderer.capabilities.isWebGL2) {
                try { renderer.dispose(); } catch { /* noop */ }
                throw new Error('no-webgl2');
            }
            // La textura 3D suele limitarse a 2048 por eje: avisar antes de
            // reservar la copia cuantizada (1 byte/vóxel) si el volumen no cabe.
            const max3d = Number(renderer.capabilities.max3DTextureSize) || 2048;
            if (dims.x > max3d || dims.y > max3d || dims.z > max3d) {
                try { renderer.dispose(); } catch { /* noop */ }
                throw new Error('too-large-3d');
            }
            // Copia cuantizada a 8 bits: se crea solo aquí (tras confirmar WebGL2
            // y que la textura cabe) y se libera al desmontar el visor 3D.
            const texData = quantizeVolume(built.volume, built.huMin ?? -1000, built.huMax ?? 3095);
            renderer.setClearColor(0x161311, 1);
            const el = renderer.domElement;
            el.style.width = '100%';
            el.style.height = '100%';
            el.style.display = 'block';
            wrapRef.current.appendChild(el);

            const scene = new THREE.Scene();
            const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 20);
            camera.position.set(1.9, -1.9, 1.5);
            const controls = new OrbitControls(camera, el);
            controls.enableDamping = true;
            controls.dampingFactor = 0.08;
            controls.minDistance = 1.2;
            controls.maxDistance = 8;

            const tex = new THREE.Data3DTexture(texData, dims.x, dims.y, dims.z);
            tex.format = THREE.RedFormat;
            tex.type = THREE.UnsignedByteType;
            tex.minFilter = THREE.LinearFilter;
            tex.magFilter = THREE.LinearFilter;
            tex.unpackAlignment = 1;
            tex.needsUpdate = true;

            const uniforms = {
                uVol: { value: tex },
                uMode: { value: 0 },
                uIso: { value: 0.35 },
                uOpacity: { value: 0.35 },
                uColor: { value: new THREE.Color(0.9, 0.87, 0.82) },
                uCamObj: { value: new THREE.Vector3() },
            };
            const material = new THREE.ShaderMaterial({
                uniforms, vertexShader: VERT, fragmentShader: FRAG,
                transparent: true, depthWrite: false, side: THREE.BackSide,
            });
            const geo = new THREE.BoxGeometry(1, 1, 1);
            const mesh = new THREE.Mesh(geo, material);
            // aspecto real: dimensiones físicas en mm normalizadas
            const sx = dims.x * spacing.x, sy = dims.y * spacing.y, sz = dims.z * spacing.z;
            const k = 1.7 / Math.max(sx, sy, sz);
            mesh.scale.set(sx * k, sy * k, sz * k);
            scene.add(mesh);

            const resize = () => {
                const w = wrapRef.current?.clientWidth || 600;
                const h = wrapRef.current?.clientHeight || 500;
                renderer.setSize(w, h, false);
                renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
                camera.aspect = w / Math.max(1, h);
                camera.updateProjectionMatrix();
            };
            resize();
            const ro = new ResizeObserver(resize);
            if (wrapRef.current) ro.observe(wrapRef.current);

            let raf = 0;
            const loop = () => {
                raf = requestAnimationFrame(loop);
                controls.update();
                uniforms.uCamObj.value.copy(mesh.worldToLocal(camera.position.clone()));
                renderer.render(scene, camera);
            };
            loop();

            stateRef.current = { renderer, uniforms, cleanup: () => {
                cancelAnimationFrame(raf);
                ro.disconnect();
                controls.dispose();
                geo.dispose(); material.dispose(); tex.dispose();
                renderer.dispose();
                try { renderer.forceContextLoss?.(); } catch { /* noop */ }
                el.remove();
            } };
            setGlError(false);
            setGlReason('');
        } catch (err) {
            console.error('[DicomVolumeRender]', err);
            if (!disposed) {
                setGlError(true);
                setGlReason(err?.message === 'too-large-3d' ? 'too-large' : 'no-webgl2');
            }
        }
        return () => {
            disposed = true;
            stateRef.current?.cleanup?.();
            stateRef.current = {};
        };
    }, [built]);

    // presets: MIP | DVR hueso | DVR tejido blando | ISO
    useEffect(() => {
        const u = stateRef.current.uniforms;
        if (!u) return;
        const huMin = built?.huMin ?? -1000;
        const huMax = built?.huMax ?? 3095;
        const norm = (hu) => (hu - huMin) / Math.max(1e-6, huMax - huMin);
        if (mode === 'mip') { u.uMode.value = 0; u.uColor.value.setRGB(0.9, 0.87, 0.82); }
        else if (mode === 'bone') { u.uMode.value = 1; u.uIso.value = norm(250); u.uOpacity.value = Math.max(0.25, opacity); u.uColor.value.setRGB(0.93, 0.89, 0.84); }
        else if (mode === 'soft') { u.uMode.value = 1; u.uIso.value = norm(-300); u.uOpacity.value = Math.max(0.08, opacity * 0.5); u.uColor.value.setRGB(0.82, 0.55, 0.45); }
        else { u.uMode.value = 2; u.uIso.value = norm(isoHu); u.uColor.value.setRGB(0.95, 0.9, 0.8); }
    }, [mode, isoHu, opacity, built]);

    if (!built?.ok) return null;
    return (
        <div className="flex-1 flex flex-col min-h-0">
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-[#241F1B] border-b border-[#3a332e] overflow-x-auto shrink-0">
                {MODES.map((m) => (
                    <button
                        key={m.id}
                        onClick={() => setMode(m.id)}
                        className={`px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest transition-colors shrink-0 ${mode === m.id ? 'bg-[#D3A9A0] text-[#241F1B]' : 'text-[#D9D2C7]/70 hover:text-white hover:bg-white/10'}`}
                    >
                        {m.label}
                    </button>
                ))}
                {mode === 'iso' && (
                    <label className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-[#D9D2C7]/70 shrink-0">
                        Umbral
                        <input type="range" min={-500} max={2500} step={50} value={isoHu} onChange={(e) => setIsoHu(Number(e.target.value))} className="w-28 accent-[#D3A9A0]" />
                        <span className="tabular-nums">{isoHu} HU</span>
                    </label>
                )}
                {(mode === 'bone' || mode === 'soft') && (
                    <label className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-[#D9D2C7]/70 shrink-0">
                        Opacidad
                        <input type="range" min={5} max={80} step={1} value={Math.round(opacity * 100)} onChange={(e) => setOpacity(Number(e.target.value) / 100)} className="w-24 accent-[#D3A9A0]" />
                    </label>
                )}
                <button onClick={onClose3d} className="ml-auto px-2 py-1.5 rounded-[3px] text-[10px] font-black uppercase tracking-widest text-[#D9D2C7]/70 hover:text-white hover:bg-white/10 shrink-0">
                    Volver a MPR
                </button>
            </div>
            {glError ? (
                <div className="flex-1 flex items-center justify-center p-8 text-center">
                    <div className="max-w-sm space-y-2">
                        <p className="text-sm font-bold text-[#D9D2C7]">{glReason === 'too-large' ? 'Volumen demasiado grande para 3D' : 'Render 3D no disponible'}</p>
                        <p className="text-xs text-[#D9D2C7]/60 leading-relaxed">
                            {glReason === 'too-large'
                                ? `El volumen (${built.dims.x}×${built.dims.y}×${built.dims.z}) supera el tamaño máximo de textura 3D del navegador. El MPR 2D sigue funcionando igual.`
                                : 'Este navegador no expone WebGL2, que el render volumétrico necesita. El MPR 2D sigue funcionando igual; prueba en Chrome/Edge actualizados o activa la aceleración de hardware.'}
                        </p>
                    </div>
                </div>
            ) : (
                <div ref={wrapRef} className="flex-1 min-h-0 relative" />
            )}
        </div>
    );
}
