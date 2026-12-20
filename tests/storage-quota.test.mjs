import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    patientStorageBytes,
    storageQuotaLimitBytes,
    storagePercentUsed,
    canStoreFile,
    formatStorage,
    DEFAULT_PATIENT_STORAGE_MB,
    BYTES_PER_MB,
} from '../src/utils/storageQuota.js';

test('patientStorageBytes cuenta una sola vez imágenes y files duplicados', () => {
    const patient = {
        images: [
            { id: 1, path: 'a.dcm', size: 200 * BYTES_PER_MB },
            { id: 2, path: 'b.jpg', size: 5 * BYTES_PER_MB },
            { id: 3, path: 'sin-size.jpg' },
        ],
        files: [
            { id: 1, path: 'a.dcm', size: 200 * BYTES_PER_MB },
            { id: 2, path: 'b.jpg', size: 5 * BYTES_PER_MB },
        ],
    };
    assert.equal(patientStorageBytes(patient), 205 * BYTES_PER_MB);
    assert.equal(patientStorageBytes(null), 0);
    assert.equal(patientStorageBytes({}), 0);
});

test('cupo por defecto es 1 GB y canStoreFile bloquea solo al excederlo', () => {
    assert.equal(DEFAULT_PATIENT_STORAGE_MB, 1024);
    assert.equal(storageQuotaLimitBytes(), 1024 * BYTES_PER_MB);
    const patient = { images: [{ id: 1, path: 'cbct.dcm', size: 200 * BYTES_PER_MB }] };
    assert.equal(canStoreFile(patient, 200 * BYTES_PER_MB), true);
    assert.equal(canStoreFile(patient, 824 * BYTES_PER_MB), true);
    assert.equal(canStoreFile(patient, 825 * BYTES_PER_MB), false);
});

test('storagePercentUsed se acota a 100 y formatStorage usa MB/GB legibles', () => {
    const half = { images: [{ id: 1, path: 'a', size: 512 * BYTES_PER_MB }] };
    assert.equal(storagePercentUsed(half), 50);
    assert.equal(storagePercentUsed({ images: [{ id: 1, path: 'x', size: 2048 * BYTES_PER_MB }] }), 100);
    assert.equal(formatStorage(512 * BYTES_PER_MB), '512 MB');
    assert.equal(formatStorage(1024 * BYTES_PER_MB), '1 GB');
    assert.equal(formatStorage(null), '0 MB');
});
