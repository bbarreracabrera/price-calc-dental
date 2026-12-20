import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('editar insumo abre el modal que ya sabe actualizar por id', () => {
    const app = read('src/App.jsx');
    assert.match(app, /modal === 'addItem' \|\| modal === 'editItem'/);
    assert.match(app, /<AddItemModal[\s\S]{0,700}inventory=\{inventory\} setInventory=\{setInventory\}/);
    const inventory = read('src/components/InventoryView.jsx');
    assert.match(inventory, /setNewItem\(item\); setModal\('editItem'\)/);
    const modal = read('src/components/AddItemModal.jsx');
    assert.match(modal, /if \(newItem\.id\) \{ updatedInventory = inventory\.map/);
    assert.match(modal, /newItem\.id \? 'Editar Insumo' : 'Nueva Compra'/);
});

test('retirado el botón Reabastecer con Supply sin proveedor real', () => {
    const inventory = read('src/components/InventoryView.jsx');
    assert.doesNotMatch(inventory, /Reabastecer con Supply|handleQuickOrder|supply_orders\.insert/);
    assert.doesNotMatch(inventory, /ShoppingCart/);
    // La edición y el descuento de stock siguen presentes.
    assert.match(inventory, /saveToSupabase\('inventory'/);
    assert.match(inventory, /Edit3/);
});
