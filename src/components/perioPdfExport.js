// src/components/perioPdfExport.js
// ----------------------------------------------------------------------------
// Puente hacia src/pdf/.
//
// El periodontograma ya no se redibuja a mano en el PDF: PerioTab.jsx captura
// con html2canvas cada arcada tal como se ve en pantalla (mismos dientes,
// mismo gráfico de líneas, misma tabla) y entrega esas imágenes en
// `capturas`. Este puente solo las reenvía. Ver src/pdf/documents/perio.js
// para el porqué del cambio.
// ----------------------------------------------------------------------------
import { generarDocumento } from '../pdf/index.js';
import { normalizePatientPerioForRead } from '../utils/perioData';

export function generatePerioPDF({
  patient,
  stats,
  perioDentition = 'adulto',
  examNote = '',
  capturas = [],
  config = {},
  session,
  logAction,
  notify,
}) {
  // Copia de lectura normalizada: el PDF puede leer notas, pronósticos e
  // histórico en formatos previos sin mutar al paciente ni tocar higiene,
  // stats, dental status o cualquier otro dato.
  const paciente = normalizePatientPerioForRead(patient);
  return generarDocumento(
    'perio',
    {
      paciente,
      stats,
      denticion: perioDentition,
      examNote,
      capturas,
    },
    { config, session, logAction, notify, selectedPatientId: paciente?.id ?? patient?.id },
  );
}

export default generatePerioPDF;
