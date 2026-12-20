/**
 * Pruebas de firmas de archivo usadas por la validación de subidas.
 * No sustituyen el enforcement del bucket; evitan regresiones de la
 * comprobación de cabeceras y del rechazo de SVG/XML.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasSafeFileSignature, isBlockedUpload } from '../src/utils/fileSignatures.js';
import {
    classifyImagingFile,
    fileExtension,
    hasDicomSignature,
} from '../src/utils/imagingFiles.js';

const bytes = (...values) => new Uint8Array(values);
const text = (value) => new TextEncoder().encode(value);

test('acepta las firmas reales de JPEG, PNG, WebP, GIF y PDF', () => {
    assert.equal(hasSafeFileSignature(bytes(0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10), 'image/jpeg'), true);
    assert.equal(hasSafeFileSignature(bytes(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A), 'image/png'), true);
    assert.equal(hasSafeFileSignature(text('RIFF\x00\x00\x00\x00WEBP'), 'image/webp'), true);
    assert.equal(hasSafeFileSignature(text('GIF89a'), 'image/gif'), true);
    assert.equal(hasSafeFileSignature(text('%PDF-1.7'), 'application/pdf'), true);
});

test('rechaza contenido SVG/XML/script aunque el MIME diga que es imagen', () => {
    for (const mime of ['image/png', 'image/jpeg', 'application/pdf']) {
        assert.equal(hasSafeFileSignature(text('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), mime), false, `svg ${mime}`);
        assert.equal(hasSafeFileSignature(text('<?xml version="1.0"?><root/>'), mime), false, `xml ${mime}`);
        assert.equal(hasSafeFileSignature(text('<script>alert(1)</script>'), mime), false, `script ${mime}`);
    }
});

test('rechaza cabeceras truncadas o con MIME que no coincide', () => {
    assert.equal(hasSafeFileSignature(bytes(0xFF, 0xD8, 0x00), 'image/jpeg'), false);
    assert.equal(hasSafeFileSignature(text('RIFFWEBP'), 'image/webp'), false);
    assert.equal(hasSafeFileSignature(bytes(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A), 'image/png'), false);
    assert.equal(hasSafeFileSignature(bytes(0xFF, 0xD8, 0xFF, 0xE0), 'image/png'), false);
    assert.equal(hasSafeFileSignature(text('%PDF-1.7'), 'image/jpeg'), false);
});

test('rechaza archivos de texto o desconocidos disfrazados de PDF/imagen', () => {
    assert.equal(hasSafeFileSignature(text('esto no es un pdf'), 'application/pdf'), false);
    assert.equal(hasSafeFileSignature(text('MZ\x90\x00'), 'image/png'), false);
    assert.equal(hasSafeFileSignature(text('contenido'), 'text/plain'), false);
    assert.equal(hasSafeFileSignature(text('contenido'), 'application/octet-stream'), false);
});

test('rechaza entradas vacías o demasiado cortas sin lanzar', () => {
    assert.equal(hasSafeFileSignature(new Uint8Array(), 'image/png'), false);
    assert.equal(hasSafeFileSignature(null, 'image/png'), false);
    assert.equal(hasSafeFileSignature(undefined, 'application/pdf'), false);
});

test('bloquea HTML/SVG/JS por extensión o MIME, pero permite DICOM/STL/PDF/imagen', () => {
    for (const [name, mime] of [
        ['pagina.html', 'text/html'],
        ['pagina.htm', 'application/octet-stream'],
        ['logo.svg', 'image/svg+xml'],
        ['logo.svg', 'image/png'],
        ['script.js', 'application/javascript'],
        ['archivo.js', 'application/octet-stream'],
        ['xhtml', 'application/xhtml+xml'],
    ]) {
        assert.equal(isBlockedUpload(name, mime), true, `${name} / ${mime}`);
    }
    for (const [name, mime] of [
        ['estudio.dcm', 'application/octet-stream'],
        ['modelo.stl', 'model/stl'],
        ['informe.pdf', 'application/pdf'],
        ['foto.png', 'image/png'],
        ['radiografia.dicom', ''],
    ]) {
        assert.equal(isBlockedUpload(name, mime), false, `${name} / ${mime}`);
    }
});

test('fileExtension y classifyImagingFile distinguen DICOM, STL, imagen, PDF y otros', () => {
    assert.equal(fileExtension('CBCT/Serie A/IMG0001.DCM'), 'dcm');
    assert.equal(fileExtension('modelo.STL'), 'stl');
    assert.equal(fileExtension('sin-extension'), '');
    assert.equal(fileExtension('carpeta.con.puntos/archivo'), '');
    assert.equal(classifyImagingFile({ name: 'IMG0001.dcm', type: '' }), 'dicom');
    assert.equal(classifyImagingFile({ name: 'slices.IMA', type: 'application/octet-stream' }), 'dicom');
    assert.equal(classifyImagingFile({ name: 'DICOMDIR', type: 'application/dicom' }), 'dicom');
    assert.equal(classifyImagingFile({ name: 'arcada.stl', type: '' }), 'stl');
    assert.equal(classifyImagingFile({ name: 'arcada.BIN', type: 'model/stl' }), 'stl');
    assert.equal(classifyImagingFile({ name: 'foto.JPG', type: '' }), 'image');
    assert.equal(classifyImagingFile({ name: 'foto.png', type: 'image/png' }), 'image');
    assert.equal(classifyImagingFile({ name: 'informe.pdf', type: 'application/pdf' }), 'pdf');
    assert.equal(classifyImagingFile({ name: 'nota.docx', type: 'application/octet-stream' }), 'other');
    // HTML/SVG nunca se clasifican como imagen (además isBlockedUpload los rechaza).
    assert.equal(classifyImagingFile({ name: 'pagina.html', type: 'text/html' }), 'other');
    assert.equal(classifyImagingFile({ name: 'logo.svg', type: 'image/svg+xml' }), 'other');
    assert.equal(classifyImagingFile({ name: 'logo.svg', type: 'image/png' }), 'other');
});

test('firma DICOM: exige "DICM" en el offset 128 y no confunde texto/SVG con DICOM', () => {
    const valid = new Uint8Array(132);
    valid.set(new TextEncoder().encode('DICM'), 128);
    assert.equal(hasDicomSignature(valid), true);
    assert.equal(hasDicomSignature(valid.slice(0, 131)), false);
    assert.equal(hasDicomSignature(new TextEncoder().encode('DICM')), false);
    assert.equal(hasDicomSignature(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), false);
    assert.equal(hasDicomSignature(new TextEncoder().encode('<?xml version="1.0"?>')), false);
    assert.equal(hasDicomSignature(null), false);
    assert.equal(hasDicomSignature(undefined), false);
});

test('un DICOM/STL legítimo no se bloquea aunque el navegador reporte MIME genérico o vacío', () => {
    for (const [name, mime] of [
        ['IMG0001.dcm', ''],
        ['IMG0002.DCM', 'application/octet-stream'],
        ['corte.ima', 'application/octet-stream'],
        ['DICOMDIR', ''],
        ['maxilar.stl', ''],
        ['mandibula.STL', 'application/octet-stream'],
        ['modelo.stl', 'model/stl'],
    ]) {
        assert.equal(isBlockedUpload(name, mime), false, `${name} / ${mime || '(vacío)'}`);
    }
    // Lo bloqueado por extensión sigue bloqueado aunque el MIME finja ser DICOM/STL.
    for (const [name, mime] of [
        ['estudio.dcm.html', 'application/dicom'],
        ['modelo.stl.svg', 'model/stl'],
        ['foto.png', 'image/svg+xml'],
        ['pagina.htm', 'application/dicom'],
    ]) {
        assert.equal(isBlockedUpload(name, mime), true, `${name} / ${mime}`);
    }
});
