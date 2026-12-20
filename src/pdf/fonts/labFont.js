// src/pdf/fonts/labFont.js
// ============================================================================
// FUENTE UNICODE EMBEBIDA PARA LA ORDEN DE LABORATORIO
// ----------------------------------------------------------------------------
// Las fuentes estándar de PDF (Helvetica, etc.) usan WinAnsi y NO tienen el
// signo menos matemático U+2212 ni otros glifos que llegan desde datos libres
// (notas del técnico, nombres de trabajo, unidades). jsPDF los descartaba o los
// imprimía como caracteres equivocados.
//
// Solución: DejaVu Sans (licencia DejaVu, permisiva) subseteado a latin +
// signos/símbolos (incluye U+2212 MINUS SIGN, ≥, →, ✓),
// incrustado en el PDF como TrueType con ToUnicode (texto copiable/buscable).
// Solo aplica al documento de laboratorio: el resto de los PDFs conserva
// Helvetica (no se toca su salida). Ver LICENSE-DejaVu.txt en esta carpeta.
//
// Regenerar el subset (fontTools):
//   pyftsubset DejaVuSans.ttf \
//     --unicodes=U+0020-024F,U+02B0-02FF,U+0300-036F,U+1E00-1EFF,U+2000-206F,\
//               U+20A0-20BF,U+2100-214F,U+2190-21FF,U+2200-22FF,U+2300-23FF,\
//               U+25A0-25FF,U+2600-26FF,U+2713,U+2714,U+2717,U+2718 \
//     --layout-features=kern,liga,ccmp,locl,mark,mkmk --name-IDs='*' \
//     --notdef-outline --no-hinting --desubroutinize --output-file=...
// y convertir el .ttf a base64 en labFontData.js.
// ============================================================================

import { FUENTE } from '../theme.js';
import { LAB_FONT_REGULAR_B64, LAB_FONT_BOLD_B64 } from './labFontData.js';

export const LAB_FONT_FAMILY = 'ChronoaSans';
const ARCHIVO_REGULAR = 'ChronoaSans-Regular.ttf';
const ARCHIVO_BOLD = 'ChronoaSans-Bold.ttf';

/**
 * Registra la fuente embebida en una instancia de jsPDF y la deja activa.
 * Idempotente por documento. Devuelve el nombre de familia a usar.
 */
export function registrarFuenteLab(doc) {
  if (!doc) return FUENTE;
  if (!doc.__fuenteLabLista) {
    doc.addFileToVFS(ARCHIVO_REGULAR, LAB_FONT_REGULAR_B64);
    doc.addFileToVFS(ARCHIVO_BOLD, LAB_FONT_BOLD_B64);
    doc.addFont(ARCHIVO_REGULAR, LAB_FONT_FAMILY, 'normal');
    doc.addFont(ARCHIVO_BOLD, LAB_FONT_FAMILY, 'bold');
    // La orden no usa itálica; se mapea a las caras disponibles para que
    // cualquier estilo pedido por texto() siga siendo Unicode.
    doc.addFont(ARCHIVO_REGULAR, LAB_FONT_FAMILY, 'italic');
    doc.addFont(ARCHIVO_BOLD, LAB_FONT_FAMILY, 'bolditalic');
    doc.__fuenteLabLista = true;
  }
  doc.__fuenteDocumento = LAB_FONT_FAMILY;
  doc.setFont(LAB_FONT_FAMILY, 'normal');
  return LAB_FONT_FAMILY;
}

/**
 * Fuente con la que se debe medir/dibujar en este documento.
 * Los documentos que no registran fuente propia siguen con Helvetica/WinAnsi.
 */
export function fuenteActiva(doc) {
  return doc?.__fuenteDocumento || FUENTE;
}
