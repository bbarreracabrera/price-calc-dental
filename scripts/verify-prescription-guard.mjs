// Verificación pura del guard del PDF de receta (A6), sin jsPDF:
// replica el flujo de la caja de indicaciones + guard de firmas para
// distintos largos de texto y posiciones iniciales, y afirma que nada
// se monta sobre el pie (pieY).
const PIE_Y = 277;         // A4 vertical: 297 - margen.inferior(20)
const MARGEN_ARRIBA = 20;

function wrapLines(len, charsPerLine) {
  return Math.max(1, Math.ceil(len / charsPerLine));
}

function paginaReceta(yInicial, nLineasInd) {
  let y = yInicial;
  // caja de indicaciones (splitTextToSize: 10 + nLineas * 3.8)
  const alto = 10 + nLineasInd * 3.8;
  if (y + alto > PIE_Y - 45) { y = MARGEN_ARRIBA + 18; } // addPage
  y += alto + 8;
  // guard A6: firma (34) + fecha + nota legal (~20) debe caber antes del pie
  if (y + 54 > PIE_Y - 10) { y = MARGEN_ARRIBA + 18; } // addPage
  y = Math.max(y, PIE_Y - 55); // dibujarFirmas recibe esto
  const yLineaFirma = y + 34 - 10;          // línea de firma dentro del bloque
  const yNotaLegal = y + 34 + 4 + 5;        // fecha y+4... nota legal a +5
  return { y, yLineaFirma, yNotaLegal, alto };
}

let fallos = 0;
for (let y0 = 40; y0 <= 250; y0 += 7) {
  for (let n = 1; n <= 60; n++) {
    const r = paginaReceta(y0, n);
    // tras el guard, el bloque de firma + fecha + nota legal no debe pasar el pie
    if (r.yNotaLegal > PIE_Y) { fallos++; console.error(`FALLO y0=${y0} n=${n}`, r); }
    // y el bloque de firma debe caber en la página (dibujarFirmas hace su propio guard)
    if (r.y + 34 > PIE_Y - 10) { fallos++; console.error(`FIRMA FUERA y0=${y0} n=${n}`, r); }
  }
}
// comparación: el alto estimado antiguo vs nuevo para un texto largo
const textoLargo = 'x'.repeat(600);
console.log('líneas nuevas (3.8mm):', wrapLines(600, 96) * 1, 'alto nuevo ≈', (10 + wrapLines(600, 96) * 3.8).toFixed(1), 'mm');
console.log('alto antiguo (len/110*5):', 10 + Math.ceil(600 / 110) * 5, 'mm');
console.log(fallos === 0 ? 'OK: guard verificado, sin solape en ninguna combinación' : `FALLOS: ${fallos}`);
process.exit(fallos === 0 ? 0 : 1);
