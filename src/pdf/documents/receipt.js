// src/pdf/documents/receipt.js
import autoTable from 'jspdf-autotable';
import { C, T, FUENTE } from '../theme.js';
import { crearDocumento, dibujarMembrete, dibujarCajaPaciente, dibujarFirmas, texto, pesos, fecha, fechaHora } from '../layout.js';

/**
 * Comprobante de abono (pago parcial).
 *
 * Documento INTERNO de la clínica: deja constancia del abono concreto que el
 * paciente hizo (monto, fecha, método), no un documento tributario. La boleta
 * electrónica SII se emite aparte (BoletaAssistantModal) y el pie lo dice
 * explícitamente.
 *
 * Origen de datos:
 *   - ingreso: la fila de financials (shape de FinanceCenter/AbonoModal):
 *     { patientName, treatment, total, date, payments: [{amount, method,
 *     date, receiptNumber, received_by, quote_id}], paid }.
 *   - abono (opcional): el pago concreto dentro de payments. Si viene, el
 *     comprobante es POR ESE abono (disponible por abono, no solo por
 *     ingreso); si no viene, es un resumen del ingreso con su historial.
 *   - Si el abono está imputado a un presupuesto (quote_id), se referencia el
 *     presupuesto y su saldo restante cuando es calculable (total - paid).
 */

function saldoDePresupuesto(paciente, quoteId) {
  if (!quoteId) return null;
  const quotes = paciente?.clinical?.quotes || [];
  const q = quotes.find(x => String(x?.id) === String(quoteId));
  if (!q) return null;
  const total = Number(q.total || 0);
  // paid puede no existir en presupuestos viejos: sin él el saldo no es
  // calculable y se declara así en vez de inventar un número.
  if (q.paid === undefined || q.paid === null) return { quote: q, saldo: null };
  return { quote: q, saldo: Math.max(0, total - Number(q.paid || 0)) };
}

export function construirComprobante({ doc, g, paciente, ingreso = {}, abono = null, config, folio }) {
  // paciente puede llegar null (ingreso sin vínculo a ficha): la caja imprime
  // 'Paciente sin identificar' en lugar de tumbar la generación entera.
  const pac = paciente || {};

  let y = dibujarMembrete(doc, g, config, { titulo: abono ? 'Comprobante de Abono' : 'Comprobante de Ingreso', folio });
  y = dibujarCajaPaciente(doc, g, pac, y, { compacta: true });

  // --- Identificación del ingreso ---
  const filasIngreso = [
    ['Paciente', ingreso.patientName || pac?.personal?.legalName || pac?.personal?.name || '—'],
    ['Prestación / motivo', ingreso.treatment || ingreso.description || '—'],
    ['Fecha del ingreso', ingreso.date ? fecha(ingreso.date) : '—'],
    ['Total del ingreso', pesos(ingreso.total)],
  ];
  doc.setFillColor(...C.raised);
  doc.setDrawColor(...C.line);
  doc.setLineWidth(0.3);
  doc.roundedRect(g.izq, y, g.util, 10 + filasIngreso.length * 6, 2, 2, 'FD');
  let yd = y + 6;
  filasIngreso.forEach(([et, val]) => {
    texto(doc, et, g.izq + 5, yd, { size: T.etiqueta, estilo: 'bold', color: C.muted });
    texto(doc, String(val), g.izq + 48, yd, { size: T.dato, maxWidth: g.util - 58 });
    yd += 6;
  });
  y += 10 + filasIngreso.length * 6 + 8;

  // --- Detalle del abono concreto ---
  if (abono) {
    const yAbono = y;
    doc.setFillColor(...C.accentSoft);
    doc.setDrawColor(...C.accent);
    doc.setLineWidth(0.5);
    doc.roundedRect(g.izq, yAbono, g.util, 15, 2, 2, 'FD');
    texto(doc, 'MONTO DEL ABONO', g.izq + 5, yAbono + 5.5, { size: T.etiqueta, estilo: 'bold', color: C.muted });
    texto(doc, pesos(abono.amount), g.der - 5, yAbono + 10, { size: T.titulo, estilo: 'bold', align: 'right' });
    y += 23;

    const filasAbono = [
      ['Fecha del abono', abono.date ? fecha(abono.date) : '—'],
      ['Método de pago', abono.method || '—'],
      ...(abono.receiptNumber ? [['N° de boleta interna', abono.receiptNumber]] : []),
      ...(abono.received_by ? [['Recibido por', abono.received_by]] : []),
    ];
    doc.setFillColor(...C.canvas);
    doc.setDrawColor(...C.line);
    doc.setLineWidth(0.3);
    doc.roundedRect(g.izq, y, g.util, 10 + filasAbono.length * 6, 2, 2, 'FD');
    let ya = y + 6;
    filasAbono.forEach(([et, val]) => {
      texto(doc, et, g.izq + 5, ya, { size: T.etiqueta, estilo: 'bold', color: C.muted });
      texto(doc, String(val), g.izq + 48, ya, { size: T.dato, maxWidth: g.util - 58 });
      ya += 6;
    });
    y += 10 + filasAbono.length * 6 + 6;

    // --- Imputación a presupuesto (tanda B: el pago lleva quote_id) ---
    if (abono.quote_id) {
      const imp = saldoDePresupuesto(paciente, abono.quote_id);
      const ref = imp
        ? `Presupuesto #${String(imp.quote.id).slice(-4)} de ${imp.quote.date || 'fecha no registrada'}`
        : `Presupuesto #${String(abono.quote_id).slice(-4)} (no encontrado en la ficha del paciente)`;
      const saldoTxt = imp && imp.saldo !== null
        ? `Saldo restante del presupuesto: ${pesos(imp.saldo)}.`
        : 'Saldo restante del presupuesto: no calculable desde los datos disponibles.';
      const lineasRef = [
        `Abono imputado a ${ref}.`,
        saldoTxt,
      ];
      const anchoRef = g.util - 10;
      doc.setFont(FUENTE, 'normal');
      doc.setFontSize(T.etiqueta);
      const alto = 10 + lineasRef.reduce((n, l) => n + doc.splitTextToSize(l, anchoRef).length, 0) * 3.8;
      if (y + alto > g.pieY - 50) { doc.addPage(); y = g.margen.arriba + 18; }
      doc.setFillColor(...C.skySoft);
      doc.setDrawColor(...C.line);
      doc.roundedRect(g.izq, y, g.util, alto, 2, 2, 'FD');
      texto(doc, 'Imputación a presupuesto', g.izq + 5, y + 5.5, { size: T.etiqueta, estilo: 'bold' });
      let yr = y + 10.5;
      for (const l of lineasRef) {
        for (const linea of doc.splitTextToSize(l, anchoRef)) {
          texto(doc, linea, g.izq + 5, yr, { size: T.etiqueta, color: C.muted, maxWidth: anchoRef });
          yr += 3.8;
        }
      }
      y += alto + 6;
    }

    // --- Estado de cuenta del ingreso tras este abono ---
    const pagos = ingreso.payments || [];
    const totalPagado = pagos.reduce((s, p) => s + (Number(p.amount) || 0), 0)
      + (ingreso.paid && !pagos ? Number(ingreso.paid) : 0);
    const saldoIngreso = Math.max(0, Number(ingreso.total || 0) - totalPagado);
    const yEstado = y;
    doc.setDrawColor(...C.lineStrong);
    doc.setLineWidth(0.4);
    doc.line(g.izq, yEstado, g.der, yEstado);
    texto(doc, 'Pagado hasta ahora', g.izq, yEstado + 6, { size: T.etiqueta, color: C.muted });
    texto(doc, pesos(totalPagado), g.der, yEstado + 6, { size: T.dato, align: 'right' });
    texto(doc, saldoIngreso > 0 ? 'Saldo pendiente' : 'Ingreso cancelado en su totalidad', g.izq, yEstado + 12, {
      size: T.etiqueta, estilo: 'bold', color: C.muted,
    });
    texto(doc, pesos(saldoIngreso), g.der, yEstado + 12, { size: T.seccion, estilo: 'bold', align: 'right' });
    y = yEstado + 20;
  } else {
    // --- Sin abono concreto: resumen del ingreso con su historial ---
    const pagos = ingreso.payments || [];
    if (pagos.length) {
      autoTable(doc, {
        startY: y,
        margin: { left: g.izq, right: g.izq },
        head: [['Fecha', 'Método', 'N° boleta', 'Monto']],
        body: pagos.map(p => [
          p.date ? fecha(p.date) : '—',
          p.method || '—',
          p.receiptNumber || '—',
          pesos(p.amount),
        ]),
        theme: 'grid',
        styles: {
          font: FUENTE, fontSize: T.dato, cellPadding: 2.6,
          lineColor: C.line, lineWidth: 0.2, textColor: C.ink, valign: 'middle',
        },
        headStyles: { fillColor: C.accent, textColor: C.white, fontStyle: 'bold', fontSize: T.etiqueta, halign: 'left' },
        columnStyles: {
          0: { cellWidth: 34 },
          1: { cellWidth: 'auto' },
          2: { cellWidth: 34 },
          3: { halign: 'right', cellWidth: 30, fontStyle: 'bold' },
        },
        rowPageBreak: 'avoid',
      });
      y = doc.lastAutoTable.finalY + 8;
    } else {
      texto(doc, 'Sin abonos registrados todavía.', g.izq, y + 3, { size: T.etiqueta, color: C.muted });
      y += 10;
    }

    const totalPagado = pagos.reduce((s, p) => s + (Number(p.amount) || 0), 0)
      + (ingreso.paid && !pagos ? Number(ingreso.paid) : 0);
    const saldo = Math.max(0, Number(ingreso.total || 0) - totalPagado);
    texto(doc, 'Total pagado', g.izq, y + 2, { size: T.etiqueta, color: C.muted });
    texto(doc, pesos(totalPagado), g.der, y + 2, { size: T.dato, align: 'right' });
    texto(doc, saldo > 0 ? 'Saldo pendiente' : 'Ingreso cancelado en su totalidad', g.izq, y + 9, {
      size: T.etiqueta, estilo: 'bold', color: C.muted,
    });
    texto(doc, pesos(saldo), g.der, y + 9, { size: T.seccion, estilo: 'bold', align: 'right' });
    y += 18;
  }

  // --- Firma del responsable ---
  if (y + 54 > g.pieY - 10) {
    doc.addPage();
    y = g.margen.arriba + 18;
  }
  y = dibujarFirmas(doc, g, Math.max(y, g.pieY - 55), [
    { titulo: 'Firma y timbre del responsable', esProfesional: true },
  ], { config, alto: 34 });

  texto(doc, `Emitido ${fechaHora()}`, g.izq, y, { size: T.etiqueta, color: C.muted });
  texto(
    doc,
    'Comprobante interno de la clínica. No constituye un documento tributario: la boleta electrónica se emite por separado.',
    g.izq, y + 5,
    { size: T.pie, color: C.muted, maxWidth: g.util },
  );

  return y + 12;
}

export function comprobante(payload) {
  const { doc, g } = crearDocumento({ formato: payload.formato });
  construirComprobante({ doc, g, ...payload });
  return { doc, g };
}
