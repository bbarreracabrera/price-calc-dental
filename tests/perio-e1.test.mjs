import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
    PERIO_SCHEMA_VERSION,
    editablePerioTooth,
    formatFdiLabel,
    getPerioSchemaVersion,
    getSnapshotNoteSummary,
    getToothPerio,
    getToothStatusFlags,
    listPerioNotes,
    normalizePatientPerioForRead,
    normalizePerioHistory,
    normalizePerioMap,
    normalizePerioTooth,
    normalizeToothStatus,
    parsePerioFlag,
    parsePerioNumber,
    stampPerioTooth,
    toggleToothImplant,
    updatePatientPerioTooth,
    updatePerioTooth,
} from '../src/utils/perioData.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

// ============================================================================
// 1. Lectura tolerante: valores, tipos y bordes. Vacío ≠ 0 y nada se inventa.
// ============================================================================
test('normaliza valores actuales: strings numéricos, negativos, 0, vacíos y "-" sin inventar ceros', () => {
    const raw = {
        pd_v: ['4', '-', null, 2.5], // el 4.º elemento sobra: la UI solo tiene 3 sitios
        pd_l: ['', undefined, ' 3 '],
        mg_v: [0, '-2', '-'],
        mg_l: ['1,5', null],
        bop_v: [1, '0', 'false'],
        bop_l: ['true', 0, 'si'],
        pus_v: [0, '1', 'no'],
        pus_l: [null, 'sí', 'cualquier-cosa'],
        mobility: '2',
        furcation: '9',
        note: ' revisar ',
        prognosis: 'favorable',
        furcationSites: { v: 2 },
        customUnknown: { deep: [1, 2] },
        schemaVersion: 7,
    };
    const before = JSON.stringify(raw);
    const view = normalizePerioTooth(raw);

    assert.deepEqual(view.pd_v, [4, '', '']);
    assert.deepEqual(view.pd_l, ['', '', 3]);
    assert.deepEqual(view.mg_v, [0, -2, '']);
    assert.deepEqual(view.mg_l, [1.5, '', '']);
    assert.deepEqual(view.bop_v, [true, false, false]);
    assert.deepEqual(view.bop_l, [true, false, true]);
    assert.deepEqual(view.pus_v, [false, true, false]);
    assert.deepEqual(view.pus_l, [false, true, false]);
    assert.equal(view.mobility, 2);
    assert.equal(view.furcation, 3); // grado fuera de 0-3 se acota; no se inventa uno clínico nuevo
    assert.equal(view.note, ' revisar ');
    assert.equal(view.prognosis, 'favorable');
    // Claves desconocidas y legadas intactas (no se pierden ni se reemplazan).
    assert.deepEqual(view.furcationSites, { v: 2 });
    assert.deepEqual(view.customUnknown, { deep: [1, 2] });
    assert.equal(view.schemaVersion, 7);
    // Lectura pura: no muta la entrada.
    assert.equal(JSON.stringify(raw), before);
});

test('normaliza piezas vacías, nulas o corruptas a la forma mínima sin lanzar', () => {
    for (const raw of [undefined, null, 'texto', 42, [], true]) {
        const view = normalizePerioTooth(raw);
        assert.deepEqual(view.pd_v, ['', '', '']);
        assert.deepEqual(view.pd_l, ['', '', '']);
        assert.deepEqual(view.mg_v, ['', '', '']);
        assert.deepEqual(view.mg_l, ['', '', '']);
        assert.deepEqual(view.bop_v, [false, false, false]);
        assert.deepEqual(view.bop_l, [false, false, false]);
        assert.deepEqual(view.pus_v, [false, false, false]);
        assert.deepEqual(view.pus_l, [false, false, false]);
        assert.equal(view.mobility, 0);
        assert.equal(view.furcation, 0);
        assert.equal(view.note, '');
        assert.equal(view.prognosis, '');
        assert.equal(view.schemaVersion, undefined);
    }
});

test('parsePerioNumber y parsePerioFlag aceptan formatos previos y no convierten "false"/"-" en verdadero', () => {
    assert.equal(parsePerioNumber('3'), 3);
    assert.equal(parsePerioNumber(' -2 '), -2);
    assert.equal(parsePerioNumber('1,5'), 1.5);
    assert.equal(parsePerioNumber(0), 0);
    assert.equal(parsePerioNumber('-'), '');
    assert.equal(parsePerioNumber(''), '');
    assert.equal(parsePerioNumber(null), '');
    assert.equal(parsePerioNumber('3 mm'), '');
    assert.equal(parsePerioNumber(Infinity), '');
    assert.equal(parsePerioNumber(NaN), '');

    assert.equal(parsePerioFlag(true), true);
    assert.equal(parsePerioFlag(false), false);
    assert.equal(parsePerioFlag(1), true);
    assert.equal(parsePerioFlag(0), false);
    assert.equal(parsePerioFlag('1'), true);
    assert.equal(parsePerioFlag('0'), false);
    assert.equal(parsePerioFlag('true'), true);
    assert.equal(parsePerioFlag('false'), false);
    assert.equal(parsePerioFlag('si'), true);
    assert.equal(parsePerioFlag('sí'), true);
    assert.equal(parsePerioFlag('no'), false);
    assert.equal(parsePerioFlag(''), false);
    assert.equal(parsePerioFlag(null), false);
    assert.equal(parsePerioFlag('texto-raro'), false);
});

// ============================================================================
// 2. Formatos legados (pd/mg/bop objetos) y precedencia sin mezclar.
// ============================================================================
test('lee el formato antiguo pd/mg/bop como objetos vd/v/vm y ld/l/lm', () => {
    const legacy = {
        pd: { vd: '4', v: '2', vm: '3', ld: '3', l: '1', lm: '2' },
        mg: { vd: 0, v: 0, vm: -1, ld: '0', l: '0', lm: '0' },
        bop: { vd: true, v: false, vm: true, ld: false, l: true, lm: false },
        pus: true, // booleano único de versión muy antigua: no se reparte entre sitios
        mobility: '1',
        furcation: 0,
        note: 'nota legada',
        custom: 'x',
    };
    const view = normalizePerioTooth(legacy);
    assert.deepEqual(view.pd_v, [4, 2, 3]);
    assert.deepEqual(view.pd_l, [3, 1, 2]);
    assert.deepEqual(view.mg_v, [0, 0, -1]);
    // (0, 0, 0) del legado son ceros explícitos, no vacíos.
    assert.deepEqual(view.mg_l, [0, 0, 0]);
    assert.deepEqual(view.bop_v, [true, false, true]);
    assert.deepEqual(view.bop_l, [false, true, false]);
    // `pus` booleano no se distribuye por sitio: se conserva y los sitios quedan sin dato.
    assert.deepEqual(view.pus_v, [false, false, false]);
    assert.deepEqual(view.pus_l, [false, false, false]);
    assert.equal(view.pus, true);
    assert.equal(view.note, 'nota legada');
    assert.equal(view.custom, 'x');
    // Los campos legados originales no se borran.
    assert.deepEqual(view.pd, legacy.pd);
    assert.deepEqual(view.bop, legacy.bop);
});

test('precedencia: si el campo actual existe, gana completo para ambas caras; no mezcla con el legado', () => {
    const legacy = {
        pd: { vd: '9', v: '9', vm: '9', ld: '9', l: '9', lm: '9' },
        mg: { vd: '8', v: '8', vm: '8', ld: '8', l: '8', lm: '8' },
        bop: { vd: true, v: true, vm: true, ld: true, l: true, lm: true },
    };
    // pd actual solo en vestibular: el lado lingual/palatino NO se completa con pd legado.
    const mix = normalizePerioTooth({ ...legacy, pd_v: ['1', '2', '3'] });
    assert.deepEqual(mix.pd_v, [1, 2, 3]);
    assert.deepEqual(mix.pd_l, ['', '', '']);
    // mg y bop no tienen campo actual: usan legado.
    assert.deepEqual(mix.mg_v, [8, 8, 8]);
    assert.deepEqual(mix.bop_v, [true, true, true]);

    // Campo actual con slots vacíos (p. ej. limpiado por el usuario) gana; no resucita el legado.
    const cleared = normalizePerioTooth({ ...legacy, pd_v: ['', '', ''], pd_l: ['', '', ''] });
    assert.deepEqual(cleared.pd_v, ['', '', '']);
    assert.deepEqual(cleared.pd_l, ['', '', '']);

    // pd en formato array-like {0,1,2} también se acepta como actual.
    const arrayLike = normalizePerioTooth({ pd_v: { 0: '5', 1: '4', 2: '3' }, pd_l: ['1', '1', '1'] });
    assert.deepEqual(arrayLike.pd_v, [5, 4, 3]);
    assert.deepEqual(arrayLike.pd_l, [1, 1, 1]);
});

test('getToothPerio no crea piezas ni muta el mapa; normalizePerioMap conserva las claves existentes', () => {
    const perio = {
        '16': { pd_v: ['3', '2', '1'], note: 'n16' },
        '26': { pd: { vd: '4', v: '2', vm: '3' } },
    };
    const before = JSON.stringify(perio);
    const sixteen = getToothPerio(perio, 16);
    assert.deepEqual(sixteen.pd_v, [3, 2, 1]);
    assert.equal(sixteen.note, 'n16');
    const missing = getToothPerio(perio, 36);
    assert.deepEqual(missing.pd_v, ['', '', '']);
    assert.equal(Object.prototype.hasOwnProperty.call(perio, '36'), false);
    assert.equal(JSON.stringify(perio), before);

    const map = normalizePerioMap(perio);
    assert.deepEqual(Object.keys(map), ['16', '26']);
    assert.deepEqual(map['16'].note, 'n16');
    assert.deepEqual(map['26'].pd_v, [4, 2, 3]);
    assert.equal(JSON.stringify(perio), before);
    assert.deepEqual(normalizePerioMap(null), {});
    assert.deepEqual(normalizePerioMap('no-es-mapa'), {});
});

// ============================================================================
// 3. Escritura preservadora: claves desconocidas, legado, historia y no mutar.
// ============================================================================
function makePatient() {
    return {
        id: 'pac-1',
        personal: { legalName: 'Paciente Sintético' },
        clinical: {
            dentition: 'adulto',
            teeth: {
                '16': { status: ['implant'], customTooth: 'keep' },
                '26': { status: 'missing' },
            },
            perio: {
                '16': {
                    pd_v: ['3', '2', '1'], pd_l: ['', '', ''],
                    mg_v: [0, 0, -1], mg_l: ['', '', ''],
                    bop_v: [true, false, false], bop_l: [false, false, false],
                    pus_v: [false, false, false], pus_l: [false, false, false],
                    mobility: 1, furcation: 2,
                    note: 'nota 16', prognosis: 'favorable',
                    furcationSites: { v: 2 },
                    plaque_v: [true, false, false],
                    customFuture: { revision: 7 },
                    schemaVersion: 3,
                },
                '26': { pd_v: ['', '', ''], note: 'nota 26' },
            },
            hygiene: { '16': { v: true, m: false, d: false, l: false } },
            perioHistory: [
                { id: 'snap-1', date: '19-12-2026 a las 10:00', notes: 'histórica', stats: { bop: 10 }, perio: { '16': { note: 'nota histórica' } }, perioDentition: 'adulto' },
            ],
            extraClinical: 'intacto',
        },
        other: 'intacto',
    };
}

test('updatePatientPerioTooth: edita un sitio, conserva todo lo demás y no muta al paciente', () => {
    const patient = makePatient();
    const original = JSON.stringify(patient);
    const next = updatePatientPerioTooth(patient, '16', (tooth) => ({
        ...tooth,
        pd_v: ['4', tooth.pd_v[1], tooth.pd_v[2]],
    }));

    assert.equal(JSON.stringify(patient), original); // puro
    // El sitio editado queda con el valor entregado ("4"); los no editados
    // conservan su string crudo. La vista normaliza a números.
    assert.deepEqual(next.clinical.perio['16'].pd_v, ['4', '2', '1']);
    assert.deepEqual(normalizePerioTooth(next.clinical.perio['16']).pd_v, [4, 2, 1]);
    assert.equal(next.clinical.perio['16'].pd_v[1], '2');
    assert.equal(next.clinical.perio['16'].note, 'nota 16');
    assert.equal(next.clinical.perio['16'].prognosis, 'favorable');
    assert.deepEqual(next.clinical.perio['16'].furcationSites, { v: 2 });
    assert.deepEqual(next.clinical.perio['16'].plaque_v, [true, false, false]);
    assert.deepEqual(next.clinical.perio['16'].customFuture, { revision: 7 });
    assert.equal(next.clinical.perio['16'].schemaVersion, 3); // no degrada una versión futura
    assert.equal(next.clinical.perio['16'].mobility, 1);
    // Resto del paciente, piezas y contexto intactos.
    assert.deepEqual(next.clinical.perio['26'], patient.clinical.perio['26']);
    assert.deepEqual(next.clinical.teeth, patient.clinical.teeth);
    assert.deepEqual(next.clinical.hygiene, patient.clinical.hygiene);
    assert.deepEqual(next.clinical.perioHistory, patient.clinical.perioHistory);
    assert.equal(next.clinical.extraClinical, 'intacto');
    assert.equal(next.other, 'intacto');
    // No se agregan claves no-diente al mapa perio (PRATab y stats iteran claves como dientes).
    assert.deepEqual(Object.keys(next.clinical.perio), ['16', '26']);
    assert.equal(next.clinical.perio.schemaVersion, undefined);
});

test('updatePerioTooth: sella schemaVersion 2, conserva claves desconocidas y materializa legado sin perderlo', () => {
    const legacyTooth = {
        pd: { vd: '4', v: '2', vm: '3', ld: '3', l: '1', lm: '2' },
        bop: { vd: true, v: false, vm: true, ld: false, l: true, lm: false },
        note: 'nota legada',
        prognosis: 'reservado',
        custom: 'x',
    };
    const edited = updatePerioTooth(legacyTooth, { mg_v: [0, 1, 2] });
    assert.equal(edited.schemaVersion, PERIO_SCHEMA_VERSION);
    // Solo se materializa el campo editado (mg); pd sigue solo en formato legado
    // y se lee por fallback, sin escribirse ni convertirse.
    assert.equal(edited.pd_v, undefined);
    assert.equal(edited.pd_l, undefined);
    assert.deepEqual(normalizePerioTooth(edited).pd_v, [4, 2, 3]);
    assert.deepEqual(normalizePerioTooth(edited).pd_l, [3, 1, 2]);
    assert.deepEqual(edited.mg_v, [0, 1, 2]);
    assert.deepEqual(edited.mg_l, ['', '', '']);
    assert.equal(edited.note, 'nota legada');
    assert.equal(edited.prognosis, 'reservado');
    assert.equal(edited.custom, 'x');
    // Legado preservado como respaldo, no borrado.
    assert.deepEqual(edited.pd, legacyTooth.pd);
    assert.deepEqual(edited.bop, legacyTooth.bop);
    // Tras escribir, los arrays actuales tienen precedencia y el valor editado no se pierde.
    const reread = normalizePerioTooth(edited);
    assert.deepEqual(reread.pd_v, [4, 2, 3]);
    assert.deepEqual(reread.mg_v, [0, 1, 2]);
    assert.deepEqual(reread.bop_v, [true, false, true]);

    // Editar un sitio de un diente solo-legado parte de sus valores legados y
    // materializa ambas caras de pd (la hermana no se pierde); el legado queda.
    const siteEdited = updatePerioTooth(legacyTooth, (tooth) => ({
        ...tooth,
        pd_v: ['5', tooth.pd_v[1], tooth.pd_v[2]],
    }));
    // El valor editado queda tal como lo entregó la receta ("5"); el resto de
    // la cara materializada viene de la base normalizada (números).
    assert.deepEqual(siteEdited.pd_v, ['5', 2, 3]);
    assert.deepEqual(siteEdited.pd_l, [3, 1, 2]);
    assert.deepEqual(normalizePerioTooth(siteEdited).pd_v, [5, 2, 3]);
    assert.deepEqual(normalizePerioTooth(siteEdited).pd_l, [3, 1, 2]);
    assert.equal(siteEdited.pd.vd, '4'); // respaldo legado intacto
    // Los campos legados que no se editaron (bop) no se materializan.
    assert.equal(siteEdited.bop_v, undefined);
    assert.deepEqual(normalizePerioTooth(siteEdited).bop_v, [true, false, true]);
});

test('escritura preservadora: un sitio editado no convierte los tipos de los sitios no editados', () => {
    // Dato viejo con strings (como los guardaba SiteNumberCell).
    const raw = { pd_v: ['3', '2', '1'], pd_l: ['1', '1', '1'], note: 'previa', custom: 'x' };
    const edited = updatePerioTooth(raw, (tooth) => ({
        ...tooth,
        pd_v: ['4', tooth.pd_v[1], tooth.pd_v[2]],
    }));
    // El sitio editado queda como lo entregó la UI ("4"); los otros conservan su string crudo.
    assert.deepEqual(edited.pd_v, ['4', '2', '1']);
    assert.deepEqual(edited.pd_l, ['1', '1', '1']);
    // La vista normaliza a números sin persistir esa conversión.
    assert.deepEqual(normalizePerioTooth(edited).pd_v, [4, 2, 1]);
    assert.deepEqual(normalizePerioTooth(edited).pd_l, [1, 1, 1]);
    assert.equal(edited.note, 'previa');
    assert.equal(edited.custom, 'x');
    assert.equal(edited.schemaVersion, PERIO_SCHEMA_VERSION);
    assert.equal(raw.pd_v[0], '3'); // no muta
    // Un cambio que no modifica nada no reescribe arrays ni agrega defaults.
    const unchanged = updatePerioTooth(raw, (tooth) => tooth);
    assert.deepEqual(unchanged.pd_v, ['3', '2', '1']);
    assert.equal(unchanged.mg_v, undefined);
    assert.equal(unchanged.note, 'previa');
    assert.equal(unchanged.schemaVersion, PERIO_SCHEMA_VERSION);

    // Incluso si una receta mutara la base en sitio y la devolviera, el cambio
    // se detecta contra la referencia y no se pierde.
    const mutated = updatePerioTooth(raw, (tooth) => {
        tooth.pd_v[0] = '5';
        return tooth;
    });
    assert.deepEqual(mutated.pd_v, ['5', '2', '1']);
    assert.deepEqual(normalizePerioTooth(mutated).pd_v, [5, 2, 1]);
    assert.equal(raw.pd_v[0], '3');
});

test('stampPerioTooth / editablePerioTooth: versión aditiva, sin bajar versiones futuras y sin mutar', () => {
    const raw = { pd_v: ['3', '2', '1'], note: 'n' };
    const before = JSON.stringify(raw);
    const stamped = stampPerioTooth(raw);
    assert.equal(stamped.schemaVersion, PERIO_SCHEMA_VERSION);
    assert.equal(stamped.note, 'n');
    assert.equal(raw.schemaVersion, undefined);
    assert.equal(JSON.stringify(raw), before);
    assert.equal(stampPerioTooth({ schemaVersion: 1 }).schemaVersion, PERIO_SCHEMA_VERSION);
    assert.equal(stampPerioTooth({ schemaVersion: 9 }).schemaVersion, 9);
    assert.equal(getPerioSchemaVersion({ schemaVersion: 2 }), 2); // lectura tolerante intacta
    assert.equal(getPerioSchemaVersion({}), 0);
    assert.equal(getPerioSchemaVersion(null), 0);
    const editable = editablePerioTooth(raw);
    assert.equal(editable.schemaVersion, PERIO_SCHEMA_VERSION);
    // La base de edición conserva el crudo (string) de arrays actuales...
    assert.deepEqual(editable.pd_v, ['3', '2', '1']);
    // ...y la vista normaliza para mostrar/calcular.
    assert.deepEqual(normalizePerioTooth(editable).pd_v, [3, 2, 1]);
    assert.equal(raw.schemaVersion, undefined);
});

test('lectura normalizada no persiste schemaVersion ni migra datos; el original queda intacto', () => {
    const raw = { pd: { vd: '3', v: '2', vm: '1' }, note: 'n' };
    const view = normalizePerioTooth(raw);
    assert.equal(view.schemaVersion, undefined);
    assert.equal(raw.schemaVersion, undefined);
    assert.equal(raw.pd_v, undefined);
    assert.deepEqual(view.pd_v, [3, 2, 1]);
});

// ============================================================================
// 4. toggleImplant / estado de piezas (clinical.teeth, nunca clinical.perio).
// ============================================================================
test('toggleToothImplant: agregar implante quita missing; quitar conserva otros estados; no toca perio', () => {
    const patient = makePatient();
    patient.clinical.teeth['17'] = { status: ['missing', 'caries'], custom: 1 };
    patient.clinical.teeth['27'] = { status: ['implant', 'caries'] };
    patient.clinical.teeth['36'] = { status: 'implant' };
    patient.clinical.teeth['37'] = { status: 'missing' };
    patient.clinical.teeth['46'] = { status: null };
    patient.clinical.teeth['47'] = {};
    const original = JSON.stringify(patient);

    // Agregar implante a pieza ausente (status string): quita missing.
    const p16 = toggleToothImplant(patient, '16');
    // '16' ya tenía ['implant']: al alternar se quita y queda null.
    assert.equal(p16.clinical.teeth['16'].status, null);
    assert.equal(p16.clinical.teeth['16'].customTooth, 'keep');

    // '17' tenía ['missing','caries'] + no implant: agrega implant y elimina missing.
    const p17 = toggleToothImplant(patient, '17');
    assert.deepEqual(p17.clinical.teeth['17'].status, ['caries', 'implant']);
    assert.equal(p17.clinical.teeth['17'].custom, 1);

    // '37' string 'missing': agregar implante elimina missing.
    const p37 = toggleToothImplant(patient, '37');
    assert.deepEqual(p37.clinical.teeth['37'].status, ['implant']);

    // '27' ['implant','caries']: quitar implant conserva caries.
    const p27 = toggleToothImplant(patient, '27');
    assert.deepEqual(p27.clinical.teeth['27'].status, ['caries']);

    // '36' string 'implant': quitar deja null.
    const p36 = toggleToothImplant(patient, '36');
    assert.equal(p36.clinical.teeth['36'].status, null);

    // '46' null: agregar implante.
    const p46 = toggleToothImplant(patient, '46');
    assert.deepEqual(p46.clinical.teeth['46'].status, ['implant']);

    // '47' sin status: agregar implante.
    const p47 = toggleToothImplant(patient, '47');
    assert.deepEqual(p47.clinical.teeth['47'].status, ['implant']);

    // Ningún resultado deja missing + implant juntos; ningún caso toca perio.
    const cases = [
        [p16, '16'], [p17, '17'], [p37, '37'], [p27, '27'],
        [p36, '36'], [p46, '46'], [p47, '47'],
    ];
    for (const [result, toggled] of cases) {
        for (const id of Object.keys(result.clinical.teeth)) {
            const flags = getToothStatusFlags(result, id);
            assert.equal(flags.missing && flags.implant, false, `pieza ${id} con missing+implant`);
        }
        // La pieza tocada siempre queda con array o null (nunca string suelto).
        const toggledStatus = result.clinical.teeth[toggled].status;
        assert.ok(Array.isArray(toggledStatus) || toggledStatus === null, `status normalizado en ${toggled}`);
        assert.deepEqual(result.clinical.perio, patient.clinical.perio);
        assert.deepEqual(result.clinical.perioHistory, patient.clinical.perioHistory);
        assert.deepEqual(result.clinical.hygiene, patient.clinical.hygiene);
    }
    // Puro: la entrada no cambia.
    assert.equal(JSON.stringify(patient), original);

    // status inválido/objeto no rompe; se normaliza a [] y agregar implante funciona.
    const weird = { clinical: { teeth: { '11': { status: { raro: true } } } } };
    assert.deepEqual(normalizeToothStatus({ raro: true }), []);
    const p11 = toggleToothImplant(weird, '11');
    assert.deepEqual(p11.clinical.teeth['11'].status, ['implant']);
});

test('getToothStatusFlags tolera status string, array, null y ausente; no confunde perio con state', () => {
    const patient = {
        clinical: {
            teeth: {
                '16': { status: 'missing' },
                '17': { status: ['implant', 'missing'] },
                '26': { status: null },
                '27': {},
            },
            perio: { '16': { note: 'n' } },
        },
    };
    assert.deepEqual(getToothStatusFlags(patient, '16'), { missing: true, implant: false, status: ['missing'] });
    assert.deepEqual(getToothStatusFlags(patient, '17'), { missing: true, implant: true, status: ['implant', 'missing'] });
    assert.deepEqual(getToothStatusFlags(patient, '26'), { missing: false, implant: false, status: [] });
    assert.deepEqual(getToothStatusFlags(patient, '27'), { missing: false, implant: false, status: [] });
    assert.deepEqual(getToothStatusFlags(patient, '36'), { missing: false, implant: false, status: [] });
});

// ============================================================================
// 5. Compatibilidad con PRATab/stats: sin claves no-diente y sin alterar BOP.
// ============================================================================
test('el sello de versión no contamina PRATab ni los conteos: schemaVersion vive dentro de la pieza', () => {
    const patient = {
        id: 'p',
        clinical: {
            perio: {
                '16': { bop_v: [true, false, false], bop_l: [false, false, false], pd_v: ['4', '2', '3'], pd_l: ['', '', ''], note: 'n' },
                '26': { bop_v: [false, false, true], bop_l: [true, false, false], pd_v: ['', '', ''], pd_l: ['3', '2', '1'] },
            },
        },
    };
    const next = updatePatientPerioTooth(patient, '16', (tooth) => ({ ...tooth, pd_v: ['5', tooth.pd_v[1], tooth.pd_v[2]] }));
    assert.deepEqual(Object.keys(next.clinical.perio), ['16', '26']);
    assert.equal(next.clinical.perio.schemaVersion, undefined);

    // Réplica del prellenado de PRATab.jsx: itera claves de clinical.perio como dientes.
    let bopPositive = 0;
    let teethWithPerio = 0;
    for (const toothId in next.clinical.perio) {
        const perio = next.clinical.perio[toothId];
        bopPositive += (perio.bop_v || []).filter(Boolean).length;
        bopPositive += (perio.bop_l || []).filter(Boolean).length;
        teethWithPerio += 1;
    }
    assert.equal(teethWithPerio, 2);
    assert.equal(bopPositive, 3); // 16:1 + 26:2; no cambia por el sello
    // El sello existe dentro de la pieza editada, no en el mapa.
    assert.equal(next.clinical.perio['16'].schemaVersion, PERIO_SCHEMA_VERSION);
    assert.equal(next.clinical.perio['26'].schemaVersion, undefined);
});

// ============================================================================
// 6. Historial y notas: lectura tolerante y resumen sin perder notas por pieza.
// ============================================================================
test('listPerioNotes ordena por FDI, incluye solo nota/pronóstico no vacíos y no muta', () => {
    const perio = {
        '26': { note: '  nota 26  ', prognosis: 'reservado' },
        '16': { note: 'nota 16', custom: 'x' },
        '36': { note: '', prognosis: 'desfavorable' },
        '46': { note: '   ' },
        '17': { note: 'nota 17' },
        '27': { note: 'nota 27' },
        '37': { note: 'nota 37' },
        '47': { note: 'nota 47' },
    };
    const before = JSON.stringify(perio);
    const notas = listPerioNotes(perio);
    assert.deepEqual(notas.map((n) => n.toothId), ['16', '17', '26', '27', '36', '37', '47']);
    assert.equal(notas[0].toothLabel, '1.6');
    assert.equal(notas[0].note, 'nota 16');
    assert.equal(notas.find((n) => n.toothId === '26').note, 'nota 26');
    assert.equal(notas.find((n) => n.toothId === '36').note, '');
    assert.equal(notas.find((n) => n.toothId === '36').prognosis, 'desfavorable');
    assert.equal(JSON.stringify(perio), before);
    assert.deepEqual(listPerioNotes(null), []);
});

test('getSnapshotNoteSummary: examNote > notes legado > notas por pieza; trunca y no inventa', () => {
    const perio = {
        '16': { note: 'nota 16' },
        '17': { note: 'nota 17' },
        '26': { note: 'nota 26' },
        '27': { note: 'nota 27' },
        '37': { note: 'nota 37' },
        '47': { note: 'nota 47' },
    };
    assert.equal(
        getSnapshotNoteSummary({ examNote: 'global', notes: 'legado', perio }),
        'global',
    );
    assert.equal(getSnapshotNoteSummary({ notes: 'legado', perio }), 'legado');
    assert.equal(
        getSnapshotNoteSummary({ perio }),
        '1.6: nota 16 · 1.7: nota 17 · 2.6: nota 26 · 2.7: nota 27 · +2 piezas',
    );
    assert.equal(getSnapshotNoteSummary({ perio: { '16': { note: 'solo' } } }), '1.6: solo');
    assert.equal(getSnapshotNoteSummary({ perio: { '16': { note: '   ' } } }), '');
    assert.equal(getSnapshotNoteSummary({}), '');
    assert.equal(getSnapshotNoteSummary(null), '');
    assert.equal(getSnapshotNoteSummary('texto'), '');

    const long = getSnapshotNoteSummary({ examNote: 'x'.repeat(500) });
    assert.ok(long.length <= 280);
    assert.ok(long.endsWith('…'));

    // Formato legado dentro de la copia perio del snapshot.
    assert.equal(
        getSnapshotNoteSummary({ perio: { '16': { pd: { vd: '4', v: '2', vm: '3' }, note: 'nota legada' } } }),
        '1.6: nota legada',
    );
});

test('normalizeSnapshot / normalizePerioHistory: conservan stats, higiene, fechas, notas y claves desconocidas', () => {
    const history = [
        {
            id: 's1',
            date: '19-12-2026 a las 10:00',
            notes: 'histórica',
            stats: { bop: 12, plaque: 20, nic: 3 },
            perioDentition: 'adulto',
            hygiene: { '16': { v: true, m: false, d: false, l: false } },
            perio: { '16': { pd: { vd: '4', v: '2', vm: '3' }, note: 'n16' } },
            extraSnapshot: 'keep',
        },
        { id: 's2', perio: null, examNote: 'global', stats: { bop: 8 } },
        'snapshot-corrupto',
    ];
    const before = JSON.stringify(history);
    const normalized = normalizePerioHistory(history);
    assert.equal(normalized.length, 3); // no descarta snapshots
    assert.equal(normalized[0].id, 's1');
    assert.equal(normalized[0].notes, 'histórica');
    assert.deepEqual(normalized[0].stats, history[0].stats);
    assert.deepEqual(normalized[0].hygiene, history[0].hygiene);
    assert.equal(normalized[0].perioDentition, 'adulto');
    assert.equal(normalized[0].extraSnapshot, 'keep');
    assert.deepEqual(normalized[0].perio['16'].pd_v, [4, 2, 3]);
    assert.equal(normalized[0].perio['16'].note, 'n16');
    assert.equal(normalized[1].examNote, 'global');
    assert.deepEqual(normalized[1].perio, {});
    assert.equal(normalized[2], 'snapshot-corrupto');
    assert.equal(JSON.stringify(history), before); // no muta
    assert.deepEqual(normalizePerioHistory(null), []);
    assert.deepEqual(normalizePerioHistory({}), []);
});

test('normalizePatientPerioForRead: copia de lectura para PDF, sin mutar ni tocar higiene/teeth', () => {
    const patient = makePatient();
    patient.clinical.perio['26'] = { pd: { vd: '4', v: '2', vm: '3' }, note: 'legado' };
    patient.clinical.perioHistory[0].perio = { '16': { pd: { vd: '3', v: '2', vm: '1' }, note: 'nota histórica' } };
    const before = JSON.stringify(patient);
    const view = normalizePatientPerioForRead(patient);

    assert.notEqual(view, patient);
    assert.notEqual(view.clinical, patient.clinical);
    assert.deepEqual(view.clinical.perio['26'].pd_v, [4, 2, 3]);
    assert.equal(view.clinical.perio['26'].note, 'legado');
    assert.deepEqual(view.clinical.perioHistory[0].perio['16'].pd_v, [3, 2, 1]);
    assert.equal(view.clinical.perioHistory[0].perio['16'].note, 'nota histórica');
    assert.deepEqual(view.clinical.hygiene, patient.clinical.hygiene);
    assert.deepEqual(view.clinical.teeth, patient.clinical.teeth);
    assert.equal(view.clinical.extraClinical, 'intacto');
    assert.equal(view.other, 'intacto');
    assert.equal(JSON.stringify(patient), before); // el original no se normaliza ni se muta
    // Casos borde
    assert.equal(normalizePatientPerioForRead(null), null);
    const bare = { id: 'x' };
    assert.equal(normalizePatientPerioForRead(bare), bare);
});

test('formatFdiLabel: notación con punto para piezas y textos defensivos', () => {
    assert.equal(formatFdiLabel(16), '1.6');
    assert.equal(formatFdiLabel('26'), '2.6');
    assert.equal(formatFdiLabel(51), '5.1');
    assert.equal(formatFdiLabel('1.6'), '1.6');
    assert.equal(formatFdiLabel(null), '—');
});

// ============================================================================
// 7. Contrato de integración en UI/PDF (estático, complementa los tests puros).
// ============================================================================
test('PerioChart lee con el adaptador, escribe preservando y toggleImplant usa el helper de estado', () => {
    const chart = read('src/components/PerioChart.jsx');
    assert.match(chart, /from '\.\.\/utils\/perioData'/);
    assert.match(chart, /getToothPerio\(patient\.clinical\.perio, n\)/);
    const updateFn = chart.slice(chart.indexOf('function updatePerio('), chart.indexOf('function toggleImplant('));
    assert.match(updateFn, /updatePatientPerioTooth\(patient, n, updateFn\)/);
    assert.match(updateFn, /savePatientData\(selectedPatientId, nextPatient\)/);
    assert.doesNotMatch(updateFn, /const base = \{/);
    assert.match(chart, /function toggleImplant\([\s\S]*?toggleToothImplant\(patient, n\)/);
    // Lecturas de sitios/popover/gráfico/resumen pasan por el adaptador.
    const reads = chart.match(/getToothPerio\(patient\.clinical\.perio, (?:n|t)\)/g) || [];
    assert.ok(reads.length >= 5, `se esperaban al menos 5 lecturas normalizadas, hay ${reads.length}`);
    assert.match(chart, /PerioSummaryPanel[\s\S]*?getToothPerio\(patient\.clinical\.perio, t\)/);
    assert.doesNotMatch(chart, /patient\.clinical\.perio\?\.\[n\]/);
    // Los toggles BOP/PUS alternan sobre la lectura booleana, no sobre la
    // verdad JS de un string crudo ("0"/"1" de datos previos).
    const booleanToggles = chart.match(/!parsePerioFlag\(arr\[idx\]\)/g) || [];
    assert.equal(booleanToggles.length, 2);
});

test('PerioTab guarda nota/pronóstico con paciente fresco y adaptador; historial usa notas del snapshot', () => {
    const tab = read('src/components/PerioTab.jsx');
    assert.match(tab, /from '\.\.\/utils\/perioData'/);
    assert.match(tab, /const freshPatient = getPatient\(selectedPatientId\)/);
    assert.match(tab, /updatePatientPerioTooth\(freshPatient, activeNoteTooth/);
    assert.match(tab, /getToothPerio\(p\?\.clinical\?\.perio, activeNoteTooth\)/);
    assert.match(tab, /editablePerioTooth\(freshPatient\?\.clinical\?\.perio\?\.\[n\]\)/);
    assert.match(tab, /getSnapshotNoteSummary\(snap\)/);
    assert.doesNotMatch(tab, /snap\.notes \|\|/);
    // Decisiones abiertas: sin fila de placa; O'Leary sigue separado; sin tocar el algoritmo de historial.
    assert.doesNotMatch(tab, /SUPERIOR_TOP = \[[^\]]*'placa'/);
    assert.doesNotMatch(tab, /SUPERIOR_BOTTOM = \[[^\]]*'placa'/);
    assert.doesNotMatch(tab, /INFERIOR_TOP = \[[^\]]*'placa'/);
    assert.doesNotMatch(tab, /INFERIOR_BOTTOM = \[[^\]]*'placa'/);
    assert.match(tab, /<HygieneCell/);
    assert.match(tab, /no se agrega fila de placa/);
    assert.doesNotMatch(tab, /perioHistory\s*=|savePerioSnapshot\s*=/);
});

test('PDF: exporta copia normalizada, comparativa usa nota derivada y agrega notas por pieza solo desde datos guardados', () => {
    const exp = read('src/components/perioPdfExport.js');
    assert.match(exp, /normalizePatientPerioForRead\(patient\)/);
    const pdf = read('src/pdf/documents/perio.js');
    assert.match(pdf, /from '\.\.\/\.\.\/utils\/perioData\.js'/);
    assert.match(pdf, /getSnapshotNoteSummary\(s\) \|\| '—'/);
    assert.match(pdf, /listPerioNotes\(paciente\?\.clinical\?\.perio\)/);
    assert.match(pdf, /Notas y pronóstico por pieza/);
    assert.match(pdf, /favorable: 'Favorable'/);
    assert.doesNotMatch(pdf, /s\.notes \|\| '—'/);
});

test('PDF: la sección de notas se agrega solo cuando hay datos y el documento no falla (smoke jsPDF)', async () => {
    const { periodontograma } = await import('../src/pdf/documents/perio.js');
    const make = (clinical) => normalizePatientPerioForRead({
        id: 'pac-pdf',
        personal: { legalName: 'Paciente Sintético' },
        clinical,
    });
    const pages = (paciente, stats = {}) => periodontograma({
        paciente, stats, config: {}, capturas: [],
    }).doc.internal.getNumberOfPages();

    assert.equal(pages(make({})), 1); // sin perio, sin notas, sin historial: solo portada
    assert.equal(pages(make({ perio: { '16': { pd_v: ['3', '2', '1'] } } })), 1);
    assert.equal(pages(make({ perio: { '16': { note: 'Nota 16', prognosis: 'favorable' }, '26': { note: 'Nota 26' } } })), 2);
    assert.equal(pages(make({
        perio: {},
        perioHistory: [{ id: 's1', date: '19-12-2026 a las 10:00', perio: { '16': { note: 'histórica' } }, stats: { bop: 10 } }],
    })), 2);
    assert.equal(pages(make({
        perio: { '16': { note: 'actual' } },
        perioHistory: [{ id: 's1', date: '19-12-2026 a las 10:00', perio: { '16': { note: 'histórica' } }, stats: { bop: 10 } }],
    }), { bop: 10, plaque: 20, nic: 3 }), 3); // portada + comparativa + notas
    // Formato legado en perio actual: la nota se imprime igual (adaptador).
    assert.equal(pages(make({ perio: { '16': { pd: { vd: '4', v: '2', vm: '3' }, note: 'legado', custom: 1 } } })), 2);
});
