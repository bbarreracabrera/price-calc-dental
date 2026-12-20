import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abonosDelQuote, saldoDePresupuestos, saldoPendienteRegistro } from '../src/utils/quoteBalances.js';

const quotes = [
    { id: 'q1', total: 100000 },
    { id: 'q2', total: 50000 },
];
const financials = [
    { type: 'income', payments: [{ quote_id: 'q1', amount: 40000 }, { quote_id: 'q2', amount: 50000 }] },
    { type: 'expense', payments: [{ quote_id: 'q1', amount: 99999 }] },
    { payments: [{ quote_id: 'q1', amount: '10000' }, { amount: 5000 }] },
];

test('abonosDelQuote solo considera ingresos y pagos imputados al presupuesto', () => {
    assert.deepEqual(abonosDelQuote(financials, 'q1').map(p => p.amount), [40000, '10000']);
    assert.deepEqual(abonosDelQuote(financials, 'q2').map(p => p.amount), [50000]);
    assert.deepEqual(abonosDelQuote(financials, 'inexistente'), []);
    assert.deepEqual(abonosDelQuote(null, 'q1'), []);
});

test('saldoDePresupuestos descuenta abonos reales y no deja saldo negativo', () => {
    // q1: 100000 - 50000 = 50000; q2: 50000 - 50000 = 0
    assert.equal(saldoDePresupuestos(quotes, financials), 50000);
    // Sin abonos, el saldo es el total.
    assert.equal(saldoDePresupuestos(quotes, []), 150000);
    // Abono mayor al total: se acota a cero.
    assert.equal(saldoDePresupuestos([{ id: 'q3', total: 20000 }], [{ type: 'income', payments: [{ quote_id: 'q3', amount: 25000 }] }]), 0);
    // Entradas inválidas no lanzan.
    assert.equal(saldoDePresupuestos([], financials), 0);
    assert.equal(saldoDePresupuestos(null, null), 0);
});

test('un abono sin quote_id no se imputa a ningún presupuesto', () => {
    const records = [{ type: 'income', payments: [{ amount: 30000 }, { quote_id: null, amount: 10000 }] }];
    assert.equal(saldoDePresupuestos([{ id: 'q1', total: 80000 }], records), 80000);
});

test('saldoPendienteRegistro usa pagos o el campo legacy paid y nunca queda negativo', () => {
    assert.equal(saldoPendienteRegistro({ total: 100000, payments: [{ amount: 30000 }, { amount: '20000' }] }), 50000);
    assert.equal(saldoPendienteRegistro({ total: 100000, paid: 40000 }), 60000);
    assert.equal(saldoPendienteRegistro({ total: 100000, paid: 150000 }), 0);
    assert.equal(saldoPendienteRegistro({ total: 100000, paid: 40000, payments: [] }), 60000);
    assert.equal(saldoPendienteRegistro(null), 0);
});
