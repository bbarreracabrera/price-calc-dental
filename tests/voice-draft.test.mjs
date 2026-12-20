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
});

test('Evolución y notas de pieza usan dictado de borrador editable', () => {
    const evo = read('src/components/PatientEvolutionTab.jsx');
    assert.match(evo, /import DraftDictationButton/);
    assert.match(evo, /<DraftDictationButton[\s\S]{0,300}setNewEvolution\(prev/);
    assert.match(evo, /Borrador por voz \(experimental\)/);
    const tooth = read('src/components/ToothModal.jsx');
    assert.match(tooth, /import DraftDictationButton/);
    assert.match(tooth, /<DraftDictationButton[\s\S]{0,400}setToothModalData\(prev/);
    assert.match(tooth, /notes: prev\.notes/);
    assert.match(tooth, /revisa antes de Guardar Clínica/);
});
