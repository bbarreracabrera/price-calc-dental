import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');

function walk(dir) {
    const out = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) out.push(...walk(p));
        else if (['.jsx', '.js'].includes(extname(p))) out.push(p);
    }
    return out;
}

// Busca íconos de lucide-react usados como etiqueta JSX sin importarlos.
// ESLint (sin react/jsx-no-undef) y Vite no detectan esto: el build pasa, pero
// en runtime lanza ReferenceError y deja pantalla blanca (caso Trash2).
const lucideIcons = new Set(Object.keys(await import('lucide-react')));

function unresolvedJsxTags(text) {
    const imported = new Set();
    for (const m of text.matchAll(/import\s+([\s\S]*?)\s+from\s+['"][^'"]+['"]/g)) {
        const spec = m[1];
        const braces = spec.match(/\{([\s\S]*?)\}/);
        if (braces) {
            for (const part of braces[1].split(',')) {
                const name = part.trim().split(/\s+as\s+/).pop();
                if (name) imported.add(name);
            }
        }
        const def = spec.replace(/\{[\s\S]*?\}/, '').replace(/,/g, '').trim();
        if (def && /^[A-Za-z_$][\w$]*$/.test(def)) imported.add(def);
    }
    const local = new Set();
    for (const m of text.matchAll(/(?:function|class)\s+([A-Z][A-Za-z0-9_]*)\b/g)) local.add(m[1]);
    for (const m of text.matchAll(/(?:const|let|var)\s+([A-Z][A-Za-z0-9_]*)\s*=/g)) local.add(m[1]);
    const tags = new Set();
    for (const m of text.matchAll(/<([A-Z][A-Za-z0-9_]*)(?=[\s/>])/g)) tags.add(m[1]);
    // 'Icon' es un prop genérico (icon: Icon / ({ Icon }) => <Icon/>), no un
    // ícono concreto de lucide; se ignora deliberadamente.
    return [...tags].filter((t) => t !== 'Icon' && lucideIcons.has(t) && !imported.has(t) && !local.has(t));
}

test('todos los componentes JSX están importados/definidos (regresión Trash2)', () => {
    const broken = [];
    for (const file of walk(src)) {
        const text = readFileSync(file, 'utf8');
        if (!file.endsWith('.jsx')) continue;
        const missing = unresolvedJsxTags(text);
        if (missing.length) broken.push(`${file.slice(root.length + 1)}: ${missing.join(', ')}`);
    }
    assert.deepEqual(broken, [], 'Componentes JSX usados sin importar/definir:\n' + broken.join('\n'));
});

test('DSDStudio importa Trash2 desde lucide-react y lo usa en el panel Ajuste Fino', () => {
    const t = readFileSync(join(src, 'components', 'DSDStudio.jsx'), 'utf8');
    assert.match(t, /import\s*\{[\s\S]*?\bTrash2\b[\s\S]*?\}\s*from\s*['"]lucide-react['"]/);
    assert.match(t, /<Trash2\b/);
});
