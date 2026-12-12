// src/utils/rxAllergies.js
// ============================================================================
// C4: CRUCE FÁRMACO ↔ ALERGIA DEL PACIENTE PARA EL RECETARIO
// ----------------------------------------------------------------------------
// Las alergias viven en la Anamnesis: anamnesis.conditions['Alergias'] marcada
// con texto libre en anamnesis.details['Alergias'] (la lectura pasa por
// alertas.js / detalleDe, que además cae a anamnesis.remote como fallback
// legacy). Este módulo cruza ese texto contra una lista curada de familias
// fármaco ↔ alérgeno.
//
// Regla de producto: el aviso es INFORMATIVO, no bloquea. El dentista decide.
// ============================================================================

import { detalleDe } from './alertas';

// Normalización: minúsculas y sin tildes, para que "Amoxicilina 500" y
// "penicilina" matcheen igual que "penicilinA".
const normalizar = (s) => String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

// Lista curada (~20 familias). `alergenos` son palabras que buscamos en el
// texto de alergias del paciente; `farmacos` son palabras que buscamos en el
// nombre del fármaco recetado. Si ambas coinciden dentro de una familia,
// hay advertencia.
export const FAMILIAS_ALERGIA = [
    {
        grupo: 'Penicilinas',
        alergenos: ['penicilina', 'penicilina g', 'penicilina v', 'amoxicilina', 'ampicilina', 'penicil'],
        farmacos: ['penicilina', 'penicil', 'amoxicilina', 'ampicilina', 'cloxacilina', 'dicloxacilina', 'flucloxacilina', 'piperacilina', 'ticarcilina', 'augmentin', 'amoxil'],
    },
    {
        grupo: 'Cefalosporinas (cruce con penicilina)',
        alergenos: ['penicilina', 'cefalosporina', 'cefalexina', 'cefaclor', 'cefazolina'],
        farmacos: ['cefalexina', 'cefaclor', 'cefadroxilo', 'cefazolina', 'cefuroxima', 'cefixima', 'ceftriaxona', 'cefotaxima', 'cefpodoxima', 'cefepime', 'cefditoren'],
    },
    {
        grupo: 'Carbapenémicos (cruce con penicilina)',
        alergenos: ['penicilina', 'carbapenem', 'meropenem', 'imipenem'],
        farmacos: ['meropenem', 'imipenem', 'ertapenem', 'doripenem'],
    },
    {
        grupo: 'Sulfamidas (sulfas)',
        alergenos: ['sulfa', 'sulfamida', 'sulfametoxazol', 'bactrim', 'sulfas'],
        farmacos: ['sulfametoxazol', 'sulfamethoxazole', 'trimetoprim', 'bactrim', 'sulfadiazina', 'sulfasalazina', 'sulfametoxazol-trimetoprim'],
    },
    {
        grupo: 'AINEs',
        alergenos: ['aine', 'antiinflamatorio', 'ibuprofeno', 'aspirina', 'naproxeno', 'diclofenaco'],
        farmacos: ['ibuprofeno', 'aspirina', 'acido acetilsalicilico', 'aas', 'naproxeno', 'diclofenaco', 'ketoprofeno', 'piroxicam', 'ketorolaco', 'celecoxib', 'meloxicam', 'etoricoxib'],
    },
    {
        grupo: 'Metamizol / dipirona',
        alergenos: ['metamizol', 'dipirona', 'nopalgin', 'congan'],
        farmacos: ['metamizol', 'dipirona', 'nopalgin'],
    },
    {
        grupo: 'Metformina ↔ contraste yodado',
        alergenos: ['contraste', 'yodo', 'yodado'],
        farmacos: ['metformina', 'glifage', 'glucophage'],
    },
    {
        grupo: 'Yodo / povidona',
        alergenos: ['yodo', 'yodado', 'povidona', 'betadine'],
        farmacos: ['povidona', 'betadine', 'yodoformo', 'solucion yodada'],
    },
    {
        grupo: 'Macrólidos',
        alergenos: ['macrolido', 'eritromicina', 'azitromicina'],
        farmacos: ['eritromicina', 'azitromicina', 'claritromicina', 'roxitromicina', 'espiramicina'],
    },
    {
        grupo: 'Clindamicina / lincomicina',
        alergenos: ['clindamicina', 'lincomicina', 'dalacina'],
        farmacos: ['clindamicina', 'lincomicina', 'dalacina'],
    },
    {
        grupo: 'Tetraciclinas',
        alergenos: ['tetraciclina', 'doxiciclina'],
        farmacos: ['tetraciclina', 'doxiciclina', 'minociclina', 'tigeciclina'],
    },
    {
        grupo: 'Fluoroquinolonas',
        alergenos: ['quinolona', 'ciprofloxacino', 'levofloxacino'],
        farmacos: ['ciprofloxacino', 'levofloxacino', 'moxifloxacino', 'ofloxacino', 'norfloxacino'],
    },
    {
        grupo: 'Metronidazol / nitroimidazoles',
        alergenos: ['metronidazol', 'flagyl', 'nitroimidazol'],
        farmacos: ['metronidazol', 'flagyl', 'tinidazol', 'secnidazol', 'ornidazol'],
    },
    {
        grupo: 'Opioides / codeína',
        alergenos: ['codeina', 'opioide', 'opiacio', 'morfina', 'opiaceo'],
        farmacos: ['codeina', 'tramadol', 'morfina', 'oxicodona', 'hidrocodona', 'meperidina', 'fentanilo', 'codeinol'],
    },
    {
        grupo: 'Anestésicos locales (amida)',
        alergenos: ['anestesico local', 'lidocaina', 'articaina', 'mepivacaina', 'prilocaina'],
        farmacos: ['lidocaina', 'articaina', 'mepivacaina', 'bupivacaina', 'prilocaina', 'septocaina', 'scandilest', 'ultracaine'],
    },
    {
        grupo: 'Benzodiazepinas',
        alergenos: ['benzodiazepina', 'midazolam', 'diazepam', 'lorazepam'],
        farmacos: ['midazolam', 'diazepam', 'lorazepam', 'alprazolam', 'clonazepam', 'triazolam'],
    },
    {
        grupo: 'Anticonvulsivantes (aromáticos)',
        alergenos: ['carbamazepina', 'fenitoina', 'anticonvulsivante'],
        farmacos: ['carbamazepina', 'fenitoina', 'oxcarbazepina', 'lamotrigina', 'fenobarbital'],
    },
    {
        grupo: 'Inhibidores de bomba de protones',
        alergenos: ['omeprazol', 'esomeprazol', 'ipp', 'inhibidor de bomba'],
        farmacos: ['omeprazol', 'esomeprazol', 'pantoprazol', 'lansoprazol', 'rabeprazol'],
    },
    {
        grupo: 'Paracetamol',
        alergenos: ['paracetamol', 'acetaminofen', 'tylex', 'doloneuro'],
        farmacos: ['paracetamol', 'acetaminofen', 'tylex', 'doloneuro', 'aldolor'],
    },
    {
        grupo: 'Glucocorticoides',
        alergenos: ['corticoide', 'corticosteroide', 'prednisona', 'dexametasona'],
        farmacos: ['prednisona', 'prednisolona', 'dexametasona', 'betametasona', 'hidrocortisona', 'metilprednisolona', 'deflazacort'],
    },
];

/**
 * Texto libre de alergias del paciente (solo si la condición 'Alergias'
 * está marcada en la Anamnesis). Vacío si no hay alergias registradas.
 */
export function textoAlergiasDe(patient) {
    if (!patient?.anamnesis?.conditions?.['Alergias']) return '';
    return detalleDe(patient, 'Alergias');
}

/**
 * Cruza un fármaco contra las alergias del paciente.
 * Devuelve null si no hay problema, o { grupo, farmaco, alergeno, texto }.
 * No bloquea: el resultado es solo para mostrar la advertencia.
 */
export function chequearAlergiaFarmaco(patient, nombreFarmaco) {
    const textoAlergias = textoAlergiasDe(patient);
    if (!textoAlergias) return null;
    const farmaco = normalizar(nombreFarmaco);
    if (!farmaco) return null;
    const alergias = normalizar(textoAlergias);

    for (const familia of FAMILIAS_ALERGIA) {
        const hitFarmaco = familia.farmacos.find(f => farmaco.includes(f));
        if (!hitFarmaco) continue;
        const hitAlergeno = familia.alergenos.find(a => alergias.includes(a));
        if (!hitAlergeno) continue;
        return {
            grupo: familia.grupo,
            farmaco: hitFarmaco,
            alergeno: hitAlergeno,
            texto: textoAlergias,
        };
    }
    return null;
}
