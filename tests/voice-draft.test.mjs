import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('dictado de borrador: Web Speech es-CL, sin autoguardado, entrega texto editable', () => {
    const c = read('src/components/DraftDictationButton.jsx');
    assert.match(c, /SpeechRecognition/);
    assert.match(c, /rec\.lang = 'es-CL'/);
    assert.match(c, /rec\.continuous = true/);
    assert.match(c, /isFinal/);
    assert.match(c, /onText\?\.\(clean\)/);
    assert.doesNotMatch(c, /savePatientData|saveToSupabase/);
    assert.match(c, /no se guarda solo/);
    assert.match(c, /VITE_ENABLE_BROWSER_VOICE === 'true'/);
    assert.match(c, /if \(!mode\) return null/);
});

test('Evolución y notas de pieza usan dictado de borrador editable', () => {
    const evo = read('src/components/PatientEvolutionTab.jsx');
    assert.match(evo, /import DraftDictationButton/);
    assert.match(evo, /<DraftDictationButton[\s\S]{0,400}setNewEvolution\(prev/);
    assert.match(evo, /Borrador por voz: revisa y edita antes de guardar/);
    const tooth = read('src/components/ToothModal.jsx');
    assert.match(tooth, /import DraftDictationButton/);
    assert.match(tooth, /<DraftDictationButton[\s\S]{0,400}setToothModalData\(prev/);
    assert.match(tooth, /notes: prev\.notes/);
    assert.match(tooth, /revisa antes de Guardar Clínica/);
    assert.match(evo, /field="evolution"/);
    assert.match(tooth, /field="tooth_note"/);
});

test('Web Speech queda apagado por defecto hasta proveedor con DPA (gate legal)', () => {
    const voice = read('src/hooks/useVoiceAssistant.js');
    assert.match(voice, /VITE_ENABLE_BROWSER_VOICE !== 'true'[\s\S]{0,500}dictado por voz está deshabilitado hasta conectar el proveedor/);
    const comp = read('src/components/DraftDictationButton.jsx');
    assert.match(comp, /Gate legal P0/);
});
