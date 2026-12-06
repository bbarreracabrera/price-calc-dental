// ============================================================================
// DIFF DE SNAPSHOTS — TANDA 1 (fix(diff-snapshots))
//
// Helpers puros (sin React) que comparan un snapshot guardado contra el estado
// actual del paciente y devuelven un texto legible, alineado por pieza dental,
// para mostrarlo en el diálogo de confirmación ANTES de restaurar. Así el
// dentista ve exactamente qué va a cambiar (y qué no) antes de confirmar.
//
// Consumidores:
//   · App.jsx → restoreSnapshot (evolución periodontal)
//   · OdontogramTab.jsx → handleRestoreSnapshot (odontograma)
//
// Formato: texto plano con saltos de línea (los diálogos ya renderizan
// whitespace-pre-line), secciones por pieza, valores "antes → después".
// ============================================================================

// Etiquetas en español para caras, filas perio y hallazgos de odontograma.
const FACE_ES = { v: 'Vestibular', l: 'Lingual/Palatino' };
const FACE_CORTA = { v: 'Vestib.', l: 'Ling./Pal.' };

const STATUS_ES = {
    missing: 'Ausente',
    crown: 'Corona',
    endo: 'Endodoncia',
    implant: 'Implante',
    extract: 'Ext. indicada',
    caries: 'Caries',
    filled: 'Resina',
    sealant: 'Sellante',
    veneer: 'Carilla',
    extrusion: 'Extrusión',
    intrusion: 'Intrusión',
    mesioversion: 'Mesioversión',
    distoversion: 'Distoversión',
    diastema: 'Diastema',
};

const ETIQUETA_FILA = {
    pd_v: 'Sondaje (Vestib.)', pd_l: 'Sondaje (Ling./Pal.)',
    mg_v: 'Margen (Vestib.)', mg_l: 'Margen (Ling./Pal.)',
    bop_v: 'Sangrado (Vestib.)', bop_l: 'Sangrado (Ling./Pal.)',
    pus_v: 'Supuración (Vestib.)', pus_l: 'Supuración (Ling./Pal.)',
};

const MOVILIDAD_FURCA_ES = { mobility: 'Movilidad', furcation: 'Furca' };

// Notación FDI con punto (1.6, 5.4, ...) igual que fdiLabel en PerioChart.
const fdi = (n) => `${Math.floor(n / 10)}.${n % 10}`;

// Número FDI de una pieza, tolerando strings ("11") y números.
const piezaNum = (n) => parseInt(n, 10);

// Formatea un arreglo de sitios ("", undefined, null → "sin dato"; booleanos → ●/○).
const fmtSitios = (arr) => {
    if (!arr) return 'sin dato';
    const v = arr.map(x => {
        if (x === true) return '●';
        if (x === false) return '○';
        if (x === '' || x === undefined || x === null || x === '-') return '·';
        return String(x);
    });
    return v.length ? v.join(' ') : 'sin dato';
};

// Arreglos de sitios iguales (booleans y valores numéricos mezclados).
const mismosSitios = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// ============================================================================
// DIFF PERIODONTAL — snapshot.perio + snapshot.hygiene vs. estado actual
// ============================================================================
export function diffPerioSnapshot(snapshot, estadoActual) {
    const snapPerio = snapshot?.perio || {};
    const snapHyg = snapshot?.hygiene || {};
    const actPerio = estadoActual?.perio || {};
    const actHyg = estadoActual?.hygiene || {};

    // Piezas tocadas por cualquiera de las dos versiones.
    const piezas = [...new Set([
        ...Object.keys(snapPerio), ...Object.keys(actPerio),
        ...Object.keys(snapHyg), ...Object.keys(actHyg),
    ])].map(piezaNum).filter(n => !isNaN(n)).sort((a, b) => a - b);

    const lineas = [];
    let piezasCambian = 0;

    piezas.forEach(n => {
        const key = String(n);
        const sPerio = snapPerio[key] || {};
        const aPerio = actPerio[key] || {};
        const sHyg = snapHyg[key] || {};
        const aHyg = actHyg[key] || {};

        const filas = [];

        // Sitios por cara: sondaje, margen, sangrado, supuración.
        ['pd_v', 'pd_l', 'mg_v', 'mg_l', 'bop_v', 'bop_l', 'pus_v', 'pus_l'].forEach(campo => {
            const antes = sPerio[campo];
            const despues = aPerio[campo];
            if (!mismosSitios(antes, despues)) {
                filas.push(`  ${ETIQUETA_FILA[campo]}: ${fmtSitios(antes)} → ${fmtSitios(despues)}`);
            }
        });

        // Movilidad y furca por pieza.
        ['mobility', 'furcation'].forEach(campo => {
            const antes = sPerio[campo] || 0;
            const despues = aPerio[campo] || 0;
            if (antes !== despues) {
                filas.push(`  ${MOVILIDAD_FURCA_ES[campo]}: grado ${antes} → grado ${despues}`);
            }
        });

        // Higiene (O'Leary): caras con placa.
        const carasConPlaca = (h) => ['v', 'l', 'm', 'd', 'o'].filter(c => h?.[c]).length;
        const placaAntes = carasConPlaca(sHyg);
        const placaDespues = carasConPlaca(aHyg);
        if (placaAntes !== placaDespues) {
            filas.push(`  Placa (O'Leary): ${placaAntes}/5 caras → ${placaDespues}/5 caras`);
        }

        if (filas.length) {
            piezasCambian++;
            lineas.push(`Pieza ${fdi(n)}`);
            lineas.push(...filas);
        }
    });

    if (!piezasCambian) {
        return 'Sin diferencias: el estado actual ya coincide con este registro.';
    }

    const sStats = snapshot?.stats;
    const encabezado = `Aplicar este registro vuelve la evolución al ${snapshot?.date || 'snapshot'}.\n` +
        `Piezas con cambios: ${piezasCambian}\n`;
    const statsLinea = (sStats && typeof sStats.bop === 'number')
        ? `\nBOP del registro: ${sStats.bop}% · Higiene: ${sStats.plaque ?? '–'}%`
        : '';
    return encabezado + statsLinea + '\n\n' + lineas.join('\n');
}

// ============================================================================
// DIFF DE ODONTOGRAMA — snapshot.teeth vs. estado actual
// Compara hallazgos por pieza: estados de pieza completa y caras (V/M/D/O/L).
// ============================================================================
const CARAS_ODONT = ['v', 'm', 'd', 'o', 'l'];
const CARA_ODONT_ES = { v: 'Vestibular', m: 'Mesial', d: 'Distal', o: 'Oclusal', l: 'Lingual/Palatino' };

const statusArr = (t) => Array.isArray(t?.status) ? t.status.filter(Boolean) : (t?.status ? [t.status] : []);

const estadosTexto = (t) => {
    const arr = statusArr(t);
    if (!arr.length) return 'sano';
    return arr.map(s => STATUS_ES[s] || s).join(' + ');
};

const carasTexto = (t) => {
    const faces = t?.faces || {};
    const conHallazgo = CARAS_ODONT.filter(c => faces[c]);
    if (!conHallazgo.length) return null;
    return conHallazgo.map(c => `${CARA_ODONT_ES[c]}: ${STATUS_ES[faces[c]] || faces[c]}`).join(', ');
};

const tratamientoTexto = (t) => {
    const tr = t?.treatment;
    if (!tr?.name) return null;
    return `${tr.name}${tr.status === 'completed' ? ' (realizado)' : tr.status === 'planned' ? ' (planificado)' : ''}`;
};

export function diffOdontogramaSnapshot(snapshot, currentTeeth) {
    const snapTeeth = snapshot?.teeth || {};
    const actual = currentTeeth || {};

    const piezas = [...new Set([...Object.keys(snapTeeth), ...Object.keys(actual)])]
        .map(piezaNum).filter(n => !isNaN(n)).sort((a, b) => a - b);

    const lineas = [];
    let piezasCambian = 0;

    piezas.forEach(n => {
        const key = String(n);
        const antes = snapTeeth[key] || {};
        const despues = actual[key] || {};

        const estados = estadosTexto(antes) !== estadosTexto(despues);
        const caras = (carasTexto(antes) || null) !== (carasTexto(despues) || null);
        const tratamiento = (tratamientoTexto(antes) || null) !== (tratamientoTexto(despues) || null);

        if (!estados && !caras && !tratamiento) return;

        piezasCambian++;
        lineas.push(`Pieza ${fdi(n)}`);
        if (estados) lineas.push(`  Estado: ${estadosTexto(antes)} → ${estadosTexto(despues)}`);
        if (caras) lineas.push(`  Caras: ${carasTexto(antes) || 'sin hallazgos'} → ${carasTexto(despues) || 'sin hallazgos'}`);
        if (tratamiento) lineas.push(`  Plan: ${tratamientoTexto(antes) || 'ninguno'} → ${tratamientoTexto(despues) || 'ninguno'}`);
    });

    if (!piezasCambian) {
        return 'Sin diferencias: el odontograma actual ya coincide con este registro.';
    }

    return `Aplicar este registro vuelve el odontograma al ${snapshot?.date || 'snapshot'}.\n` +
        `Piezas con cambios: ${piezasCambian}\n\n` + lineas.join('\n');
}
