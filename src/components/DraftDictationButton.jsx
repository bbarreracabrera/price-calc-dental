import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';

// Pilotaje de dictado como BORRADOR editable (Web Speech API del navegador).
// No guarda en la ficha: entrega texto al campo para que el profesional lo
// revise y edite antes de guardar. Para producción con datos identificables
// debe usarse el proveedor con acuerdo de datos (Edge Function voice-transcribe).
export default function DraftDictationButton({ onText, notify, label = 'Dictar borrador' }) {
    const [listening, setListening] = useState(false);
    const recognitionRef = useRef(null);
    // Gate legal P0: Web Speech puede enviar el audio a servidores del
    // navegador. Solo se muestra en un piloto explícito; el flujo normal
    // usará la Edge Function con proveedor bajo acuerdo de datos.
    const enabled = import.meta.env.VITE_ENABLE_BROWSER_VOICE === 'true';

    useEffect(() => () => {
        try { recognitionRef.current?.stop(); } catch { /* noop */ }
    }, []);

    const stop = () => {
        try { recognitionRef.current?.stop(); } catch { /* noop */ }
        setListening(false);
    };

    const start = () => {
        if (!enabled) return;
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
            setListening(false);
        };
        recognitionRef.current = rec;
        setListening(true);
        try {
            rec.start();
        } catch {
            setListening(false);
        }
    };

    if (!enabled) return null;

    return (
        <button
            type="button"
            onClick={listening ? stop : start}
            title="Dictado experimental del navegador. Revisa y edita el texto antes de guardar; no se guarda solo."
            className={`inline-flex items-center gap-2 px-3 py-2 rounded-[3px] border text-[11px] font-black uppercase tracking-widest transition-all ${
                listening
                    ? 'border-red-300 bg-red-50 text-red-600'
                    : 'border-[#D9D2C7] bg-white text-[#5E554E] hover:border-[#46523C] hover:text-[#46523C]'
            }`}
        >
            {listening ? <Square size={13}/> : <Mic size={14}/>}
            {listening ? 'Detener dictado' : label}
        </button>
    );
}
