import { CONDICIONES_MEDICAS } from '../constants';

// ============================================================================
// LECTURA CENTRAL DE ALERTAS MÉDICAS
// ----------------------------------------------------------------------------
// Bug histórico: el campo de texto de la Anamnesis escribía en
// anamnesis.remote (un string plano, nota general) mientras todo el sistema
// leía anamnesis.details ({ [condId]: texto }) — un campo que nadie llenaba.
// Resultado: el texto escrito nunca se mostraba y el badge "falta detalle"
// aparecía siempre.
//
// Ahora la escritura es por condición (anamnesis.details[tag]) y la lectura
// pasa SIEMPRE por aquí, con tolerancia a datos viejos: si la condición no
// tiene detalle propio cae a anamnesis.remote, la nota general legacy que
// sigue leyendo PrescriptionView.
// ============================================================================

const ordenNivel = { critica: 0, alta: 1, contexto: 2 };

// Detalle de una condición, con fallback legacy. Un string vacío o de puros
// espacios cuenta como "sin detalle".
export function detalleDe(p, condId) {
  const details = p?.anamnesis?.details;
  const propio = details && typeof details === 'object' ? details[condId] : '';
  if (propio && String(propio).trim()) return String(propio).trim();
  const remota = p?.anamnesis?.remote;
  if (remota && String(remota).trim()) return String(remota).trim();
  return '';
}

export function alertasDe(p) {
  const marcadas = p?.anamnesis?.conditions || {};

  return CONDICIONES_MEDICAS
    .filter(c => marcadas[c.id])
    .map(c => {
      const detalle = detalleDe(p, c.id);
      return { ...c, detalle, incompleta: c.pideDetalle && !detalle };
    })
    .sort((a, b) => ordenNivel[a.nivel] - ordenNivel[b.nivel]);
}
