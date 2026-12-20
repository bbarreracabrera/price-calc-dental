// Saldo de presupuestos a partir de los abonos reales de Caja.
// Un abono vive en financials.payments[] con quote_id; quote.paid no lo
// escriben los flujos actuales de caja, por lo que no debe usarse como verdad.

export function abonosDelQuote(financialRecords, quoteId) {
    return (financialRecords || [])
        .filter(f => !f.type || f.type === 'income')
        .flatMap(f => f.payments || [])
        .filter(pago => pago.quote_id && String(pago.quote_id) === String(quoteId));
}

export function saldoDePresupuestos(quotes, financialRecords) {
    return (quotes || []).reduce((total, quote) => {
        const abonado = abonosDelQuote(financialRecords, quote.id)
            .reduce((suma, pago) => suma + (Number(pago.amount) || 0), 0);
        return total + Math.max(0, Number(quote.total || 0) - abonado);
    }, 0);
}

// Saldo pendiente de un registro de Caja (income de FinanceCenter): total
// menos pagos registrados; admite el campo legacy `paid` cuando no hay payments.
export function saldoPendienteRegistro(registro) {
    const pagos = (registro?.payments || []).reduce((suma, pago) => suma + (Number(pago.amount) || 0), 0);
    const legacyPaid = (!registro?.payments || registro.payments.length === 0) ? (Number(registro?.paid) || 0) : 0;
    return Math.max(0, (Number(registro?.total) || 0) - pagos - legacyPaid);
}
