import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { isValidFdiTooth, ADULT_FDI, PRIMARY_FDI } from '../src/utils/dentalFdi.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('FDI: la voz no acepta piezas inexistentes (19, 20, 29, 30, 39, 40)', () => {
    for (const bad of [19, 20, 29, 30, 39, 40, 49, 50, 56, 60, 66, 70, 76, 80, 86]) {
        assert.equal(isValidFdiTooth(bad, 'adulto'), false, `adulto ${bad}`);
        assert.equal(isValidFdiTooth(bad, 'mixto'), false, `mixto ${bad}`);
    }
    for (const ok of [11, 18, 21, 28, 31, 38, 41, 48]) assert.equal(isValidFdiTooth(ok, 'adulto'), true);
    for (const ok of [51, 55, 61, 65, 71, 75, 81, 85]) {
        assert.equal(isValidFdiTooth(ok, 'pediatrico'), true);
        assert.equal(isValidFdiTooth(ok, 'mixto'), true);
    }
    assert.equal(isValidFdiTooth(18, 'pediatrico'), false);
    assert.equal(ADULT_FDI.size, 32);
    assert.equal(PRIMARY_FDI.size, 20);
});

test('ToothModal preserva el perio cuando guarda desde odontograma', () => {
    const modal = read('src/components/ToothModal.jsx');
    assert.match(modal, /toothModalData\.mode === 'perio'/);
    assert.match(modal, /: \{ \.\.\.\(p\.clinical\?\.perio \|\| \{\}\) \}/);
});

test('Dentición por paciente: fuente única en App y PerioTab sin estado local', () => {
    const app = read('src/App.jsx');
    assert.match(app, /patientRecords\[selectedPatientId\]\?\.clinical\?\.dentition/);
    assert.match(app, /clinical: \{ \.\.\.p\.clinical, dentition: type \}/);
    assert.doesNotMatch(app, /useState\('adulto'\)/);
    const workspace = read('src/components/PatientWorkspace.jsx');
    assert.match(workspace, /<PerioTab[\s\S]{0,600}odontogramType=\{odontogramType\}/);
    const perio = read('src/components/PerioTab.jsx');
    assert.doesNotMatch(perio, /const \[perioDentition, setPerioDentition\] = useState/);
    assert.match(perio, /const perioDentition = odontogramType \|\| 'adulto'/);
    assert.match(perio, /onClick=\{\(\) => setOdontogramType\?\.\(type\)\}/);
});

test('Voz: reset al cambiar de paciente y validación FDI compartida', () => {
    const voice = read('src/hooks/useVoiceAssistant.js');
    assert.match(voice, /import \{ isValidFdiTooth \} from '\.\.\/utils\/dentalFdi'/);
    assert.match(voice, /useEffect\(\(\) => \{[\s\S]{0,600}activeToothRef\.current = null;[\s\S]{0,600}pendingConfirmRef\.current = null;[\s\S]{0,300}undoStackRef\.current = \[\];/);
    assert.match(voice, /\}, \[selectedPatientId\]\);/);
    assert.match(voice, /setVoiceBuffer\(\[\]\)/);
    const app = read('src/App.jsx');
    assert.match(app, /setToothModalData\(prev => \(\{ \.\.\.prev, id: null, perio: undefined, mode: 'hallazgos' \}\)\)/);
});

test('Voz: negación en sano no borra, FDI inválida no cae en pieza activa y buffer limpia comandos', () => {
    const voice = read('src/hooks/useVoiceAssistant.js');
    assert.match(voice, /if \(clause\.includes\('sano'\) \|\| clause\.includes\('limpiar'\)\) \{[\s\S]{0,500}if \(negated\) \{[\s\S]{0,300}No se aplicó "sano"/);
    assert.match(voice, /const mention = text\.match\(\/\\b\(\?:diente\|pieza\)\\s\+\(\\d\{1,3\}\)\\b\/\)/);
    assert.match(voice, /if \(mention\) \{[\s\S]{0,600}esPiezaValida\(candidata, odontogramType \|\| 'adulto'\)/);
    assert.match(voice, /guardarConUndo\(selectedPatientId, \{ \.\.\.pWithImplant/);
    assert.match(voice, /const textoNota = String\(transcript \|\| ''\)[\s\S]{0,500}replace\([\s\S]{0,300}avanza\|siguiente\|listo\|guardar/);
    assert.match(voice, /if \(textoNota\.length > 2\) pushBuffer\(textoNota\)/);
});

test('Voz: undo guarda solo la pieza/perio afectados y no restaura la ficha completa', () => {
    const voice = read('src/hooks/useVoiceAssistant.js');
    assert.match(voice, /const pushUndo = \(patientId, data, toothId = null\)/);
    assert.match(voice, /hadTooth/);
    assert.match(voice, /hadPerio/);
    assert.match(voice, /if \(last\.toothId\) \{[\s\S]{0,700}const latest = latestProps\.current\.getPatient\(last\.patientId\)/);
    assert.match(voice, /clinical: \{ \.\.\.latest\.clinical, teeth, perio \}/);
    assert.match(voice, /guardarConUndo\(selectedPatientId, \{ \.\.\.p, clinical: \{ \.\.\.p\.clinical, teeth: updatedTeeth \} \}, currentToothId\)/);
});
