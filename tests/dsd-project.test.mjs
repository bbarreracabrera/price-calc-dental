import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDsdProject, buildDsdProject } from '../src/utils/dsdProject.js';

test('normalizeDsdProject recupera proyecto, etiquetas e imagen actual', () => {
    const raw = {
        projectImages: [
            { id: 'img_1', url: 'https://x/1.jpg', label: 'Antes' },
            { id: 'img_2', url: 'https://x/2.jpg', label: 'Después' },
        ],
        currentImageId: 'img_2',
        labels: ['Antes', 'Después'],
    };
    const out = normalizeDsdProject(raw, ['Default']);
    assert.equal(out.projectImages.length, 2);
    assert.equal(out.currentImageId, 'img_2');
    assert.deepEqual(out.labels, ['Antes', 'Después']);
});

test('normalizeDsdProject tolera pacientes sin proyecto o con imagen actual inválida', () => {
    const empty = normalizeDsdProject(undefined, ['Default']);
    assert.deepEqual(empty, {
        projectImages: [],
        currentImageId: null,
        labels: ['Default'],
        schemaVersion: 2,
        landmarks: [],
        versions: [],
    });

    const fallback = normalizeDsdProject({
        projectImages: [{ id: 'a', url: 'https://x/a.jpg' }],
        currentImageId: 'no-existe',
        labels: [],
    }, ['Default']);
    assert.equal(fallback.currentImageId, 'a');
    assert.deepEqual(fallback.labels, ['Default']);
});

test('buildDsdProject guarda el estado del proyecto, marca de tiempo y schemaVersion', () => {
    const p = buildDsdProject({
        projectImages: [{ id: 'a', url: 'https://x/a.jpg' }],
        currentImageId: 'a',
        labels: ['Antes'],
        updatedAt: '2026-12-19T20:00:00.000Z',
    });
    assert.equal(p.currentImageId, 'a');
    assert.equal(p.updatedAt, '2026-12-19T20:00:00.000Z');
    assert.deepEqual(p.labels, ['Antes']);
    assert.equal(p.schemaVersion, 2);
    assert.equal(buildDsdProject({}).currentImageId, null);
});
