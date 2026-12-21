import React, { useEffect, useRef, useState } from 'react';
import { toPng, getFontEmbedCSS } from 'html-to-image';
import { Card } from './UIComponents';
import { HygieneCell } from './ToothSystem';
import { TEETH_UPPER, TEETH_LOWER, TEETH_UPPER_PED, TEETH_LOWER_PED } from '../constants';
import { Save, History, Download, Loader2 } from 'lucide-react';
import { generatePerioPDF } from './perioPdfExport';
import { PerioArchGrid, PdLegend, PerioSummaryPanel } from './PerioChart';
import {
    editablePerioTooth,
    getSnapshotNoteSummary,
    getToothPerio,
    updatePatientPerioTooth,
} from '../utils/perioData';
import { summarizePerioSnapshotDiff } from '../utils/perioE2';

// ============================================================================
// ORDEN DE FILAS POR TABLA (tomado directo de las capturas de referencia,
// quitando "Pronóstico individual" y "Anchura de encía" — sin campo de datos
// por ahora, layout visual solamente).
// ============================================================================
// SUPERIOR: tabla de arriba = Vestibular (completa), tabla de abajo = Palatino (simple)
// E2: se agrega la fila derivada "Recesión" (solo lectura, MG < 0) junto a PD.
const SUPERIOR_TOP = ['implante', 'movilidad', 'furca', 'sangrado', 'supuracion', 'mg', 'pd', 'recesion'];
const SUPERIOR_BOTTOM = ['pd', 'recesion', 'mg', 'sangrado', 'supuracion', 'furca', 'nota'];
// INFERIOR: tabla de arriba = Lingual (simple), tabla de abajo = Vestibular (completa)
const INFERIOR_TOP = ['nota', 'furca', 'sangrado', 'supuracion', 'mg', 'pd', 'recesion'];
const INFERIOR_BOTTOM = ['pd', 'recesion', 'mg', 'sangrado', 'supuracion', 'furca', 'movilidad', 'implante'];

export default function PerioTab({
    config, logAction, session, notify,
    getPatient, selectedPatientId, savePatientData,
    savePerioSnapshot, getPerioStats, setToothModalData, setPerioData, setModal, restoreSnapshot,
    odontogramType, setOdontogramType
}) {
    // La dentición es una sola por paciente (clinical.dentition) y la comparte
    // con odontograma y voz. Antes era un estado local que podía discrepar.
    const perioDentition = odontogramType || 'adulto';
    const [exportando, setExportando] = useState(false);
    const p = getPatient(selectedPatientId);
    const perioNoteTeeth = perioDentition === 'pediatrico'
        ? [...TEETH_UPPER_PED, ...TEETH_LOWER_PED]
        : (perioDentition === 'mixto'
            ? [...TEETH_UPPER, ...TEETH_LOWER, ...TEETH_UPPER_PED, ...TEETH_LOWER_PED]
            : [...TEETH_UPPER, ...TEETH_LOWER]);
    const [perioNoteTooth, setPerioNoteTooth] = useState(TEETH_UPPER[0]);
    const [perioNote, setPerioNote] = useState('');
    const [perioPrognosis, setPerioPrognosis] = useState('');
    // E2: nota global del examen (examNote) que viaja al snapshot v2 (historial
    // y PDF). Se reinicia al cambiar de paciente; se guarda al cerrar ficha.
    const [examNote, setExamNote] = useState('');
    useEffect(() => { setExamNote(''); }, [selectedPatientId]);
    // Si la dentición activa ya no incluye la pieza seleccionada (p. ej.
    // adulto → pediátrico), se usa la primera pieza válida sin perder el
    // estado ni escribir en una pieza fuera de la dentición.
    const activeNoteTooth = perioNoteTeeth.includes(perioNoteTooth) ? perioNoteTooth : perioNoteTeeth[0];
    useEffect(() => {
        const d = getToothPerio(p?.clinical?.perio, activeNoteTooth);
        setPerioNote(d.note || '');
        setPerioPrognosis(d.prognosis || '');
    }, [activeNoteTooth, selectedPatientId, p?.clinical?.perio]);

    const savePerioNote = () => {
        // Paciente fresco: evita pisar con el `p` del render cambios recientes
        // (voz, otra pieza, historial). El adaptador conserva todas las claves
        // desconocidas/legadas de la pieza, el resto del paciente y la historia.
        const freshPatient = getPatient(selectedPatientId);
        if (!freshPatient) return;
        const nextPatient = updatePatientPerioTooth(freshPatient, activeNoteTooth, {
            note: perioNote.trim(),
            prognosis: perioPrognosis,
        });
        savePatientData(selectedPatientId, nextPatient);
        logAction?.('PERIO_NOTE_SAVE', { tooth: activeNoteTooth, prognosis: perioPrognosis }, selectedPatientId);
        notify?.('Nota y pronóstico de la pieza guardados');
    };

    // Un ref por arcada posible. Solo se llenan los que están montados según
    // perioDentition — la captura toma exactamente lo que el dentista ve
    // en pantalla en ese momento, incluida la etiqueta "Superior"/"Inferior".
    const archRefs = useRef({});

    // Mide una imagen ya generada, para que el PDF la inserte con su proporción real.
    const medirImagen = (dataUrl) => new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = reject;
        img.src = dataUrl;
    });

    const capturarArcadas = async () => {
        // Antes se usaba html2canvas, que NO dibuja el texto con el motor del
        // navegador sino con su propio cálculo de posiciones. Con una fuente web
        // como Plus Jakarta Sans lo dejaba unos píxeles más abajo de lo real, y
        // la fila siguiente le pintaba el fondo encima: los números y las
        // etiquetas salían con la base cortada. html-to-image, en cambio, deja
        // que el navegador renderice el texto, así que la captura queda igual
        // a lo que se ve en pantalla.
        if (document.fonts?.ready) {
            try { await document.fonts.ready; } catch { /* noop */ }
        }

        const claves = ['superior', 'superiorPed', 'inferiorPed', 'inferior'];
        const montadas = claves.map((k) => [k, archRefs.current[k]]).filter(([, el]) => el);
        if (!montadas.length) return [];

        // La fuente se embebe una sola vez y se reutiliza en todas las capturas.
        let fontEmbedCSS;
        try { fontEmbedCSS = await getFontEmbedCSS(montadas[0][1]); } catch { fontEmbedCSS = undefined; }

        const capturas = [];
        for (const [, el] of montadas) {
            const dataUrl = await toPng(el, {
                pixelRatio: 2.5,          // nitidez suficiente para imprimir
                backgroundColor: '#FFFFFF', // el fondo real es transparente
                fontEmbedCSS,
            });
            const { width, height } = await medirImagen(dataUrl);
            capturas.push({ dataUrl, width, height });
        }
        return capturas;
    };

    const handleDescargarPDF = async () => {
        if (exportando) return;
        setExportando(true);
        try {
            const capturas = await capturarArcadas();
            await generatePerioPDF({
                patient: p,
                stats: getPerioStats(perioDentition),
                perioDentition,
                examNote,
                capturas,
                config, session, logAction, notify,
                teethUpper: TEETH_UPPER, teethLower: TEETH_LOWER,
                teethUpperPed: TEETH_UPPER_PED, teethLowerPed: TEETH_LOWER_PED,
            });
        } catch (e) {
            console.error('[perio-pdf]', e);
            notify?.('No se pudo generar el PDF del periodontograma.');
        } finally {
            setExportando(false);
        }
    };

    const openToothModal = (n) => {
        const freshPatient = getPatient(selectedPatientId);
        const existingPerio = editablePerioTooth(freshPatient?.clinical?.perio?.[n]);
        const tooth = freshPatient?.clinical?.teeth?.[n] || {};
        setToothModalData({
            id: n, mode: 'perio', ...tooth,
            faces: tooth.faces || { v: null, l: null, m: null, d: null, o: null },
            treatment: tooth.treatment || { name: '', status: 'planned' },
            perio: existingPerio
        });
        setPerioData(existingPerio);
        setModal('tooth');
    };

    const renderHygieneRow = (teethArray) => (
        <div className="flex gap-1.5 lg:gap-2 justify-center w-full" style={{ flexWrap: 'nowrap' }}>
            {teethArray.map(t => {
                const st = p.clinical.teeth[t]?.status;
                const isMissing = Array.isArray(st) ? st.includes('missing') : st === 'missing';
                if (isMissing) return null;
                return (
                    <HygieneCell key={t} tooth={t} data={p.clinical.hygiene?.[t]}
                        onChange={(face) => {
                            const current = p.clinical.hygiene?.[t] || {};
                            const newData = { ...p.clinical.hygiene, [t]: { ...current, [face]: !current[face] } };
                            savePatientData(selectedPatientId, { ...p, clinical: { ...p.clinical, hygiene: newData } });
                        }}
                    />
                );
            })}
        </div>
    );

    const hideScrollStyles = { msOverflowStyle: 'none', scrollbarWidth: 'none', WebkitScrollbarDisplay: 'none' };

    return (
        <div className="space-y-6 animate-in fade-in pb-10">
            {/* --- CABECERA Y SELECTORES --- */}
            <div className="flex flex-col md:flex-row justify-between items-center gap-4 bg-[#FBFAF8] p-5 rounded-[3px] border border-[#D9D2C7]/50 shadow-sm relative z-10">
                <div>
                    <h2 className="text-2xl font-black text-[#241F1B] tracking-tight">Periodontograma Clínico</h2>
                    <p className="text-[11px] text-[#5E554E] uppercase tracking-widest font-bold mt-1">Control de Tejidos Blandos</p>
                </div>
                <div className="flex flex-col sm:flex-row gap-4 items-center w-full md:w-auto">
                    <div className="flex bg-white p-1.5 rounded-md border border-[#D9D2C7]/60 shadow-sm">
                        {['adulto', 'pediatrico', 'mixto'].map((type) => (
                            <button key={type} onClick={() => setOdontogramType?.(type)} className={`flex-1 px-5 py-2.5 rounded-md text-[11px] font-black uppercase tracking-widest transition-all ${perioDentition === type ? 'bg-[#FBFAF8] text-[#241F1B] border border-[#D9D2C7] shadow-sm' : 'text-[#5E554E] hover:text-[#241F1B]'}`}>{type}</button>
                        ))}
                    </div>
                <button onClick={() => savePerioSnapshot(perioDentition, examNote)} className="px-6 py-3.5 bg-[#46523C] text-white font-black text-[11px] uppercase tracking-widest rounded-md  shadow-sm flex items-center gap-2 transition-all">
                        <Save size={16} /> Guardar Ficha
                    </button>
                    <button
                        onClick={handleDescargarPDF}
                        disabled={exportando}
                        className="px-6 py-3.5 bg-white text-[#241F1B] font-black text-[11px] uppercase tracking-widest rounded-md border border-[#D9D2C7] shadow-sm flex items-center gap-2 transition-all disabled:opacity-60 disabled:pointer-events-none"
                    >
                        {exportando ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                        {exportando ? 'Generando…' : 'Descargar PDF'}
                    </button>
                </div>
            </div>

            {/* --- TARJETAS DE ESTADÍSTICAS --- */}
            {(() => {
            const stats = getPerioStats(perioDentition);
                const bop = stats.bop;
                const bopColor = bop < 10
                    ? { card: 'bg-[#5F7A61]/10 border-[#5F7A61]/30', title: 'text-[#5F7A61]', value: 'text-[#5F7A61]', sub: 'text-[#5F7A61]', label: 'Riesgo Bajo' }
                    : bop <= 25
                    ? { card: 'bg-[#D9A86C]/10 border-[#D9A86C]/35', title: 'text-[#9A6E2C]', value: 'text-[#9A6E2C]', sub: 'text-[#D9A86C]', label: 'Riesgo Moderado' }
                    : { card: 'bg-red-50 border-red-200', title: 'text-red-500', value: 'text-red-600', sub: 'text-red-400', label: 'Riesgo Alto' };
                return (
                    <div className="grid grid-cols-3 gap-4">
                        {/* Panel de resumen jerárquico: BOP % arriba, bolsas ≥4mm y O'Leary abajo */}
                        <div className="col-span-3 md:col-span-1">
                            <PerioSummaryPanel stats={stats} patient={p} teeth={perioDentition === 'pediatrico' ? TEETH_UPPER_PED : perioDentition === 'mixto' ? [...TEETH_UPPER, ...TEETH_LOWER, ...TEETH_UPPER_PED, ...TEETH_LOWER_PED] : [...TEETH_UPPER, ...TEETH_LOWER]} />
                        </div>
                        <Card className={`${bopColor.card} text-center py-6 shadow-sm`}>
                            <p className={`${bopColor.title} font-black text-[11px] uppercase tracking-[0.2em] mb-2`}>Sangrado (BOP)</p>
                            <h2 className={`text-5xl font-black ${bopColor.value}`}>{bop}%</h2>
                            <p className={`text-[11px] ${bopColor.sub} font-bold mt-2 uppercase tracking-widest`}>
                                {bopColor.label} · {stats.sitesProbed ?? 0} sitios sondados
                            </p>
                        </Card>
                        <Card className="bg-[#D9A86C]/10 border-[#D9A86C]/35 text-center py-6 shadow-sm">
                            <p className="text-[#9A6E2C] font-black text-[11px] uppercase tracking-[0.2em] mb-2">Índice de Higiene</p>
                            <h2 className="text-5xl font-black text-[#9A6E2C]">{stats.plaque}%</h2>
                            <p className="text-[11px] text-[#D9A86C] font-bold mt-2 uppercase tracking-widest">O'Leary</p>
                        </Card>
                        <Card className="bg-[#FBFAF8] border-[#D9D2C7]/60 text-center py-6 shadow-sm">
                            <p className="text-[#5E554E] font-black text-[11px] uppercase tracking-[0.2em] mb-2">NIC Promedio</p>
                            <h2 className="text-5xl font-black text-[#46523C]">{stats.nic}<span className="text-2xl font-bold text-[#8A7F74] ml-1">mm</span></h2>
                            <p className="text-[11px] text-[#8A7F74] font-bold mt-2 uppercase tracking-widest">Inserción Clínica</p>
                        </Card>
                    </div>
                );
            })()}

            {/* --- PERIODONTOGRAMA (ESTILO SEPA: TABLAS POR SITIO + DIENTES) --- */}
            <Card className="w-full flex flex-col gap-6 overflow-x-auto p-4 md:p-6 bg-white border-[#D9D2C7]/40 shadow-sm relative no-scrollbar" style={hideScrollStyles}>
                <div className="flex flex-col gap-6 w-full">
                    {(perioDentition === 'adulto' || perioDentition === 'mixto') && (
                        <div ref={(el) => (archRefs.current.superior = el)}>
                            <p className="text-center text-[11px] font-black text-[#46523C] uppercase tracking-[0.2em] mb-3">Superior</p>
                            <PerioArchGrid
                                teeth={TEETH_UPPER} patient={p} onToothClick={openToothModal} savePatientData={savePatientData} selectedPatientId={selectedPatientId}
                                topFace="v" topRows={SUPERIOR_TOP} topLabel="Vestibular"
                                bottomFace="l" bottomRows={SUPERIOR_BOTTOM} bottomLabel="Palatino"
                            />
                            <PdLegend className="mt-3" />
                        </div>
                    )}
                    {(perioDentition === 'pediatrico' || perioDentition === 'mixto') && (
                        <div ref={(el) => (archRefs.current.superiorPed = el)} className="bg-[#D3A9A0]/5 p-6 rounded-[3px] border border-[#D3A9A0]/20 shadow-inner">
                            <p className="text-center text-[11px] font-black text-[#D3A9A0] uppercase tracking-[0.2em] mb-3">Superior (temporal)</p>
                            <PerioArchGrid
                                teeth={TEETH_UPPER_PED} patient={p} onToothClick={openToothModal} savePatientData={savePatientData} selectedPatientId={selectedPatientId}
                                topFace="v" topRows={SUPERIOR_TOP} topLabel="Vestibular"
                                bottomFace="l" bottomRows={SUPERIOR_BOTTOM} bottomLabel="Palatino"
                            />
                            <PdLegend className="mt-3" />
                        </div>
                    )}

                    <div className="w-full h-px bg-gradient-to-r from-transparent via-[#D9D2C7] to-transparent" />

                    {(perioDentition === 'pediatrico' || perioDentition === 'mixto') && (
                        <div ref={(el) => (archRefs.current.inferiorPed = el)} className="bg-[#D3A9A0]/5 p-6 rounded-[3px] border border-[#D3A9A0]/20 shadow-inner">
                            <p className="text-center text-[11px] font-black text-[#D3A9A0] uppercase tracking-[0.2em] mb-3">Inferior (temporal)</p>
                            <PerioArchGrid
                                teeth={TEETH_LOWER_PED} patient={p} onToothClick={openToothModal} savePatientData={savePatientData} selectedPatientId={selectedPatientId}
                                topFace="l" topRows={INFERIOR_TOP} topLabel="Lingual"
                                bottomFace="v" bottomRows={INFERIOR_BOTTOM} bottomLabel="Vestibular"
                            />
                            <PdLegend className="mt-3" />
                        </div>
                    )}
                    {(perioDentition === 'adulto' || perioDentition === 'mixto') && (
                        <div ref={(el) => (archRefs.current.inferior = el)}>
                            <p className="text-center text-[11px] font-black text-[#46523C] uppercase tracking-[0.2em] mb-3">Inferior</p>
                            <PerioArchGrid
                                teeth={TEETH_LOWER} patient={p} onToothClick={openToothModal} savePatientData={savePatientData} selectedPatientId={selectedPatientId}
                                topFace="l" topRows={INFERIOR_TOP} topLabel="Lingual"
                                bottomFace="v" bottomRows={INFERIOR_BOTTOM} bottomLabel="Vestibular"
                            />
                            <PdLegend className="mt-3" />
                        </div>
                    )}
                </div>
            </Card>

            {/* --- ÍNDICE DE O'LEARY --- */}
            <Card className="p-4 md:p-8 bg-white border-[#D9D2C7]/40 shadow-sm relative no-scrollbar overflow-x-auto" style={hideScrollStyles}>
                <div className="flex justify-between items-end border-b border-[#D9D2C7]/50 pb-4 sticky left-0 min-w-[300px]">
                    <div>
                        <h3 className="font-black text-2xl text-[#241F1B] tracking-tight">Índice de Placa (O'Leary)</h3>
                        <p className="text-[11px] text-[#5E554E] font-bold uppercase tracking-widest mt-1">Control de Higiene</p>
                    </div>
                    <div className="flex gap-4 text-[11px] font-bold uppercase tracking-widest bg-[#FBFAF8] px-5 py-2.5 rounded-md border border-[#D9D2C7]/50 shadow-sm">
                        <span className="flex items-center gap-2"><div className="w-3 h-3 bg-red-500 rounded-md animate-pulse shadow-sm" /> Placa</span>
                        <span className="flex items-center gap-2"><div className="w-3 h-3 bg-white border border-[#D9D2C7] rounded-md" /> Limpio</span>
                    </div>
                </div>

                <div className="flex flex-col gap-8 w-max mx-auto mt-8">
                    <div className="w-full bg-[#FBFAF8] p-6 rounded-[3px] border border-[#D9D2C7]/50 shadow-inner flex flex-col items-center">
                        <span className="block text-[11px] font-black text-[#5E554E] uppercase tracking-widest mb-4">Maxilar Superior</span>
                        <div className="w-full flex flex-col items-center">
                            {(perioDentition === 'adulto' || perioDentition === 'mixto') && <div className="flex justify-center w-full">{renderHygieneRow(TEETH_UPPER)}</div>}
                            {(perioDentition === 'pediatrico' || perioDentition === 'mixto') && <div className="mt-4 flex justify-center w-full">{renderHygieneRow(TEETH_UPPER_PED)}</div>}
                        </div>
                    </div>
                    <div className="w-full bg-[#FBFAF8] p-6 rounded-[3px] border border-[#D9D2C7]/50 shadow-inner flex flex-col items-center">
                        <span className="block text-[11px] font-black text-[#5E554E] uppercase tracking-widest mb-4">Maxilar Inferior</span>
                        <div className="w-full flex flex-col items-center">
                            {(perioDentition === 'pediatrico' || perioDentition === 'mixto') && <div className="mb-4 flex justify-center w-full">{renderHygieneRow(TEETH_LOWER_PED)}</div>}
                            {(perioDentition === 'adulto' || perioDentition === 'mixto') && <div className="flex justify-center w-full">{renderHygieneRow(TEETH_LOWER)}</div>}
                        </div>
                    </div>
                </div>
            </Card>

            {/* --- NOTA DEL EXAMEN (GLOBAL, E2) --- */}
            <Card className="p-4 md:p-6 bg-white border-[#D9D2C7]/40 shadow-sm">
                <div className="border-b border-[#D9D2C7]/50 pb-4 mb-4">
                    <h3 className="font-black text-xl text-[#241F1B] tracking-tight">Nota del examen</h3>
                    <p className="text-[11px] text-[#5E554E] font-bold uppercase tracking-widest mt-1">Global · se guarda con la próxima ficha (historial y PDF)</p>
                </div>
                <textarea
                    rows={3}
                    value={examNote}
                    onChange={(e) => setExamNote(e.target.value)}
                    placeholder="Conclusión del examen: estabilidad, actividad, conducta acordada…"
                    className="w-full resize-none rounded-[3px] border border-[#D9D2C7] bg-[#FBFAF8] p-4 text-sm font-medium text-[#241F1B] outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10"
                />
            </Card>

            {/* --- NOTA Y PRONÓSTICO POR PIEZA (base SEPA; sin fila de placa) --- */}
            <Card className="p-4 md:p-6 bg-white border-[#D9D2C7]/40 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 border-b border-[#D9D2C7]/50 pb-4">
                    <div>
                        <h3 className="font-black text-xl text-[#241F1B] tracking-tight">Nota y pronóstico por pieza</h3>
                        <p className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest mt-1">Registro individual · no reemplaza la evaluación clínica</p>
                    </div>
                    <label className="flex items-center gap-2 text-[11px] font-black uppercase tracking-widest text-[#5E554E]">
                        Pieza
                        <select
                            value={activeNoteTooth}
                            onChange={(e) => setPerioNoteTooth(Number(e.target.value))}
                            className="rounded-[3px] border border-[#D9D2C7] bg-[#FBFAF8] px-3 py-2 text-sm font-bold text-[#241F1B] outline-none focus:border-[#D3A9A0]"
                        >
                            {perioNoteTeeth.map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                    </label>
                </div>
                <div className="mt-4 grid gap-4 md:grid-cols-[1fr_220px]">
                    <div>
                        <label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Nota de la pieza</label>
                        <textarea
                            rows={3}
                            value={perioNote}
                            onChange={(e) => setPerioNote(e.target.value)}
                            placeholder="Hallazgos, observaciones o conducta para esta pieza…"
                            className="w-full resize-none rounded-[3px] border border-[#D9D2C7] bg-[#FBFAF8] p-4 text-sm font-medium text-[#241F1B] outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10"
                        />
                    </div>
                    <div className="flex flex-col gap-3">
                        <div>
                            <label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Pronóstico individual</label>
                            <select
                                value={perioPrognosis}
                                onChange={(e) => setPerioPrognosis(e.target.value)}
                                className="w-full rounded-[3px] border border-[#D9D2C7] bg-[#FBFAF8] px-3 py-3 text-sm font-bold text-[#241F1B] outline-none focus:border-[#D3A9A0]"
                            >
                                <option value="">Sin determinar</option>
                                <option value="favorable">Favorable</option>
                                <option value="reservado">Reservado</option>
                                <option value="desfavorable">Desfavorable</option>
                            </select>
                        </div>
                        <button
                            type="button"
                            onClick={savePerioNote}
                            className="rounded-[3px] bg-[#241F1B] px-5 py-3 text-[11px] font-black uppercase tracking-widest text-white transition-colors hover:bg-[#1a1512]"
                        >
                            Guardar nota y pronóstico
                        </button>
                    </div>
                </div>
                <p className="mt-3 text-[11px] font-bold text-[#8A7F74]">La evaluación de placa sigue en el Índice de O’Leary de arriba; no se agrega fila de placa.</p>
            </Card>

            {/* --- HISTORIAL PERIO --- */}
            <div className="pt-4">
                <div className="flex items-center gap-3 mb-6 border-b border-[#D9D2C7]/50 pb-4">
                    <History className="text-[#5E554E]" size={20} />
                    <div>
                        <h3 className="font-black text-xl text-[#241F1B] tracking-tight">Historial Clínico Perio</h3>
                        <p className="text-[11px] font-bold text-[#5E554E] uppercase tracking-widest">Evoluciones Guardadas</p>
                    </div>
                </div>

                {(!p.clinical?.perioHistory || p.clinical.perioHistory.length === 0) ? (
                    <div className="text-center py-12 bg-[#FBFAF8] rounded-[3px] border border-[#D9D2C7]/40">
                        <p className="text-[#5E554E] font-bold text-xs uppercase tracking-widest">No hay registros históricos previos</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {p.clinical.perioHistory.map((snap, idx) => {
                            // E2: diff real contra el snapshot anterior (sitios,
                            // grados y notas que cambiaron). Los snapshots v1
                            // (sin schemaVersion) también se comparan.
                            const prev = idx > 0 ? p.clinical.perioHistory[idx - 1] : null;
                            const delta = summarizePerioSnapshotDiff(prev, snap);
                            return (
                            <Card key={idx} className="p-5 hover:border-[#46523C] transition-all cursor-pointer group" onClick={async () => {
                                const restaurado = await restoreSnapshot(snap);
        if (restaurado) setOdontogramType?.(snap.perioDentition || perioDentition);
                            }}>
                                <div className="flex justify-between items-start mb-3">
                                    <div className="flex items-center gap-2">
                                        <div className="w-8 h-8 bg-[#FBFAF8] rounded-md flex items-center justify-center border border-[#D9D2C7]/50 text-[#46523C]">
                                            <History size={16} />
                                        </div>
                                        <span className="text-[11px] font-black text-[#241F1B] uppercase tracking-widest">{snap.date}</span>
                                        {snap.dateISO && (
                                            <span className="text-[9px] font-bold text-[#8A7F74]">{new Date(snap.dateISO).toLocaleDateString('es-CL')}</span>
                                        )}
                                    </div>
                                    <span className="text-[11px] font-bold px-2 py-1 bg-[#5F7A61]/10 text-[#5F7A61] rounded-md border border-[#5F7A61]/20">BOP: {snap.stats?.bop}%</span>
                                </div>
                                {delta && (
                                    <p className="text-[10px] font-black uppercase tracking-widest text-[#9A6E2C] mb-1">{delta}</p>
                                )}
                                <p className="text-[11px] text-[#5E554E] line-clamp-2 italic">"{getSnapshotNoteSummary(snap) || 'Sin observaciones adicionales'}"</p>
                            </Card>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}
