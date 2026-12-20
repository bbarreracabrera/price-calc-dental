import React, { useState, useMemo, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { Wallet, FileSpreadsheet, TrendingDown, MessageCircle, Box, Plus, Trash2, ArrowUpRight, ArrowDownRight, User, Calculator, CheckCircle2, Banknote, ArrowRightLeft, CreditCard, Smartphone, MoreHorizontal, FileText, Check, Loader, Search, X, QrCode } from 'lucide-react';
import { Card, Button, InputField } from './UIComponents';
import { PatientSelect } from './SystemModals';
import { getLocalDate } from '../constants';
import { supabase } from '../supabase';
import { useDialog } from './DialogProvider';
import { PAYMENT_METHODS as METODOS_PAGO } from '../utils/paymentMethods';
import BoletaAssistantModal from './BoletaAssistantModal';
import CxcPaymentModal from './CxcPaymentModal';
import { saldoPendienteRegistro } from '../utils/quoteBalances';

const FINANCE_PRESETS = [
    { key: 'week',    label: 'Última semana',  days: 7 },
    { key: 'month',   label: 'Este mes',        custom: 'currentMonth' },
    { key: 'quarter', label: 'Últimos 90 días', days: 90 },
    { key: 'year',    label: 'Último año',      days: 365 },
    { key: 'all',     label: 'Todo el historial', custom: 'all' },
];

export default function FinanceCenter({
    themeMode, financialRecords, setFinancialRecords,
    incomeRecords, expenseRecords, totalCollected, totalExpenses, totalDebt, netProfit,
    patientRecords, saveToSupabase, notify, onOpenAbonoModal, sendWhatsApp, getPatientPhone, financeTab, setFinanceTab,
    session, team = [], userRole, adminEmail,
    isLoadingFinancials = false, hasOlderData = false, dateRange, setDateRange,
    handleGeneratePDF,
}) {
    const { confirm } = useDialog();
    const [newExpense, setNewExpense] = useState({ description: '', amount: '', category: 'Insumos', date: getLocalDate(), patientRef: '', doctor_email: '' });
    const [showProfitability, setShowProfitability] = useState(false);
    const [boletaModal, setBoletaModal] = useState({ open: false, payment: null, patient: null });
    const [cxcRecord, setCxcRecord] = useState(null);
    const [expenseSearch, setExpenseSearch] = useState('');

    // B3: honorarios sobre el histórico completo. Los incomeRecords llegan
    // filtrados por rango de fechas (loadFinancials en useClinicData), así que
    // calcular comisiones con ellos subestima la producción de un dentista
    // antiguo. Cuando se abre la pestaña de honorarios hacemos un fetch
    // dedicado SIN filtro de fecha y calculamos con ese histórico.
    const [historicoFinanciero, setHistoricoFinanciero] = useState(null); // null = aún no cargado
    const [cargandoHistorico, setCargandoHistorico] = useState(false);
    // F8 (A4): si el fetch del histórico falla, NO caemos a un vacío
    // silencioso (antes se seteaba [] y la liquidación mostraba $0 de
    // producción como si fuera real). Guardamos el error, mostramos un
    // banner con Reintentar y el cálculo queda sobre los datos del rango
    // activo, claramente señalado como incompleto.
    const [errorHistorico, setErrorHistorico] = useState(null);
    const [historicoIntento, setHistoricoIntento] = useState(0);

    useEffect(() => {
        if (!['honorarios', 'deudores'].includes(financeTab) || historicoFinanciero || cargandoHistorico || errorHistorico || !adminEmail) return;
        let cancelado = false;
        setCargandoHistorico(true);
        (async () => {
            try {
                const { data, error } = await supabase
                    .from('financials')
                    .select('*')
                    .eq('admin_email', adminEmail)
                    .is('deleted_at', null)
                    .order('id', { ascending: false });
                if (error) throw error;
                if (!cancelado) {
                    setHistoricoFinanciero((data || []).map(r => ({
                        ...r.data,
                        id: r.id,
                        boleta_emitida: r.boleta_emitida,
                        boleta_fecha: r.boleta_fecha,
                    })));
                }
            } catch (err) {
                console.error('Error cargando histórico financiero para honorarios:', err.message);
                // F8 (A4): no setear [] (vacío silencioso). Marcamos el error:
                // el guard de arriba impide reintentos automáticos en bucle y
                // el banner ofrece el reintento manual (historicoIntento).
                if (!cancelado) {
                    setErrorHistorico(err?.message || 'No se pudo cargar el histórico financiero.');
                    setHistoricoFinanciero(null);
                }
            } finally {
                if (!cancelado) setCargandoHistorico(false);
            }
        })();
        return () => { cancelado = true; };
    }, [financeTab, adminEmail, historicoFinanciero, cargandoHistorico, errorHistorico, historicoIntento]);

    // F8 (A4): reintento manual del fetch del histórico.
    const reintentarHistorico = () => {
        setErrorHistorico(null);
        setHistoricoIntento(i => i + 1);
    };

    // Refresca Deudores/Honorarios tras un cobro MP acreditado: fuerza una
    // nueva lectura del histórico completo sin recargar la app.
    const refrescarHistorico = () => {
        setErrorHistorico(null);
        setHistoricoFinanciero(null);
        setHistoricoIntento(i => i + 1);
    };

    // Egresos filtrados por búsqueda (descripción, categoría o autor).
    const filteredEgressList = useMemo(() => {
        if (!expenseSearch.trim()) return [...expenseRecords].reverse();
        const q = expenseSearch.trim().toLowerCase();
        return expenseRecords.filter(ex =>
            (ex.description || '').toLowerCase().includes(q) ||
            (ex.category || '').toLowerCase().includes(q) ||
            (ex.created_by || '').toLowerCase().includes(q)
        ).reverse();
    }, [expenseRecords, expenseSearch]);

    // Unificamos con los totales calculados en App.jsx para evitar desincronización (Head Count)
    const filteredCollected = totalCollected;
    const filteredExpenses = totalExpenses;
    const filteredProfit = netProfit;
    const filteredPayments = incomeRecords.flatMap(r => r.payments || []);

    // CxC: al abrir Deudores se carga el histórico financiero completo (sin el
    // rango de fechas del dashboard). Antes una deuda de más de 90 días dejaba
    // de aparecer en la planilla y el total por recuperar quedaba subestimado.
    // Mientras no termina la carga se usa el rango actual como hasta ahora.
    // Si se registra un pago desde Deudores sobre una cuenta antigua, el
    // registro actualizado entra por financialRecords; este mapa lo prioriza
    // sobre la copia del histórico para que la planilla se actualice al instante.
    const mapaDeuda = new Map((historicoFinanciero || []).map(r => [r.id, r]));
    (financialRecords || []).forEach(r => mapaDeuda.set(r.id, r));
    const deudores = [...mapaDeuda.values()].filter(h => saldoPendienteRegistro(h) > 0);
    const deudaTotal = historicoFinanciero
        ? deudores.reduce((acc, h) => acc + saldoPendienteRegistro(h), 0)
        : totalDebt;

    const handlePresetChange = (e) => {
        const preset = FINANCE_PRESETS.find(p => p.key === e.target.value);
        if (!preset || !setDateRange) return;
        const today = new Date();
        const end = today.toISOString().split('T')[0];
        let start;
        if (preset.custom === 'currentMonth') {
            start = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().split('T')[0];
        } else if (preset.custom === 'all') {
            start = '2020-01-01';
        } else {
            const d = new Date();
            d.setDate(d.getDate() - preset.days);
            start = d.toISOString().split('T')[0];
        }
        setDateRange({ start, end });
    };

    // B5: catálogo único de métodos (utils/paymentMethods). Los iconos se
    // mapean aquí localmente: el catálogo no acopla nombres a lucide-react.
    const ICONO_POR_METODO = {
        'Efectivo': Banknote,
        'Transferencia': ArrowRightLeft,
        'Tarjeta': CreditCard,
        'Mercado Pago': Smartphone,
        'Otro': MoreHorizontal,
    };
    const PAYMENT_METHODS = METODOS_PAGO.map(key => ({ key, Icon: ICONO_POR_METODO[key] || MoreHorizontal }));
    const methodBreakdown = PAYMENT_METHODS.map(({ key, Icon }) => {
        const bucket = filteredPayments.filter(p => (p.method === key) || (!p.method && key === 'Otro'));
        const total = bucket.reduce((s, p) => s + (Number(p.amount) || 0), 0);
        const count = bucket.length;
        const pct = filteredCollected > 0 ? Math.round((total / filteredCollected) * 100) : 0;
        return { key, Icon, total, count, pct };
    });

    const exportToExcel = () => {
        const formattedData = financialRecords.map(record => {
            const isIncome = record.type === 'income';
            let incomeAmount = 0;
            if (isIncome) {
                incomeAmount = (record.payments || []).reduce((s,p) => s + (Number(p.amount) || 0), 0) + ((record.paid && !record.payments ? record.paid : 0) || 0);
            }
            const expenseAmount = !isIncome ? Number(record.amount) : 0;

            return {
                "Fecha": record.date || getLocalDate(),
                "Tipo de Movimiento": isIncome ? 'Ingreso (Abono/Pago)' : 'Egreso (Gasto)',
                "Descripción": record.description || record.treatment || 'Sin descripción',
                "Categoría": record.category || (isIncome ? 'Atención Clínica' : 'General'),
                "Paciente Asociado": record.patientName || record.patientRef || '---',
                "Ingresos ($)": isIncome ? incomeAmount : 0,
                "Egresos ($)": !isIncome ? expenseAmount : 0,
                "Registrado Por": record.created_by || 'Desconocido'
            };
        });

        formattedData.push({ "Fecha": "", "Tipo de Movimiento": "", "Descripción": "", "Categoría": "", "Paciente Asociado": "", "Ingresos ($)": "", "Egresos ($)": "", "Registrado Por": "" });
        formattedData.push({ "Fecha": "RESUMEN", "Tipo de Movimiento": "", "Descripción": "", "Categoría": "", "Paciente Asociado": "TOTALES:", "Ingresos ($)": totalCollected, "Egresos ($)": totalExpenses, "Registrado Por": "" });
        formattedData.push({ "Fecha": "", "Tipo de Movimiento": "", "Descripción": "", "Categoría": "", "Paciente Asociado": "UTILIDAD NETA:", "Ingresos ($)": netProfit, "Egresos ($)": "", "Registrado Por": "" });

        const ws = XLSX.utils.json_to_sheet(formattedData);
        ws['!cols'] = [ { wch: 12 }, { wch: 22 }, { wch: 45 }, { wch: 20 }, { wch: 25 }, { wch: 15 }, { wch: 15 }, { wch: 25 } ];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Flujo de Caja");
        XLSX.writeFile(wb, `Reporte_Financiero_ShiningCloud_${getLocalDate()}.xlsx`);
        
        notify("Reporte Excel generado con éxito");
    };

    // --- LÓGICA AVANZADA DE HONORARIOS ---
    const getDentistsCommissions = () => {
        // B3: si el histórico completo ya está cargado, se calcula sobre él;
        // si no (carga en curso o fetch fallido), se usa lo del rango activo.
        const fuenteIngresos = historicoFinanciero
            ? historicoFinanciero.filter(f => !f.type || f.type === 'income')
            : incomeRecords;
        const fuenteEgresos = historicoFinanciero
            ? historicoFinanciero.filter(f => f.type === 'expense')
            : expenseRecords;

        let dentistas = team.filter(m => m.role === 'dentist');
        
        if(userRole === 'dentist') {
            dentistas = dentistas.filter(m => m.email === session?.user?.email);
        }

        return dentistas.map(doc => {
            // 1. Buscamos lo que ha producido históricamente (mismo patrón
            // payments/paid que el resto de la caja).
            const tratamientosDelDoc = fuenteIngresos.filter(inc => inc.created_by === doc.email);
            
            const produccionReal = tratamientosDelDoc.reduce((acc, inc) => {
                const pago = (inc.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0) + ((inc.paid && !inc.payments ? inc.paid : 0) || 0);
                return acc + pago;
            }, 0);

            const porcentaje = doc.commission || 0;
            const comisionTotalHistorica = (produccionReal * porcentaje) / 100;

            // 2. Buscamos cuánto YA LE HEMOS PAGADO leyendo los egresos que tienen su email
            const pagosYaRealizados = fuenteEgresos
                .filter(ex => ex.category === 'Sueldos' && ex.doctor_email === doc.email)
                .reduce((acc, ex) => acc + Number(ex.amount), 0);

            // 3. Calculamos la diferencia
            const saldoPendiente = comisionTotalHistorica - pagosYaRealizados;

            return {
                ...doc,
                produccion: produccionReal,
                comisionTotal: comisionTotalHistorica,
                pagado: pagosYaRealizados,
                aPagar: saldoPendiente > 0 ? saldoPendiente : 0
            };
        });
    };

    // D2: exportación de la liquidación de honorarios (rescatado de
    // CommissionReportView, que nunca se montó). Corre sobre el motor real
    // (getDentistsCommissions: incomeRecords + egresos Sueldos, histórico B3).
    const exportLiquidacion = () => {
        const docs = getDentistsCommissions();
        if (docs.length === 0) {
            notify("No hay odontólogos con comisiones configuradas");
            return;
        }
        const rows = docs.map(doc => ({
            "Profesional": doc.name,
            "Email": doc.email,
            "Comisión (%)": doc.commission || 0,
            "Producción ($)": Math.round(doc.produccion),
            "Comisión Total ($)": Math.round(doc.comisionTotal),
            "Pagado ($)": Math.round(doc.pagado),
            "Saldo por Pagar ($)": Math.round(doc.aPagar),
        }));
        rows.push({
            "Profesional": "TOTALES",
            "Email": "",
            "Comisión (%)": "",
            "Producción ($)": Math.round(docs.reduce((s, d) => s + d.produccion, 0)),
            "Comisión Total ($)": Math.round(docs.reduce((s, d) => s + d.comisionTotal, 0)),
            "Pagado ($)": Math.round(docs.reduce((s, d) => s + d.pagado, 0)),
            "Saldo por Pagar ($)": Math.round(docs.reduce((s, d) => s + d.aPagar, 0)),
        });
        const ws = XLSX.utils.json_to_sheet(rows);
        ws['!cols'] = [ { wch: 24 }, { wch: 28 }, { wch: 13 }, { wch: 15 }, { wch: 18 }, { wch: 13 }, { wch: 18 } ];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Liquidación Honorarios");
        XLSX.writeFile(wb, `Liquidacion_Honorarios_${getLocalDate()}.xlsx`);
        notify("Liquidación de honorarios exportada");
    };

    const pendingHonorarios = useMemo(() => {
        try { return getDentistsCommissions().some(d => d.aPagar > 0); } catch { return false; }
    }, [incomeRecords, expenseRecords, team, historicoFinanciero]); // eslint-disable-line react-hooks/exhaustive-deps

    return (
        <div className="space-y-8 animate-in fade-in h-full flex flex-col custom-scrollbar pb-10">
            
            {/* --- ENCABEZADO --- */}
            <div className="flex flex-col md:flex-row justify-between md:items-end gap-6 pb-6 border-b border-[#D9D2C7]/50 shrink-0">
                <div>
                    <div className="flex items-center gap-2 mb-2">
                        <Wallet size={14} className="text-[#8A7F74]"/>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Contabilidad & Caja</p>
                    </div>
                    <h2 className="text-4xl font-black text-[#241F1B] tracking-tighter">Centro Financiero</h2>
                </div>
                <button onClick={exportToExcel} className="flex items-center gap-2 px-5 py-3 bg-white border border-[#D9D2C7] hover:bg-[#FBFAF8] text-[#241F1B] text-[11px] font-black uppercase tracking-widest rounded-[3px] transition-all shadow-sm">
                    <FileSpreadsheet size={16}/> Exportar Excel
                </button>
            </div>

            {/* --- NAVEGACIÓN --- */}
            <div className="flex flex-wrap bg-[#FBFAF8] p-1.5 rounded-[3px] border border-[#D9D2C7]/60 shadow-inner shrink-0 gap-1 md:gap-0">
                {[
                    { id: 'resumen', label: 'Resumen', color: 'bg-[#241F1B]' },
                    { id: 'ingresos', label: 'Ingresos y Caja', color: 'bg-[#46523C]' },
                    { id: 'deudores', label: 'Cuentas x Cobrar', color: 'bg-red-500' },
                    { id: 'gastos', label: 'Gastos / Lab', color: 'bg-[#8A7F74]' },
                    { id: 'honorarios', label: 'Honorarios y Comisiones', color: 'bg-[#5E554E]', dot: pendingHonorarios }
                ].map(tab => (
                    <button 
                        key={tab.id}
                        onClick={() => setFinanceTab(tab.id)}
                        className={`flex-1 min-w-[120px] py-3 px-2 rounded-[3px] text-[11px] font-black uppercase tracking-widest transition-all ${
                            financeTab === tab.id 
                            ? `${tab.color} text-white shadow-md` 
                            : 'text-[#5E554E] hover:text-[#241F1B]'
                        }`}
                    >
                        <span className="flex items-center justify-center gap-1.5">
                            {tab.label}
                            {tab.dot && <span className="w-2 h-2 bg-red-500 rounded-full shrink-0" />}
                        </span>
                    </button>
                ))}
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar pr-1">
                
                {/* --- TAB 1: RESUMEN --- */}
                {financeTab === 'resumen' && (
                    <div className="space-y-6 animate-in fade-in">
                        
                        {/* BOTÓN DE RENTABILIDAD */}
                        <div className="flex justify-end">
                            <button 
                                onClick={() => setShowProfitability(!showProfitability)}
                                className="flex items-center gap-2 px-4 py-2 bg-[#46523C]/10 text-[#46523C] rounded-[3px] text-[11px] font-black uppercase tracking-widest hover:bg-[#46523C]/20 transition-all"
                            >
                                <TrendingDown size={14}/> {showProfitability ? 'Ver Resumen' : 'Análisis de Rentabilidad'}
                            </button>
                        </div>

                        {showProfitability && (
                            <div className="bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] p-8 animate-in zoom-in-95">
                                <h3 className="text-xl font-black text-[#241F1B] mb-6 flex items-center gap-2">
                                    <Calculator className="text-[#D3A9A0]"/> Rentabilidad por Tratamiento
                                </h3>
                                <div className="space-y-4">
                                    {(() => {
                                        const stats = incomeRecords.reduce((acc, rec) => {
                                            const t = rec.treatment || 'General';
                                            if(!acc[t]) acc[t] = { income: 0, count: 0 };
                                            acc[t].income += (rec.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0) + ((rec.paid && !rec.payments ? rec.paid : 0) || 0);
                                            acc[t].count += 1;
                                            return acc;
                                        }, {});
                                        return Object.entries(stats).sort((a,b) => b[1].income - a[1].income).map(([name, data]) => (
                                            <div key={name} className="flex items-center justify-between p-4 bg-white rounded-[3px] border border-[#D9D2C7]/40">
                                                <div>
                                                    <p className="font-bold text-[#241F1B]">{name}</p>
                                                    <p className="text-[11px] text-[#5E554E] font-black uppercase tracking-widest">{data.count} atenciones</p>
                                                </div>
                                                <div className="text-right">
                                                    <p className="font-black text-[#46523C]">${data.income.toLocaleString()}</p>
                                                    <p className="text-[11px] text-[#5E554E] font-bold">Ticket Prom: ${(data.income/data.count).toLocaleString()}</p>
                                                </div>
                                            </div>
                                        ));
                                    })()}
                                </div>
                            </div>
                        )}

                        {/* Filtro de rango de fechas (carga desde DB) */}
                        <div className="flex flex-wrap items-center gap-3">
                            <select
                                defaultValue="quarter"
                                onChange={handlePresetChange}
                                className="px-4 py-2.5 border border-[#D9D2C7] rounded-[3px] bg-[#FBFAF8] text-[#241F1B] text-xs font-bold focus:outline-none focus:border-[#8A7F74]"
                            >
                                {FINANCE_PRESETS.map(p => (
                                    <option key={p.key} value={p.key}>{p.label}</option>
                                ))}
                            </select>

                            {isLoadingFinancials && (
                                <span className="text-xs text-[#5E554E] flex items-center gap-1.5 font-bold">
                                    <Loader size={12} className="animate-spin"/> Cargando...
                                </span>
                            )}

                            {!isLoadingFinancials && dateRange && (
                                <span className="text-[11px] text-[#5E554E] font-bold">
                                    {dateRange.start} → {dateRange.end}
                                </span>
                            )}

                            {hasOlderData && !isLoadingFinancials && (
                                <span className="text-[11px] text-[#D3A9A0] font-bold italic">
                                    Hay registros anteriores al rango actual
                                </span>
                            )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                            <Card className="rounded-[3px] border border-[#D9D2C7]/50 p-6 flex flex-col justify-between bg-white">
                                <div className="flex justify-between items-start mb-4">
                                    <div className="p-3 bg-[#46523C]/10 text-[#46523C] rounded-[3px]"><ArrowUpRight size={20}/></div>
                                    <span className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Recaudado</span>
                                </div>
                                <h2 className="text-3xl font-black text-[#241F1B] tracking-tighter">${filteredCollected.toLocaleString()}</h2>
                            </Card>

                            <Card className="rounded-[3px] border border-[#D9D2C7]/50 p-6 flex flex-col justify-between bg-white">
                                <div className="flex justify-between items-start mb-4">
                                    <div className="p-3 bg-red-50 text-red-500 rounded-[3px]"><ArrowDownRight size={20}/></div>
                                    <span className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Egresos Totales</span>
                                </div>
                                <h2 className="text-3xl font-black text-[#241F1B] tracking-tighter">${filteredExpenses.toLocaleString()}</h2>
                            </Card>

                            <Card className="rounded-[3px] border border-[#D9D2C7]/50 p-6 flex flex-col justify-between bg-white">
                                <div className="flex justify-between items-start mb-4">
                                    <div className="p-3 bg-[#D9A86C]/10 text-[#9A6E2C] rounded-[3px]"><Plus size={20}/></div>
                                    <span className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Deuda Pacientes</span>
                                </div>
                                <h2 className="text-3xl font-black text-[#241F1B] tracking-tighter">${totalDebt.toLocaleString()}</h2>
                            </Card>
                        </div>

                        <div className={`relative overflow-hidden rounded-[3px] py-12 text-center shadow-pop transition-all duration-500 ${
                            filteredProfit >= 0 ? 'bg-[#241F1B] text-white' : 'bg-red-600 text-white'
                        }`}>
                            <div className="absolute inset-0 opacity-10" style={{ backgroundImage: 'radial-gradient(circle at 2px 2px, white 1px, transparent 0)', backgroundSize: '32px 32px' }}></div>
                            <div className="relative z-10">
                                <p className="text-[11px] font-bold uppercase tracking-[0.3em] opacity-60 mb-3">Utilidad Real de la Clínica</p>
                                <h2 className="text-7xl font-black tracking-tighter mb-4">${filteredProfit.toLocaleString()}</h2>
                                <div className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-[11px] font-black uppercase tracking-widest ${filteredProfit >= 0 ? 'bg-[#5F7A61]/20 text-[#5F7A61]' : 'bg-white/20 text-white'}`}>
                                    {filteredProfit >= 0 ? 'Caja en Positivo' : 'Caja en Negativo'}
                                </div>
                            </div>
                        </div>

                        {/* Ingresos por método de pago */}
                        <div>
                            <h3 className="font-black text-[#241F1B] text-lg tracking-tight mb-4">Ingresos por método de pago</h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                                {methodBreakdown.map((entry) => {
                                    const { key, Icon, total, count, pct } = entry;
                                    return (
                                        <Card key={key} className={`rounded-[3px] border p-5 flex flex-col gap-3 bg-white transition-all ${count === 0 ? 'border-[#D9D2C7]/30 opacity-40' : 'border-[#D9D2C7]/60'}`}>
                                            <div className="p-3 bg-[#FBFAF8] rounded-[3px] w-fit">
                                                <Icon size={20} className="text-[#8A7F74]"/>
                                            </div>
                                            <div>
                                                <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-1">{key}</p>
                                                <p className="text-2xl font-black text-[#241F1B] tracking-tighter">${total.toLocaleString()}</p>
                                            </div>
                                            <div className="space-y-0.5">
                                                <p className="text-[11px] font-bold text-[#46523C]">{pct}% del total</p>
                                                <p className="text-[11px] font-bold text-[#5E554E]">{count} {count === 1 ? 'pago' : 'pagos'}</p>
                                            </div>
                                        </Card>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                )}

                {/* --- TAB 2: INGRESOS --- */}
                {financeTab === 'ingresos' && (
                    <div className="space-y-4 animate-in slide-in-from-bottom">
                        {(() => {
                            const sinBoleta = incomeRecords.filter(h => !h.boleta_emitida);
                            if (sinBoleta.length === 0) return null;
                            return (
                                <div className="flex items-center gap-3 p-4 bg-[#D9A86C]/10 rounded-[3px] border border-[#D9A86C]/35">
                                    <FileText size={18} className="text-[#9A6E2C] shrink-0" />
                                    <div>
                                        <p className="font-black text-[#9A6E2C] text-sm">{sinBoleta.length} {sinBoleta.length === 1 ? 'pago sin boleta' : 'pagos sin boleta'}</p>
                                        <p className="text-[11px] font-bold text-[#9A6E2C] uppercase tracking-widest">Emite las boletas pendientes en el portal SII</p>
                                    </div>
                                </div>
                            );
                        })()}
                        {incomeRecords.length === 0 ? (
                            <div className="p-10 border-2 border-dashed border-[#D9D2C7] bg-[#FBFAF8]/50 rounded-[3px] text-center flex flex-col items-center gap-5">
                                <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center shadow-sm border border-[#D9D2C7]/50"><Wallet className="text-[#D3A9A0]" size={32}/></div>
                                <div>
                                    <h4 className="font-black text-[#241F1B] text-lg">Sin registros de ingresos</h4>
                                    <p className="text-xs text-[#5E554E] mt-2 font-bold max-w-sm">Registra el primer pago desde la ficha de un paciente y aparecerá aquí con su detalle de abonos.</p>
                                </div>
                                <button onClick={()=>setFinanceTab('resumen')} className="mt-2 px-6 py-3 bg-white border border-[#D9D2C7] text-[#241F1B] text-[11px] font-black uppercase tracking-widest rounded-[3px] hover:bg-[#241F1B] hover:text-white transition-all shadow-sm">
                                    Ver Resumen Financiero
                                </button>
                            </div>
                        ) : (
                            incomeRecords.map(h => {
                                const paid = (h.payments || []).reduce((s,p)=>s+(Number(p.amount) || 0),0) + ((h.paid && !h.payments ? h.paid : 0) || 0);
                                const pending = (h.total || 0) - paid;
                                // B4: la boleta se emite por abono concreto, no por el total del
                                // registro. Pendientes = abonos sin boleta aún.
                                const pagos = h.payments || [];
                                const pendientes = pagos
                                    .map((p, idx) => ({ p, idx }))
                                    .filter(x => !x.p.boleta_emitida);
                                const montoPendiente = pendientes.reduce((s, x) => s + (Number(x.p.amount) || 0), 0);
                                const parcialmenteBoletado = pagos.length > 0 && pendientes.length < pagos.length;

                                const abrirBoleta = () => {
                                    const paciente = Object.values(patientRecords).find(p => p?.personal?.legalName === h.patientName);
                                    let pm;
                                    if (pendientes.length === 1) {
                                        pm = { ...h, montoBoleta: Number(pendientes[0].p.amount) || 0, abonosIdx: [pendientes[0].idx], abonoIds: pendientes[0].p.id ? [pendientes[0].p.id] : [] };
                                    } else if (pendientes.length > 1) {
                                        pm = { ...h, montoBoleta: montoPendiente, abonosIdx: pendientes.map(x => x.idx), abonoIds: pendientes.map(x => x.p.id).filter(Boolean), esGrupo: true, nAbonos: pendientes.length };
                                    } else {
                                        pm = { ...h, montoBoleta: Number(h.total || h.amount) || 0, abonosIdx: [], abonoIds: [] };
                                    }
                                    setBoletaModal({ open: true, payment: pm, patient: paciente || null });
                                };

                                const abrirComprobante = () => {
                                    // Comprobante interno (no tributario) del ingreso
                                    // completo: resumen + historial de abonos. El
                                    // PDF por abono concreto vive en AbonoModal.
                                    if (!handleGeneratePDF) return;
                                    const paciente = Object.values(patientRecords).find(p => p?.personal?.legalName === h.patientName);
                                    handleGeneratePDF('comprobante', { ingreso: h, abono: null, paciente: paciente || null });
                                };

                                const etiquetaBoleta = h.boleta_emitida
                                    ? 'Boleta'
                                    : parcialmenteBoletado
                                        ? `Boleta por abonos $${montoPendiente.toLocaleString()} (${pendientes.length} ${pendientes.length === 1 ? 'pago' : 'pagos'})`
                                        : 'Boleta SII';
                                return (
                                    <div key={h.id} onClick={()=>onOpenAbonoModal(h, pending)} className="group flex justify-between items-center p-6 bg-white rounded-[3px] border border-[#D9D2C7]/40 hover:border-[#46523C]/50 hover:shadow-lg transition-all cursor-pointer">
                                        <div className="flex items-center gap-5">
                                            <div className={`w-12 h-12 rounded-[3px] flex items-center justify-center font-black ${pending <= 0 ? 'bg-[#5F7A61]/10 text-[#5F7A61]' : 'bg-[#D9A86C]/10 text-[#9A6E2C]'}`}>
                                                {h.patientName.charAt(0)}
                                            </div>
                                            <div>
                                                <p className="font-black text-[#241F1B] text-lg">{h.patientName}</p>
                                                <div className="flex items-center gap-2 mt-1">
                                                    <p className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest">{h.date} • Total: ${h.total?.toLocaleString()}</p>
                                                    {h.created_by && (
                                                        <span className="text-[11px] bg-[#D9D2C7]/30 text-[#8A7F74] px-2 py-0.5 rounded-full font-black uppercase tracking-widest">
                                                            Gen: {team.find(m => m.email === h.created_by)?.name || h.created_by.split('@')[0]}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                        <div className="flex flex-col items-end gap-2">
                                            <p className={`font-black text-lg ${pending <= 0 ? 'text-[#5F7A61]' : 'text-[#9A6E2C]'}`}>
                                                {pending <= 0 ? 'PAGADO' : `PENDIENTE: $${pending.toLocaleString()}`}
                                            </p>
                                            <div className="flex items-center gap-2">
                                                <span className="text-[11px] font-black text-[#8A7F74] uppercase tracking-widest opacity-0 group-hover:opacity-100 transition-opacity">Click para abonar</span>
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        abrirComprobante();
                                                    }}
                                                    className="shrink-0 px-2.5 py-1.5 rounded-[3px] text-[11px] font-black uppercase tracking-widest flex items-center gap-1 transition-all border bg-[#FBFAF8] text-[#241F1B] border-[#D9D2C7] hover:border-[#46523C] hover:bg-[#46523C]/5"
                                                >
                                                    <FileText size={10} /> Comprobante
                                                </button>
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        abrirBoleta();
                                                    }}
                                                    className={`shrink-0 px-2.5 py-1.5 rounded-[3px] text-[11px] font-black uppercase tracking-widest flex items-center gap-1 transition-all border ${
                                                        h.boleta_emitida
                                                            ? 'bg-[#5F7A61]/10 text-[#5F7A61] border-[#5F7A61]/30'
                                                            : 'bg-[#FBFAF8] text-[#241F1B] border-[#D9D2C7] hover:border-[#46523C] hover:bg-[#46523C]/5'
                                                    }`}
                                                >
                                                    {h.boleta_emitida
                                                        ? <><Check size={10} /> {etiquetaBoleta}</>
                                                        : <><FileText size={10} /> {etiquetaBoleta}</>}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                )}

                {/* --- TAB 3: DEUDORES --- */}
                {financeTab === 'deudores' && (
                    <div className="space-y-6 animate-in slide-in-from-bottom">
                        <div className="p-8 bg-red-50 rounded-[3px] border border-red-100 flex flex-col md:flex-row justify-between items-center gap-4">
                            <div>
                                <h3 className="text-red-600 font-black text-xl tracking-tight">Planilla de Morosidad</h3>
                                <p className="text-xs text-red-400 font-bold uppercase tracking-widest mt-1">Pacientes con saldos pendientes por cobrar</p>
                            </div>
                            <div className="text-right">
                                <span className="text-[11px] font-black text-red-400 uppercase tracking-[0.2em] block mb-1">Total por Recuperar</span>
                                <h2 className="text-4xl font-black text-red-600 tracking-tighter">${deudaTotal.toLocaleString()}</h2>
                            </div>
                        </div>

                        {cargandoHistorico && (
                            <p className="text-[11px] font-bold text-[#8A7F74]">Cargando el historial completo de deuda…</p>
                        )}
                        {errorHistorico && (
                            <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-red-700 bg-red-50 border border-red-100 rounded-[3px] px-4 py-3">
                                <span>No se pudo cargar el historial completo; se muestra solo el rango de fechas seleccionado.</span>
                                <button onClick={reintentarHistorico} className="px-3 py-1.5 rounded-[3px] border border-red-200 bg-white hover:bg-red-50 font-black uppercase tracking-widest">Reintentar</button>
                            </div>
                        )}

                        <div className="grid gap-4">
                            {deudores.map(h => {
                                const pending = saldoPendienteRegistro(h);
                                return (
                                    <div key={h.id} className="p-6 bg-white rounded-[3px] border border-red-100 hover:shadow-md transition-all flex flex-col md:flex-row justify-between items-center gap-6">
                                        <div className="flex items-center gap-4 w-full md:w-auto">
                                            <div className="w-12 h-12 rounded-full bg-red-50 flex items-center justify-center text-red-500 font-black"><User size={20}/></div>
                                            <div>
                                                <p className="font-black text-[#241F1B]">{h.patientName}</p>
                                                <p className="text-[11px] text-[#5E554E] font-bold uppercase tracking-widest mt-1">Atención: {h.date}</p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-6 w-full md:w-auto justify-between">
                                            <div className="text-right">
                                                <span className="text-[11px] font-black text-red-400 uppercase tracking-widest block">Saldo</span>
                                                <p className="font-black text-red-500 text-2xl tracking-tighter">${pending.toLocaleString()}</p>
                                            </div>
                                            <button
                                                onClick={() => onOpenAbonoModal?.(h, pending)}
                                                className="flex items-center gap-2 px-5 py-3 bg-white border border-[#D9D2C7] hover:border-[#46523C] text-[#241F1B] text-[11px] font-black uppercase tracking-widest rounded-[3px] transition-all"
                                            >
                                                <CreditCard size={16}/> Registrar pago
                                            </button>
                                            <button
                                                onClick={() => setCxcRecord(h)}
                                                className="flex items-center gap-2 px-5 py-3 bg-[#5F7A61] hover:bg-[#46523C] text-white text-[11px] font-black uppercase tracking-widest rounded-[3px] transition-all"
                                            >
                                                <QrCode size={16}/> Cobrar MP
                                            </button>
                                            <button 
                                                onClick={()=>{
                                                    const patientId = h.patientId || Object.keys(patientRecords).find(k => patientRecords[k]?.personal?.legalName === h.patientName);
                                                    sendWhatsApp(getPatientPhone(patientId, h.patientName), `Hola ${h.patientName}, nos comunicamos de la Clínica. Le recordamos amablemente que su ficha registra un saldo pendiente de $${pending.toLocaleString()}. ¿Desea que le enviemos los datos de pago?`);
                                                }} 
                                                className="flex items-center gap-2 px-6 py-3 bg-[#46523C] hover:bg-[#36402F] text-white text-[11px] font-black uppercase tracking-widest rounded-[3px] shadow-lg shadow-[#46523C]/20 transition-all"
                                            >
                                                <MessageCircle size={16}/> Cobrar
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* --- TAB 4: GASTOS --- */}
                {financeTab === 'gastos' && (
                    <div className="space-y-8 animate-in slide-in-from-bottom">
                        <Card className="rounded-[3px] border border-[#D9D2C7]/60 p-8 bg-[#FBFAF8] shadow-inner">
                            <h3 className="font-black text-[#241F1B] text-xl mb-6 flex items-center gap-2">
                                <Plus className="text-[#8A7F74]"/> Registrar Nuevo Egreso
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="space-y-1">
                                    <label className="text-[11px] font-black text-[#5E554E] uppercase tracking-widest ml-2">Descripción</label>
                                    <InputField theme={themeMode} placeholder="Ej: Coronas de Zirconio, Insumos..." value={newExpense.description} onChange={e=>setNewExpense({...newExpense, description:e.target.value})}/>
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[11px] font-black text-[#5E554E] uppercase tracking-widest ml-2">Categoría</label>
                                    <select 
                                        className="w-full h-[52px] bg-white border border-[#D9D2C7] rounded-[3px] px-4 text-xs font-bold text-[#241F1B] outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-all"
                                        value={newExpense.category} 
                                        onChange={e=>setNewExpense({...newExpense, category:e.target.value})}
                                    >
                                        <option value="Insumos">Insumos Clínicos</option>
                                        <option value="Laboratorio">Gastos de Laboratorio</option>
                                        <option value="Arriendo">Arriendo y Servicios</option>
                                        <option value="Marketing">Publicidad y Marketing</option>
                                        <option value="Sueldos">Sueldos y Honorarios</option>
                                        <option value="Otros">Otros Egresos</option>
                                    </select>
                                </div>
                                
                                {newExpense.category === 'Sueldos' && (
                                    <div className="col-span-1 md:col-span-2 p-5 bg-white border border-[#D9D2C7]/60 rounded-[3px] animate-in zoom-in-95">
                                        <label className="text-[11px] font-black text-[#46523C] uppercase tracking-widest block mb-3">Profesional que cobra (baja de su saldo de honorarios)</label>
                                        <select
                                            className="w-full h-[52px] bg-white border border-[#D9D2C7] rounded-[3px] px-4 text-xs font-bold text-[#241F1B] outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-all"
                                            value={newExpense.doctor_email || ''}
                                            onChange={e => setNewExpense({ ...newExpense, doctor_email: e.target.value })}
                                        >
                                            <option value="">Selecciona profesional...</option>
                                            {/* A5: getDentistsCommissions concilia con egresos category='Sueldos'
                                                que lleven doctor_email: sin él el pago no baja el saldo. */}
                                            {team.filter(m => m.role === 'dentist').map(doc => (
                                                <option key={doc.email} value={doc.email}>{doc.name || doc.email}</option>
                                            ))}
                                        </select>
                                    </div>
                                )}

                                {newExpense.category === 'Laboratorio' && (
                                    <div className="col-span-1 md:col-span-2 p-5 bg-white border border-[#D9D2C7]/60 rounded-[3px] animate-in zoom-in-95">
                                        <label className="text-[11px] font-black text-[#46523C] uppercase tracking-widest block mb-3">Vincular a Paciente (Para cálculo de rentabilidad)</label>
                                        <PatientSelect theme={themeMode} patients={patientRecords} onSelect={(p) => setNewExpense({...newExpense, patientRef: p.personal.legalName})} placeholder="Busca el paciente del trabajo de lab..." adminEmail={adminEmail} />
                                        {newExpense.patientRef && <p className="text-[11px] mt-3 font-black text-white bg-[#46523C] inline-flex items-center gap-2 px-3 py-1.5 rounded-full shadow-sm">✓ Asociado a: {newExpense.patientRef}</p>}
                                    </div>
                                )}
                                
                                <div className="space-y-1">
                                    <label className="text-[11px] font-black text-[#5E554E] uppercase tracking-widest ml-2">Monto del Gasto</label>
                                    <InputField theme={themeMode} type="number" placeholder="$ 00.000" value={newExpense.amount} onChange={e=>setNewExpense({...newExpense, amount:e.target.value})}/> 
                                </div>

                                <div className="flex items-end">
                                    <button 
                                        onClick={async()=>{ 
                                            if(newExpense.description && newExpense.amount){ 
                                                const id = Date.now().toString(); 
                                                const autor = session?.user?.email || 'Desconocido';
                                                // A5: persistir doctor_email solo en Sueldos (getDentistsCommissions
                                                // filtra egresos Sueldos por doctor_email para descontar lo pagado)
                                                const ex = {...newExpense, id, type: 'expense', amount: Number(newExpense.amount), created_by: autor, doctor_email: newExpense.category === 'Sueldos' ? (newExpense.doctor_email || null) : null};
                                                
                                                setFinancialRecords([...financialRecords, ex]); 
                                                await saveToSupabase('financials', id, ex); 
                                                setNewExpense({description:'', amount:'', category:'Insumos', date: getLocalDate(), patientRef:'', doctor_email:''}); 
                                                notify("Gasto registrado con éxito"); 
                                            } 
                                        }}
                                        className="w-full h-[52px] bg-[#241F1B] text-white font-black uppercase text-[11px] tracking-[0.2em] rounded-[3px] hover:bg-[#1a1512] transition-all flex items-center justify-center gap-2 shadow-lg"
                                    >
                                        <Plus size={18}/> Guardar Egreso
                                    </button>
                                </div>
                            </div>
                        </Card>
                        
                        <div className="relative shrink-0 group">
                            <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-[#8A7F74] group-focus-within:text-[#46523C] transition-colors" size={20}/>
                            <input 
                                type="text" 
                                placeholder="Buscar egreso por descripción, categoría o autor..." 
                                value={expenseSearch} 
                                onChange={e=>setExpenseSearch(e.target.value)} 
                                className="w-full p-4 pl-14 rounded-[3px] bg-white border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors shadow-sm"
                            />
                            {expenseSearch && (
                                <button onClick={() => setExpenseSearch('')} className="absolute right-4 top-1/2 -translate-y-1/2 text-[#8A7F74] hover:text-[#241F1B] transition-colors"><X size={16}/></button>
                            )}
                        </div>
                        <div className="grid gap-3">
                            {filteredEgressList.length === 0 ? (
                            <div className="col-span-full p-8 border-2 border-dashed border-[#D9D2C7] bg-[#FBFAF8]/50 rounded-[3px] text-center flex flex-col items-center gap-4">
                                <div className="w-14 h-14 bg-white rounded-full flex items-center justify-center shadow-sm border border-[#D9D2C7]/50"><TrendingDown className="text-[#D3A9A0]" size={26}/></div>
                                <div>
                                    <h4 className="font-black text-[#241F1B]">Sin egresos registrados</h4>
                                    <p className="text-xs text-[#5E554E] mt-1.5 font-bold">Usa el formulario de arriba para registrar tu primer gasto operativo.</p>
                                </div>
                            </div>
                        ) : (
                                filteredEgressList.map(ex => (
                                    <div key={ex.id} className="flex justify-between items-center p-5 rounded-[3px] bg-white border border-[#D9D2C7]/40 hover:shadow-md transition-all group">
                                        <div className="flex items-center gap-4">
                                            <div className={`p-3 rounded-[3px] ${ex.category==='Laboratorio' ? 'bg-[#46523C]/10 text-[#46523C]' : 'bg-[#FBFAF8] text-[#8A7F74]'}`}>
                                                {ex.category==='Laboratorio' ? <Box size={20}/> : <TrendingDown size={20}/>}
                                            </div>
                                            <div>
                                                <p className="font-black text-[#241F1B]">{ex.description}</p>
                                                <div className="flex items-center gap-2 mt-1">
                                                    <p className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest">{ex.date} • {ex.category}</p>
                                                    {ex.patientRef && <span className="text-[11px] bg-[#D3A9A0]/20 text-[#D3A9A0] px-2 py-0.5 rounded-full font-black">PAC: {ex.patientRef}</span>}
                                                    {ex.created_by && (
                                                        <span className="text-[11px] bg-[#D9D2C7]/30 text-[#8A7F74] px-2 py-0.5 rounded-full font-black uppercase tracking-widest flex items-center gap-1">
                                                            <User size={8}/> {team.find(m => m.email === ex.created_by)?.name || ex.created_by.split('@')[0]}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-6">
                                            <span className="font-black text-red-500 text-xl tracking-tighter">-${Number(ex.amount).toLocaleString()}</span>
                                            <button
                                                onClick={async()=>{
                                                    if (!await confirm(`¿Eliminar el egreso "${ex.description}"? Esta acción no se puede deshacer.`)) return;
                                                    try {
                                                        const { error } = await supabase.from('financials').update({ deleted_at: new Date().toISOString() }).eq('id', ex.id);
                                                        if (error) throw error;
                                                        setFinancialRecords(financialRecords.filter(f => f.id !== ex.id));
                                                        notify("Egreso Eliminado");
                                                    } catch (err) {
                                                        notify("Error al eliminar el egreso");
                                                        console.error('Error eliminando egreso:', err.message);
                                                    }
                                                }}
                                                className="p-2.5 rounded-[3px] text-[#5E554E] hover:text-red-500 hover:bg-red-50 transition-all opacity-0 group-hover:opacity-100"
                                            >
                                                <Trash2 size={18}/>
                                            </button>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}

                {/* --- PESTAÑA: HONORARIOS (CON BOTÓN DE LIQUIDACIÓN MÁGICA) --- */}
                {financeTab === 'honorarios' && (
                    <div className="space-y-6 animate-in slide-in-from-bottom">
                        <div className="p-8 bg-[#FBFAF8] rounded-[3px] border border-[#D9D2C7] flex flex-col justify-center items-center text-center gap-2 mb-6">
                            <div className="w-16 h-16 bg-[#5E554E]/10 rounded-full flex items-center justify-center text-[#5E554E] mb-2">
                                <Calculator size={32} />
                            </div>
                            <h3 className="text-[#241F1B] font-black text-2xl tracking-tight">Liquidación de Honorarios</h3>
                            <p className="text-xs text-[#5E554E]/80 font-bold uppercase tracking-widest max-w-md mx-auto">
                                Descuenta automáticamente los pagos realizados para evitar pagos dobles y mantener tu caja al día.
                            </p>
                            {/* B3: el cálculo corre sobre el histórico completo (fetch sin
                                filtro de fecha). Mientras llega, lo mostramos. */}
                            {cargandoHistorico && (
                                <span className="inline-flex items-center gap-2 mt-1 text-[11px] font-black uppercase tracking-widest text-[#5E554E]">
                                    <Loader size={12} className="animate-spin" /> Cargando histórico completo...
                                </span>
                            )}
                            {!cargandoHistorico && historicoFinanciero && (
                                <span className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] mt-1">
                                    Calculado sobre {historicoFinanciero.length} registros históricos
                                </span>
                            )}
                            {/* F8 (A4): fetch del histórico fallido: banner con
                                reintento en vez de calcular sobre vacío en silencio. */}
                            {!cargandoHistorico && errorHistorico && (
                                <div className="mt-2 w-full max-w-lg border border-[#B4553F]/30 bg-[#B4553F]/5 rounded-[3px] px-4 py-3 flex flex-col items-center gap-2">
                                    <span className="text-[11px] font-bold uppercase tracking-widest text-[#B4553F] text-center">
                                        No se pudo cargar el histórico completo. La liquidación de abajo usa solo los registros del período seleccionado y puede subestimar la producción.
                                    </span>
                                    <button
                                        onClick={reintentarHistorico}
                                        className="flex items-center gap-2 px-4 py-1.5 border border-[#B4553F]/40 text-[#B4553F] text-[10px] font-black uppercase tracking-widest rounded-[3px] hover:bg-[#B4553F]/10 transition-all"
                                    >
                                        <Loader size={12} /> Reintentar
                                    </button>
                                </div>
                            )}
                            <button
                                onClick={exportLiquidacion}
                                className="mt-4 flex items-center gap-2 px-5 py-2.5 bg-[#46523C] text-white text-[11px] font-black uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-all shadow-md shadow-[#46523C]/20"
                            >
                                <FileSpreadsheet size={14}/> Exportar Liquidación
                            </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                            {getDentistsCommissions().length === 0 ? (
                                <div className="col-span-full text-center py-10 opacity-40 font-bold uppercase tracking-widest text-[#241F1B]">
                                    No hay odontólogos con comisiones configuradas.
                                </div>
                            ) : (
                                getDentistsCommissions().map(doc => (
                                    <Card key={doc.email} className="rounded-[3px] border border-[#D9D2C7]/60 bg-white p-6 shadow-sm hover:border-[#D9D2C7] hover:shadow-lg transition-all flex flex-col justify-between">
                                        <div className="flex justify-between items-start border-b border-[#D9D2C7]/40 pb-4 mb-4">
                                            <div>
                                                <h4 className="font-black text-xl text-[#241F1B] capitalize">Dr. {doc.name.split(' ')[0]}</h4>
                                                <span className="text-[11px] bg-[#FBFAF8] border border-[#D9D2C7]/50 px-2 py-1 rounded-full font-black text-[#5E554E] uppercase tracking-widest mt-2 inline-block">
                                                    Comisión: {doc.commission || 0}%
                                                </span>
                                            </div>
                                            <div className="w-10 h-10 rounded-full bg-[#FBFAF8] flex items-center justify-center font-black text-[#5E554E]">
                                                {doc.name.charAt(0).toUpperCase()}
                                            </div>
                                        </div>
                                        
                                        <div className="space-y-4">
                                            <div className="grid grid-cols-2 gap-4">
                                                <div>
                                                    <p className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] mb-0.5">Producción</p>
                                                    <p className="font-black text-[#46523C] text-lg">${doc.produccion.toLocaleString()}</p>
                                                </div>
                                                <div>
                                                    <p className="text-[11px] font-bold uppercase tracking-widest text-[#5E554E] mb-0.5">Ya Pagado</p>
                                                    <p className="font-black text-[#8A7F74] text-lg">${doc.pagado.toLocaleString()}</p>
                                                </div>
                                            </div>
                                            
                                            <div className="pt-4 border-t border-dashed border-[#D9D2C7]">
                                                <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-1">Saldo por Pagar</p>
                                                <h3 className="font-black text-[#5E554E] text-3xl tracking-tighter">${doc.aPagar.toLocaleString()}</h3>
                                            </div>

                                            {/* BOTÓN MÁGICO DE LIQUIDACIÓN */}
                                            {userRole === 'admin' && doc.aPagar > 0 && (
                                                <button 
                                                    onClick={async () => {
                                                        if(await confirm(`¿Quieres registrar el pago de $${doc.aPagar.toLocaleString()} al Dr. ${doc.name}?\n\nEsto se descontará de la caja automáticamente.`)) {
                                                            const exId = Date.now().toString();
                                                            const newEx = {
                                                                id: exId,
                                                                type: 'expense',
                                                                description: `Honorarios Clínicos: Dr. ${doc.name}`,
                                                                amount: doc.aPagar,
                                                                category: 'Sueldos',
                                                                date: getLocalDate(),
                                                                created_by: session?.user?.email,
                                                                doctor_email: doc.email // Dato clave para que el sistema sepa que ya se le pagó
                                                            };
                                                            setFinancialRecords([...financialRecords, newEx]);
                                                            await saveToSupabase('financials', exId, newEx);
                                                            notify(`Honorarios liquidados con éxito`);
                                                        }
                                                    }}
                                                    className="w-full mt-4 py-3 bg-[#46523C] hover:bg-[#1a1512] text-white rounded-[3px] font-black text-[11px] uppercase tracking-widest transition-all shadow-md shadow-[#46523C]/20 flex items-center justify-center gap-2"
                                                >
                                                    <Wallet size={16}/> Liquidar Saldo
                                                </button>
                                            )}

                                            {doc.aPagar === 0 && (
                                                <div className="w-full mt-4 py-3 bg-[#5F7A61]/10 text-[#5F7A61] rounded-[3px] font-black text-[11px] uppercase tracking-widest flex items-center justify-center gap-2 border border-[#5F7A61]/20">
                                                    <CheckCircle2 size={16}/> Pagos al Día
                                                </div>
                                            )}
                                        </div>
                                    </Card>
                                ))
                            )}
                        </div>
                    </div>
                )}

            </div>

            <BoletaAssistantModal
                isOpen={boletaModal.open}
                onClose={() => setBoletaModal({ open: false, payment: null, patient: null })}
                payment={boletaModal.payment}
                patient={boletaModal.patient}
                onMarkEmitted={(id, abonosIdx = []) => {
                    // B4: marcar los abonos concretos (dentro de payments en el
                    // JSONB) y el registro completo solo cuando ya no quedan
                    // abonos pendientes.
                    setFinancialRecords(prev => prev.map(f => {
                        if (f.id !== id) return f;
                        const marcados = new Set(abonosIdx);
                        const pagos = Array.isArray(f.payments) && marcados.size > 0
                            ? f.payments.map((p, i) => marcados.has(i) && !p.boleta_emitida
                                ? { ...p, boleta_emitida: true, boleta_fecha: new Date().toISOString() }
                                : p)
                            : f.payments;
                        const todosBoletados = !pagos || pagos.length === 0 || pagos.every(p => p.boleta_emitida);
                        return {
                            ...f,
                            payments: pagos,
                            boleta_emitida: f.boleta_emitida || todosBoletados,
                            boleta_fecha: f.boleta_fecha || new Date().toISOString(),
                        };
                    }));
                }}
            />
            <CxcPaymentModal
                record={cxcRecord}
                onClose={() => setCxcRecord(null)}
                notify={notify}
                sendWhatsApp={sendWhatsApp}
                getPatientPhone={getPatientPhone}
                patientRecords={patientRecords}
                onRefresh={refrescarHistorico}
            />
        </div>
    );
}
