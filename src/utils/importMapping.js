// src/utils/importMapping.js
// ============================================================================
// TRASPASO DE PACIENTES — lógica de mapeo y validación
// ----------------------------------------------------------------------------
// Vive separada del componente para que se pueda probar sin renderizar nada, y
// porque la parte delicada de una migración no es la interfaz: es lo que se
// decide hacer con una fila rara.
//
// Qué hacía el importador anterior y por qué había que rehacerlo:
//
//   · Prometía en pantalla que eliminaba duplicados. No lo hacía: el upsert iba
//     `onConflict: 'id'` y generaba un id aleatorio nuevo para cada fila en cada
//     ejecución, así que nunca había conflicto. Reimportar el mismo Excel
//     duplicaba todos los pacientes.
//   · No usaba validateRUT, que ya existía en el proyecto.
//   · Una columna "fecha nacimiento" entraba tal cual al campo `age`, así que
//     desde Excel llegaba un número de serie como 30875.
//   · Si el archivo traía "Nombres" y "Apellidos" separados, tomaba una sola.
//   · Si la detección automática de una columna fallaba, importaba vacío sin
//     avisar.
//   · No había forma de deshacer una importación.
// ============================================================================

import { validateRUT } from './rutValidator.js';
import { normalizeRUT, formatRUT } from '../constants.js';

// ---------------------------------------------------------------------------
// CAMPOS DESTINO
// ---------------------------------------------------------------------------
export const CAMPOS = [
  { id: 'nombres',    label: 'Nombres',            requerido: false },
  { id: 'apellidos',  label: 'Apellidos',          requerido: false },
  { id: 'legalName',  label: 'Nombre completo',    requerido: true,
    ayuda: 'Si el archivo trae nombres y apellidos por separado, mapea esas dos y deja esta vacía.' },
  { id: 'rut',        label: 'RUT',                requerido: false },
  { id: 'birthDate',  label: 'Fecha de nacimiento', requerido: false },
  { id: 'phone',      label: 'Teléfono',           requerido: false },
  { id: 'email',      label: 'Correo',             requerido: false },
  { id: 'sex',        label: 'Sexo',               requerido: false },
  { id: 'address',    label: 'Domicilio',          requerido: false },
  { id: 'insurance',  label: 'Previsión',          requerido: false },
  { id: 'occupation', label: 'Ocupación',          requerido: false },
  { id: 'alergias',   label: 'Alergias',           requerido: false,
    ayuda: 'Entra a la anamnesis como alerta crítica: la lee la agenda y las recetas.' },
  { id: 'notes',      label: 'Observaciones',      requerido: false },
];

// ---------------------------------------------------------------------------
// PERFILES DE ORIGEN
// ---------------------------------------------------------------------------
// Cada software chileno rotula sus columnas a su manera. En vez de una sola
// heurística que adivina para todos, cada origen trae sus sinónimos y la
// detección parte por ahí.
export const PERFILES = {
  generico: {
    label: 'Excel o CSV propio',
    descripcion: 'Cualquier planilla con encabezados en la primera fila.',
    sinonimos: {
      legalName:  ['nombre completo', 'paciente', 'nombre del paciente', 'nombre'],
      nombres:    ['nombres', 'primer nombre', 'nombre de pila'],
      apellidos:  ['apellidos', 'apellido paterno', 'apellido'],
      rut:        ['rut', 'r.u.t', 'run', 'rol unico', 'identificacion', 'documento', 'dni'],
      birthDate:  ['fecha de nacimiento', 'fecha nacimiento', 'nacimiento', 'f. nacimiento', 'fec nac'],
      phone:      ['telefono', 'teléfono', 'celular', 'movil', 'móvil', 'fono', 'contacto'],
      email:      ['email', 'correo', 'e-mail', 'mail'],
      sex:        ['sexo', 'genero', 'género'],
      address:    ['direccion', 'dirección', 'domicilio'],
      insurance:  ['prevision', 'previsión', 'isapre', 'fonasa', 'seguro'],
      occupation: ['ocupacion', 'ocupación', 'profesion', 'profesión'],
      notes:      ['observacion', 'observaciones', 'notas', 'comentario'],
    },
  },
  dentalink: {
    label: 'Dentalink',
    descripcion: 'Exportación del listado de pacientes.',
    // Nombres según la API pública de Dentalink (api.dentalink.healthatom.com):
    // rut, nombre, apellidos, fecha_nacimiento, telefono, celular, email, sexo,
    // direccion, comuna, ciudad, numero_ficha, observaciones. El informe de
    // pacientes en Excel rotula parecido (Nombre, Apellidos, Fono, etc.).
    sinonimos: {
      legalName:  ['nombre completo', 'paciente'],
      nombres:    ['nombre', 'nombres'],
      apellidos:  ['apellidos', 'apellido paterno', 'apellido'],
      rut:        ['rut', 'identificacion', 'numero documento'],
      birthDate:  ['fecha nacimiento', 'fecha de nacimiento', 'f nacimiento'],
      phone:      ['celular', 'telefono movil', 'fono', 'telefono fijo', 'telefono'],
      email:      ['email', 'correo'],
      sex:        ['sexo'],
      address:    ['direccion', 'comuna', 'ciudad'],
      insurance:  ['prevision', 'convenio', 'isapre', 'fonasa', 'ges'],
      occupation: ['ocupacion', 'profesion'],
      alergias:   ['alergia', 'alergias', 'alerta medica'],
      notes:      ['observaciones', 'observacion'],
    },
  },
  reservo: {
    label: 'Reservo',
    descripcion: 'Exportación de clientes o pacientes.',
    sinonimos: {
      legalName:  ['nombre', 'cliente', 'paciente'],
      apellidos:  ['apellido'],
      rut:        ['rut', 'identificador'],
      birthDate:  ['fecha de nacimiento', 'cumpleanos', 'cumpleaños'],
      phone:      ['telefono', 'celular'],
      email:      ['email', 'correo electronico'],
      sex:        ['sexo'],
      address:    ['direccion'],
      notes:      ['comentarios'],
    },
  },
  agendapro: {
    label: 'AgendaPro',
    descripcion: 'Exportación de la base de clientes.',
    sinonimos: {
      legalName:  ['nombre completo', 'nombre cliente'],
      nombres:    ['nombre'],
      apellidos:  ['apellido', 'apellidos'],
      rut:        ['rut', 'identificacion'],
      birthDate:  ['fecha de nacimiento', 'cumpleanos'],
      phone:      ['telefono', 'celular'],
      email:      ['email', 'correo'],
      sex:        ['genero', 'sexo'],
      address:    ['direccion'],
      notes:      ['notas'],
    },
  },
  cliniccloud: {
    label: 'Clinic Cloud',
    descripcion: 'Exportación de contactos o pacientes (CSV/Excel).',
    sinonimos: {
      legalName:  ['nombre completo', 'paciente'],
      nombres:    ['nombre', 'nombres'],
      apellidos:  ['apellidos', 'apellido', 'apellido 1', 'apellido 2'],
      rut:        ['rut', 'dni', 'documento', 'nif', 'identificacion'],
      birthDate:  ['fecha de nacimiento', 'fecha nacimiento', 'nacimiento'],
      phone:      ['telefono', 'movil', 'telefono movil'],
      email:      ['email', 'correo'],
      sex:        ['sexo', 'genero'],
      address:    ['direccion', 'domicilio'],
      insurance:  ['prevision', 'seguro', 'isapre', 'fonasa'],
      alergias:   ['alergia', 'alergias'],
      notes:      ['observaciones', 'notas', 'comentarios'],
    },
  },
  papel: {
    label: 'Fichas en papel',
    descripcion: 'Descarga la plantilla, llénala y súbela.',
    sinonimos: null, // usa las columnas exactas de la plantilla
  },
};

export const COLUMNAS_PLANTILLA = [
  'Nombres', 'Apellidos', 'RUT', 'Fecha de nacimiento', 'Sexo',
  'Teléfono', 'Correo', 'Domicilio', 'Previsión', 'Ocupación', 'Observaciones',
];

// ---------------------------------------------------------------------------
// DETECCIÓN DE COLUMNAS
// ---------------------------------------------------------------------------

const sinTildes = (s) => String(s || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Similitud de Dice sobre bigramas (0..1). Es el fuzzy pass de la detección:
 * exacta primero, contención después, y esto último para encabezados torcidos
 * tipo "Fecha Nac." vs "fecha nacimiento", "Mail" vs "email" o un "Rut Paciente"
 * con columnas extra. Con umbral 0.6 el falso positivo raro se corrige a mano
 * en el paso de mapeo (que es editable, para eso existe).
 */
function similitud(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 3 || b.length < 3) return 0;
  const bigrams = (s) => {
    const set = new Map();
    for (let i = 0; i < s.length - 1; i++) {
      const bi = s.slice(i, i + 2);
      set.set(bi, (set.get(bi) || 0) + 1);
    }
    return set;
  };
  const A = bigrams(a), B = bigrams(b);
  let inter = 0;
  for (const [bi, n] of A) { const m = B.get(bi) || 0; inter += Math.min(n, m); }
  return (2 * inter) / ((a.length - 1) + (b.length - 1));
}

// Orden de resolución: los campos con encabezados inequívocos (RUT, fechas,
// correo) van primero, para que un "RUT Paciente" o "Nombre del paciente" no se
// los lleve el sinónimo más genérico de otra columna.
const ORDEN_DETECCION = ['rut', 'birthDate', 'email', 'phone', 'insurance', 'alergias', 'sex', 'occupation', 'nombres', 'apellidos', 'legalName', 'address', 'notes'];

export function detectarColumnas(encabezados, perfilId = 'generico') {
  const perfil = PERFILES[perfilId] || PERFILES.generico;
  const sinonimos = perfil.sinonimos || PERFILES.generico.sinonimos;
  const limpios = encabezados.map(sinTildes);
  const mapa = {};
  const usadas = new Set();

  for (const id of ORDEN_DETECCION) {
    const opciones = sinonimos[id] || [];
    let indice = -1;

    // Primero coincidencia exacta, después por contención (sinónimo más largo
    // primero), después fuzzy. El orden importa: el fuzzy va al final para no
    // robar columnas que un sinónimo exacto cubriría mejor.
    for (const op of opciones) {
      const o = sinTildes(op);
      indice = limpios.findIndex((h, i) => h === o && !usadas.has(i));
      if (indice !== -1) break;
    }
    if (indice === -1) {
      const ordenados = [...opciones].sort((a, b) => b.length - a.length);
      for (const op of ordenados) {
        const o = sinTildes(op);
        indice = limpios.findIndex((h, i) => h.includes(o) && !usadas.has(i));
        if (indice !== -1) break;
      }
    }
    if (indice === -1) {
      let mejor = 0;
      for (const op of opciones) {
        const o = sinTildes(op);
        limpios.forEach((h, i) => {
          if (usadas.has(i)) return;
          const s = similitud(h, o);
          if (s >= 0.6 && s > mejor) { mejor = s; indice = i; }
        });
        if (indice !== -1) break;
      }
    }

    if (indice !== -1) { mapa[id] = indice; usadas.add(indice); }
    else mapa[id] = null;
  }

  return mapa;
}

// ---------------------------------------------------------------------------
// NORMALIZADORES
// ---------------------------------------------------------------------------

/**
 * Fechas. Acepta las tres formas en que llegan realmente:
 *   · número de serie de Excel (45000)
 *   · dd/mm/aaaa y dd-mm-aaaa, que es como se escribe en Chile
 *   · aaaa-mm-dd, que es lo que exporta cualquier base
 * Devuelve siempre aaaa-mm-dd, o null si no se puede interpretar.
 */
export function parsearFecha(valor) {
  if (valor == null || valor === '') return null;

  if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
    return valor.toISOString().slice(0, 10);
  }

  // Serie de Excel: días desde el 30-12-1899. Se descartan valores absurdos
  // para no convertir un número de teléfono en una fecha.
  const n = Number(valor);
  if (Number.isFinite(n) && n > 1000 && n < 80000 && String(valor).length <= 6) {
    const ms = Date.UTC(1899, 11, 30) + n * 86400000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }

  const s = String(valor).trim();

  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    const [, a, mes, dia] = m;
    return `${a}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  }

  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) {
    let [, dia, mes, a] = m;
    if (a.length === 2) a = Number(a) > 30 ? `19${a}` : `20${a}`;
    // Si el primer número es mayor que 12 solo puede ser el día; si el segundo
    // lo es, venía en formato mes/día y hay que invertir.
    if (Number(mes) > 12 && Number(dia) <= 12) [dia, mes] = [mes, dia];
    if (Number(mes) > 12 || Number(dia) > 31) return null;
    return `${a}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  }

  return null;
}

export function edadDesde(fechaISO) {
  if (!fechaISO) return null;
  const nac = new Date(fechaISO);
  if (Number.isNaN(nac.getTime())) return null;
  const hoy = new Date();
  let edad = hoy.getFullYear() - nac.getFullYear();
  const m = hoy.getMonth() - nac.getMonth();
  if (m < 0 || (m === 0 && hoy.getDate() < nac.getDate())) edad -= 1;
  return edad >= 0 && edad < 130 ? edad : null;
}

/** Teléfono chileno a formato +56 9 XXXX XXXX o +56 XX XXX XXXX. */
export function normalizarTelefono(valor) {
  if (!valor) return '';
  let d = String(valor).replace(/\D/g, '');
  if (!d) return '';
  d = d.replace(/^0+/, '');
  if (d.startsWith('56')) d = d.slice(2);
  if (d.length === 9 && d.startsWith('9')) return `+56 9 ${d.slice(1, 5)} ${d.slice(5)}`;
  if (d.length === 8) return `+56 9 ${d.slice(0, 4)} ${d.slice(4)}`;
  if (d.length === 9) return `+56 ${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5)}`;
  return `+56 ${d}`;
}

const SEXOS = { m: 'Masculino', f: 'Femenino', masculino: 'Masculino', femenino: 'Femenino', hombre: 'Masculino', mujer: 'Femenino', otro: 'Otro' };
export const normalizarSexo = (v) => (v ? (SEXOS[sinTildes(v)] || String(v).trim()) : '');

const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Title Case para nombres. Los exportadores (Dentalink incluido) suelen traer
 * "MARIA IGNACIA FERNANDEZ ROJAS" o "maria ignacia"; en la ficha queda feo y
 * rompe cartas/presupuestos. Se capitaliza cada palabra salvo las partículas
 * de apellidos chilenos (de, la, del, los, van, di), salvo que abran el nombre.
 */
const PARTICULAS = new Set(['de', 'la', 'del', 'los', 'las', 'y', 'da', 'di', 'van', 'von', 'den']);
export function titleCaseNombre(valor) {
  const s = String(valor || '').trim().replace(/\s+/g, ' ');
  if (!s) return '';
  return s
    .split(' ')
    .map((palabra, i) => {
      const baja = palabra.toLowerCase();
      if (i > 0 && PARTICULAS.has(baja)) return baja;
      if (baja.length > 1 && /^mc|^[dm]['’]/.test(baja)) {
        return baja.slice(0, 3).toUpperCase() === 'MAC' ? 'Mac' + baja.slice(3, 4).toUpperCase() + baja.slice(4)
          : baja.slice(0, 2).toUpperCase() + baja.slice(2, 3).toUpperCase() + baja.slice(3);
      }
      return baja.charAt(0).toUpperCase() + baja.slice(1);
    })
    .join(' ');
}

// ---------------------------------------------------------------------------
// FILA → PACIENTE
// ---------------------------------------------------------------------------

export function construirFila(fila, mapa, indice) {
  const val = (campo) => {
    const i = mapa[campo];
    return i == null ? '' : String(fila[i] ?? '').trim();
  };

  const nombres = val('nombres');
  const apellidos = val('apellidos');
  const completo = val('legalName');
  const legalName = titleCaseNombre(
    (completo || [nombres, apellidos].filter(Boolean).join(' ')).replace(/\s+/g, ' ').trim()
  );
  const alergiasCrudo = val('alergias');

  const rutCrudo = val('rut');
  const rutNorm = normalizeRUT(rutCrudo);
  const birthDate = parsearFecha(mapa.birthDate == null ? null : fila[mapa.birthDate]);
  const email = val('email').toLowerCase();

  const avisos = [];
  const errores = [];

  if (!legalName) errores.push('Sin nombre');
  if (rutCrudo && !rutNorm) avisos.push('RUT ilegible');
  if (rutNorm && !validateRUT(rutNorm)) errores.push('Dígito verificador incorrecto');
  if (!rutNorm) avisos.push('Sin RUT');
  if (mapa.birthDate != null && fila[mapa.birthDate] && !birthDate) avisos.push('Fecha de nacimiento ilegible');
  if (email && !RE_EMAIL.test(email)) avisos.push('Correo con formato inválido');

  return {
    fila: indice + 2, // +1 por el encabezado, +1 porque Excel cuenta desde 1
    legalName,
    clavePersona: clavePersona(legalName, birthDate),
    rut: rutNorm ? formatRUT(rutNorm) : '',
    rutNorm,
    birthDate,
    age: edadDesde(birthDate),
    phone: normalizarTelefono(val('phone')),
    email: email && RE_EMAIL.test(email) ? email : '',
    sex: normalizarSexo(val('sex')),
    address: val('address'),
    insurance: val('insurance'),
    occupation: val('occupation'),
    notes: val('notes'),
    alergias: alergiasCrudo,
    errores,
    avisos,
    decision: 'importar', // importar | omitir | fusionar | actualizar
  };
}

/**
 * Clave de identidad sin RUT: nombre normalizado + fecha de nacimiento. Se usa
 * para dedupe cuando el archivo no trae RUT, que pasa seguido con exportaciones
 * viejas o de países sin RUN.
 */
export function clavePersona(nombre, fechaISO) {
  const n = sinTildes(nombre).replace(/\s+/g, ' ').trim();
  return n && fechaISO ? `${n}|${fechaISO}` : '';
}

/**
 * Duplicados. Se miran dos frentes a la vez, porque son distintos:
 *   · contra la clínica: el RUT ya existe en la base
 *   · dentro del archivo: el mismo RUT aparece dos veces en la planilla
 * El segundo caso reventaría el índice único de Postgres a mitad del lote y
 * dejaría la importación a medias.
 *
 * FIX C2: si la fila NO tiene RUT, el dedupe cae a nombre + fecha de
 * nacimiento (clavePersona), contra la clínica y dentro del archivo. La fila
 * recuerda con qué criterio fue marcada para que la UI lo muestre.
 */
export function marcarDuplicados(filas, rutsExistentes = new Set(), clavesExistentes = new Set()) {
  const vistosRut = new Map();
  const vistosClave = new Map();

  return filas.map((f, i) => {
    if (f.rutNorm) {
      // Dentro del archivo primero: dos filas con el mismo RUT son un problema
      // del archivo (se revienta el índice único a mitad del lote), aunque
      // además existan en la clínica. La primera se marca contra la clínica.
      if (vistosRut.has(f.rutNorm)) return { ...f, duplicado: 'archivo', criterioDedupe: 'rut', duplicadoDe: vistosRut.get(f.rutNorm), decision: 'omitir' };
      vistosRut.set(f.rutNorm, i);
      if (rutsExistentes.has(f.rutNorm)) return { ...f, duplicado: 'clinica', criterioDedupe: 'rut', decision: 'fusionar' };
      return { ...f, duplicado: null, criterioDedupe: 'rut' };
    }

    const clave = f.clavePersona;
    if (clave) {
      if (vistosClave.has(clave)) return { ...f, duplicado: 'archivo', criterioDedupe: 'nombre', duplicadoDe: vistosClave.get(clave), decision: 'omitir' };
      vistosClave.set(clave, i);
      if (clavesExistentes.has(clave)) return { ...f, duplicado: 'clinica', criterioDedupe: 'nombre', decision: 'fusionar' };
    }
    return { ...f, duplicado: null, criterioDedupe: 'nombre' };
  });
}

/**
 * Estructura del paciente tal como la espera el resto de la aplicación.
 *
 * `consentStatus: 'heredado'` es deliberado: el consentimiento otorgado al
 * prestador anterior no desaparece al migrar el registro, pero tampoco es un
 * consentimiento otorgado aquí. Marcarlo así deja la deuda visible en la ficha
 * hasta que se capture uno actualizado en la primera cita, en vez de fingir que
 * está firmado o de bloquear la atención.
 */
export function aPaciente(f, { adminEmail, userId, loteId }) {
  const id = `pac_${f.rutNorm || Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const anamnesis = { conditions: {}, details: {}, notes: f.notes || '' };
  // FIX C2: la columna de alergias del archivo entra directo como alerta
  // crítica de anamnesis, igual que si se la hubiera marcado a mano: la agenda
  // y las recetas la leen desde ahí.
  if (f.alergias) {
    anamnesis.conditions['Alergias'] = true;
    anamnesis.details['Alergias'] = f.alergias;
  }

  return {
    id,
    admin_email: adminEmail,
    ...(userId ? { user_id: userId } : {}),
    import_batch_id: loteId,
    data: {
      id,
      name: f.legalName,
      personal: {
        legalName: f.legalName,
        rut: f.rut,
        birthDate: f.birthDate || '',
        age: f.age ?? '',
        sex: f.sex,
        phone: f.phone,
        email: f.email,
        address: f.address,
        insurance: f.insurance,
        occupation: f.occupation,
      },
      anamnesis,
      clinical: { teeth: {}, perio: {}, evolutions: [], quotes: [], perioHistory: [] },
      consents: [],
      images: {},
      consentStatus: 'heredado',
      importedAt: new Date().toISOString(),
      importBatchId: loteId,
      source: 'asistente_traspaso',
    },
  };
}

export function resumen(filas) {
  return {
    total: filas.length,
    listos:     filas.filter(f => !f.errores.length && f.decision === 'importar').length,
    conError:   filas.filter(f => f.errores.length).length,
    conAviso:   filas.filter(f => !f.errores.length && f.avisos.length).length,
    duplicados: filas.filter(f => f.duplicado).length,
    omitidos:   filas.filter(f => f.decision === 'omitir').length,
    fusionar:   filas.filter(f => f.decision === 'fusionar').length,
    actualizar: filas.filter(f => f.decision === 'actualizar' && !f.errores.length).length,
  };
}
