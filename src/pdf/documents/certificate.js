// src/pdf/documents/certificate.js
import { C, T, FUENTE } from '../theme.js';
import { crearDocumento, dibujarMembrete, dibujarCajaPaciente, dibujarFirmas, texto, fecha, fechaHora } from '../layout.js';

/**
 * Certificado de atención.
 *
 * Papel simple que el paciente pide para acreditar que vino a la cita
 * (colegio, trabajo, seguro). Certifica ASISTENCIA a la cita del día
 * indicado: no reemplaza una licencia médica (eso lo emite el profesional
 * por los canales formales) y el documento lo dice al pie.
 *
 * Origen de datos (desde la cita en AgendaView):
 *   - paciente: ficha vinculada (por patient_id) o, en su defecto, el nombre
 *     de la cita envuelto en { personal: { legalName } } por el llamador.
 *   - fecha: fecha de la cita (appt.date).
 *   - prestacion: appt.treatment (el servicio/motivo de la cita). Puede no
 *     venir: la fila se imprime con 'No registrada' en vez de tumbar el PDF.
 *   - responsable: dentista de la cita (dentist_name/dentist_email); si no
 *     viene, pdf/index.js cae al email de la sesión.
 */

export function construirCertificado({ doc, g, paciente, fechaCita, prestacion, responsable, config, folio }) {
  // paciente puede llegar null (cita sin vínculo a ficha): igual que en el
  // resto de los documentos, la caja imprime 'Paciente sin identificar'
  // en lugar de tumbar la generación entera. El guard de nombre real vive
  // en pdf/index.js (notify antes de abrir el PDF).
  const pac = paciente || {};
  const per = pac.personal || {};
  const nombre = per.legalName || per.name || 'Paciente sin identificar';
  const rut = per.rut || per.documentId || '—';

  let y = dibujarMembrete(doc, g, config, { titulo: 'Certificado de Atención', folio });
  y = dibujarCajaPaciente(doc, g, pac, y, { compacta: true });

  // --- Cuerpo del certificado ---
  // Caja dimensionada con splitTextToSize (patrón fijado en quote.js/
  // prescription.js): la estimación a ojo montaba la última línea contra
  // el borde inferior.
  const tratamiento = config?.name ? ` en ${config.name}` : '';
  const parrafos = [
    `Quien suscribe, dentista de ${config?.name || 'esta clínica'}, CERTIFICA que:`,
    `${nombre}${per.rut ? `, RUT ${rut},` : ''} asistió a atención dental${tratamiento} el día ${fecha(fechaCita)}.`,
  ];
  const anchoParrafo = g.util - 10;
  doc.setFont(FUENTE, 'normal');
  doc.setFontSize(T.dato);
  const lineasParrafo = parrafos.map(p => doc.splitTextToSize(p, anchoParrafo));
  const altoCuerpo = 12 + lineasParrafo.reduce((n, ls) => n + ls.length, 0) * 5.2;

  doc.setFillColor(...C.canvas);
  doc.setDrawColor(...C.line);
  doc.setLineWidth(0.3);
  doc.roundedRect(g.izq, y, g.util, altoCuerpo, 2, 2, 'FD');
  let yc = y + 9;
  for (const ls of lineasParrafo) {
    for (const linea of ls) {
      texto(doc, linea, g.izq + 5, yc, { size: T.dato, maxWidth: anchoParrafo });
      yc += 5.2;
    }
    yc += 2;
  }
  y += altoCuerpo + 8;

  // --- Detalle de la cita ---
  const filas = [
    ['Fecha de la atención', fechaCita ? fecha(fechaCita) : '—'],
    ['Prestación / motivo', prestacion || 'No registrada'],
    ['Profesional responsable', responsable || '—'],
  ];
  doc.setFillColor(...C.raised);
  doc.setDrawColor(...C.line);
  doc.setLineWidth(0.3);
  doc.roundedRect(g.izq, y, g.util, 10 + filas.length * 6, 2, 2, 'FD');
  let yd = y + 6;
  filas.forEach(([et, val]) => {
    texto(doc, et, g.izq + 5, yd, { size: T.etiqueta, estilo: 'bold', color: C.muted });
    texto(doc, String(val), g.izq + 55, yd, { size: T.dato, maxWidth: g.util - 65 });
    yd += 6;
  });
  y += 10 + filas.length * 6 + 8;

  // --- Firma del dentista responsable ---
  // Guard anti-solape igual que prescription.js/labOrder.js: la firma (alto
  // 34) más la nota de trazabilidad necesitan ~54 mm; si no caben, página
  // nueva antes de dibujar nada sobre el pie.
  if (y + 54 > g.pieY - 10) {
    doc.addPage();
    y = g.margen.arriba + 18;
  }
  y = dibujarFirmas(doc, g, Math.max(y, g.pieY - 55), [
    { titulo: 'Firma del dentista responsable', esProfesional: true },
  ], { config, alto: 34 });

  texto(doc, `Emitido ${fechaHora()}`, g.izq, y, { size: T.etiqueta, color: C.muted });
  texto(
    doc,
    'Documento informativo: certifica la asistencia a la atención indicada. No reemplaza ni constituye una licencia médica.',
    g.izq, y + 5,
    { size: T.pie, color: C.muted, maxWidth: g.util },
  );

  return y + 12;
}

export function certificado(payload) {
  const { doc, g } = crearDocumento({ formato: payload.formato });
  construirCertificado({ doc, g, ...payload });
  return { doc, g };
}
