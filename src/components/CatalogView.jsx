import React, { useState, useRef } from 'react';
import { Library, Plus, Edit3, Trash2, Search, Tag, Upload, Download, FileSpreadsheet, CheckCircle, X, AlertCircle, Percent } from 'lucide-react';
import { Card, ConfirmModal } from './UIComponents';
import { DEFAULT_CATALOG } from '../constants';
import { supabase } from '../supabase';
import * as XLSX from 'xlsx';

export default function CatalogView({ 
    themeMode, t, catalog, setCatalog, clinicOwner, session, 
    setNewCatalogItem, setModal, saveToSupabase, notify 
}) {
    const [searchTerm, setSearchTerm] = useState('');
    const [activeCategory, setActiveCategory] = useState('Todos');
    const [importPreview, setImportPreview] = useState(null); // { items, errors }
    const [importing, setImporting] = useState(false);
    const [showConfirmDeleteModal, setShowConfirmDeleteModal] = useState(false);
    const [itemToDelete, setItemToDelete] = useState(null);
    const fileInputRef = useRef(null);

    // B6: clave natural del arancel = nombre normalizado + categoría.
    // La normalización quita mayúsculas, tildes y espacios redundantes para
    // que 'Examen  Clinico' y 'examen clínico' resuelvan a la misma fila.
    const normalizarTexto = (s) => (s || '')
        .toString()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    const claveArancel = (name, category) => `${normalizarTexto(name)}|${normalizarTexto(category || 'Otros')}`;

    // B6: ajuste masivo de precios por porcentaje. pct admite signo (positivo
    // sube, negativo rebaja); step opcional redondea al múltiplo más cercano
    // de 10/50/100 para que los valores queden "boutique" en CLP.
    const [priceAdjust, setPriceAdjust] = useState(null); // { percent, rounding, scope }
    const calcularAjuste = (price, pct, step) => {
        const raw = Number(price) * (1 + pct / 100);
        const redondeado = step > 0 ? Math.round(raw / step) * step : Math.round(raw);
        return Math.max(0, redondeado);
    };

    const confirmPriceAdjust = async () => {
        if (!priceAdjust) return;
        const pct = parseFloat(priceAdjust.percent);
        if (isNaN(pct) || pct === 0) { notify('Ingresa un porcentaje distinto de 0.', 'error'); return; }
        const step = Number(priceAdjust.rounding) || 0;
        const afectados = catalog.filter(c => priceAdjust.scope === 'todos' || (c.category || 'Otros') === priceAdjust.scope);
        if (!afectados.length) { notify('No hay tratamientos en el alcance elegido.', 'error'); return; }
        const stamp = new Date().toISOString();
        const actualizados = afectados.map(item => ({
            ...item,
            price: calcularAjuste(item.price, pct, step),
            updated_at: stamp,
        }));
        try {
            await upsertCatalogBatch(actualizados);
            setCatalog(prev => prev.map(c => actualizados.find(a => a.id === c.id) || c));
            setPriceAdjust(null);
            notify(`${actualizados.length} precios ajustados (${pct > 0 ? '+' : ''}${pct}%).`);
        } catch (err) {
            console.error('Error ajustando precios:', err);
            notify('Error al ajustar precios', 'error');
        }
    };

    // --- LÓGICA DE IMPORTACIÓN INTELIGENTE ---
    const CATEGORY_MAP = {
        'examen': 'Examen', 'diagnóstico': 'Examen', 'diagnostico': 'Examen',
        'preventivo': 'Preventivo', 'limpieza': 'Preventivo', 'profilaxis': 'Preventivo', 'sellante': 'Preventivo',
        'cirugía': 'Cirugía', 'cirugia': 'Cirugía', 'extracción': 'Cirugía', 'extraccion': 'Cirugía',
        'endodoncia': 'Endodoncia', 'tratamiento de conducto': 'Endodoncia', 'pulpotomía': 'Endodoncia',
        'implante': 'Implantología', 'implantología': 'Implantología', 'implantologia': 'Implantología',
        'corona': 'Rehabilitación', 'prótesis': 'Rehabilitación', 'protesis': 'Rehabilitación', 'rehabilitación': 'Rehabilitación',
        'periodoncia': 'Periodoncia', 'raspado': 'Periodoncia', 'curetaje': 'Periodoncia',
        'ortodoncia': 'Ortodoncia', 'brackets': 'Ortodoncia', 'alineadores': 'Ortodoncia',
        'niño': 'Odontopediatría', 'pediátrico': 'Odontopediatría', 'odontopediatría': 'Odontopediatría',
    };

    const detectCategory = (name) => {
        const lower = name.toLowerCase();
        for (const [key, cat] of Object.entries(CATEGORY_MAP)) {
            if (lower.includes(key)) return cat;
        }
        return 'Otros';
    };

    const findCol = (headers, candidates) => {
        for (const c of candidates) {
            const idx = headers.findIndex(h => h?.toString().toLowerCase().includes(c.toLowerCase()));
            if (idx >= 0) return idx;
        }
        return -1;
    };

    const handleFileImport = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (evt) => {
            try {
                const wb = XLSX.read(evt.target.result, { type: 'binary' });
                const ws = wb.Sheets[wb.SheetNames[0]];
                const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
                if (rows.length < 2) { notify('El archivo no tiene datos.'); return; }

                const headers = rows[0].map(h => h?.toString() || '');
                const nameIdx  = findCol(headers, ['nombre', 'name', 'prestación', 'prestacion', 'tratamiento', 'descripción', 'descripcion', 'procedimiento']);
                const priceIdx = findCol(headers, ['precio', 'price', 'valor', 'value', 'monto', 'costo', 'tarifa']);
                const catIdx   = findCol(headers, ['categoría', 'categoria', 'category', 'tipo', 'especialidad']);

                if (nameIdx < 0 || priceIdx < 0) {
                    notify('No se encontraron columnas de Nombre o Precio. Revisa el archivo.');
                    return;
                }

                const items = [];
                const errors = [];
                for (let i = 1; i < rows.length; i++) {
                    const row = rows[i];
                    const name = row[nameIdx]?.toString().trim();
                    const rawPrice = row[priceIdx]?.toString().replace(/[$.,\s]/g, '').replace(/,/g, '');
                    const price = parseInt(rawPrice);

                    if (!name) continue;
                    if (isNaN(price) || price <= 0) {
                        errors.push(`Fila ${i + 1}: Precio inválido para "${name}"`);
                        continue;
                    }

                    const category = catIdx >= 0 ? (row[catIdx]?.toString().trim() || detectCategory(name)) : detectCategory(name);
                    items.push({ name, price, category: CATEGORY_MAP[category?.toLowerCase()] || category || 'Otros' });
                }

                // B6: resumen del import contra el arancel actual — cuántas filas
                // actualiza (misma clave natural), cuántas crea y cuántas filas
                // duplicadas del propio archivo se ignoran.
                const existentes = new Set(catalog.map(c => claveArancel(c.name, c.category)));
                const vistas = new Set();
                let actualizados = 0, nuevos = 0, duplicados = 0;
                for (const it of items) {
                    const k = claveArancel(it.name, it.category);
                    if (vistas.has(k)) { duplicados++; continue; }
                    vistas.add(k);
                    if (existentes.has(k)) actualizados++; else nuevos++;
                }

                setImportPreview({ items, errors, fileName: file.name, resumen: { actualizados, nuevos, duplicados } });
            } catch (err) {
                notify('Error al leer el archivo. Asegúrate de que sea Excel o CSV.');
            }
        };
        reader.readAsBinaryString(file);
        e.target.value = '';
    };

    // Bug 18: upsert por lotes de 500 (una fila por ítem, secuencial, tardaba
    // minutos y bloqueaba la UI en aranceles grandes).
    const upsertCatalogBatch = async (items) => {
        // Bug 18: upsert por lotes de 500 filas (antes: 1 fila por ítem en
        // secuencia, minutos de espera en aranceles grandes). La tabla catalog
        // es genérica (id/data/admin_email): el payload va en data.
        const CHUNK = 500;
        for (let i = 0; i < items.length; i += CHUNK) {
            const rows = items.slice(i, i + CHUNK).map(it => ({
                id: it.id,
                data: {
                    name: it.name, price: it.price, category: it.category,
                    // B6: updated_at vive dentro del JSONB (si alcanza); la tabla
                    // genérica no tiene columna para esto.
                    ...(it.updated_at ? { updated_at: it.updated_at } : {}),
                },
                admin_email: it.admin_email
            }));
            const { error } = await supabase.from('catalog').upsert(rows);
            if (error) throw error;
        }
    };

    const confirmImport = async () => {
        if (!importPreview?.items?.length) return;
        setImporting(true);
        try {
            // B6: upsert por clave natural nombre(normalizado)-categoría. Los
            // ítems que ya existen en el arancel se resuelven a SU id (la fila
            // se sobreescribe con el mismo id); solo los nuevos llevan id por
            // timestamp. Los duplicados dentro del propio archivo se ignoran.
            const existentes = new Map(catalog.map(c => [claveArancel(c.name, c.category), c]));
            const actualizados = [];
            const nuevos = [];
            const vistas = new Set();
            let duplicados = 0;
            const stamp = new Date().toISOString();

            for (const item of importPreview.items) {
                const k = claveArancel(item.name, item.category);
                if (vistas.has(k)) { duplicados++; continue; }
                vistas.add(k);
                const existente = existentes.get(k);
                if (existente) {
                    actualizados.push({
                        ...existente,
                        name: item.name,
                        price: Number(item.price),
                        category: item.category || existente.category || 'Otros',
                        updated_at: stamp,
                    });
                } else {
                    nuevos.push({
                        ...item,
                        price: Number(item.price),
                        id: Date.now().toString() + Math.random().toString(36).slice(2, 11),
                        admin_email: clinicOwner || session?.user?.email,
                    });
                }
            }

            await upsertCatalogBatch([...actualizados, ...nuevos]);
            setCatalog(prev => {
                const mapa = new Map(prev.map(c => [c.id, c]));
                actualizados.forEach(a => mapa.set(a.id, a));
                return [...mapa.values(), ...nuevos];
            });
            setImportPreview(null);
            notify(`Importación: ${actualizados.length} actualizados, ${nuevos.length} nuevos${duplicados ? `, ${duplicados} duplicados ignorados` : ''}.`);
        } catch (err) {
            console.error('Error importando catálogo:', err);
            notify('Error al importar el arancel', 'error');
        } finally {
            setImporting(false);
        }
    };

    const downloadTemplate = () => {
        const ws = XLSX.utils.aoa_to_sheet([
            ['Nombre del Tratamiento', 'Precio (CLP)', 'Categoría'],
            ['Examen Clínico Completo', 25000, 'Examen'],
            ['Profilaxis Dental', 35000, 'Preventivo'],
            ['Extracción Simple', 45000, 'Cirugía'],
            ['Endodoncia Unirradicular', 150000, 'Endodoncia'],
            ['Corona Zirconio', 350000, 'Rehabilitación'],
        ]);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Aranceles');
        XLSX.writeFile(wb, 'plantilla-aranceles-shiningcloud.xlsx');
    };

    const CATEGORIES = ['Todos', 'Examen', 'Preventivo', 'Cirugía', 'Endodoncia', 'Implantología', 'Rehabilitación', 'Periodoncia', 'Ortodoncia', 'Odontopediatría', 'Otros'];

    // Filtramos el catálogo según lo que escribas y la pestaña que elijas
    const filteredCatalog = catalog.filter(item => {
        const matchesSearch = item.name.toLowerCase().includes(searchTerm.toLowerCase());
        const itemCat = item.category || 'Otros';
        const matchesCategory = activeCategory === 'Todos' || itemCat === activeCategory;
        return matchesSearch && matchesCategory;
    });

    return (
        <div className="space-y-8 animate-in fade-in h-full flex flex-col pb-10">
            
            {/* --- ENCABEZADO BOUTIQUE --- */}
            <div className="flex flex-col md:flex-row justify-between md:items-end gap-6 pb-6 border-b border-[#D9D2C7]/50 shrink-0">
                <div>
                    <div className="flex items-center gap-2 mb-2">
                        <Library size={14} className="text-[#8A7F74]"/>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Gestión Comercial</p>
                    </div>
                    <h2 className="text-4xl font-black text-[#241F1B] tracking-tighter">Arancel de Prestaciones</h2>
                    <p className="text-xs font-bold text-[#5E554E] mt-1">{catalog.length} tratamiento{catalog.length !== 1 ? 's' : ''} registrado{catalog.length !== 1 ? 's' : ''}</p>
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                    {/* Botón Descargar Plantilla */}
                    <button
                        onClick={downloadTemplate}
                        className="flex items-center gap-2 px-4 py-3 bg-[#FBFAF8] border border-[#D9D2C7] text-[#5E554E] font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#D9D2C7]/30 transition-all"
                        title="Descargar plantilla Excel para importar aranceles"
                    >
                        <Download size={14}/> Plantilla Excel
                    </button>
                    {/* Botón Importar desde Excel */}
                    <button
                        onClick={() => fileInputRef.current?.click()}
                        className="flex items-center gap-2 px-4 py-3 bg-[#46523C]/10 border border-[#46523C]/30 text-[#46523C] font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#46523C]/20 transition-all"
                    >
                        <FileSpreadsheet size={14}/> Importar Excel
                    </button>
                    <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFileImport} />
                    {/* B6: ajuste masivo de precios por porcentaje */}
                    <button
                        onClick={() => setPriceAdjust({ percent: '', rounding: '0', scope: 'todos' })}
                        disabled={catalog.length === 0}
                        className="flex items-center gap-2 px-4 py-3 bg-[#D3A9A0]/15 border border-[#D3A9A0]/40 text-[#241F1B] font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#D3A9A0]/25 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                        title="Aumentar o rebajar precios por porcentaje"
                    >
                        <Percent size={14}/> Ajustar Precios %
                    </button>
                    {/* Botón Nuevo Tratamiento */}
                    <button 
                        onClick={() => { setNewCatalogItem({name:'', price:'', category:'Examen', id:null}); setModal('catalogItem'); }}
                        className="flex items-center gap-2 px-6 py-3.5 bg-[#241F1B] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-all shadow-lg shadow-[#241F1B]/20 hover:-translate-y-0.5"
                    >
                        <Plus size={16}/> Nuevo Tratamiento
                    </button>
                </div>
            </div>

            {/* --- MODAL DE PREVISUALIZACIÓN DE IMPORTACIÓN --- */}
            {importPreview && (
                <div className="fixed inset-0 z-[200] bg-[#241F1B]/60 backdrop-blur-md flex items-center justify-center p-4">
                    <div className="bg-white rounded-[3px] w-full max-w-2xl max-h-[85vh] flex flex-col shadow-pop">
                        {/* Header */}
                        <div className="flex justify-between items-start p-6 border-b border-[#D9D2C7]/50">
                            <div>
                                <div className="flex items-center gap-2 mb-1">
                                    <FileSpreadsheet size={18} className="text-[#46523C]" />
                                    <h3 className="text-xl font-black text-[#241F1B]">Vista Previa de Importación</h3>
                                </div>
                                <p className="text-xs font-bold text-[#5E554E]">{importPreview.fileName} · {importPreview.items.length} tratamientos detectados</p>
                            </div>
                            <button onClick={() => setImportPreview(null)} className="p-2 rounded-[3px] text-[#5E554E] hover:text-[#241F1B] hover:bg-[#FBFAF8] transition-all"><X size={18}/></button>
                        </div>
                        {/* B6: resumen del impacto ANTES de confirmar */}
                        {importPreview.resumen && (
                            <div className="mx-6 mt-4 flex flex-wrap items-center gap-2">
                                <span className="px-3 py-1.5 rounded-[3px] bg-[#46523C]/10 border border-[#46523C]/30 text-[11px] font-black uppercase tracking-widest text-[#46523C]">{importPreview.resumen.actualizados} actualizados</span>
                                <span className="px-3 py-1.5 rounded-[3px] bg-[#241F1B]/5 border border-[#D9D2C7] text-[11px] font-black uppercase tracking-widest text-[#241F1B]">{importPreview.resumen.nuevos} nuevos</span>
                                <span className="px-3 py-1.5 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] text-[11px] font-black uppercase tracking-widest text-[#5E554E]">{importPreview.resumen.duplicados} duplicados ignorados</span>
                            </div>
                        )}
                        {/* Errores */}
                        {importPreview.errors.length > 0 && (
                            <div className="mx-6 mt-4 p-3 bg-[#D9A86C]/10 border border-[#D9A86C]/35 rounded-[3px]">
                                <div className="flex items-center gap-2 mb-1">
                                    <AlertCircle size={14} className="text-[#9A6E2C]" />
                                    <span className="text-[11px] font-black uppercase tracking-widest text-[#9A6E2C]">{importPreview.errors.length} filas omitidas</span>
                                </div>
                                {importPreview.errors.slice(0, 3).map((e, i) => <p key={i} className="text-[11px] font-bold text-[#9A6E2C]">{e}</p>)}
                            </div>
                        )}
                        {/* Lista de items */}
                        <div className="flex-1 overflow-y-auto custom-scrollbar p-6 space-y-2">
                            {importPreview.items.map((item, i) => (
                                <div key={i} className="flex items-center justify-between p-3 bg-[#FBFAF8] rounded-[3px] border border-[#D9D2C7]/50">
                                    <div className="flex items-center gap-3">
                                        <CheckCircle size={14} className="text-[#46523C] shrink-0" />
                                        <div>
                                            <p className="text-sm font-bold text-[#241F1B]">{item.name}</p>
                                            <span className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] bg-white px-2 py-0.5 rounded-[3px] border border-[#D9D2C7]/40">{item.category}</span>
                                        </div>
                                    </div>
                                    <span className="font-black text-[#46523C] text-base">${Number(item.price).toLocaleString()}</span>
                                </div>
                            ))}
                        </div>
                        {/* Acciones */}
                        <div className="p-6 border-t border-[#D9D2C7]/50 flex gap-3">
                            <button onClick={() => setImportPreview(null)} className="flex-1 py-3 border border-[#D9D2C7] rounded-[3px] font-black text-sm text-[#241F1B] hover:bg-[#FBFAF8] transition-colors">Cancelar</button>
                            <button
                                onClick={confirmImport}
                                disabled={importing}
                                className="flex-1 py-3 bg-[#46523C] text-white font-black text-sm rounded-[3px] hover:bg-[#36402F] transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                            >
                                {importing ? 'Importando...' : <><Upload size={16}/> Confirmar Importación ({importPreview.items.length} ítems)</>}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* --- MODAL AJUSTE DE PRECIOS % (B6) --- */}
            {priceAdjust && (() => {
                const pct = parseFloat(priceAdjust.percent);
                const pctValido = !isNaN(pct) && pct !== 0;
                const step = Number(priceAdjust.rounding) || 0;
                const afectados = catalog.filter(c => priceAdjust.scope === 'todos' || (c.category || 'Otros') === priceAdjust.scope);
                const ejemplos = pctValido ? afectados.slice(0, 3) : [];
                const categorias = [...new Set(catalog.map(c => c.category || 'Otros'))];
                return (
                <div className="fixed inset-0 z-[200] bg-[#241F1B]/60 backdrop-blur-md flex items-center justify-center p-4">
                    <div className="bg-white rounded-[3px] w-full max-w-md shadow-pop">
                        {/* Header */}
                        <div className="flex justify-between items-start p-6 border-b border-[#D9D2C7]/50">
                            <div>
                                <div className="flex items-center gap-2 mb-1">
                                    <Percent size={18} className="text-[#46523C]" />
                                    <h3 className="text-xl font-black text-[#241F1B]">Ajustar Precios %</h3>
                                </div>
                                <p className="text-xs font-bold text-[#5E554E]">Aumento o rebaja masiva del arancel</p>
                            </div>
                            <button onClick={() => setPriceAdjust(null)} className="p-2 rounded-[3px] text-[#5E554E] hover:text-[#241F1B] hover:bg-[#FBFAF8] transition-all"><X size={18}/></button>
                        </div>

                        <div className="p-6 space-y-5">
                            {/* Porcentaje con signo */}
                            <div>
                                <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-2 block">Porcentaje de ajuste</label>
                                <div className="relative">
                                    <input
                                        type="number"
                                        step="any"
                                        placeholder="Ej: 5 o -10"
                                        value={priceAdjust.percent}
                                        onChange={e => setPriceAdjust({ ...priceAdjust, percent: e.target.value })}
                                        className="w-full p-4 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-black text-xl text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors"
                                    />
                                </div>
                                <p className="text-[11px] font-bold text-[#5E554E] mt-1.5">Positivo sube precios, negativo los rebaja.</p>
                            </div>

                            {/* Redondeo opcional */}
                            <div>
                                <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-2 block">Redondeo</label>
                                <select
                                    value={priceAdjust.rounding}
                                    onChange={e => setPriceAdjust({ ...priceAdjust, rounding: e.target.value })}
                                    className="w-full p-4 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] transition-colors appearance-none cursor-pointer"
                                >
                                    <option value="0">Sin redondeo</option>
                                    <option value="10">Al múltiplo de $10</option>
                                    <option value="50">Al múltiplo de $50</option>
                                    <option value="100">Al múltiplo de $100</option>
                                </select>
                            </div>

                            {/* Alcance: todo el arancel o una categoría */}
                            <div>
                                <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-2 block">Alcance</label>
                                <select
                                    value={priceAdjust.scope}
                                    onChange={e => setPriceAdjust({ ...priceAdjust, scope: e.target.value })}
                                    className="w-full p-4 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] transition-colors appearance-none cursor-pointer"
                                >
                                    <option value="todos">Todo el arancel ({catalog.length} ítems)</option>
                                    {categorias.map(cat => (
                                        <option key={cat} value={cat}>{cat} ({catalog.filter(c => (c.category || 'Otros') === cat).length} ítems)</option>
                                    ))}
                                </select>
                            </div>

                            {/* B6: PREVIEW de 3 ejemplos antes de confirmar */}
                            <div className="p-4 bg-[#FBFAF8] border border-[#D9D2C7]/60 rounded-[3px]">
                                <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-2 flex items-center gap-1.5"><CheckCircle size={12} className="text-[#46523C]"/> Vista previa · {afectados.length} ítems afectados</p>
                                {pctValido ? ejemplos.map(item => (
                                    <div key={item.id} className="flex items-center justify-between py-1.5 text-sm">
                                        <span className="font-bold text-[#241F1B] truncate pr-3">{item.name}</span>
                                        <span className="font-black text-[#46523C] whitespace-nowrap">${Number(item.price).toLocaleString()} <span className="text-[#8A7F74]">→</span> ${calcularAjuste(item.price, pct, step).toLocaleString()}</span>
                                    </div>
                                )) : (
                                    <p className="text-[11px] font-bold text-[#5E554E]">Ingresa un porcentaje para ver ejemplos.</p>
                                )}
                            </div>
                        </div>

                        {/* Acciones */}
                        <div className="p-6 border-t border-[#D9D2C7]/50 flex gap-3">
                            <button onClick={() => setPriceAdjust(null)} className="flex-1 py-3 border border-[#D9D2C7] rounded-[3px] font-black text-sm text-[#241F1B] hover:bg-[#FBFAF8] transition-colors">Cancelar</button>
                            <button
                                onClick={confirmPriceAdjust}
                                disabled={!pctValido || afectados.length === 0}
                                className="flex-1 py-3 bg-[#46523C] text-white font-black text-sm rounded-[3px] hover:bg-[#36402F] transition-colors disabled:opacity-50"
                            >
                                Aplicar ajuste ({pctValido ? afectados.length : 0} precios)
                            </button>
                        </div>
                    </div>
                </div>
                );
            })()}

            {/* --- CONTROLES DE BÚSQUEDA Y FILTROS --- */}
            {showConfirmDeleteModal && itemToDelete && (
                <ConfirmModal
                    title="Eliminar Tratamiento"
                    message={`¿Estás seguro de que quieres eliminar "${itemToDelete.name}"? Esta acción no se puede deshacer.`}
                    onConfirm={async () => {
                        try {
                            const { error } = await supabase
                                .from("catalog")
                                .update({ deleted_at: new Date().toISOString() })
                                .eq("id", itemToDelete.id)
                                .eq("admin_email", clinicOwner || session?.user?.email);
                            if (error) throw error;
                            setCatalog(catalog.filter(c => c.id !== itemToDelete.id));
                            notify("Tratamiento eliminado");
                        } catch (err) {
                              console.error("Error eliminando de catalog:", err.message);
                            notify("Error al eliminar el tratamiento");
                        } finally {
                            setShowConfirmDeleteModal(false);
                            setItemToDelete(null);
                        }
                    }}
                    onCancel={() => { setShowConfirmDeleteModal(false); setItemToDelete(null); }}
                    danger={true}
                />
            )}

            {/* --- CONTROLES DE BÚSQUEDA Y FILTROS --- */}
            {catalog.length > 0 && (
                <div className="space-y-4 shrink-0">
                    <div className="relative">
                        <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-[#8A7F74]" size={20}/>
                        <input 
                            type="text" 
                            placeholder="Buscar tratamiento por nombre..." 
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full p-4 pl-14 rounded-[3px] bg-white border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors shadow-sm"
                        />
                    </div>
                    
                    <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2">
                        {CATEGORIES.map(cat => (
                            <button 
                                key={cat}
                                onClick={() => setActiveCategory(cat)}
                                className={`px-5 py-2.5 rounded-[3px] text-[11px] font-black uppercase tracking-widest whitespace-nowrap transition-all shadow-sm border ${
                                    activeCategory === cat 
                                    ? 'bg-[#46523C] text-white border-[#46523C]' 
                                    : 'bg-[#FBFAF8] text-[#5E554E] border-[#D9D2C7]/60 hover:border-[#8A7F74] hover:text-[#241F1B]'
                                }`}
                            >
                                {cat}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* --- LISTA DE TRATAMIENTOS --- */}
            <div className="flex-1 overflow-y-auto custom-scrollbar pr-2">
                {catalog.length === 0 ? (
                    <div className="p-12 border border-dashed border-[#D9D2C7] bg-[#FBFAF8]/50 rounded-[3px] text-center flex flex-col items-center gap-5 mt-4">
                        <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center shadow-sm border border-[#D9D2C7]/50 text-[#D3A9A0]">
                            <Library size={32} strokeWidth={1.5}/>
                        </div>
                        <div>
                            <h3 className="font-black text-[#241F1B] text-2xl tracking-tight">Tu arancel está vacío</h3>
                            <p className="text-sm text-[#5E554E] mt-2 font-bold max-w-md mx-auto leading-relaxed">
                                No pierdas tiempo escribiendo desde cero. Carga un arancel base referencial y luego ajusta los precios a la realidad de tu clínica.
                            </p>
                        </div>
                        <button 
                            onClick={async () => {
                                notify("Cargando arancel referencial...");
                                try {
                                    const newItems = [];
                                    for (const item of DEFAULT_CATALOG) {
                                        const id = Date.now().toString() + Math.random().toString(36).substr(2, 9);
                                        const fullItem = { ...item, category: item.category || 'Otros', id, admin_email: clinicOwner || session?.user?.email };
                                        newItems.push(fullItem);
                                    }
                                    await upsertCatalogBatch(newItems);
                                    setCatalog(newItems);
                                    notify("¡Arancel base cargado con éxito!");
                                } catch (err) {
                                    console.error('Error cargando arancel:', err);
                                    notify('Error al cargar el arancel referencial', 'error');
                                }
                            }}
                            className="mt-4 flex items-center gap-2 px-6 py-3.5 bg-[#46523C] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#36402F] transition-all shadow-md"
                        >
                            <Plus size={16} /> Cargar Arancel Referencial (51 Ítems)
                        </button>
                    </div>
                ) : filteredCatalog.length === 0 ? (
                    <div className="text-center py-20">
                        <p className="text-lg font-bold text-[#8A7F74]">No se encontraron tratamientos.</p>
                        <p className="text-xs font-medium text-[#5E554E] mt-2">Intenta con otra palabra clave o cambia de categoría.</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                        {filteredCatalog.sort((a,b)=>a.name.localeCompare(b.name)).map(item => (
                            <div key={item.id} className="group flex justify-between items-center p-5 bg-white rounded-[3px] border border-[#D9D2C7]/50 hover:border-[#8A7F74] hover:shadow-md transition-all">
                                <div className="flex-1 pr-4">
                                    <h4 className="font-black text-[#241F1B] text-sm md:text-base leading-tight group-hover:text-[#46523C] transition-colors">{item.name}</h4>
                                    <div className="flex items-center gap-1.5 mt-2">
                                        <Tag size={12} className="text-[#D3A9A0]"/>
                                        <span className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] bg-[#FBFAF8] px-2 py-0.5 rounded-[3px] border border-[#D9D2C7]/40">
                                            {item.category || 'Otros'}
                                        </span>
                                    </div>
                                </div>
                                <div className="flex items-center gap-5">
                                    <div className="text-right">
                                        <span className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] block mb-0.5">Valor</span>
                                        <span className="font-black text-[#46523C] text-lg tracking-tighter">${Number(item.price).toLocaleString()}</span>
                                    </div>
                                    <div className="flex items-center gap-1 border-l border-[#D9D2C7]/50 pl-4">
                                        <button 
                                            onClick={() => { setNewCatalogItem({ ...item, category: item.category || 'Otros' }); setModal('catalogItem'); }} 
                                            className="p-2.5 rounded-[3px] text-[#5E554E] hover:text-[#241F1B] hover:bg-[#FBFAF8] transition-all"
                                            title="Editar"
                                        >
                                            <Edit3 size={18}/>
                                        </button>
                                        <button
                                            onClick={() => { setItemToDelete(item); setShowConfirmDeleteModal(true); }}
                                            className="p-2.5 rounded-[3px] text-[#5E554E] hover:text-red-500 hover:bg-red-50 transition-all"
                                            title="Eliminar"
                                        >
                                            <Trash2 size={18}/>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}