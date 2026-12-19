import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearCuentaPorCobrar } from '../src/utils/cxc.js';

test('crearCuentaPorCobrar crea un income pendiente por el total del presupuesto', () => {
    const cxc = crearCuentaPorCobrar({
        quote: { id: 'quote_123456', total: 120000 },
        patient: { personal: { legalName: 'Paciente Demo' } },
        patientId: 'pac_1',
        id: 'inc_1',
        date: '2026-12-19',
        createdBy: 'dentista@clinica.cl',
    });
    assert.deepEqual(cxc, {
        id: 'inc_1',
        type: 'income',
        patientId: 'pac_1',
        patientName: 'Paciente Demo',
        quote_id: 'quote_123456',
        description: 'Presupuesto #123456',
        total: 120000,
        paid: 0,
        payments: [],
        date: '2026-12-19',
        created_by: 'dentista@clinica.cl',
    });
});

test('crearCuentaPorCobrar no crea cuentas para presupuestos sin monto o inválidos', () => {
    assert.equal(crearCuentaPorCobrar({ quote: { id: 'q', total: 0 }, id: 'inc_1' }), null);
    assert.equal(crearCuentaPorCobrar({ quote: { id: 'q', total: null }, id: 'inc_1' }), null);
    assert.equal(crearCuentaPorCobrar({ quote: null, id: 'inc_1' }), null);
    assert.equal(crearCuentaPorCobrar({ quote: { id: 'q', total: 1000 }, id: '' }), null);
});
