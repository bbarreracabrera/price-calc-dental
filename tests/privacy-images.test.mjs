import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { hasImageConsent } from '../src/utils/consent.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('consentimiento de imágenes: solo un consentimiento firmado específico habilita la subida', () => {
    assert.equal(hasImageConsent({ consents: [] }), false);
    assert.equal(hasImageConsent({}), false);
    assert.equal(hasImageConsent({ consents: [{ type: 'Consentimiento General', signed_at: '2026-12-20' }] }), false);
    assert.equal(hasImageConsent({ consents: [{ type: 'Consentimiento para Imágenes Clínicas y Faciales' }] }), false);
    assert.equal(hasImageConsent({ consents: [{ type: 'Consentimiento para Imágenes Clínicas y Faciales', signed_at: '2026-12-20' }] }), true);
    assert.equal(hasImageConsent({ consents: [{ type: 'Consentimiento para Imágenes Clínicas y Faciales', hash: 'abc' }] }), true);
});

test('plantilla de consentimiento de imágenes existe y la subida está bloqueada sin ella', () => {
    const constants = read('src/constants.js');
    assert.match(constants, /Consentimiento para Imágenes Clínicas y Faciales/);
    assert.match(constants, /No autorizo su uso en redes sociales, publicidad, docencia ni investigación/);
    const upload = read('src/utils/uploadHandlers.js');
    assert.match(upload, /import \{ hasImageConsent \} from '\.\/consent'/);
    assert.match(upload, /if \(!hasImageConsent\(p\)\)/);
    assert.match(upload, /Falta el consentimiento de imágenes clínicas/);
});

test('borrado de imagen elimina el objeto de Storage y la copia en files', () => {
    const tab = read('src/components/PatientImagesTab.jsx');
    assert.match(tab, /supabase\.storage\.from\(bucket\)\.remove\(paths\)/);
    assert.match(tab, /const updatedFiles = \(patient\.files \|\| \[\]\)\.filter/);
    assert.match(tab, /No se pudo eliminar el archivo de Storage/);
});

test('DSD usa URL firmada por path en bucket privado (no getPublicUrl)', () => {
    const studio = read('src/components/DSDStudio.jsx');
    const assistant = read('src/components/DSDAssistant.jsx');
    const util = read('src/utils/dsdImages.js');
    assert.match(studio, /imagePath,/);
    // La firma vive ahora en el helper compartido que usan editor y asistente.
    assert.match(util, /createSignedUrl\(storagePath, 300\)/);
    assert.match(studio, /import \{ loadDsdImage \} from '\.\.\/utils\/dsdImages'/);
    assert.match(studio, /loadDsdImage\(\{[\s\S]{0,200}imagePath/);
    assert.match(assistant, /import \{ loadDsdImage \} from '\.\.\/utils\/dsdImages'/);
    assert.match(assistant, /loadDsdImage\(\{[\s\S]{0,200}imagePath/);
    assert.doesNotMatch(util, /\.download\(imageUrl\.split\('\/'\)\.pop\(\)\)/);
    assert.doesNotMatch(studio, /\.download\(imageUrl\.split\('\/'\)\.pop\(\)\)/);
    const tab = read('src/components/DSDTab.jsx');
    assert.match(tab, /imagePath=\{currentImage\.path \|\| null\}/);
});

test('EXIF/GPS se retira de fotos antes de subir y el archivo procesado es el que llega a Storage', () => {
    const helper = read('src/utils/imagePrivacy.js');
    assert.match(helper, /export async function stripImageMetadata/);
    assert.match(helper, /createImageBitmap\(file/);
    assert.match(helper, /canvas\.toBlob/);
    assert.match(helper, /image\/gif/);
    const upload = read('src/utils/uploadHandlers.js');
    assert.match(upload, /import \{ stripImageMetadata \} from '\.\/imagePrivacy'/);
    assert.match(upload, /uploadFile = await stripImageMetadata\(file\)/);
    assert.match(upload, /\.upload\(fileName, uploadFile\)/);
    assert.match(upload, /size: Number\(uploadFile\.size\)/);
});

test('borrado de imagen queda auditado y la política cubre imágenes/EXIF/retención', () => {
    const tab = read('src/components/PatientImagesTab.jsx');
    assert.match(tab, /logAction\?\.\('DELETE_PATIENT_IMAGE'/);
    const workspace = read('src/components/PatientWorkspace.jsx');
    assert.match(workspace, /<PatientImagesTab[\s\S]{0,600}logAction=\{logAction\}/);
    const policy = read('src/components/PrivacyPolicy.jsx');
    assert.match(policy, /Imágenes clínicas, consentimiento y eliminación/);
    assert.match(policy, /metadatos EXIF\/GPS/);
    assert.match(policy, /bucket privado/);
    assert.match(policy, /versión de trabajo pendiente de validación/);
});
