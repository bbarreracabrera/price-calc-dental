// Quick-check del comprobante de abono en Node (sin navegador).
import { comprobante } from '../src/pdf/documents/receipt.js';
import { generarFolio } from '../src/pdf/layout.js';

const paciente = {
  personal: { legalName: 'María González Ruiz', rut: '12.345.678-9', birthDate: '1985-04-12', phone: '+56912345678' },
  clinical: { quotes: [{ id: 'q_abc123', date: '2026-12-01', total: 350000, paid: 150000 }] },
};

const ingreso = {
  patientName: 'María González Ruiz',
  treatment: 'Endodoncia pieza 16',
  total: 350000,
  date: '2026-12-01',
  payments: [
    { amount: 150000, method: 'Transferencia', date: '2026-12-01', receiptNumber: 'B-1042', received_by: 'dentista@clinica.cl', quote_id: 'q_abc123' },
    { amount: 100000, method: 'Efectivo', date: '2026-12-10', received_by: 'asistente@clinica.cl' },
  ],
  paid: 250000,
};

const abono = ingreso.payments[0];

// 1) Comprobante POR ABONO (con imputación a presupuesto)
let { doc } = comprobante({ formato: 'a4', paciente, ingreso, abono, config: { name: 'Clínica Prueba', rut: '77.777.777-7' }, folio: generarFolio('comprobante') });
const bytesAbono = doc.output('arraybuffer');
console.log('por-abono OK, bytes:', bytesAbono.byteLength, 'páginas:', doc.getNumberOfPages());

// 2) Comprobante del ingreso completo (sin abono: historial)
({ doc } = comprobante({ formato: 'carta', paciente: null, ingreso, abono: null, config: {}, folio: generarFolio('comprobante') }));
console.log('ingreso-completo OK, bytes:', doc.output('arraybuffer').byteLength, 'páginas:', doc.getNumberOfPages());

// 3) Ingreso sin nada (paciente null, sin pagos): no debe lanzar
({ doc } = comprobante({ formato: 'a4', paciente: null, ingreso: {}, abono: null, config: {}, folio: 'X' }));
console.log('vacío OK, bytes:', doc.output('arraybuffer').byteLength);
console.log('QUICK-CHECK P2: OK');
