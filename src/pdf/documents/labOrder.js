// src/pdf/documents/labOrder.js
import autoTable from 'jspdf-autotable';
import { C, T } from '../theme.js';
import { crearDocumento, dibujarMembrete, dibujarCajaPaciente, dibujarFirmas, texto, fecha } from '../layout.js';
import { registrarFuenteLab, fuenteActiva } from '../fonts/labFont.js';

/**
 * Orden de laboratorio.
 *
 * El papel que la clínica imprime (o envía) junto con el trabajo al
 * laboratorio. Sale del mismo pipeline central que los otros documentos, así
 * que lleva folio, membrete, paginación, hash y registro en audit_logs.
 *
 * Origen de datos: la fila de lab_works ya fusionada (spread de job.data sobre
 * el job, mismo shape que consumen LabView/LabWorkModal/JobDetailModal):
 *   { workType, tooth, labName, sendDate, expectedDate, shade, notes, ... }.
 * El paciente viaja aparte con el shape estándar ({ personal: {...} }).
 */

// La pieza anatómica es texto libre en el modelo (newLabWork.tooth); la orden
// admite una pieza o una lista separada por coma/espacio ("16" o "16, 17").
// Se conservan solo los números: es lo que entiende el técnico, y filtra
// basura de tipeo sin tumbar el documento.
function piezasDelTrabajo(tooth) {
  const lista = String(tooth || '')
    .split(/[,;\s]+/)
    .map(s => s.trim())
    .filter(s => /^\d{1,3}$/.test(s));
  return lista.length ? lista : [];
}

export function construirOrdenLaboratorio({ doc, g, paciente, trabajo = {}, config, folio }) {
  // Fuente Unicode embebida (DejaVu Sans subset): latin, signos y símbolos.
  // Debe registrarse ANTES de membrete/caja/autoTable para que todas las
  // medidas (splitTextToSize) y los glifos usen la misma fuente. Las fuentes
  // estándar WinAnsi (Helvetica) no tienen U+2212 ni otros glifos de las notas.
  registrarFuenteLab(doc);
  // paciente puede llegar null (trabajo sin vínculo a ficha): la caja imprime
  // 'Paciente sin identificar' en lugar de tumbar la generación entera.
  const pac = paciente || {};

  let y = dibujarMembrete(doc, g, config, { titulo: 'Orden de Laboratorio', folio });
  y = dibujarCajaPaciente(doc, g, pac, y, { compacta: true });

  // --- Datos del trabajo ---
  const piezas = piezasDelTrabajo(trabajo.tooth);
  const datos = [
    ['Trabajo solicitado', trabajo.workType || '—'],
    ['Laboratorio', trabajo.labName || '—'],
    ['Fecha de envío', trabajo.sendDate ? fecha(trabajo.sendDate) : fecha()],
  ];

  doc.setFillColor(...C.raised);
  doc.setDrawColor(...C.line);
  doc.setLineWidth(0.3);
  doc.roundedRect(g.izq, y, g.util, 10 + datos.length * 6, 2, 2, 'FD');
  let yd = y + 6;
  datos.forEach(([et, val]) => {
    texto(doc, et, g.izq + 5, yd, { size: T.etiqueta, estilo: 'bold', color: C.muted });
    texto(doc, val, g.izq + 45, yd, { size: T.dato, maxWidth: g.util - 55 });
    yd += 6;
  });
  y += 10 + datos.length * 6 + 8;

  // --- Fecha prometida de entrega, destacada ---
  // Es el dato que el lab y la clínica miran primero (isLate de LabView se
  // calcula contra expectedDate), así que va en caja propia y no escondida
  // entre las filas de arriba.
  const yEntrega = y;
  doc.setFillColor(...C.accentSoft);
  doc.setDrawColor(...C.accent);
  doc.setLineWidth(0.5);
  doc.roundedRect(g.izq, yEntrega, g.util, 13, 2, 2, 'FD');
  texto(doc, 'ENTREGA PROMETIDA', g.izq + 5, yEntrega + 5.5, { size: T.etiqueta, estilo: 'bold', color: C.muted });
  texto(
    doc,
    trabajo.expectedDate ? fecha(trabajo.expectedDate) : 'Por confirmar con el laboratorio',
    g.der - 5, yEntrega + 9,
    { size: T.subtitulo, estilo: 'bold', align: 'right' },
  );
  y = yEntrega + 21;

  // --- Tabla: piezas FDI y trabajo por pieza ---
  // El modelo guarda UN workType para todo el trabajo y la(s) pieza(s) en
  // tooth; si hay varias piezas, cada fila repite el trabajo solicitado (es lo
  // que el técnico necesita leer por pieza) y el shade/material viaja en su
  // columna para que no se pierda en el texto libre.
  const filasPiezas = (piezas.length ? piezas : [null]).map(p => [
    p ? `FDI ${p}` : 'No indicada',
    trabajo.workType || '—',
    trabajo.shade || '—',
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: g.izq, right: g.izq },
    head: [['Pieza (FDI)', 'Trabajo solicitado', 'Material / Shade']],
    body: filasPiezas,
    theme: 'grid',
    styles: {
      font: fuenteActiva(doc), fontSize: T.dato, cellPadding: 2.8,
      lineColor: C.line, lineWidth: 0.2, textColor: C.ink, valign: 'middle',
    },
    headStyles: { fillColor: C.accent, textColor: C.white, fontStyle: 'bold', fontSize: T.etiqueta, halign: 'left' },
    alternateRowStyles: { fillColor: C.canvas },
    columnStyles: {
      0: { halign: 'center', cellWidth: 32, fontStyle: 'bold' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 42 },
    },
    rowPageBreak: 'avoid',
  });

  y = doc.lastAutoTable.finalY + 8;

  // --- Observaciones / instrucciones para el técnico ---
  // Caja dimensionada midiendo el texto real con splitTextToSize (patrón fijado
  // en quote.js/prescription.js): la estimación a ojo dejaba la última línea
  // montada sobre el borde inferior.
  const notas = String(trabajo.notes || '').trim();
  if (notas) {
    const anchoNotas = g.util - 10;
    doc.setFont(fuenteActiva(doc), 'normal');
    doc.setFontSize(T.etiqueta);
    const lineas = doc.splitTextToSize(notas, anchoNotas);
    const alto = 11 + lineas.length * 3.8;
    if (y + alto > g.pieY - 45) { doc.addPage(); y = g.margen.arriba + 18; }
    doc.setFillColor(...C.skySoft);
    doc.setDrawColor(...C.line);
    doc.setLineWidth(0.3);
    doc.roundedRect(g.izq, y, g.util, alto, 2, 2, 'FD');
    texto(doc, 'Instrucciones para el técnico', g.izq + 5, y + 5.5, { size: T.etiqueta, estilo: 'bold' });
    let yi = y + 10.5;
    for (const linea of lineas) {
      texto(doc, linea, g.izq + 5, yi, { size: T.etiqueta, color: C.muted, maxWidth: anchoNotas });
      yi += 3.8;
    }
    y += alto + 6;
  }

  // --- Firma del dentista ---
  // Guard anti-solape igual que prescription.js: la firma (alto 34) más la
  // nota de trazabilidad necesitan ~54 mm; si no caben, página nueva antes de
  // dibujar nada sobre el pie.
  if (y + 54 > g.pieY - 10) {
    doc.addPage();
    y = g.margen.arriba + 18;
  }
  y = dibujarFirmas(doc, g, Math.max(y, g.pieY - 55), [
    { titulo: 'Firma del dentista', esProfesional: true },
  ], { config, alto: 34 });

  texto(doc, `Fecha de emisión: ${fecha()}`, g.izq, y, { size: T.etiqueta, color: C.muted });

  return y + 6;
}

export function ordenLaboratorio(payload) {
  const { doc, g } = crearDocumento({ formato: payload.formato });
  construirOrdenLaboratorio({ doc, g, ...payload });
  return { doc, g };
}
