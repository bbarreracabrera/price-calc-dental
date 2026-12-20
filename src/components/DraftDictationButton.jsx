import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Loader2 } from 'lucide-react';
import { supabase } from '../supabase';

const PROVIDER_ENABLED = import.meta.env.VITE_VOICE_PROVIDER === 'openai';
const BROWSER_ENABLED = import.meta.env.VITE_ENABLE_BROWSER_VOICE === 'true';

// Gate legal P0: sin proveedor configurado no se muestra el grabador.
// Dictado como BORRADOR editable. Dos caminos:
// - provider: MediaRecorder -> Edge Function voice-transcribe (OpenAI, con
//   DPA/retención pendientes de validar; el audio no se guarda en Chronoa).
// - browser: Web Speech API solo si se habilita explícitamente para piloto.
// Si ninguno está habilitado, el botón no se muestra. Nunca guarda solo.
export default function DraftDictationButton({ onText, notify, label = 'Dictar borrador', field = 'evolution' }) {
    const mode = PROVIDER_ENABLED ? 'provider' : BROWSER_ENABLED ? 'browser' : null;
    const [phase, setPhase] = useState('idle'); // idle | recording | transcribing
    const recognitionRef = useRef(null);
    const recorderRef = useRef(null);
    const streamRef = useRef(null);
    const chunksRef = useRef([]);
    const startedAtRef = useRef(0);
    const maxTimerRef = useRef(null);

    const stopStream = () => {
        try { streamRef.current?.getTracks().forEach(track => track.stop()); } catch { /* noop */ }
        streamRef.current = null;
    };

    useEffect(() => () => {
        clearTimeout(maxTimerRef.current);
        try { recognitionRef.current?.stop(); } catch { /* noop */ }
        try { if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop(); } catch { /* noop */ }
        stopStream();
    }, []);

    const stop = () => {
        clearTimeout(maxTimerRef.current);
        if (mode === 'provider') {
            try { if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop(); } catch { /* noop */ }
        } else {
            try { recognitionRef.current?.stop(); } catch { /* noop */ }
        }
    };

    const startBrowser = () => {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) {
            notify?.('Este navegador no soporta dictado por voz. Usa Chrome o Edge actualizado.', 'error');
            return;
        }
        const rec = new SpeechRecognition();
        rec.lang = 'es-CL';
        rec.continuous = true;
        rec.interimResults = false;
        rec.onresult = (event) => {
            let finalText = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
                if (event.results[i].isFinal) finalText += event.results[i][0].transcript;
            }
            const clean = finalText.trim();
            if (clean) onText?.(clean);
        };
        rec.onerror = (event) => {
            const blocked = ['not-allowed', 'service-not-allowed'].includes(event.error);
            notify?.(blocked ? 'Permiso de micrófono denegado. Habilítalo en el navegador.' : 'El dictado se interrumpió. Intenta nuevamente.', 'error');
        };
        rec.onend = () => {
            recognitionRef.current = null;
            setPhase('idle');
        };
        recognitionRef.current = rec;
        setPhase('recording');
        try { rec.start(); } catch { setPhase('idle'); }
    };

    const finishProviderRecording = async (mime) => {
        clearTimeout(maxTimerRef.current);
        const chunks = chunksRef.current;
        const elapsed = Math.min(90_000, Math.max(500, Date.now() - startedAtRef.current));
        stopStream();
        if (!chunks.length) {
            notify?.('No se capturó audio. Intenta nuevamente.', 'error');
            setPhase('idle');
            return;
        }
        setPhase('transcribing');
        try {
            const blob = new Blob(chunks, { type: mime });
            const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : mime.includes('wav') ? 'wav' : 'webm';
            const form = new FormData();
            form.append('audio', blob, `dictado.${ext}`);
            form.append('field', field);
            form.append('mode', 'verbatim');
            form.append('duration_ms', String(elapsed));
            form.append('request_id', crypto.randomUUID());
            const { data, error } = await supabase.functions.invoke('voice-transcribe', { body: form });
            if (error || !data?.text) {
                notify?.(data?.error === 'voice_not_configured'
                    ? 'La transcripción aún no está configurada. Escribe el borrador por ahora.'
                    : 'No se pudo transcribir el audio. El borrador no se modificó; intenta nuevamente.', 'error');
            } else {
                onText?.(String(data.text).trim());
            }
        } catch {
            notify?.('No se pudo transcribir el audio. El borrador no se modificó.', 'error');
        } finally {
            chunksRef.current = [];
            recorderRef.current = null;
            setPhase('idle');
        }
    };

    const startProvider = async () => {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
            notify?.('Este navegador no permite grabar audio para transcripción.', 'error');
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
            });
            streamRef.current = stream;
            const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
            const mime = candidates.find(t => MediaRecorder.isTypeSupported?.(t)) || '';
            const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
            chunksRef.current = [];
            recorderRef.current = recorder;
            startedAtRef.current = Date.now();
            recorder.ondataavailable = (event) => { if (event.data.size > 0) chunksRef.current.push(event.data); };
            recorder.onerror = () => {
                clearTimeout(maxTimerRef.current);
                stopStream();
                chunksRef.current = [];
                recorderRef.current = null;
                setPhase('idle');
                notify?.('La grabación se interrumpió. Intenta nuevamente.', 'error');
            };
            recorder.onstop = () => finishProviderRecording(recorder.mimeType || mime || 'audio/webm');
            recorder.start(250);
            setPhase('recording');
            maxTimerRef.current = setTimeout(() => stop(), 90_000);
        } catch {
            stopStream();
            setPhase('idle');
            notify?.('No se pudo acceder al micrófono. Revisa el permiso del navegador.', 'error');
        }
    };

    if (!mode) return null;

    const recording = phase === 'recording';
    const transcribing = phase === 'transcribing';
    return (
        <button
            type="button"
            disabled={transcribing}
            onClick={recording ? stop : (transcribing ? undefined : (mode === 'provider' ? startProvider : startBrowser))}
            title="Dictado para generar un borrador editable. Revisa y edita el texto antes de guardar; no se guarda solo."
            className={`inline-flex items-center gap-2 px-3 py-2 rounded-[3px] border text-[11px] font-black uppercase tracking-widest transition-all disabled:opacity-60 ${
                recording
                    ? 'border-red-300 bg-red-50 text-red-600'
                    : 'border-[#D9D2C7] bg-white text-[#5E554E] hover:border-[#46523C] hover:text-[#46523C]'
            }`}
        >
            {transcribing ? <Loader2 size={14} className="animate-spin" /> : recording ? <Square size={13}/> : <Mic size={14}/>}
            {transcribing ? 'Transcribiendo…' : recording ? (mode === 'provider' ? 'Detener grabación' : 'Detener dictado') : label}
        </button>
    );
}
