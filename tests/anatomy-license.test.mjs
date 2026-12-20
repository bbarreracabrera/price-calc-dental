import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = join(root, 'src/features/odontogram/anatomy/rao');

test('RAO medido: 40 SVG, MIT, avisos in-file, LICENSE y NOTICE conservados', () => {
    const svgs = readdirSync(join(base, 'measured')).filter(f => f.endsWith('.svg'));
    assert.equal(svgs.length, 40);
    const license = readFileSync(join(base, 'LICENSE'), 'utf8');
    assert.match(license, /MIT License/);
    assert.match(license, /Zoltán Dul/);
    const notice = readFileSync(join(base, 'NOTICE.md'), 'utf8');
    assert.match(notice, /93b774b11b37ce0a7621643d093325525e197c37/);
    assert.match(notice, /MIT/);
    assert.match(notice, /Zoltán Dul/);
    const manifest = JSON.parse(readFileSync(join(base, 'manifest.json'), 'utf8'));
    assert.equal(manifest.files.length, 40);
    assert.equal(manifest.license, 'MIT');
    for (const entry of manifest.files) {
        const text = readFileSync(join(base, 'measured', entry.file), 'utf8');
        assert.match(text, /free to use with MIT license/, entry.file + ' sin aviso MIT');
        assert.equal(createHash('sha256').update(text).digest('hex'), entry.sha256, entry.file + ' hash');
        assert.equal(Buffer.byteLength(text), entry.bytes, entry.file + ' bytes');
    }
    assert.equal(existsSync(join(base, 'THIRD-PARTY-NOTICES.md')), true);
});
