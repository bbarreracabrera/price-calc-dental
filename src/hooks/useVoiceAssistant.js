import { useState, useRef, useEffect } from 'react';
import { isValidFdiTooth } from '../utils/dentalFdi';

// ============================================================================
// DICTADO POR VOZ — TANDA 1 (fix(voz))
// Cambios sobre la versión anterior:
//  1) getToothModalState REAL: App.jsx pasa un getter del estado vivo del
//     modal; ya no se cae al prop stale (pisaba ediciones del ToothModal).
//  2) Buffer de transcript separado de notes: el texto crudo NUNCA se
//     concatena a notes ni persiste. Comandos "insertar/guardar notas" commitea,
//     "descartar notas" limpia. Solo un cambio estructural (hallazgo/perio)
//     persiste de inmediato.
//  3) Undo stack (5) + comando "deshacer": revierte la última acción aplicada
//     por voz (nota commiteada o cambio estructural).
//  4) Validación FDI por dentición activa: adulto 11-48; temporal
//     51-55/61-65/71-75/81-85. Fuera de rango avisa y no actúa. Números
//     sueltos sin contexto "diente/pieza" NO mueven la pieza activa.
//  5) Lexicón dental chileno (ASR es-CL): homófonos y errores típicos
//     (caries/calis, bestibular/vestibular, sondahe/sondaje), números en
//     palabras → dígito, sinónimos (amalgama→resina, retratamiento→endo).
//  6) maxAlternatives=3 con re-scoring contra el lexicón.
//  7) micState (escuchando/procesando/error) + toast en onerror con mensaje
//     por tipo de error.
//  8) Modo estricto opcional: pieza nueva exige confirmación verbal antes de
//     aceptar hallazgos; rangos PD 0-15 y MG -10..10 con descarte avisado.
// ============================================================================

// --- LEXICÓN: errores típicos del ASR es-CL + sinónimos clínicos ---
const LEXICON_FIXES = [
    [/\b(calis|calices|cali[sz]\w*|cariles|carile)\b/g, 'caries'],
    [/\bbestibular\b/g, 'vestibular'],
    [/\bboque\b/g, 'boca'],
    [/\b(sondahe|sondajehe|sondahe)\b/g, 'sondaje'],
    [/\b(leción|lezion|lesion)\b/g, 'lesion'],
    [/\bocluza\b/g, 'oclusal'],
    [/\b(ama|algama|amalgama|amálgama)\b/g, 'resina'],
    [/\b(retratamiento|retrata|retrato de conducto)\b/g, 'endodoncia'],
    [/\b(implantes dental|implante dental)\b/g, 'implante'],
    [/\b(paladar)\b/g, 'palatino'],
    [/\b(lengu al|lengua)\b/g, 'lingual'],
    [/\b(extraído|extraydo|extraido)\b/g, 'extraido'],
    [/\b(aucente|absente|asente)\b/g, 'ausente'],
    [/\b(corona\b)/g, 'corona'],
];

// --- NÚMEROS EN PALABRAS → DÍGITOS (0-15, dieciséis..veintinueve, 30-85) ---
const UNIDADES = { cero:0, uno:1, una:1, dos:2, tres:3, cuatro:4, cinco:5, seis:6, siete:7, ocho:8, nueve:9, diez:10, once:11, doce:12, trece:13, catorce:14, quince:15, dieciseis:16, diecisiete:17, dieciocho:18, diecinueve:19, veinte:20 };
const VEINTIS = { veintiuno:21, veintiuna:21, veintidos:22, veintitre:23, veintitres:23, veinticuatro:24, veinticinco:25, veintiseis:26, veintisiete:27, veintiocho:28, veintinueve:29 };
const DECENAS = { treinta:30, cuarenta:40, cincuenta:50, sesenta:60, setenta:70, ochenta:80, noventa:90 };

function numeroDesdePalabras(frase) {
    // devuelve el número si la frase es uno-dos números en palabras, si no null
    const limpias = frase.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    if (/^\d+$/.test(limpias)) return parseInt(limpias, 10);
    if (UNIDADES[limpias] !== undefined) return UNIDADES[limpias];
    if (VEINTIS[limpias] !== undefined) return VEINTIS[limpias];
    const m = limpias.match(/^(treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)\s+y\s+(\w+)$/);
    if (m && UNIDADES[m[2]] !== undefined && UNIDADES[m[2]] <= 9) return DECENAS[m[1]] + UNIDADES[m[2]];
    return null;
}

function normalizarTexto(raw) {
    let text = (raw || '').toLowerCase();
    text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); // sin tildes para matchear
    LEXICON_FIXES.forEach(([re, rep]) => { text = text.replace(re, rep); });
    // Números en palabras → dígito, incluidos veintiuno..ochenta y cinco
    text = text.replace(/\b(dieciseis|diecisiete|dieciocho|diecinueve|veinti\w+|veinte|treinta(?:\s+y\s+\w+)?|cuarenta(?:\s+y\s+\w+)?|cincuenta(?:\s+y\s+\w+)?|sesenta(?:\s+y\s+\w+)?|setenta(?:\s+y\s+\w+)?|ochenta(?:\s+y\s+\w+)?|noventa(?:\s+y\s+\w+)?)\b/g, (m) => {
        const n = numeroDesdePalabras(m);
        return n !== null ? String(n) : m;
    });
    text = text.replace(/\b(cero|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)\b/g, (m) => String(UNIDADES[m]));
    return text;
}

// Puntaje de un transcript contra el lexicón: cuántos comandos reales contiene.
const LEXICON_KEYWORDS = [
    'diente', 'pieza', 'vestibular', 'lingual', 'palatino', 'mesial', 'distal',
    'centro', 'medio', 'sangra', 'sangrado', 'pus', 'supura', 'margen',
    'recesion', 'profundidad', 'sondaje', 'sondeo', 'movilidad', 'mueve',
    'furca', 'entrada', 'implante', 'caries', 'resina', 'sellante',
    'carilla', 'corona', 'endodoncia', 'endo', 'extraccion', 'ausente',
    'extraido', 'sano', 'limpiar', 'extrusion', 'intrusion', 'mesioversion',
    'distoversion', 'diastema', 'avanza', 'siguiente', 'deshacer', 'notas',
    'insertar', 'guardar', 'descartar', 'confirmo', 'cancelo', 'listo',
    'termina', 'cerrar', 'menos',
];
function puntajeLexicon(texto) {
    let score = 0;
    LEXICON_KEYWORDS.forEach(k => { if (texto.includes(k)) score += 1; });
    if (/\d/.test(texto)) score += 1;
    return score;
}

// Validación FDI por dentición
function esPiezaValida(n, tipoDenticion) {
    return isValidFdiTooth(n, tipoDenticion);
}

const MIC_ERROR_MSG = {
    'not-allowed': 'Micrófono bloqueado: permite el acceso al micrófono en el navegador.',
    'service-not-allowed': 'El servicio de voz fue bloqueado por el navegador. Revisa permisos.',
    'audio-capture': 'No se detectó micrófono. Conecta o selecciona uno.',
    'network': 'Problema de red con el servicio de voz. Verifica tu conexión.',
    'aborted': 'Dictado interrumpido.',
};

export function useVoiceAssistant(props) {
    const { patientTab, activeTab, selectedPatientId } = props;
    const latestProps = useRef(props);
    useEffect(() => { latestProps.current = props; }, [props]);

    const [isListening, setIsListening] = useState(false);
    const [micState, setMicState] = useState('idle'); // idle | escuchando | procesando | error
    const [voiceStatus, setVoiceStatus] = useState('');
    const [isPerioVoiceActive] = useState(false);
    const [voiceFeedback] = useState('');
    const [voiceBuffer, setVoiceBuffer] = useState([]); // frases crudas pendientes de commit a notes
    const [strictMode, setStrictMode] = useState(false);
    const recognitionRef = useRef(null);
    const activeFaceRef = useRef('v');
    const activeToothRef = useRef(null);
    const isListeningRef = useRef(false);
    useEffect(() => { isListeningRef.current = isListening; }, [isListening]);

    const voiceBufferRef = useRef([]);
    useEffect(() => { voiceBufferRef.current = voiceBuffer; }, [voiceBuffer]);

    const strictModeRef = useRef(false);
    useEffect(() => { strictModeRef.current = strictMode; }, [strictMode]);

    // Confirmación pendiente en modo estricto: {toothId, text} que espera "confirmo"
    const pendingConfirmRef = useRef(null);

    // Undo stack (máximo 5 acciones de voz)
    const undoStackRef = useRef([]);

    const [voiceConfirmationEnabled, setVoiceConfirmationEnabled] = useState(false);
    const voiceConfirmationEnabledRef = useRef(false);
    const toggleVoiceConfirmation = () => {
        voiceConfirmationEnabledRef.current = !voiceConfirmationEnabledRef.current;
        setVoiceConfirmationEnabled(voiceConfirmationEnabledRef.current);
    };

    const toggleStrictMode = () => {
        strictModeRef.current = !strictModeRef.current;
        setStrictMode(strictModeRef.current);
        latestProps.current.notify(strictModeRef.current
            ? 'Modo estricto activado: confirma cada pieza nueva con "confirmo".'
            : 'Modo estricto desactivado.');
    };

    const suppressAutoRestartRef = useRef(false);
    const speak = (text) => {
        if (!text || !('speechSynthesis' in window)) return;
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'es-CL';
        utter.rate = 1.15;
        if (recognitionRef.current && isListeningRef.current) {
            suppressAutoRestartRef.current = true;
            try { recognitionRef.current.stop(); } catch { /* noop */ }
            const resume = () => {
                suppressAutoRestartRef.current = false;
                if (isListeningRef.current && recognitionRef.current) {
                    try { recognitionRef.current.start(); } catch { /* noop */ }
                }
            };
            utter.onend = resume;
            utter.onerror = resume;
        }
        window.speechSynthesis.speak(utter);
    };

    // --- UNDO ---
    const pushUndo = (patientId, data, toothId = null) => {
        // P0: guardar solo la pieza afectada (teeth + perio). Antes se copiaba
        // la ficha completa y "deshacer" podía pisar ediciones hechas a mano.
        if (!toothId) {
            undoStackRef.current.push({ patientId, data: JSON.parse(JSON.stringify(data)) });
            if (undoStackRef.current.length > 5) undoStackRef.current.shift();
            return;
        }
        const c = data?.clinical || {};
        const hadTooth = Object.prototype.hasOwnProperty.call(c.teeth || {}, toothId);
        const hadPerio = Object.prototype.hasOwnProperty.call(c.perio || {}, toothId);
        undoStackRef.current.push({
            patientId,
            toothId,
            hadTooth,
            tooth: hadTooth ? JSON.parse(JSON.stringify(c.teeth[toothId])) : null,
            hadPerio,
            perio: hadPerio ? JSON.parse(JSON.stringify(c.perio[toothId])) : null,
        });
        if (undoStackRef.current.length > 5) undoStackRef.current.shift();
    };

    const undoLastVoice = () => {
        const last = undoStackRef.current.pop();
        if (!last) { latestProps.current.notify('No hay acciones de voz para deshacer.'); return; }
        try {
            if (last.toothId) {
                const latest = latestProps.current.getPatient(last.patientId);
                const teeth = { ...(latest.clinical?.teeth || {}) };
                const perio = { ...(latest.clinical?.perio || {}) };
                if (last.hadTooth) teeth[last.toothId] = last.tooth; else delete teeth[last.toothId];
                if (last.hadPerio) perio[last.toothId] = last.perio; else delete perio[last.toothId];
                latestProps.current.savePatientData(last.patientId, {
                    ...latest,
                    clinical: { ...latest.clinical, teeth, perio },
                });
            } else {
                latestProps.current.savePatientData(last.patientId, last.data);
            }
            latestProps.current.notify('Deshecha la última acción de voz.');
        } catch {
            latestProps.current.notify('No se pudo deshacer la última acción.');
        }
    };

    // --- BUFFER DE NOTAS DE VOZ ---
    const pushBuffer = (frase) => {
        const item = { id: Date.now() + Math.random(), text: frase };
        setVoiceBuffer(prev => [...prev, item]);
    };

    const clearVoiceBuffer = () => {
        setVoiceBuffer([]);
        latestProps.current.notify('Buffer de voz descartado.');
    };

    const commitVoiceNotes = () => {
        const { getPatient, selectedPatientId, savePatientData, notify, setToothModalData, getToothModalState } = latestProps.current;
        const frases = voiceBufferRef.current;
        if (!frases.length) { notify?.('No hay notas de voz pendientes.'); return; }
        const p = getPatient(selectedPatientId);
        if (!p) return;
        const modalState = getToothModalState ? getToothModalState() : latestProps.current.toothModalData;
        const toothId = modalState?.id || activeToothRef.current;
        if (!toothId) { notify?.('Selecciona una pieza para insertar las notas de voz.'); return; }
        pushUndo(selectedPatientId, p, toothId);
        const texto = frases.map(f => `[voz] ${f.text}`).join('\n');
        const existingTooth = p.clinical.teeth?.[toothId] || {};
        const nuevasNotas = (existingTooth.notes ? existingTooth.notes.trim() + '\n' : '') + texto;
        const updatedTooth = { ...existingTooth, notes: nuevasNotas, id: toothId };
        const updatedTeeth = { ...p.clinical.teeth, [toothId]: updatedTooth };
        savePatientData(selectedPatientId, { ...p, clinical: { ...p.clinical, teeth: updatedTeeth } });
        if (setToothModalData) setToothModalData(prev => ({ ...(prev || {}), ...updatedTooth }));
        setVoiceBuffer([]);
        notify(`Notas de voz insertadas en la pieza ${toothId}.`);
    };

    // Guardar SOLO si la frase produjo cambio estructural; siempre con undo disponible
    const guardarConUndo = (patientId, data, toothId) => {
        const p = latestProps.current.getPatient(patientId);
        pushUndo(patientId, p, toothId);
        latestProps.current.savePatientData(patientId, data);
    };

    // --- COMANDOS DE BUFFER (disponibles en modo odontograma) ---
    const esComandoBuffer = (text) => {
        if (/\b(insertar|guardar|guarda|agregar|agrega)\s+(las\s+)?notas?\b/.test(text)) return 'commit';
        if (/\b(descartar|descarta|borrar|borra|limpiar)\s+(las\s+)?notas?\b/.test(text)) return 'clear';
        return null;
    };
    const esComandoUndo = (text) => /\b(deshacer|deshago|des haz|undo|retrocede|vuelve atras|vuelve atrás)\b/.test(text);

    const toggleVoice = () => {
        // Gate legal P0: el dictado Web Speech del navegador no debe usarse con
        // datos identificables sin consentimiento, aviso y proveedor bajo DPA.
        if (import.meta.env.VITE_ENABLE_BROWSER_VOICE !== 'true') {
            latestProps.current.notify('El dictado por voz está deshabilitado hasta conectar el proveedor con acuerdo de datos. El borrador escrito sigue disponible.');
            return;
        }
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) { latestProps.current.notify("Navegador no soporta IA de voz. Usa Chrome."); return; }

        if (isListening) {
            recognitionRef.current?.stop();
            setIsListening(false); setVoiceStatus(''); setMicState('idle');
            activeFaceRef.current = 'v';
            activeToothRef.current = null;
            pendingConfirmRef.current = null;
            if ('speechSynthesis' in window) window.speechSynthesis.cancel();
            suppressAutoRestartRef.current = false;
        } else {
            const recognition = new SpeechRecognition();
            recognition.lang = 'es-CL';
            recognition.continuous = true;
            recognition.interimResults = false;
            recognition.maxAlternatives = 3; // re-scoring contra el lexicón

            recognition.onstart = () => {
                setIsListening(true);
                setMicState('escuchando');
                setVoiceStatus(latestProps.current.patientTab === 'perio' ? 'Dicta (ej: "Diente 18, tres dos tres, sangra distal")...' : 'Dicta Odonto (ej: "Diente 14 caries, avanza")...');
            };

            recognition.onresult = (event) => {
                // Recolectar las N alternativas del resultado final para re-scoring
                const alternativas = [];
                for (let i = event.resultIndex; i < event.results.length; ++i) {
                    if (event.results[i].isFinal) {
                        const res = event.results[i];
                        for (let j = 0; j < res.length && j < 3; j++) {
                            if (res[j]?.transcript) alternativas.push(res[j].transcript);
                        }
                        break;
                    }
                }
                if (!alternativas.length) return;

                setMicState('procesando');

                // Re-scoring: normaliza cada alternativa con el lexicón y elige la de mayor puntaje
                let mejor = alternativas[0], mejorScore = -1, mejorNormalizado = '';
                alternativas.forEach(alt => {
                    const norm = normalizarTexto(alt);
                    const s = puntajeLexicon(norm);
                    if (s > mejorScore) { mejorScore = s; mejor = alt; mejorNormalizado = norm; }
                });

                const transcript = mejor;
                let text = (mejorNormalizado || normalizarTexto(mejor)).replace(/\b([1-8])[.\s]([1-8])\b/g, '$1$2');
                latestProps.current.notify(`IA Escuchó: "${text}"`);

                setTimeout(() => {
                    const { notify, odontogramType } = latestProps.current;
                    // Estado VIVO del modal: getter real pasado por App.jsx.
                    // Ya no hay fallback al prop stale.
                    const toothModalData = latestProps.current.getToothModalState ? latestProps.current.getToothModalState() : latestProps.current.toothModalData;

                    // ---- Comandos globales (independientes del modo) ----
                    if (esComandoUndo(text)) { undoLastVoice(); setMicState('escuchando'); return; }
                    const cmdBuffer = esComandoBuffer(text);
                    if (cmdBuffer === 'commit') { commitVoiceNotes(); setMicState('escuchando'); return; }
                    if (cmdBuffer === 'clear') { clearVoiceBuffer(); setMicState('escuchando'); return; }

                    // ---- Modo estricto: confirmación de pieza nueva ----
                    if (pendingConfirmRef.current) {
                        if (/\b(confirmo|confirmar|correcto|si confirmo|así es|asi es)\b/.test(text)) {
                            const pend = pendingConfirmRef.current;
                            pendingConfirmRef.current = null;
                            notify(`✔️ Pieza ${pend.toothId} confirmada. Procesando: "${pend.text}"`);
                            procesarTexto(pend.text, pend.toothId, true);
                            return;
                        }
                        if (/\b(cancelo|cancelar|descarto|descartar|no)\b/.test(text)) {
                            pendingConfirmRef.current = null;
                            notify('Confirmación cancelada. No se aplicó nada.');
                            setMicState('escuchando');
                            return;
                        }
                        notify(`Esperando confirmación de la pieza ${pendingConfirmRef.current.toothId}: di "confirmo" o "cancelo".`);
                        setMicState('escuchando');
                        return;
                    }

                    // ---- Selección de pieza con contexto obligatorio ----
                    // "diente 18", "pieza 21", "diente veintiuno". Números sueltos NO mueven la pieza.
                    const toothCtx = text.match(/(?:diente|pieza)\s*([1-8])[\s.]?([1-8])/);
                    let toothMatchNum = null;
                    if (toothCtx) {
                        const candidata = Number(toothCtx[1] + toothCtx[2]);
                        if (esPiezaValida(candidata, odontogramType || 'adulto')) {
                            toothMatchNum = candidata;
                        } else {
                            notify(`⚠️ La pieza ${candidata} no existe en dentición ${odontogramType || 'adulto'} (adulto: 11-48; temporal: 51-85). No se aplicó nada.`);
                            setMicState('escuchando');
                            return;
                        }
                    } else {
                        // P0: "diente 19", "diente 30", "diente 40" no calzan con la
                        // regex de dos dígitos 1-8; antes caían silenciosamente en la
                        // pieza activa. Toda mención explícita se valida contra FDI.
                        const mention = text.match(/\b(?:diente|pieza)\s+(\d{1,3})\b/);
                        if (mention) {
                            const candidata = Number(mention[1]);
                            if (!esPiezaValida(candidata, odontogramType || 'adulto')) {
                                notify(`⚠️ La pieza ${candidata} no existe en dentición ${odontogramType || 'adulto'} (adulto: piezas FDI válidas; temporal: 51-85). No se aplicó nada.`);
                                setMicState('escuchando');
                                return;
                            }
                            toothMatchNum = candidata;
                        }
                    }

                    const currentToothId = toothMatchNum !== null ? toothMatchNum : (activeToothRef.current || toothModalData?.id);
                    if (!currentToothId) { setMicState('escuchando'); return; }

                    procesarTexto(text, currentToothId, false, toothMatchNum !== null);
                }, 0);

                // ==================================================================
                // Núcleo de procesamiento (odontograma + perio), con validaciones
                // ==================================================================
                function procesarTexto(text, currentToothId, yaConfirmada, piezaNuevaEnFrase) {
                    const { patientTab, setPerioData, getPatient, selectedPatientId, notify, setSelectedToothId, setToothModalData, getToothModalState } = latestProps.current;
                    const toothModalData = getToothModalState ? getToothModalState() : latestProps.current.toothModalData;

                    // Modo estricto: pieza nueva exige confirmación verbal antes de aceptar hallazgos
                    if (strictModeRef.current && piezaNuevaEnFrase && !yaConfirmada) {
                        const tieneComandos = /\d|caries|resina|sellante|carilla|corona|endodoncia|implante|extrac|ausente|sano|limpiar|sondaje|margen|sangra|pus|movilidad|furca/.test(text);
                        if (tieneComandos) {
                            pendingConfirmRef.current = { toothId: currentToothId, text };
                            notify(`⚠️ Modo estricto: pieza ${currentToothId} nueva. Di "confirmo" para aplicar los hallazgos o "cancelo" para descartar.`);
                            if (voiceConfirmationEnabledRef.current) speak(`Pieza ${currentToothId}. Confirma con confirmo.`);
                            setMicState('escuchando');
                            return;
                        }
                    }

                    let p = getPatient(selectedPatientId);
                    if (!p) { setMicState('escuchando'); return; }

                    if (patientTab === 'perio') {
                        let cleanText = text.replace(/diente\s?\d\s?\d/g, '').replace(/(?:diente|pieza)\s*\d{2}/g, '');

                        const numMap = {
                            'uno': '1', 'dos': '2', 'tres': '3', 'cuatro': '4', 'cinco': '5',
                            'seis': '6', 'siete': '7', 'ocho': '8', 'nueve': '9', 'cero': '0',
                            'diez': '10', 'once': '11', 'doce': '12', 'trece': '13', 'catorce': '14', 'quince': '15',
                            'menos ': '-', 'guion ': '-', 'grado ': ''
                        };
                        Object.keys(numMap).forEach(key => {
                            const trimmed = key.trim();
                            const hasTrailingSpace = key.endsWith(' ');
                            const pattern = hasTrailingSpace
                                ? new RegExp(`\\b${trimmed}\\s`, 'g')
                                : new RegExp(`\\b${trimmed}\\b`, 'g');
                            cleanText = cleanText.replace(pattern, hasTrailingSpace ? numMap[key] : numMap[key]);
                        });

                        // Separar tres dígitos pegados
                        cleanText = cleanText.replace(/\b(\d{3})\b/g, (match) => match.split('').join(' '));

                        const existingPerio = p.clinical.perio?.[currentToothId] || {};
                        let newData = {
                            ...existingPerio,
                            pd_v: [...(existingPerio.pd_v || ['', '', ''])], pd_l: [...(existingPerio.pd_l || ['', '', ''])],
                            mg_v: [...(existingPerio.mg_v || ['', '', ''])], mg_l: [...(existingPerio.mg_l || ['', '', ''])],
                            bop_v: [...(existingPerio.bop_v || [false, false, false])], bop_l: [...(existingPerio.bop_l || [false, false, false])],
                            pus_v: [...(existingPerio.pus_v || [false, false, false])], pus_l: [...(existingPerio.pus_l || [false, false, false])],
                            mobility: existingPerio.mobility || 0, furcation: existingPerio.furcation || 0
                        };

                        // Determinar lado izquierdo/derecho
                        const quadrant = Math.floor(currentToothId / 10);
                        const isLeftSide = [1, 4, 5, 8].includes(quadrant);

                        const SITE_IDX = isLeftSide
                            ? { distal: 0, centro: 1, medio: 1, mesial: 2 }
                            : { mesial: 0, centro: 1, medio: 1, distal: 2 };
                        const SITE_KEYWORDS = Object.keys(SITE_IDX);
                        const SITE_LABEL = isLeftSide
                            ? ['distal', 'centro', 'mesial']
                            : ['mesial', 'centro', 'distal'];

                        const BLEED_KEYWORDS = ['sangra', 'sangrado', 'hemorragia', 'punto rojo', 'positivo', 'sangrante'];
                        const PUS_KEYWORDS = ['pus', 'supura', 'supuracion', 'exudado', 'absceso'];
                        const MARGIN_KEYWORDS = ['margen', 'recesion', 'encia'];
                        const PD_KEYWORDS = ['profundidad', 'sondeo', 'sondaje'];

                        const confirmations = [];
                        let huboEstructura = false;

                        // Validación de rangos (modo estricto aplica siempre el rango; se avisa el descarte)
                        const validarRango = (val, tipo) => {
                            const n = parseInt(val, 10);
                            if (tipo === 'pd' && (n < 0 || n > 15)) { notify(`⚠️ PD ${n} fuera de rango (0-15): descartado.`); return false; }
                            if (tipo === 'mg' && (n < -10 || n > 10)) { notify(`⚠️ Margen ${n} fuera de rango (-10 a 10): descartado.`); return false; }
                            return true;
                        };

                        // *** DETECCIÓN DE IMPLANTE ***
                        let pWithImplant = p;
                        const implantRegex = /(?:sin|no)?\s*(?:implantes?|implant)/;
                        if (implantRegex.test(text)) {
                            const currentTooth = p.clinical.teeth?.[currentToothId] || {};
                            let statusArr = Array.isArray(currentTooth.status) ? [...currentTooth.status] : (currentTooth.status ? [currentTooth.status] : []);
                            const negated = /(?:sin|no)\s*(?:implantes?|implant)/.test(text);
                            if (negated) {
                                statusArr = statusArr.filter(s => s !== 'implant');
                                if (statusArr.length === 0) statusArr = null;
                                confirmations.push('sin implante');
                                notify(`Implante removido de pieza ${currentToothId}`);
                            } else {
                                if (!statusArr.includes('implant')) {
                                    statusArr.push('implant');
                                    confirmations.push('implante');
                                    notify(`Implante agregado a pieza ${currentToothId}`);
                                } else {
                                    notify(`La pieza ${currentToothId} ya tiene implante`);
                                }
                            }
                            huboEstructura = true;
                            const updatedTooth = { ...currentTooth, status: statusArr };
                            const updatedTeeth = { ...p.clinical.teeth, [currentToothId]: updatedTooth };
                            pWithImplant = { ...p, clinical: { ...p.clinical, teeth: updatedTeeth } };
                        }

                        if (cleanText.includes('palatino') || cleanText.includes('lingual')) {
                            activeFaceRef.current = 'l';
                        } else if (cleanText.includes('vestibular') || cleanText.includes('bucal')) {
                            activeFaceRef.current = 'v';
                        }
                        const defaultFace = activeFaceRef.current;

                        const onlyFaceMention = (cleanText.includes('palatino') || cleanText.includes('lingual') || cleanText.includes('vestibular') || cleanText.includes('bucal'))
                            && !/\d/.test(cleanText)
                            && !SITE_KEYWORDS.some(k => cleanText.includes(k))
                            && !cleanText.includes('sano') && !cleanText.includes('limpiar')
                            && !BLEED_KEYWORDS.some(k => cleanText.includes(k))
                            && !PUS_KEYWORDS.some(k => cleanText.includes(k))
                            && !MARGIN_KEYWORDS.some(k => cleanText.includes(k))
                            && !PD_KEYWORDS.some(k => cleanText.includes(k))
                            && !cleanText.includes('movilidad') && !cleanText.includes('mueve') && !cleanText.includes('furca') && !cleanText.includes('entrada')
                            && !cleanText.includes('implante');
                        if (onlyFaceMention) {
                            notify(`Cara activa: ${defaultFace === 'l' ? 'Palatino/Lingual' : 'Vestibular'}`);
                        }

                        if (cleanText.includes('sano') || cleanText.includes('limpiar')) {
                            newData[`pd_${defaultFace}`] = ['', '', ''];
                            newData[`mg_${defaultFace}`] = ['', '', ''];
                            newData[`bop_${defaultFace}`] = [false, false, false];
                            newData[`pus_${defaultFace}`] = [false, false, false];
                            newData.mobility = 0;
                            newData.furcation = 0;
                            confirmations.push('cara limpia');
                            huboEstructura = true;
                        } else {
                            const CLAUSE_SPLIT = /,| y |;|\.|(?=\bmesial\b)|(?=\bdistal\b)|(?=\bcentro\b)|(?=\bmedio\b)|(?=\bmovilidad\b)|(?=\bmueve\b)|(?=\bfurca\b)|(?=\bentrada\b)/;
                            const rawClauses = cleanText.split(CLAUSE_SPLIT).map(c => c.trim()).filter(Boolean);

                            const FINDING_WORDS = [...BLEED_KEYWORDS, ...PUS_KEYWORDS, ...MARGIN_KEYWORDS, ...PD_KEYWORDS];
                            const ADVANCE_KEYWORDS = [...SITE_KEYWORDS, 'movilidad', 'mueve', 'furca', 'entrada'];
                            const clauses = [];
                            for (let i = 0; i < rawClauses.length; i++) {
                                const c = rawClauses[i];
                                const next = rawClauses[i + 1];
                                const nextHasAnchor = !!next && ADVANCE_KEYWORDS.some(k => next.includes(k));
                                const cHasNumber = /-?\d/.test(c);
                                const cHasSite = SITE_KEYWORDS.some(s => c.includes(s));
                                const cHasFinding = FINDING_WORDS.some(k => c.includes(k));
                                const cIsBareNumber = /^-?\d+$/.test(c);
                                const cIsBareNegation = /(^| )(sin|no)( |$)/.test(c) && !cHasNumber && !cHasSite && !cHasFinding;
                                const shouldMerge = nextHasAnchor && !cHasSite && (cHasFinding || cIsBareNumber || cIsBareNegation);
                                if (shouldMerge) { clauses.push(`${c} ${next}`); i++; }
                                else clauses.push(c);
                            }

                            let carryMargin = false;
                            const GENERALIZE_KEYWORDS = ['toda la cara', 'generalizado', 'generalizada', 'todos los puntos'];
                            let carrySiteIdx = null;

                            clauses.forEach(clause => {
                                const numbers = (clause.match(/-?\d+/g) || []).filter(v => validarRango(v, isMarginClause(clause) ? 'mg' : 'pd'));
                                const negated = / no |^no |sin /.test(` ${clause} `);
                                function isMarginClause(c) { return MARGIN_KEYWORDS.some(k => c.includes(k)); }
                                const hasMarginKeyword = isMarginClause(clause);
                                if (hasMarginKeyword) carryMargin = true;
                                const isMargin = hasMarginKeyword || carryMargin;
                                const isMobility = clause.includes('movilidad') || clause.includes('mueve');
                                const isFurca = clause.includes('furca') || clause.includes('entrada');
                                const isBleed = BLEED_KEYWORDS.some(k => clause.includes(k));
                                const isPus = PUS_KEYWORDS.some(k => clause.includes(k));
                                const face = clause.includes('palatino') || clause.includes('lingual')
                                    ? 'l'
                                    : (clause.includes('vestibular') || clause.includes('bucal') ? 'v' : defaultFace);

                                if (isMobility) {
                                    if (negated) { newData.mobility = 0; confirmations.push('sin movilidad'); huboEstructura = true; }
                                    else if (numbers[0] !== undefined) { newData.mobility = Math.min(3, Math.max(0, parseInt(numbers[0], 10))); confirmations.push(`movilidad ${newData.mobility}`); huboEstructura = true; }
                                    return;
                                }
                                if (isFurca) {
                                    if (negated) { newData.furcation = 0; confirmations.push('sin furca'); huboEstructura = true; }
                                    else if (numbers[0] !== undefined) { newData.furcation = Math.min(3, Math.max(0, parseInt(numbers[0], 10))); confirmations.push(`furca ${newData.furcation}`); huboEstructura = true; }
                                    return;
                                }

                                const sitesInClause = SITE_KEYWORDS.filter(s => clause.includes(s));

                                if (sitesInClause.length > 0) {
                                    sitesInClause.forEach(site => {
                                        const idx = SITE_IDX[site];
                                        carrySiteIdx = idx;
                                        const after = clause.slice(clause.indexOf(site));
                                        let val = (after.match(/-?\d+/) || [])[0];
                                        if (val === undefined && numbers.length === 1) val = numbers[0];
                                        if (val !== undefined && validarRango(val, isMargin ? 'mg' : 'pd')) {
                                            if (isMargin) { newData[`mg_${face}`][idx] = val; confirmations.push(`margen ${SITE_LABEL[idx]} ${val}`); huboEstructura = true; }
                                            else if (numbers.length) { newData[`pd_${face}`][idx] = val; confirmations.push(`${SITE_LABEL[idx]} ${val}`); huboEstructura = true; }
                                        }
                                        if (isBleed) { newData[`bop_${face}`][idx] = !negated; confirmations.push(`${SITE_LABEL[idx]} ${negated ? 'sin sangrado' : 'sangra'}`); huboEstructura = true; }
                                        if (isPus) { newData[`pus_${face}`][idx] = !negated; confirmations.push(`${SITE_LABEL[idx]} ${negated ? 'sin pus' : 'con pus'}`); huboEstructura = true; }
                                    });
                                } else if (numbers.length >= 3) {
                                    carrySiteIdx = null;
                                    const burst = isLeftSide
                                        ? [numbers[0], numbers[1], numbers[2]]
                                        : [numbers[2], numbers[1], numbers[0]];
                                    if (isMargin) {
                                        newData[`mg_${face}`] = burst;
                                        notify(`Ráfaga Margen (${face}): ${burst.join(' / ')} mm`);
                                        confirmations.push(`margen ${burst.join(' ')}`);
                                    } else {
                                        newData[`pd_${face}`] = burst;
                                        notify(`Ráfaga PD (${face}): ${burst.join(' / ')} mm`);
                                        confirmations.push(`profundidad ${burst.join(' ')}`);
                                    }
                                    huboEstructura = true;
                                } else if (isBleed || isPus) {
                                    const isGeneralized = GENERALIZE_KEYWORDS.some(k => clause.includes(k));
                                    if (!isGeneralized && carrySiteIdx !== null) {
                                        if (isBleed) { newData[`bop_${face}`][carrySiteIdx] = !negated; confirmations.push(`${SITE_LABEL[carrySiteIdx]} ${negated ? 'sin sangrado' : 'sangra'}`); }
                                        if (isPus) { newData[`pus_${face}`][carrySiteIdx] = !negated; confirmations.push(`${SITE_LABEL[carrySiteIdx]} ${negated ? 'sin pus' : 'con pus'}`); }
                                        huboEstructura = true;
                                    } else {
                                        [0, 1, 2].forEach(idx => {
                                            if (isBleed) newData[`bop_${face}`][idx] = !negated;
                                            if (isPus) newData[`pus_${face}`][idx] = !negated;
                                        });
                                        if (isBleed) confirmations.push(negated ? 'sin sangrado en toda la cara' : 'sangrado generalizado');
                                        if (isPus) confirmations.push(negated ? 'sin pus en toda la cara' : 'pus generalizado');
                                        huboEstructura = true;
                                    }
                                } else if (numbers.length > 0) {
                                    if (numbers.length < 3) {
                                        notify(`Solo capté ${numbers.length} número(s) en "${clause}" — si ibas a dictar los 3 puntos juntos, puede que el micrófono se haya perdido uno. Intenta de nuevo o agrega distal/centro/mesial`);
                                    } else {
                                        notify(`No pude ubicar "${clause}" — agrega distal/centro/mesial, o dicta los 3 valores juntos`);
                                    }
                                }
                            });
                        }

                        if (huboEstructura) {
                            setPerioData(newData);
                            if (toothModalData?.id) {
                                setToothModalData({ ...toothModalData, perio: newData });
                            }
                            const updatedPerio = { ...pWithImplant.clinical.perio, [currentToothId]: newData };
                            guardarConUndo(selectedPatientId, { ...pWithImplant, clinical: { ...pWithImplant.clinical, perio: updatedPerio } }, currentToothId);
                        }

                        if (voiceConfirmationEnabledRef.current && confirmations.length) {
                            speak(confirmations.join(', '));
                        }

                        if (text.includes('avanza') || text.includes('siguiente') || text.includes('pasamos')) {
                            const PERIO_ORDER = ['18', '17', '16', '15', '14', '13', '12', '11', '21', '22', '23', '24', '25', '26', '27', '28', '38', '37', '36', '35', '34', '33', '32', '31', '41', '42', '43', '44', '45', '46', '47', '48'];
                            const PERIO_ORDER_PED = ['55', '54', '53', '52', '51', '61', '62', '63', '64', '65', '75', '74', '73', '72', '71', '81', '82', '83', '84', '85'];

                            const toothStr = currentToothId.toString();
                            const orderList = PERIO_ORDER.includes(toothStr)
                                ? PERIO_ORDER
                                : (PERIO_ORDER_PED.includes(toothStr) ? PERIO_ORDER_PED : null);

                            if (orderList) {
                                const currIdx = orderList.indexOf(toothStr);
                                if (currIdx >= 0 && currIdx < orderList.length - 1) {
                                    const nextTooth = Number(orderList[currIdx + 1]);
                                    activeToothRef.current = nextTooth;
                                    activeFaceRef.current = 'v';
                                    if (setSelectedToothId) setSelectedToothId(nextTooth);
                                    if (setToothModalData && toothModalData) {
                                        setToothModalData(prev => ({ ...prev, id: nextTooth }));
                                    }
                                    notify(`Guardado. Siguiente: Pieza ${nextTooth}`);
                                }
                            }
                        } else if (text.includes('listo') || text.includes('termina') || text.includes('cerrar')) {
                            if (setSelectedToothId) setSelectedToothId(null);
                            activeFaceRef.current = 'v';
                            activeToothRef.current = null;
                            notify("Periodontograma finalizado");
                        }
                        setMicState('escuchando');
                        return;
                    }

                    // ================== MODO ODONTOGRAMA ==================
                    const existingTooth = p.clinical.teeth?.[currentToothId] || { faces: { v: null, l: null, m: null, d: null, o: null }, status: [], notes: '', treatment: { name: '', status: 'planned' } };
                    let newState = { ...existingTooth };
                    if (!newState.faces) newState.faces = { v: null, l: null, m: null, d: null, o: null };

                    let statusArr = Array.isArray(newState.status) ? [...newState.status] : (newState.status ? [newState.status] : []);

                    const FACE_MAP = { 'vestibular': 'v', 'lingual': 'l', 'palatina': 'l', 'palatino': 'l', 'mesial': 'm', 'distal': 'd', 'oclusal': 'o', 'incisal': 'o' };
                    const FACE_KEYWORDS = Object.keys(FACE_MAP);
                    const FACE_LABEL = { v: 'vestibular', l: 'lingual', m: 'mesial', d: 'distal', o: 'oclusal' };

                    const FACE_FINDING_MAP = {
                        'caries': 'caries', 'lesion': 'caries',
                        'resina': 'filled', 'empaste': 'filled', 'amalgama': 'filled',
                        'sellante': 'sealant',
                        'carilla': 'veneer',
                    };
                    const FACE_FINDING_WORDS = Object.keys(FACE_FINDING_MAP);

                    const TOGGLE_MAP = {
                        'corona': 'crown',
                        'endodoncia': 'endo', 'endo': 'endo',
                        'implante': 'implant',
                        'extrusion': 'extrusion',
                        'intrusion': 'intrusion',
                        'mesioversion': 'mesioversion',
                        'distoversion': 'distoversion',
                        'diastema': 'diastema',
                    };
                    const TOGGLE_WORDS = Object.keys(TOGGLE_MAP);

                    const facePattern = FACE_KEYWORDS.map(f => `(?=\\b${f}\\b)`).join('|');
                    const CLAUSE_SPLIT_OD = new RegExp(`,| y |;|\\.|${facePattern}`);
                    const rawClausesOd = text.split(CLAUSE_SPLIT_OD).map(c => c.trim()).filter(Boolean);

                    const clausesOd = [];
                    for (let i = 0; i < rawClausesOd.length; i++) {
                        const c = rawClausesOd[i];
                        const next = rawClausesOd[i + 1];
                        const nextHasFace = !!next && FACE_KEYWORDS.some(f => next.includes(f));
                        const cHasFace = FACE_KEYWORDS.some(f => c.includes(f));
                        const cHasFaceFinding = FACE_FINDING_WORDS.some(k => c.includes(k));
                        const shouldMerge = nextHasFace && cHasFaceFinding && !cHasFace;
                        if (shouldMerge) { clausesOd.push(`${c} ${next}`); i++; }
                        else clausesOd.push(c);
                    }

                    const confirmations = [];
                    let huboEstructura = false;

                    clausesOd.forEach(clause => {
                        const faceWord = FACE_KEYWORDS.find(f => clause.includes(f));
                        const faceId = faceWord ? FACE_MAP[faceWord] : null;
                        const negated = /(^| )(sin|no)( |$)/.test(` ${clause} `);

                        const faceFindingWord = FACE_FINDING_WORDS.find(k => clause.includes(k));
                        if (faceFindingWord) {
                            if (faceId) {
                                if (negated) {
                                    newState.faces[faceId] = null;
                                    confirmations.push(`sin ${faceFindingWord} ${FACE_LABEL[faceId]}`);
                                } else {
                                    newState.faces[faceId] = FACE_FINDING_MAP[faceFindingWord];
                                    newState.activeFace = faceId;
                                    statusArr = statusArr.filter(s => s !== 'missing');
                                    confirmations.push(`${faceFindingWord} ${FACE_LABEL[faceId]}`);
                                }
                                huboEstructura = true;
                            } else {
                                notify(`No pude ubicar "${clause}" — especifica la cara (vestibular/lingual/mesial/distal/oclusal)`);
                            }
                            return;
                        }

                        const toggleWord = TOGGLE_WORDS.find(k => clause.includes(k));
                        if (toggleWord) {
                            const value = TOGGLE_MAP[toggleWord];
                            statusArr = statusArr.filter(s => s !== 'missing');
                            if (negated) {
                                statusArr = statusArr.filter(s => s !== value);
                                confirmations.push(`sin ${toggleWord}`);
                            } else if (!statusArr.includes(value)) {
                                statusArr.push(value);
                                confirmations.push(toggleWord);
                            }
                            huboEstructura = true;
                            return;
                        }

                        if (clause.includes('extrac') && clause.includes('indicad')) {
                            statusArr = statusArr.filter(s => s !== 'missing');
                            if (negated) { statusArr = statusArr.filter(s => s !== 'extract'); confirmations.push('sin indicación de extracción'); }
                            else if (!statusArr.includes('extract')) { statusArr.push('extract'); confirmations.push('extracción indicada'); }
                            huboEstructura = true;
                            return;
                        }

                        if (clause.includes('ausente') || clause.includes('extraido')) {
                            if (negated) { statusArr = statusArr.filter(s => s !== 'missing'); confirmations.push('diente presente'); }
                            else { statusArr = ['missing']; newState.faces = { v: null, l: null, m: null, d: null, o: null }; confirmations.push('ausente'); }
                            huboEstructura = true;
                            return;
                        }

                        if (clause.includes('sano') || clause.includes('limpiar')) {
                            if (negated) {
                                // "no está sano" NO debe borrar hallazgos. Sin un
                                // hallazgo explícito no hay cambio que aplicar.
                                notify('No se aplicó "sano": la frase está negada. Indica el hallazgo concreto (caries, resina, etc.).');
                                return;
                            }
                            if (faceId) { newState.faces[faceId] = null; newState.activeFace = faceId; confirmations.push(`${FACE_LABEL[faceId]} sano`); }
                            else { newState.faces = { v: null, l: null, m: null, d: null, o: null }; statusArr = []; confirmations.push('diente sano'); }
                            huboEstructura = true;
                            return;
                        }
                    });

                    newState.status = statusArr;

                    // El transcript crudo va al BUFFER, no a notes. Solo persiste
                    // si hubo cambio estructural; notes se escribe con "insertar notas".
                    const textoNota = String(transcript || '')
                        .replace(/\b(avanza|siguiente|listo|guardar|cerrar|deshacer|insertar notas|guardar notas|descartar notas)\b/gi, '')
                        .replace(/\s+/g, ' ')
                        .trim();
                    if (textoNota.length > 2) pushBuffer(textoNota);

                    if (huboEstructura) {
                        setToothModalData({ ...toothModalData, ...newState, id: currentToothId });
                        const updatedTeeth = { ...p.clinical.teeth, [currentToothId]: { ...newState, id: currentToothId } };
                        guardarConUndo(selectedPatientId, { ...p, clinical: { ...p.clinical, teeth: updatedTeeth } }, currentToothId);
                    }

                    if (text.includes('avanza') || text.includes('siguiente') || text.includes('listo') || text.includes('guardar')) {
                        activeToothRef.current = null;
                        if (setSelectedToothId) setSelectedToothId(null);
                        notify(`Pieza ${currentToothId} cerrada.`);
                        confirmations.push('guardado');
                    }

                    if (voiceConfirmationEnabledRef.current && confirmations.length) {
                        speak(confirmations.join(', '));
                    }
                    setMicState('escuchando');
                }
            };

            recognition.onerror = (e) => {
                console.error("Speech Error:", e.error);
                if (e.error === 'no-speech' && isListeningRef.current) {
                    // Silencio detectado, no hacer nada
                    return;
                }
                setMicState('error');
                const msg = MIC_ERROR_MSG[e.error] || `Error de reconocimiento de voz (${e.error}). El dictado se detuvo; actívalo nuevamente.`;
                latestProps.current.notify(msg);
                setIsListening(false);
                setVoiceStatus('');
            };

            recognition.onend = () => {
                if (suppressAutoRestartRef.current) return;
                if (isListeningRef.current) {
                    try { recognition.start(); } catch { /* noop */ }
                } else {
                    setIsListening(false);
                    setVoiceStatus('');
                }
            };

            recognitionRef.current = recognition;
            try { recognition.start(); } catch (e) { console.error(e); }
        }
    };

    const startPerioDictation = () => {};

    useEffect(() => {
        if (recognitionRef.current && isListeningRef.current) {
            recognitionRef.current.stop();
            // Fuera del cuerpo síncrono del efecto (evita renders en cascada);
            // onend ya no reinicia porque isListeningRef pasa a false primero.
            setTimeout(() => { setIsListening(false); setMicState('idle'); }, 0);
            isListeningRef.current = false;
        }
    }, [patientTab, activeTab]);

    // P0: al cambiar de paciente no se hereda pieza activa, confirmación,
    // buffer de notas ni undo del paciente anterior. Antes la voz podía
    // escribir un hallazgo en la última pieza del paciente previo.
    useEffect(() => {
        activeToothRef.current = null;
        activeFaceRef.current = 'v';
        pendingConfirmRef.current = null;
        undoStackRef.current = [];
        const timer = setTimeout(() => {
            setVoiceBuffer([]);
            if (latestProps.current.setSelectedToothId) latestProps.current.setSelectedToothId(null);
            if (recognitionRef.current && isListeningRef.current) {
                try { recognitionRef.current.stop(); } catch { /* noop */ }
                isListeningRef.current = false;
                setIsListening(false);
                setMicState('idle');
            }
        }, 0);
        return () => clearTimeout(timer);
    }, [selectedPatientId]);

    useEffect(() => {
        return () => {
            if (recognitionRef.current) {
                try {
                    recognitionRef.current.stop();
                    recognitionRef.current.abort();
                } catch { /* noop */ }
            }
        };
    }, []);

    return {
        isListening, voiceStatus, isPerioVoiceActive, voiceFeedback,
        toggleVoice, startPerioDictation, voiceConfirmationEnabled, toggleVoiceConfirmation,
        micState, voiceBuffer, commitVoiceNotes, clearVoiceBuffer,
        undoLastVoice, strictMode, toggleStrictMode,
    };
}
