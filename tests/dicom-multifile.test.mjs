/**
 * tests/dicom-multifile.test.mjs — CBCT por carpeta de cortes DICOM y varias series.
 * Node puro (sin DOM): usa DICOM sintéticos Explicit VR Little Endian.
 * Uso: node tests/dicom-multifile.test.mjs   (exit 0 = verde)
 *
 * Cubre:
 *  - probeDicom: cabecera, UIDs, IPP/InstanceNumber; corruptos/comprimidos/truncados.
 *  - groupDicomSeries: agrupación por Study/SeriesInstanceUID, fallback a
 *    metadata de subida/carpeta, archivos ilegibles adjuntos a la serie legible.
 *  - orderDicomSlices: orden por IPP (incl. invertido/oblicuo), InstanceNumber y nombre.
 *  - buildDicomVolumeFromSlices: volumen HU correcto desde cortes desordenados,
 *    spacing.z por IPP, firstContentFrame, huecos rellenos con aire + warnings,
 *    cortes corruptos ubicados por cabecera, ilegibles, dims mixtas, duplicados,
 *    comprimidos, límite de memoria y paridad con buildDicomVolume (archivo único).
 *  - Estática: DicomViewerModal conserva las props del archivo único y expone
 *    dicomFiles/activeFileId/caseLabel; dicomCore sigue puro (sin DOM).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    probeDicom, groupDicomSeries, orderDicomSlices, buildDicomVolumeFromSlices,
    buildDicomVolume, dicomIssueLabel,
} from '../src/utils/dicomCore.js';
import { resolveDicomSeries, buildDisplayGroups, createEntryId } from '../src/utils/imagingFiles.js';

let passed = 0;
const failures = [];
const TESTS = [];
function test(name, fn) {
    TESTS.push({ name, fn });
}
function runTests() {
    for (const { name, fn } of TESTS) {
        try {
            fn();
            passed++;
            console.log(`  ok  ${name}`);
        } catch (err) {
            failures.push({ name, err });
            console.error(`FAIL  ${name}\n      ${(err?.message || String(err)).split('\n').slice(0, 12).join('\n      ')}`);
        }
    }
}

// ======================================================================
// Builder DICOM sintético single-frame / multi-frame (Explicit VR LE)
// ======================================================================
function str(vr, value) {
    const bytes = Buffer.from(value, 'ascii');
    if (bytes.length % 2) {
        const padded = Buffer.alloc(bytes.length + 1);
        bytes.copy(padded, 0);
        padded[bytes.length] = vr === 'UI' ? 0 : 0x20;
        return { vr, value: padded };
    }
    return { vr, value: bytes };
}
function us(value) {
    const b = Buffer.alloc(2);
    b.writeUInt16LE(value);
    return { vr: 'US', value: b };
}
function ul(value) {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(value);
    return { vr: 'UL', value: b };
}
function dsNums(values) {
    return str('DS', values.map((v) => String(v)).join('\\'));
}
function pushEl(parts, group, elem, def) {
    const t = Buffer.alloc(4);
    t.writeUInt16LE(group, 0);
    t.writeUInt16LE(elem, 2);
    parts.push(t);
    parts.push(Buffer.from(def.vr, 'ascii'));
    const len = def.value.length;
    if (['OB', 'OW', 'OF', 'SQ', 'UT', 'UN'].includes(def.vr)) {
        parts.push(Buffer.alloc(2));
        const l = Buffer.alloc(4);
        l.writeUInt32LE(len);
        parts.push(l);
    } else {
        const l = Buffer.alloc(2);
        l.writeUInt16LE(len);
        parts.push(l);
    }
    parts.push(def.value);
}

const UID_STUDY_A = '1.2.826.0.1.3680043.8.498.100';
const UID_STUDY_B = '1.2.826.0.1.3680043.8.498.101';
const UID_SERIES_1 = '1.2.826.0.1.3680043.8.498.200';
const UID_SERIES_2 = '1.2.826.0.1.3680043.8.498.201';
const UID_SERIES_3 = '1.2.826.0.1.3680043.8.498.202';
const TS_EXPLICIT_LE = '1.2.840.10008.1.2.1';
const TS_JPEG_LOSSLESS = '1.2.840.10008.1.2.4.70';

function makeSliceDicom({
    rows = 4,
    cols = 5,
    studyUid = UID_STUDY_A,
    seriesUid = UID_SERIES_1,
    seriesNumber = 1,
    seriesDescription = 'CBCT',
    studyDescription = 'Estudio',
    instanceNumber = 1,
    ipp = [0, 0, 0],
    iop = [1, 0, 0, 0, 1, 0],
    slope = 1,
    intercept = -1000,
    thickness = 0.5,
    pixelSpacing = [0.4, 0.4],
    wc = 500,
    ww = 2500,
    pixelAt = (x, y) => 1000 + y * 3 + x,
    withIpp = true,
    withInstance = true,
    transferSyntax = TS_EXPLICIT_LE,
    bitsAllocated = 16,
    pixelRepresentation = 0,
    frames = 1,
    truncatePixelBytes = 0,
    omitPixelData = false,
    modality = 'CBCT',
} = {}) {
    const parts = [];
    const metaInner = [];
    pushEl(metaInner, 0x0002, 0x0010, str('UI', transferSyntax));
    const metaBody = Buffer.concat(metaInner);
    pushEl(parts, 0x0002, 0x0000, ul(metaBody.length));
    parts.push(metaBody);

    pushEl(parts, 0x0008, 0x0060, str('CS', modality));
    pushEl(parts, 0x0008, 0x1030, str('LO', studyDescription));
    pushEl(parts, 0x0008, 0x103e, str('LO', seriesDescription));
    pushEl(parts, 0x0018, 0x0050, dsNums([thickness]));
    pushEl(parts, 0x0020, 0x000d, str('UI', studyUid));
    pushEl(parts, 0x0020, 0x000e, str('UI', seriesUid));
    pushEl(parts, 0x0020, 0x0011, str('IS', String(seriesNumber)));
    if (withInstance) pushEl(parts, 0x0020, 0x0013, str('IS', String(instanceNumber)));
    if (withIpp) pushEl(parts, 0x0020, 0x0032, dsNums(ipp));
    pushEl(parts, 0x0020, 0x0037, dsNums(iop));
    pushEl(parts, 0x0028, 0x0002, us(1));
    pushEl(parts, 0x0028, 0x0004, str('CS', 'MONOCHROME2'));
    if (frames > 1) pushEl(parts, 0x0028, 0x0008, str('IS', String(frames)));
    pushEl(parts, 0x0028, 0x0010, us(rows));
    pushEl(parts, 0x0028, 0x0011, us(cols));
    pushEl(parts, 0x0028, 0x0030, dsNums(pixelSpacing));
    pushEl(parts, 0x0028, 0x0100, us(bitsAllocated));
    pushEl(parts, 0x0028, 0x0101, us(bitsAllocated));
    pushEl(parts, 0x0028, 0x0102, us(bitsAllocated - 1));
    pushEl(parts, 0x0028, 0x0103, us(pixelRepresentation));
    pushEl(parts, 0x0028, 0x1050, dsNums([wc]));
    pushEl(parts, 0x0028, 0x1051, dsNums([ww]));
    pushEl(parts, 0x0028, 0x1052, dsNums([intercept]));
    pushEl(parts, 0x0028, 0x1053, dsNums([slope]));

    if (!omitPixelData) {
        const bytesPer = bitsAllocated / 8;
        const px = Buffer.alloc(rows * cols * frames * bytesPer);
        let idx = 0;
        for (let f = 0; f < frames; f++) {
            for (let y = 0; y < rows; y++) {
                for (let x = 0; x < cols; x++) {
                    const raw = Math.round(pixelAt(x, y, { frame: f, instanceNumber }));
                    if (bytesPer === 1) px.writeUInt8(raw & 0xff, idx);
                    else if (pixelRepresentation === 1) px.writeInt16LE(raw, idx * 2);
                    else px.writeUInt16LE(raw & 0xffff, idx * 2);
                    idx++;
                }
            }
        }
        const cut = Math.max(0, px.length - truncatePixelBytes);
        pushEl(parts, 0x7fe0, 0x0010, { vr: bitsAllocated === 8 ? 'OB' : 'OW', value: px.subarray(0, cut) });
    }
    const body = Buffer.concat(parts);
    const out = Buffer.alloc(132 + body.length);
    Buffer.from('DICM', 'ascii').copy(out, 128);
    body.copy(out, 132);
    return out;
}

function toU8(buf) {
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

// Crea un corte + su probe: { name, relativePath, bytes, meta }.
function makeSliceItem({
    inst = 0,
    name,
    seriesUid = UID_SERIES_1,
    studyUid = UID_STUDY_A,
    step = 0.5,
    ipp,
    instanceNumber = inst + 1,
    pixelAt = (x, y) => (inst === 0 ? 1000 : 1000 + inst * 100 + y * 3 + x),
    ...opts
} = {}) {
    const bytes = makeSliceDicom({
        instanceNumber,
        ipp: ipp || [0, 0, inst * step],
        seriesUid,
        studyUid,
        pixelAt,
        ...opts,
    });
    const u8 = toU8(bytes);
    return {
        name: name || `IMG${String(inst + 1).padStart(4, '0')}.dcm`,
        relativePath: `CBCT/serie/${name || `IMG${String(inst + 1).padStart(4, '0')}.dcm`}`,
        bytes: u8,
        meta: probeDicom(u8),
    };
}

// ======================================================================
// probeDicom
// ======================================================================
test('probeDicom: extrae UIDs, serie, instancia, IPP y dimensiones', () => {
    const bytes = toU8(makeSliceDicom({
        rows: 6, cols: 7, instanceNumber: 4, ipp: [1.5, -2, 10.25],
        seriesUid: UID_SERIES_2, studyUid: UID_STUDY_B, seriesNumber: 3,
        seriesDescription: 'Panorámica', studyDescription: 'Ortopantomografía',
    }));
    const p = probeDicom(bytes);
    assert.equal(p.ok, true);
    assert.equal(p.reason, undefined);
    assert.equal(p.rows, 6);
    assert.equal(p.cols, 7);
    assert.equal(p.frames, 1);
    assert.equal(p.seriesUid, UID_SERIES_2);
    assert.equal(p.studyUid, UID_STUDY_B);
    assert.equal(p.seriesNumber, 3);
    assert.equal(p.seriesDescription, 'Panorámica');
    assert.equal(p.studyDescription, 'Ortopantomografía');
    assert.equal(p.instanceNumber, 4);
    assert.deepEqual(p.ipp, [1.5, -2, 10.25]);
    assert.equal(p.compressed, false);
    assert.ok(p.pixelOffset > 0 && p.pixelLength === 6 * 7 * 2);
});

test('probeDicom: pixel data truncado -> encapsulated pero conserva cabecera/posición', () => {
    const bytes = toU8(makeSliceDicom({ instanceNumber: 7, ipp: [0, 0, 3], truncatePixelBytes: 4 }));
    const p = probeDicom(bytes);
    assert.equal(p.ok, false);
    assert.equal(p.reason, 'encapsulated');
    assert.equal(p.seriesUid, UID_SERIES_1);
    assert.equal(p.studyUid, UID_STUDY_A);
    assert.deepEqual(p.ipp, [0, 0, 3]);
    assert.equal(p.instanceNumber, 7);
});

test('probeDicom: TS comprimida -> compressed; sin PixelData -> pixeldata; basura -> parse/empty', () => {
    const comp = probeDicom(toU8(makeSliceDicom({ transferSyntax: TS_JPEG_LOSSLESS, instanceNumber: 2 })));
    assert.equal(comp.ok, false);
    assert.equal(comp.reason, 'compressed');
    assert.equal(comp.compressed, true);
    assert.equal(comp.seriesUid, UID_SERIES_1);

    const noPx = probeDicom(toU8(makeSliceDicom({ omitPixelData: true })));
    assert.equal(noPx.ok, false);
    assert.equal(noPx.reason, 'pixeldata');

    assert.equal(probeDicom(new Uint8Array(0)).reason, 'empty');
    const garbage = probeDicom(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]));
    assert.equal(garbage.ok, false);
    assert.ok(['parse', 'dims'].includes(garbage.reason), `reason=${garbage.reason}`);
    assert.equal(typeof dicomIssueLabel(garbage.reason), 'string');
});

// ======================================================================
// groupDicomSeries
// ======================================================================
test('groupDicomSeries: agrupa por Study/SeriesInstanceUID aunque la metadata de subida sea genérica', () => {
    const mk = (seriesUid, studyUid, inst, extra = {}) => {
        const item = makeSliceItem({ inst: inst - 1, seriesUid, studyUid, instanceNumber: inst, ...extra });
        // La etiqueta de subida es la misma para todos: debe mandar el UID DICOM.
        return { ...item, id: `${seriesUid}-${inst}`, group: 'lote-1', series: 'Carpeta CBCT', seriesUid: '', seriesDescription: '' };
    };
    const a1 = mk(UID_SERIES_1, UID_STUDY_A, 1);
    const a2 = mk(UID_SERIES_1, UID_STUDY_A, 2);
    const a3 = mk(UID_SERIES_1, UID_STUDY_A, 3);
    const pano = mk(UID_SERIES_2, UID_STUDY_A, 1, { seriesNumber: 2, seriesDescription: 'Panorámica', modality: 'PX', cols: 8 });
    const ceph = mk(UID_SERIES_3, UID_STUDY_B, 1, { seriesNumber: 1, seriesDescription: 'Cefalométrica', studyDescription: 'Cefalometría' });
    const ordered = [a2, ceph, a1, pano, a3];
    const { studies, series } = groupDicomSeries(ordered);

    assert.equal(studies.length, 2, 'dos StudyInstanceUID -> dos estudios');
    assert.equal(series.length, 3, 'tres SeriesInstanceUID -> tres series');
    assert.equal(series[0].studyIndex, 0);
    assert.equal(series[2].studyIndex, 1);
    assert.equal(new Set(series.map((s) => s.key)).size, 3);

    const s1 = series.find((s) => s.seriesUid === UID_SERIES_1);
    assert.ok(s1);
    assert.equal(s1.label, 'CBCT');
    assert.equal(s1.validCount, 3);
    assert.equal(s1.invalidCount, 0);
    assert.equal(s1.frameCount, 3);
    assert.deepEqual(s1.dims, { x: 5, y: 4 });
    assert.equal(s1.items.length, 3);
    assert.equal(s1.items[0].id, `${UID_SERIES_1}-2`, 'conserva el orden de llegada de los items');
    assert.equal(s1.studyUid, UID_STUDY_A);

    const s2 = series.find((s) => s.seriesUid === UID_SERIES_2);
    assert.equal(s2.label, 'Panorámica');
    assert.equal(s2.seriesNumber, 2);
    assert.equal(s2.studyUid, UID_STUDY_A);

    const s3 = series.find((s) => s.seriesUid === UID_SERIES_3);
    assert.equal(s3.studyUid, UID_STUDY_B);
    assert.equal(s3.label, 'Cefalométrica');
    assert.equal(studies[1].label, 'Cefalometría');
});

test('groupDicomSeries: sin UIDs DICOM usa series/carpeta declarada; une ilegibles a la única serie legible', () => {
    const fallback = groupDicomSeries([
        { name: '1.dcm', relativePath: 'carpeta/s1/1.dcm' },
        { name: '2.dcm', relativePath: 'carpeta/s1/2.dcm' },
        { name: '1.dcm', relativePath: 'carpeta/s2/1.dcm' },
    ]);
    assert.equal(fallback.studies.length, 1, 'sin StudyInstanceUID todo comparte estudio');
    assert.equal(fallback.series.length, 2, 'agrupa por carpeta padre');
    assert.equal(fallback.series[0].validCount, 0);
    assert.equal(fallback.series[0].invalidCount, 2);

    const labeled = groupDicomSeries([
        { name: 'a.dcm', relativePath: 'x/a.dcm', series: 'Serie A', group: 'g' },
        { name: 'b.dcm', relativePath: 'y/b.dcm', series: 'Serie A', group: 'g' },
        { name: 'c.dcm', relativePath: 'z/c.dcm', series: 'Serie B', group: 'g' },
    ]);
    assert.equal(labeled.series.length, 2);
    assert.equal(labeled.series.find((s) => s.seriesKey === 'label:Serie A').items.length, 2);

    // Dos cortes legibles + un archivo ilegible sin UID -> se reporta en la misma serie.
    const ok1 = { ...makeSliceItem({ inst: 0 }), group: 'g1' };
    const ok2 = { ...makeSliceItem({ inst: 1 }), group: 'g1' };
    const garbageBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const garbage = { name: 'roto.dcm', relativePath: 'CBCT/roto.dcm', group: 'g1', bytes: garbageBytes, meta: probeDicom(garbageBytes) };
    const merged = groupDicomSeries([ok1, garbage, ok2]);
    assert.equal(merged.studies.length, 1);
    assert.equal(merged.series.length, 1, 'el ilegible se adjunta a la única serie legible');
    assert.equal(merged.series[0].validCount, 2);
    assert.equal(merged.series[0].invalidCount, 1);
    assert.equal(merged.series[0].items.length, 3);

    // Un corte con cabecera legible pero pixel data corrupto conserva su seriesUid.
    const truncated = makeSliceItem({ inst: 2, truncatePixelBytes: 8 });
    assert.equal(truncated.meta.ok, false);
    assert.equal(truncated.meta.seriesUid, UID_SERIES_1);
    const groupedTrunc = groupDicomSeries([ok1, ok2, truncated]);
    assert.equal(groupedTrunc.series.length, 1);
    assert.equal(groupedTrunc.series[0].validCount, 2);
    assert.equal(groupedTrunc.series[0].invalidCount, 1);
});

// ======================================================================
// orderDicomSlices
// ======================================================================
test('orderDicomSlices: ordena por IPP (archivos desordenados, IPP invertido y plano oblicuo)', () => {
    const mk = (name, ipp, extra = {}) => {
        const bytes = makeSliceDicom({ ipp, pixelAt: (x, y) => 1000 + y * 3 + x, ...extra });
        return { name, bytes: toU8(bytes), meta: probeDicom(toU8(bytes)) };
    };
    // Desordenados: z = 3, 0, 2, 1 (paso 0.5)
    const shuffled = [mk('z3.dcm', [0, 0, 1.5]), mk('z0.dcm', [0, 0, 0]), mk('z2.dcm', [0, 0, 1.0]), mk('z1.dcm', [0, 0, 0.5])];
    assert.deepEqual(orderDicomSlices(shuffled).map((s) => s.name), ['z0.dcm', 'z1.dcm', 'z2.dcm', 'z3.dcm']);

    // IPP invertido: el orden geométrico ascendente manda (no el nombre)
    const reversed = [mk('a.dcm', [0, 0, 5]), mk('b.dcm', [0, 0, 4]), mk('c.dcm', [0, 0, 3])];
    assert.deepEqual(orderDicomSlices(reversed).map((s) => s.name), ['c.dcm', 'b.dcm', 'a.dcm']);

    // Plano oblicuo: normal = row x col = (0,-0.8,0.6); IPP = k * normal
    const iop = [1, 0, 0, 0, 0.6, 0.8];
    const oblique = [
        mk('o2.dcm', [0, -1.6, 1.2], { iop }),
        mk('o0.dcm', [0, 0, 0], { iop }),
        mk('o1.dcm', [0, -0.8, 0.6], { iop }),
    ];
    assert.deepEqual(orderDicomSlices(oblique).map((s) => s.name), ['o0.dcm', 'o1.dcm', 'o2.dcm']);

    // Sin IPP: InstanceNumber manda sobre el nombre
    const noIpp = [
        mk('IMG3.dcm', null, { withIpp: false, instanceNumber: 3 }),
        mk('IMG1.dcm', null, { withIpp: false, instanceNumber: 1 }),
        mk('IMG2.dcm', null, { withIpp: false, instanceNumber: 2 }),
    ];
    assert.deepEqual(orderDicomSlices(noIpp).map((s) => s.name), ['IMG1.dcm', 'IMG2.dcm', 'IMG3.dcm']);

    // Sin IPP ni InstanceNumber: nombre natural (IMG2 antes que IMG10)
    const byName = [
        mk('IMG10.dcm', null, { withIpp: false, withInstance: false }),
        mk('IMG2.dcm', null, { withIpp: false, withInstance: false }),
        mk('IMG1.dcm', null, { withIpp: false, withInstance: false }),
    ];
    assert.deepEqual(orderDicomSlices(byName).map((s) => s.name), ['IMG1.dcm', 'IMG2.dcm', 'IMG10.dcm']);
});

// ======================================================================
// buildDicomVolumeFromSlices — camino feliz
// ======================================================================
test('buildDicomVolumeFromSlices: cortes desordenados -> volumen HU, dims y spacing.z por IPP', () => {
    const rows = 4;
    const cols = 5;
    const items = [3, 0, 4, 1, 2].map((inst) => makeSliceItem({ inst, rows, cols, step: 0.5, thickness: 0.9 }));
    const built = buildDicomVolumeFromSlices(items);

    assert.equal(built.ok, true);
    assert.equal(built.multiSlice, true);
    assert.deepEqual(built.dims, { x: cols, y: rows, z: 5 });
    assert.ok(Math.abs(built.spacing.x - 0.4) < 1e-9);
    assert.ok(Math.abs(built.spacing.y - 0.4) < 1e-9);
    assert.ok(Math.abs(built.spacing.z - 0.5) < 1e-9, 'spacing.z desde IPP, no SliceThickness');
    assert.equal(built.spacingZSource, 'ipp');
    assert.deepEqual(built.sliceOrder, ['IMG0001.dcm', 'IMG0002.dcm', 'IMG0003.dcm', 'IMG0004.dcm', 'IMG0005.dcm']);
    assert.equal(built.warnings.length, 0);
    assert.equal(built.corrupt.length, 0);
    assert.equal(built.incomplete, false);
    assert.equal(built.sliceCount, 5);
    assert.equal(built.fileCount, 5);
    assert.equal(built.filledSlices, 0);
    assert.equal(built.missing.count, 0);

    // z=0 (inst 0) es todo HU 0 (raw 1000); z=2: HU = 200 + y*3 + x
    assert.equal(built.volume[(2 * rows + 1) * cols + 2], 200 + 3 + 2);
    assert.equal(built.volume[(4 * rows + 3) * cols + 4], 400 + 9 + 4);
    assert.equal(built.firstContentFrame, 1, 'frame 0 sin contenido -> salto al 1');
    assert.equal(built.frameStats[0].mean, 0);
    assert.equal(built.huMin, 0);
    assert.equal(built.huMax, 400 + 9 + 4);
    assert.ok(built.autoRange.upper >= built.autoRange.lower);
    assert.ok(built.voi.ww > 0);
    assert.equal(built.info.seriesUid, UID_SERIES_1);
    assert.equal(built.info.studyUid, UID_STUDY_A);
    assert.equal(built.info.fileCount, 5);
    assert.equal(built.info.sliceCount, 5);

    // El volumen se indexa (z*rows + y)*cols + x, igual que buildDicomVolume.
    assert.equal(built.volume.length, cols * rows * 5);
});

test('buildDicomVolumeFromSlices: un solo corte y un solo multi-frame mantienen el camino actual', () => {
    // Un solo corte single-frame
    const single = makeSliceItem({ inst: 0, thickness: 0.7, pixelAt: (x, y) => 1000 + y * 3 + x });
    const b1 = buildDicomVolumeFromSlices([single]);
    assert.equal(b1.ok, true);
    assert.deepEqual(b1.dims, { x: 5, y: 4, z: 1 });
    assert.ok(Math.abs(b1.spacing.z - 0.7) < 1e-9);
    assert.equal(b1.spacingZSource, 'thickness');
    assert.deepEqual(b1.sliceOrder, ['IMG0001.dcm']);

    // Un solo archivo multi-frame: delega en buildDicomVolume (compatibilidad archivo único)
    const mfBytes = toU8(makeSliceDicom({
        frames: 3, withIpp: false, thickness: 0.8,
        pixelAt: (x, y, { frame }) => 1000 + frame * 100 + y * 3 + x,
    }));
    const mfMeta = probeDicom(mfBytes);
    assert.equal(mfMeta.ok, true);
    assert.equal(mfMeta.frames, 3);
    const legacy = buildDicomVolume(mfBytes);
    const viaSlices = buildDicomVolumeFromSlices([{ name: 'cbct.dcm', bytes: mfBytes, meta: mfMeta }]);
    assert.equal(viaSlices.ok, true);
    assert.equal(viaSlices.multiSlice, false);
    assert.deepEqual(viaSlices.dims, { x: 5, y: 4, z: 3 });
    assert.deepEqual(legacy.dims, viaSlices.dims);
    assert.equal(viaSlices.sliceCount, 1);
    assert.equal(viaSlices.fileCount, 1);
    assert.equal(viaSlices.warnings.length, 0);
    assert.deepEqual(Array.from(viaSlices.volume), Array.from(legacy.volume));
    assert.ok(Math.abs(viaSlices.spacing.z - 0.8) < 1e-9);
    // z=1: HU = 100 + y*3 + x
    assert.equal(viaSlices.volume[(1 * 4 + 1) * 5 + 2], 100 + 3 + 2);
});

test('buildDicomVolumeFromSlices: 8 bits y 16 bits con signo se decodifican a HU', () => {
    const u8bytes = toU8(makeSliceDicom({
        rows: 2, cols: 3, bitsAllocated: 8, intercept: -100, slope: 1,
        pixelAt: (x, y) => 100 + x + y,
    }));
    const b8 = buildDicomVolumeFromSlices([{ name: 'u8.dcm', bytes: u8bytes, meta: probeDicom(u8bytes) }]);
    assert.equal(b8.ok, true);
    // voxel (x=2,y=1) raw=103 -> HU 3
    assert.equal(b8.volume[1 * 3 + 2], 3);

    const s16bytes = toU8(makeSliceDicom({
        rows: 2, cols: 3, bitsAllocated: 16, pixelRepresentation: 1, intercept: 0, slope: 1,
        pixelAt: (x) => -500 + x,
    }));
    const s16meta = probeDicom(s16bytes);
    assert.equal(s16meta.pixelRepresentation, 1);
    const b16 = buildDicomVolumeFromSlices([{ name: 's16.dcm', bytes: s16bytes, meta: s16meta }]);
    assert.equal(b16.ok, true);
    assert.equal(b16.volume[0], -500);
    assert.equal(b16.volume[2], -498);
});

// ======================================================================
// Huecos / cortes faltantes
// ======================================================================
test('faltan cortes (IPP): detecta el hueco, rellena con aire y avisa; conserva la escala', () => {
    const rows = 4;
    const cols = 5;
    // Faltan los instantes 2 (IPP 1.0): 0, 0.5, [1.0], 1.5, 2.0
    const items = [4, 0, 1, 3].map((inst) => makeSliceItem({ inst, rows, cols, step: 0.5, thickness: 0.9 }));
    const built = buildDicomVolumeFromSlices(items);

    assert.equal(built.ok, true);
    assert.deepEqual(built.dims, { x: cols, y: rows, z: 5 }, '5 posiciones: 4 cortes + 1 hueco');
    assert.ok(Math.abs(built.spacing.z - 0.5) < 1e-9);
    assert.equal(built.spacingZSource, 'ipp');
    assert.deepEqual(built.sliceOrder, ['IMG0001.dcm', 'IMG0002.dcm', '(aire)', 'IMG0004.dcm', 'IMG0005.dcm']);
    assert.equal(built.filledSlices, 1);
    assert.equal(built.missing.count, 1);
    assert.equal(built.missing.gaps.length, 1);
    assert.equal(built.missing.gaps[0].missing, 1);
    assert.equal(built.missing.gaps[0].after, 'IMG0002.dcm');
    assert.equal(built.missing.gaps[0].before, 'IMG0004.dcm');
    assert.equal(built.missing.gaps[0].positionMm, 0.5);
    assert.ok(built.warnings.some((w) => w.code === 'missing-slices'));
    assert.ok(built.warnings.find((w) => w.code === 'missing-slices').message.includes('Faltan 1 corte'));
    assert.equal(built.incomplete, true);
    assert.equal(built.corrupt.length, 0);

    // El hueco es aire (-1000 HU) en z=2; el corte de inst=3 queda en z=3 (no comprimido)
    for (let i = 0; i < rows * cols; i++) assert.equal(built.volume[2 * rows * cols + i], -1000);
    assert.equal(built.volume[(3 * rows + 0) * cols + 0], 300);
    assert.equal(built.volume[(4 * rows + 0) * cols + 0], 400);
});

test('faltan cortes (sin IPP): detecta hueco por InstanceNumber y usa SliceThickness', () => {
    const mk = (inst) => {
        const bytes = toU8(makeSliceDicom({
            instanceNumber: inst, withIpp: false, thickness: 0.7,
            pixelAt: (x, y) => 1000 + inst * 10 + y * 3 + x,
        }));
        return { name: `I${inst}.dcm`, bytes, meta: probeDicom(bytes) };
    };
    // Instancias 1,2,[3],4,5 -> falta la 3
    const built = buildDicomVolumeFromSlices([mk(5), mk(1), mk(2), mk(4)]);
    assert.equal(built.ok, true);
    assert.deepEqual(built.dims, { x: 5, y: 4, z: 5 });
    assert.deepEqual(built.sliceOrder, ['I1.dcm', 'I2.dcm', '(aire)', 'I4.dcm', 'I5.dcm']);
    assert.equal(built.missing.count, 1);
    assert.ok(Math.abs(built.spacing.z - 0.7) < 1e-9);
    assert.equal(built.spacingZSource, 'thickness');
    for (let i = 0; i < 20; i++) assert.equal(built.volume[2 * 20 + i], -1000);
    assert.equal(built.volume[(3 * 4 + 0) * 5 + 0], 40, 'inst 4 -> HU 40');
    assert.ok(built.warnings.some((w) => w.code === 'missing-slices'));
});

test('jitter de IPP no genera huecos falsos; cortes duplicados se ignoran con aviso', () => {
    const rows = 4;
    const cols = 5;
    // IPP con jitter < 1.75 pasos: no debe rellenar aire
    const zs = [0, 0.5, 1.1, 1.5, 2.0];
    const jittered = zs.map((z, i) => {
        const bytes = toU8(makeSliceDicom({ instanceNumber: i + 1, ipp: [0, 0, z], pixelAt: (x, y) => 1000 + y * 3 + x }));
        return { name: `J${i + 1}.dcm`, bytes, meta: probeDicom(bytes) };
    });
    const bJ = buildDicomVolumeFromSlices(jittered);
    assert.equal(bJ.ok, true);
    assert.equal(bJ.dims.z, 5, 'sin huecos falsos por jitter');
    assert.equal(bJ.missing.count, 0);
    assert.equal(bJ.warnings.length, 0);

    // Duplicado exacto de posición (mismo IPP): se conserva uno y se avisa
    const mkDup = (inst, name) => {
        const bytes = toU8(makeSliceDicom({ instanceNumber: inst + 1, ipp: [0, 0, inst * 0.5], pixelAt: (x, y) => 1000 + inst * 100 + y * 3 + x }));
        return { name, bytes, meta: probeDicom(bytes) };
    };
    const bD = buildDicomVolumeFromSlices([mkDup(0, 'D0.dcm'), mkDup(1, 'D1a.dcm'), mkDup(1, 'D1b.dcm'), mkDup(2, 'D2.dcm')]);
    assert.equal(bD.ok, true);
    assert.deepEqual(bD.dims, { x: cols, y: rows, z: 3 });
    assert.equal(bD.missing.count, 0);
    assert.equal(bD.corrupt.length, 0);
    assert.ok(bD.warnings.some((w) => w.code === 'duplicate-slices'));
    assert.equal(bD.incomplete, false, 'un duplicado no hace incompleta la serie');
    assert.equal(bD.sliceOrder.length, 3);
    assert.equal(bD.sliceOrder[0], 'D0.dcm');
    assert.equal(bD.sliceOrder[2], 'D2.dcm');
});

// ======================================================================
// Corruptos / inservibles
// ======================================================================
test('corte con pixel data corrupto: se ubica por cabecera, se rellena con aire y se reporta', () => {
    const rows = 4;
    const cols = 5;
    const s0 = makeSliceItem({ inst: 0, rows, cols });
    const s1 = makeSliceItem({ inst: 1, rows, cols });
    const s2bad = makeSliceItem({ inst: 2, rows, cols, truncatePixelBytes: 6 });
    const s3 = makeSliceItem({ inst: 3, rows, cols });
    assert.equal(s2bad.meta.ok, false);
    assert.equal(s2bad.meta.reason, 'encapsulated');
    assert.equal(s2bad.meta.instanceNumber, 3);
    assert.deepEqual(s2bad.meta.ipp, [0, 0, 1]);

    const garbageBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const garbage = { name: 'basura.dcm', relativePath: 'CBCT/basura.dcm', bytes: garbageBytes, meta: probeDicom(garbageBytes) };

    const built = buildDicomVolumeFromSlices([s3, s0, s2bad, s1, garbage]);
    assert.equal(built.ok, true);
    assert.deepEqual(built.dims, { x: cols, y: rows, z: 4 }, 'S2 corrupto ocupa su posición (aire)');
    assert.deepEqual(built.sliceOrder, ['IMG0001.dcm', 'IMG0002.dcm', '(aire)', 'IMG0004.dcm']);
    assert.equal(built.missing.count, 0);
    assert.equal(built.filledSlices, 0);
    assert.equal(built.incomplete, true);
    assert.equal(built.corrupt.length, 2);
    const bad = built.corrupt.find((c) => c.name === 'IMG0003.dcm');
    assert.ok(bad && bad.reason === 'encapsulated');
    const gar = built.corrupt.find((c) => c.name === 'basura.dcm');
    assert.ok(gar && ['parse', 'dims'].includes(gar.reason));
    assert.ok(built.warnings.some((w) => w.code === 'unusable-files'));
    assert.ok(built.warnings.some((w) => w.code === 'unplaced-files'));
    // z=2 es aire; z=3 es el corte inst=3 (HU 300 en 0,0)
    for (let i = 0; i < rows * cols; i++) assert.equal(built.volume[2 * rows * cols + i], -1000);
    assert.equal(built.volume[(3 * rows + 0) * cols + 0], 300);
});

test('todos los cortes corruptos -> error claro con lista; todos comprimidos -> compressed', () => {
    const bad = makeSliceItem({ inst: 0, truncatePixelBytes: 4 });
    const garbageBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const garbage = { name: 'basura.dcm', bytes: garbageBytes, meta: probeDicom(garbageBytes) };
    const fail = buildDicomVolumeFromSlices([bad, garbage]);
    assert.equal(fail.ok, false);
    assert.equal(fail.reason, 'corrupt');
    assert.equal(fail.errors.length, 2);
    assert.ok(fail.errors.some((e) => e.name === 'IMG0001.dcm' && e.reason === 'encapsulated'));
    assert.ok(fail.message.includes('No se pudo leer ningún corte'));

    const empty = buildDicomVolumeFromSlices([]);
    assert.equal(empty.ok, false);
    assert.equal(empty.reason, 'empty');

    const comp = (inst) => {
        const bytes = toU8(makeSliceDicom({ transferSyntax: TS_JPEG_LOSSLESS, instanceNumber: inst + 1, ipp: [0, 0, inst * 0.5] }));
        return { name: `C${inst}.dcm`, bytes, meta: probeDicom(bytes) };
    };
    const failC = buildDicomVolumeFromSlices([comp(0), comp(1)]);
    assert.equal(failC.ok, false);
    assert.equal(failC.reason, 'compressed');
    assert.equal(failC.compressed, true);
    assert.equal(failC.errors.length, 2);
    assert.ok(failC.errors.every((e) => e.reason === 'compressed'));
});

test('serie mixta (comprimido + válidos): el comprimido se ubica por cabecera y se avisa', () => {
    const rows = 4;
    const cols = 5;
    const s0 = makeSliceItem({ inst: 0, rows, cols });
    const compBytes = toU8(makeSliceDicom({ transferSyntax: TS_JPEG_LOSSLESS, instanceNumber: 2, ipp: [0, 0, 0.5] }));
    const comp = { name: 'C1.dcm', bytes: compBytes, meta: probeDicom(compBytes) };
    assert.equal(comp.meta.reason, 'compressed');
    assert.deepEqual(comp.meta.ipp, [0, 0, 0.5]);
    const s2 = makeSliceItem({ inst: 2, rows, cols });
    const built = buildDicomVolumeFromSlices([s0, comp, s2]);
    assert.equal(built.ok, true);
    assert.equal(built.sliceOrder[1], '(aire)');
    assert.equal(built.corrupt.length, 1);
    assert.equal(built.corrupt[0].reason, 'compressed');
    assert.ok(built.warnings.some((w) => w.code === 'unusable-files'));
});

test('dimensiones mixtas: se excluye el corte incompatible y se avisa; mayoría define el volumen', () => {
    const a = makeSliceItem({ inst: 0, rows: 4, cols: 5 });
    const b = makeSliceItem({ inst: 1, rows: 4, cols: 5 });
    const oddBytes = toU8(makeSliceDicom({ rows: 3, cols: 4, instanceNumber: 3, ipp: [0, 0, 1] }));
    const odd = { name: 'raro.dcm', bytes: oddBytes, meta: probeDicom(oddBytes) };
    const built = buildDicomVolumeFromSlices([a, b, odd]);
    assert.equal(built.ok, true);
    assert.deepEqual(built.dims, { x: 5, y: 4, z: 2 });
    assert.equal(built.corrupt.length, 1);
    assert.equal(built.corrupt[0].reason, 'dims-mismatch');
    assert.ok(built.corrupt[0].message.includes('3×4'));
    assert.ok(built.warnings.some((w) => w.code === 'unusable-files'));
    assert.equal(built.incomplete, true);
});

test('límites de memoria y huecos excesivos fallan con mensaje claro (sin asignar el volumen)', () => {
    const a = makeSliceItem({ inst: 0, rows: 4, cols: 5 });
    const b = makeSliceItem({ inst: 1, rows: 4, cols: 5 });
    const big = buildDicomVolumeFromSlices([a, b], { maxVoxels: 10 });
    assert.equal(big.ok, false);
    assert.equal(big.reason, 'too-large');
    assert.ok(big.message.includes('demasiado grande'));
    assert.ok(big.message.includes('MB'));

    // 5 cortes con un salto enorme de posición -> hueco de ~1996 cortes > MAX_MISSING_FILL
    const mk = (inst, z) => {
        const bytes = toU8(makeSliceDicom({ instanceNumber: inst, ipp: [0, 0, z], pixelAt: (x, y) => 1000 + y * 3 + x }));
        return { name: `Z${inst}.dcm`, bytes, meta: probeDicom(bytes) };
    };
    const tooMany = buildDicomVolumeFromSlices([mk(1, 0), mk(2, 1), mk(3, 2), mk(4, 3), mk(5, 2000)]);
    assert.equal(tooMany.ok, false);
    assert.equal(tooMany.reason, 'too-many-missing');
    assert.ok(tooMany.message.includes('faltantes') || tooMany.message.includes('huecos'));
});

// ======================================================================
// Paridad con el archivo único actual (buildDicomVolume intacto)
// ======================================================================
test('paridad: un solo corte por buildDicomVolumeFromSlices == buildDicomVolume (archivo único)', () => {
    for (const opts of [
        { rows: 4, cols: 5, instanceNumber: 1, ipp: [0, 0, 0.5], thickness: 0.7, pixelAt: (x, y) => 1000 + y * 3 + x },
        { rows: 6, cols: 6, instanceNumber: 2, ipp: [0, 0, 0], thickness: 0.9, slope: 2, intercept: -1024, pixelAt: (x, y) => 512 + x + y * 2 },
        { rows: 3, cols: 4, instanceNumber: 1, withIpp: false, thickness: 0.6, pixelAt: (x, y) => (x + y === 0 ? 1000 : 1100 + x) },
    ]) {
        const bytes = toU8(makeSliceDicom(opts));
        const a = buildDicomVolume(bytes);
        const b = buildDicomVolumeFromSlices([{ name: 'unico.dcm', bytes, meta: probeDicom(bytes) }]);
        assert.equal(a.ok, true);
        assert.equal(b.ok, true);
        assert.deepEqual(b.dims, a.dims);
        assert.deepEqual(b.spacing, a.spacing);
        assert.equal(b.spacingZSource, a.spacingZSource);
        assert.equal(b.firstContentFrame, a.firstContentFrame);
        assert.equal(b.huMin, a.huMin);
        assert.equal(b.huMax, a.huMax);
        assert.deepEqual(Array.from(b.volume), Array.from(a.volume));
        assert.deepEqual(b.frameStats, a.frameStats);
    }
});

test('buildDicomVolumeFromSlices: sin `meta` precalculada hace probe por su cuenta (bytes crudos)', () => {
    const a = makeSliceItem({ inst: 0 });
    const b = makeSliceItem({ inst: 1 });
    const built = buildDicomVolumeFromSlices([
        { name: 'b.dcm', bytes: b.bytes },
        { name: 'a.dcm', bytes: a.bytes },
    ]);
    assert.equal(built.ok, true);
    assert.deepEqual(built.sliceOrder, ['a.dcm', 'b.dcm']);
    assert.equal(built.volume[(1 * 4 + 0) * 5 + 0], 100);
});

test('groupDicomSeries: una serie comprimida (solo fallback 2D) no se fusiona con la serie CBCT', () => {
    const ok1 = makeSliceItem({ inst: 0 });
    const ok2 = makeSliceItem({ inst: 1 });
    const compBytes = toU8(makeSliceDicom({
        transferSyntax: TS_JPEG_LOSSLESS, seriesUid: UID_SERIES_2, studyUid: UID_STUDY_A,
        seriesNumber: 2, seriesDescription: 'Panorámica', modality: 'PX', instanceNumber: 1,
    }));
    const comp = { name: 'pano.dcm', relativePath: 'CBCT/pano.dcm', bytes: compBytes, meta: probeDicom(compBytes) };
    const { studies, series } = groupDicomSeries([ok1, ok2, comp]);
    assert.equal(studies.length, 1);
    assert.equal(series.length, 2, 'la panorámica comprimida es su propia serie');
    const s1 = series.find((s) => s.seriesUid === UID_SERIES_1);
    const s2 = series.find((s) => s.seriesUid === UID_SERIES_2);
    assert.equal(s1.readableCount, 2);
    assert.equal(s1.invalidCount, 0);
    assert.equal(s2.validCount, 0, 'no es decodificable por CPU');
    assert.equal(s2.compressedCount, 1);
    assert.equal(s2.readableCount, 1, 'pero sí es visible con el respaldo 2D');
    assert.equal(s2.invalidCount, 0);
});

test('groupDicomSeries: con varias series, un archivo ilegible/sin descarga se adjunta a la serie correcta por etiqueta', () => {
    const a = {
        ...makeSliceItem({ inst: 0, seriesDescription: 'CBCT', seriesUid: UID_SERIES_1 }),
        group: 'g9', series: 'CBCT', relativePath: 'Estudio/CBCT/IMG0001.dcm',
    };
    const b = {
        ...makeSliceItem({ inst: 0, name: 'pano.dcm', seriesDescription: 'Panorámica', seriesUid: UID_SERIES_2, seriesNumber: 2, modality: 'PX' }),
        group: 'g9', series: 'Panorámica', relativePath: 'Estudio/Panorámica/pano.dcm',
    };
    const deadBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const deadParse = {
        name: 'roto.dcm', relativePath: 'Estudio/CBCT/roto.dcm', group: 'g9', series: 'CBCT',
        bytes: deadBytes, meta: probeDicom(deadBytes),
    };
    // Fallo de descarga: el uploader sí alcanzó a guardar seriesUid/series de la cabecera.
    const deadDownload = {
        name: 'pano2.dcm', group: 'g9', series: 'Panorámica', seriesUid: UID_SERIES_2,
        meta: { ok: false, reason: 'download', error: 'HTTP 500' },
    };
    const { studies, series } = groupDicomSeries([a, b, deadParse, deadDownload]);
    assert.equal(studies.length, 1);
    assert.equal(series.length, 2);
    const cbct = series.find((s) => s.seriesUid === UID_SERIES_1);
    const pano = series.find((s) => s.seriesUid === UID_SERIES_2);
    assert.equal(cbct.items.length, 2, 'CBCT conserva su corte + el ilegible por etiqueta/carpeta');
    assert.equal(cbct.invalidCount, 1);
    assert.equal(cbct.readableCount, 1);
    assert.equal(pano.items.length, 2, 'Panorámica recibe el archivo que falló al descargar');
    assert.equal(pano.invalidCount, 1);
    assert.equal(pano.readableCount, 1);
    // La serie Panorámica todavía construye con aviso de archivo faltante.
    const builtPano = buildDicomVolumeFromSlices(pano.items.map((it) => ({ name: it.name, relativePath: it.relativePath, bytes: it.bytes, meta: it.meta })));
    assert.equal(builtPano.ok, true);
    assert.equal(builtPano.incomplete, true);
    assert.equal(builtPano.corrupt.length, 1);
    assert.equal(builtPano.corrupt[0].reason, 'download');
    assert.ok(builtPano.warnings.some((w) => w.code === 'unusable-files'));
});

// ======================================================================
// Estática: retrocompatibilidad de props y pureza del núcleo
// ======================================================================
test('contrato uploader→visor: entradas de imagingFiles agrupan por serie y construyen el volumen', () => {
    // Arma entradas como las persiste imaging-uploader (kind/group/relativePath/series/seriesUid...).
    const makeEntry = (item, index, seriesLabel) => {
        const info = {
            seriesUid: item.meta.seriesUid,
            studyUid: item.meta.studyUid,
            seriesDescription: item.meta.seriesDescription,
            modality: item.meta.modality,
            seriesNumber: item.meta.seriesNumber,
            instanceNumber: item.meta.instanceNumber,
        };
        const relativePath = `Estudio/${seriesLabel}/${item.name}`;
        return {
            id: createEntryId(index, 1700000000000),
            path: `paciente_${index}.dcm`,
            name: item.name,
            kind: 'dicom',
            group: 'g_contrato_1',
            folder: 'Radiografías',
            relativePath,
            ...resolveDicomSeries({ info, relativePath }),
            bytes: item.bytes,
            meta: item.meta,
        };
    };
    // 3 cortes CBCT + 1 panorámica en otra serie (mismo estudio)
    const cbct = [2, 0, 1].map((inst) => makeSliceItem({ inst, seriesDescription: 'CBCT', modality: 'CBCT', seriesNumber: 1 }));
    const panoBytes = toU8(makeSliceDicom({
        seriesUid: UID_SERIES_2, studyUid: UID_STUDY_A, seriesNumber: 2,
        seriesDescription: 'Panorámica', modality: 'PX', rows: 2, cols: 8,
        instanceNumber: 1, ipp: [0, 0, 0], pixelAt: (x, y) => 1000 + 100 + y * 3 + x,
    }));
    const pano = { name: 'pano.dcm', bytes: panoBytes, meta: probeDicom(panoBytes) };
    const entries = [...cbct, pano].map((it, i) => makeEntry(it, i, it.meta.seriesDescription || 'Serie'));
    assert.ok(entries.every((e) => e.kind === 'dicom' && e.group === 'g_contrato_1' && e.relativePath));
    assert.ok(entries.filter((e) => e.seriesUid === UID_SERIES_1).every((e) => e.series === 'CBCT'));

    // Lo que muestra la galería (uploader) y lo que agrupa el visor (core) deben coincidir.
    const gallery = buildDisplayGroups(entries);
    assert.equal(gallery.length, 1);
    assert.equal(gallery[0].type, 'set');
    assert.equal(gallery[0].series.length, 2);

    const grouped = groupDicomSeries(entries);
    assert.equal(grouped.series.length, 2);
    assert.equal(grouped.studies.length, 1);
    const coreCbct = grouped.series.find((s) => s.seriesUid === UID_SERIES_1);
    const corePano = grouped.series.find((s) => s.seriesUid === UID_SERIES_2);
    assert.ok(coreCbct && corePano);
    assert.equal(coreCbct.label, 'CBCT');
    assert.equal(corePano.label, 'Panorámica');
    assert.equal(coreCbct.readableCount, 3);
    assert.equal(corePano.readableCount, 1);

    // Cada serie del core construye su volumen (la panorámica queda de 1 corte).
    const builtCbct = buildDicomVolumeFromSlices(coreCbct.items.map((it) => ({ name: it.name, relativePath: it.relativePath, bytes: it.bytes, meta: it.meta })));
    assert.equal(builtCbct.ok, true);
    assert.deepEqual(builtCbct.dims, { x: 5, y: 4, z: 3 });
    assert.deepEqual(builtCbct.sliceOrder, ['IMG0001.dcm', 'IMG0002.dcm', 'IMG0003.dcm']);
    const builtPano = buildDicomVolumeFromSlices(corePano.items.map((it) => ({ name: it.name, relativePath: it.relativePath, bytes: it.bytes, meta: it.meta })));
    assert.equal(builtPano.ok, true);
    assert.deepEqual(builtPano.dims, { x: 8, y: 2, z: 1 });
});

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODAL_SRC = fs.readFileSync(path.join(HERE, '..', 'src', 'components', 'DicomViewerModal.jsx'), 'utf8');
const CORE_SRC = fs.readFileSync(path.join(HERE, '..', 'src', 'utils', 'dicomCore.js'), 'utf8');

test('DicomViewerModal: conserva props del archivo único y acepta dicomFiles/activeFileId/caseLabel', () => {
    assert.ok(
        MODAL_SRC.includes('export default function DicomViewerModal({ file, signedUrl, storagePath, fileName, onClose, dicomFiles, activeFileId, caseLabel })'),
        'firma de props retrocompatible + props del grupo',
    );
    for (const token of ['dicomFiles', 'activeFileId', 'caseLabel', 'dicomFilesKey']) {
        assert.ok(MODAL_SRC.includes(token), `falta ${token} en DicomViewerModal`);
    }
    // En modo dicomFiles se usa el pipeline multiarchivo; sin él, el archivo único sigue igual.
    for (const fn of ['probeDicom', 'groupDicomSeries', 'orderDicomSlices', 'buildDicomVolumeFromSlices', 'buildDicomVolume']) {
        assert.ok(MODAL_SRC.includes(fn), `DicomViewerModal debe usar ${fn}`);
    }
    assert.ok(MODAL_SRC.includes("getSecureUrl('patient-images'"), 'resuelve signed URL por archivo en bucket privado');
    assert.ok(!/localStorage\.(setItem|setItem)\([^)]*(signed|Signed)/.test(MODAL_SRC), 'no persistir URLs firmadas');
    assert.ok(/dicomdir/i.test(MODAL_SRC), 'ignora DICOMDIR (índice sin pixel data)');
    assert.ok(MODAL_SRC.includes('dcm|dicom|ima') || MODAL_SRC.includes('.ima'), 'reconoce extensiones DICOM .ima');
});

test('DicomViewerModal: selector de serie/archivo y banner de advertencias presentes', () => {
    assert.ok(MODAL_SRC.includes('Serie / archivo'), 'selector de serie/archivo');
    assert.ok(MODAL_SRC.includes('warnings.map'), 'banner de advertencias');
    assert.ok(MODAL_SRC.includes('errorDetails'), 'detalle de errores por archivo');
    assert.ok(MODAL_SRC.includes('Descargando cortes') || MODAL_SRC.includes('Cargando cortes'), 'progreso de descarga');
});

test('dicomCore multiarchivo sigue puro (sin DOM) y exporta la API nueva', () => {
    const api = { probeDicom, groupDicomSeries, orderDicomSlices, buildDicomVolumeFromSlices, dicomIssueLabel };
    for (const fn of Object.keys(api)) {
        assert.equal(typeof api[fn], 'function', `${fn} debe ser función`);
    }
    // Sin acceso a DOM en el código (los comentarios pueden mencionar "navegador").
    const codeOnly = CORE_SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    assert.ok(!/\bdocument\.|\bwindow\./.test(codeOnly), 'dicomCore no debe tocar document/window');
    assert.ok(!/from ['"]react/.test(codeOnly), 'dicomCore no debe importar React');
});

runTests();
if (failures.length) {
    console.error(`\n${failures.length} fallido(s) de ${TESTS.length}`);
    process.exitCode = 1;
} else {
    console.log(`\n${passed} ok, 0 fallidos`);
}
