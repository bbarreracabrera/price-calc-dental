// src/pdf/index.js
// ============================================================================
// PUNTO DE ENTRADA ÚNICO DE LOS DOCUMENTOS
// ----------------------------------------------------------------------------
// Todo PDF de la aplicación sale de aquí. Eso garantiza que los seis lleven lo
// mismo sin que nadie tenga que acordarse: folio, membrete de la clínica,
// paginación real, marca de trazabilidad con el usuario que lo emitió, hash
// SHA-256 del archivo y registro en audit_logs.
//
// Antes el periodontograma no tenía nada de eso porque vivía en su propio
// archivo, y la receta y el presupuesto no numeraban páginas.
// ============================================================================

import { crearDocumento, dibujarPie, cerrarDocumento, generarFolio, nombreArchivo } from './layout.js';
import { construirPresupuesto } from './documents/quote.js';
import { construirReceta } from './documents/prescription.js';
import { construirConsentimiento } from './documents/consent.js';
import { construirFichaClinica } from './documents/record.js';
import { construirPeriodontograma } from './documents/perio.js';
import { construirOrdenLaboratorio } from './documents/labOrder.js';
import { construirComprobante } from './documents/receipt.js';
import { construirCertificado } from './documents/certificate.js';

const NOTAS_PIE = {
  presupuesto:  'Presupuesto referencial. No constituye documento tributario.',
  receta:       'Receta profesional conforme al artículo 101 del Código Sanitario.',
  consentimiento: 'Firma electrónica simple, Ley 19.799.',
  ficha:        'Ficha clínica — dato sensible. Decreto 41/2012 MINSAL, artículos 6 y 10.',
  perio:        'Registro clínico periodontal. Forma parte de la ficha del paciente.',
  labOrder:     'Orden clínica para trabajo de laboratorio. El folio permite rastrear su emisión en el registro de auditoría de la clínica.',
  comprobante:  'Comprobante interno de abono. No constituye documento tributario: la boleta se emite por separado.',
  certificado:  'Documento informativo. No reemplaza ni constituye una licencia médica.',
};

const TITULOS_ARCHIVO = {
  presupuesto: 'presupuesto',
  receta: 'receta',
  consentimiento: 'consentimiento',
  ficha: 'ficha_clinica',
  perio: 'periodontograma',
  labOrder: 'orden_laboratorio',
  comprobante: 'comprobante_abono',
  certificado: 'certificado_atencion',
};

/**
 * @param {'presupuesto'|'receta'|'consentimiento'|'ficha'|'perio'|'labOrder'|'comprobante'|'certificado'} tipo
 * @param {object} datos      contenido propio del documento
 * @param {object} contexto   { config, session, notify, logAction, selectedPatientId }
 */
export async function generarDocumento(tipo, datos = {}, contexto = {}) {
  const { config = {}, session, notify, logAction, selectedPatientId, imprimir } = contexto;
  const formato = config.paperFormat === 'carta' ? 'carta' : 'a4';
  const folio = generarFolio(tipo);
  const paciente = datos.paciente || null;

  try {
    let doc, g;

    if (tipo === 'perio') {
      ({ doc, g } = crearDocumento({ formato, orientacion: 'l' }));
      if (!(datos.capturas || []).length) { notify?.('No hay periodontograma visible para exportar.'); return null; }
      construirPeriodontograma({
        doc, g, config, folio,
        paciente,
        stats: datos.stats || {},
        capturas: datos.capturas,
      });
    } else {
      ({ doc, g } = crearDocumento({ formato }));

      if (tipo === 'presupuesto') {
        if (!(datos.items || []).length) { notify?.('El presupuesto no tiene prestaciones.'); return null; }
        construirPresupuesto({ doc, g, config, folio, paciente, items: datos.items, opciones: datos.opciones });
      } else if (tipo === 'receta') {
        if (!(datos.medicamentos || []).length) { notify?.('La receta está vacía.'); return null; }
        construirReceta({ doc, g, config, folio, paciente, medicamentos: datos.medicamentos, opciones: datos.opciones });
      } else if (tipo === 'consentimiento') {
        construirConsentimiento({ doc, g, config, folio, paciente, consentimiento: datos.consentimiento || {} });
      } else if (tipo === 'ficha') {
        construirFichaClinica({ doc, g, config, folio, paciente, opciones: datos.opciones });
      } else if (tipo === 'labOrder') {
        // La orden viaja con el trabajo al laboratorio: sin laboratorio
        // asignado no tiene destino (misma razón por la que el guard del
        // LabWorkModal obliga a elegirlo antes de guardar).
        if (!datos.trabajo) { notify?.('No hay trabajo de laboratorio para generar la orden.'); return null; }
        if (!datos.trabajo.labName) { notify?.('Selecciona el laboratorio antes de generar la orden.'); return null; }
        construirOrdenLaboratorio({ doc, g, config, folio, paciente, trabajo: datos.trabajo, opciones: datos.opciones });
      } else if (tipo === 'comprobante') {
        // El comprobante necesita al menos el ingreso (fila de financials).
        // El abono concreto es opcional: sin él sale el resumen del ingreso
        // con su historial de pagos.
        if (!datos.ingreso) { notify?.('No hay ingreso seleccionado para generar el comprobante.'); return null; }
        // El ingreso puede no estar vinculado a una ficha: el constructor
        // imprime 'Paciente sin identificar' en vez de tumbar el PDF.
        construirComprobante({ doc, g, config, folio, paciente: paciente || {}, ingreso: datos.ingreso, abono: datos.abono || null });
      } else if (tipo === 'certificado') {
        // Un certificado sin fecha no dice nada: 'certifico asistencia el —'
        // no sirve ni de recuerdo. El nombre sí puede faltar en la ficha si
        // la cita no está vinculada: el botón de agenda envuelve el nombre
        // de la cita y el guard de abajo solo corta cuando no hay nombre en
        // ninguna de las dos fuentes.
        const pacCert = paciente || (datos.nombrePaciente ? { personal: { legalName: datos.nombrePaciente } } : null);
        if (!datos.fecha) { notify?.('La cita no tiene fecha registrada: no se puede certificar la asistencia.'); return null; }
        if (!(pacCert?.personal?.legalName || pacCert?.personal?.name)) {
          notify?.('La cita no tiene paciente asociado: vincúlala a una ficha antes de emitir el certificado.');
          return null;
        }
        // Igual que en el resto: paciente null no tumba la generación.
        construirCertificado({
          doc, g, config, folio,
          paciente: pacCert || {},
          fechaCita: datos.fecha,
          prestacion: datos.prestacion,
          // Sin dentista declarado en la cita, el responsable es quien emite
          // (sesión activa).
          responsable: datos.responsable || session?.user?.email,
        });
      } else {
        throw new Error(`Tipo de documento desconocido: ${tipo}`);
      }
    }

    dibujarPie(doc, g, {
      folio,
      config,
      usuario: session?.user?.email,
      nota: NOTAS_PIE[tipo],
    });

    return await cerrarDocumento(doc, {
      tipo,
      folio,
      nombreArchivo: nombreArchivo(TITULOS_ARCHIVO[tipo] || tipo, paciente, folio),
      // FIX C1: 'imprimir' abre el PDF en pestaña nueva (diálogo nativo del
      // navegador) en lugar de descargarlo.
      contexto: { logAction, selectedPatientId, notify, imprimir: !!imprimir },
    });
  } catch (e) {
    console.error('[pdf]', tipo, e);
    notify?.('No se pudo generar el documento. Revisa los datos ingresados.');
    return null;
  }
}

// ---------------------------------------------------------------------------
// COMPATIBILIDAD
// ---------------------------------------------------------------------------
// Firma idéntica a la del generador viejo, para que los componentes que todavía
// llaman generatePDF('quote', items) sigan funcionando sin tocarlos. Los
// nombres nuevos son los de arriba.
// ---------------------------------------------------------------------------

export async function generatePDF(type, data = null, context = {}) {
  const { getPatient, selectedPatientId, sessionData, patientRecords, prescription } = context;

  const pacienteActual = () => {
    if (selectedPatientId && getPatient) return getPatient(selectedPatientId);
    if (sessionData?.patientId && patientRecords) return patientRecords[sessionData.patientId];
    return null;
  };

  switch (type) {
    case 'quote':
      return generarDocumento('presupuesto', {
        paciente: pacienteActual(),
        items: Array.isArray(data) ? data : (data?.items || []),
        opciones: Array.isArray(data) ? {} : (data?.opciones || {}),
      }, context);

    case 'rx':
      return generarDocumento('receta', {
        paciente: (data && data.personal) ? data : pacienteActual(),
        medicamentos: prescription || [],
      }, context);

    case 'consent':
      return generarDocumento('consentimiento', {
        paciente: pacienteActual(),
        consentimiento: data || {},
      }, context);

    case 'ficha':
    case 'record':
      return generarDocumento('ficha', {
        paciente: (data && data.personal) ? data : pacienteActual(),
      }, context);

    // Comprobante de abono: el ingreso y (opcional) el abono concreto viajan
    // en `data`; el paciente puede venir en data.paciente o resolverse de la
    // ficha seleccionada.
    case 'comprobante':
    case 'receipt':
      return generarDocumento('comprobante', {
        paciente: data?.paciente || pacienteActual(),
        ingreso: data?.ingreso || data || null,
        abono: data?.abono || null,
      }, context);

    // Certificado de atención: los datos vienen explícitos desde la agenda
    // (no depende del paciente seleccionado de la ficha).
    case 'certificado':
    case 'certificate':
      return generarDocumento('certificado', {
        paciente: data?.paciente || pacienteActual(),
        nombrePaciente: data?.nombrePaciente,
        fecha: data?.fecha,
        prestacion: data?.prestacion,
        responsable: data?.responsable,
      }, context);

    // Tanda de PDFs faltantes: la orden llega con sus datos explícitos en
    // `data` (no depende del paciente seleccionado de la ficha).
    case 'labOrder':
      return generarDocumento('labOrder', {
        paciente: data?.paciente || pacienteActual(),
        trabajo: data?.trabajo || data,
        opciones: data?.opciones || {},
      }, context);

    default:
      console.warn('[pdf] tipo desconocido:', type);
      return null;
  }
}

export { generarFolio };
