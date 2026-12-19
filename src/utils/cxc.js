// Convierte un presupuesto aceptado en una cuenta por cobrar (registro income
// de Caja). El saldo y los abonos se gestionan sobre ese registro.
export function crearCuentaPorCobrar({ quote, patient, patientId, id, date, createdBy }) {
    if (!quote || !id) return null;
    const total = Number(quote.total || 0);
    if (!(total > 0)) return null;
    return {
        id,
        type: 'income',
        patientId: patientId || '',
        patientName: patient?.personal?.legalName || patient?.name || '',
        quote_id: String(quote.id),
        description: `Presupuesto #${String(quote.id).slice(-6)}`,
        total,
        paid: 0,
        payments: [],
        date: date || '',
        created_by: createdBy || '',
    };
}
