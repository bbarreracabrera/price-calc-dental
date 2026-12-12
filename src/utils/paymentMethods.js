// src/utils/paymentMethods.js
// Catálogo único de métodos de pago (tanda B5).
//
// Una sola fuente de verdad para los 5 métodos que maneja la caja: el
// resumen del Centro Financiero, el registro de abonos y cualquier otro
// flujo que cobre. No incluye iconos: cada vista mapea los suyos
// localmente para no acoplar el catálogo a lucide-react.

export const PAYMENT_METHODS = [
    'Efectivo',
    'Transferencia',
    'Tarjeta',
    'Mercado Pago',
    'Otro',
];

export const DEFAULT_PAYMENT_METHOD = 'Efectivo';

/** Etiqueta para pagos históricos migrados sin método declarado (no es un método real). */
export const METODO_HISTORICO = 'Histórico';
