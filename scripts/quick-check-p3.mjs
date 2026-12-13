// Quick-check del certificado de atención en Node (sin navegador).
import { certificado } from '../src/pdf/documents/certificate.js';
import { generarFolio } from '../src/pdf/layout.js';

const config = { name: 'Clínica Prueba Ltda.', rut: '77.777.777-7', rnpi: 'A12345' };

// 1) Con ficha completa
let { doc } = certificado({
  formato: 'a4',
  paciente: { personal: { legalName: 'María González Ruiz', rut: '12.345.678-9', birthDate: '1985-04-12' } },
  fechaCita: '2026-12-13',
  prestacion: 'Endodoncia pieza 16',
  responsable: 'Dr. Juan Pérez',
  config,
  folio: generarFolio('certificado'),
});
console.log('ficha-completa OK, bytes:', doc.output('arraybuffer').byteLength, 'páginas:', doc.getNumberOfPages());

// 2) Solo nombre de la cita, sin ficha, sin prestación, sin responsable
({ doc } = certificado({
  formato: 'carta',
  paciente: { personal: { legalName: 'Pedro Soto' } },
  fechaCita: '2026-12-13',
  prestacion: null,
  responsable: null,
  config: {},
  folio: generarFolio('certificado'),
}));
console.log('solo-nombre OK, bytes:', doc.output('arraybuffer').byteLength, 'páginas:', doc.getNumberOfPages());

// 3) Paciente null: el constructor normaliza y no tumba (el guard duro vive en index.js)
({ doc } = certificado({ formato: 'a4', paciente: null, fechaCita: '2026-12-13', prestacion: 'Consulta', responsable: 'a@b.cl', config: {}, folio: 'X' }));
console.log('paciente-null OK, bytes:', doc.output('arraybuffer').byteLength);
console.log('QUICK-CHECK P3: OK');
