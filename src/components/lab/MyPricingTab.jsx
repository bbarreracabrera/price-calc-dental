import React, { useState } from 'react';
import { Plus, Edit2, Trash2, X, Save, Search } from 'lucide-react';
import { supabase } from '../../supabase';
import { ConfirmModal } from '../UIComponents';

const CATEGORIES = [
    { id: 'coronas',            label: 'Coronas y Carillas' },
    { id: 'puentes',            label: 'Puentes' },
    { id: 'protesis_removible', label: 'Prótesis Removible' },
    { id: 'protesis_fija',      label: 'Prótesis Fija' },
    { id: 'protesis_inmediata', label: 'Prótesis Inmediata' },
    { id: 'ortodoncia',         label: 'Ortodoncia' },
    { id: 'implantes',          label: 'Implantes' },
    { id: 'otros',              label: 'Otros' },
];

export default function MyPricingTab({ pricing, refreshPricing, notify, session }) {
    const [searchTerm, setSearchTerm] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('all');
    const [showModal, setShowModal] = useState(false);
    const [editingItem, setEditingItem] = useState(null);
    const [confirmModal, setConfirmModal] = useState(null); // { title, message, onConfirm }

    const filteredPricing = pricing.filter(item => {
        const d = item.data || {};
        const matchesSearch = !searchTerm ||
            d.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
            d.description?.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesCategory = categoryFilter === 'all' || d.category === categoryFilter;
        return matchesSearch && matchesCategory;
    });

    const handleSave = async (formData) => {
        try {
            const isEdit = !!editingItem;
            const id = isEdit
                ? editingItem.id
                : `price_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

            const record = {
                id,
                lab_email: session.user.email,
                data: {
                    name: formData.name.trim(),
                    category: formData.category,
                    price: parseInt(formData.price) || 0,
                    estimated_days: parseInt(formData.estimated_days) || 0,
                    description: formData.description?.trim() || '',
                },
                updated_at: new Date().toISOString(),
            };

            if (isEdit) {
                const { error } = await supabase
                    .from('lab_pricing')
                    .update({ data: record.data, updated_at: record.updated_at })
                    .eq('id', id);
                if (error) throw error;
                notify('Servicio actualizado');
            } else {
                const { error } = await supabase.from('lab_pricing').insert([record]);
                if (error) throw error;
                notify('Servicio agregado al arancel');
            }

            setShowModal(false);
            setEditingItem(null);
            refreshPricing();
        } catch (e) {
            console.error(e);
            notify('Error al guardar servicio: ' + e.message);
        }
    };

    const handleDelete = async (item) => {
        setConfirmModal({
            title: 'Eliminar Servicio',
            message: `¿Deseas eliminar "${item.data?.name}" del arancel?`,
            onConfirm: async () => {
                try {
                    const { error } = await supabase
                        .from('lab_pricing')
                        .update({ deleted_at: new Date().toISOString() })
                        .eq('id', item.id);
                    if (error) throw error;
                    notify('Servicio eliminado');
                    refreshPricing();
                    setConfirmModal(null);
                } catch (e) {
                    notify('Error al eliminar: ' + e.message);
                    setConfirmModal(null);
                }
            }
        });
    };

    const openAdd = () => { setEditingItem(null); setShowModal(true); };
    const openEdit = (item) => { setEditingItem(item); setShowModal(true); };

    return (
        <div className="space-y-4">
            {/* Toolbar */}
            <div className="flex flex-col md:flex-row gap-3">
                <div className="flex-1 relative">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5E554E]" />
                    <input
                        type="text"
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        placeholder="Buscar servicio..."
                        className="w-full pl-9 pr-3 py-3 border border-[#D9D2C7] rounded-[3px] bg-[#FBFAF8] text-[#241F1B] font-medium text-sm focus:outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10"
                    />
                </div>
                <select
                    value={categoryFilter}
                    onChange={e => setCategoryFilter(e.target.value)}
                    className="px-3 py-3 border border-[#D9D2C7] rounded-[3px] bg-[#FBFAF8] text-[#241F1B] font-medium text-sm focus:outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10"
                >
                    <option value="all">Todas las categorías</option>
                    {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
                <button
                    onClick={openAdd}
                    className="flex items-center gap-2 px-4 py-2.5 bg-[#241F1B] text-white rounded-[3px] font-bold text-sm hover:bg-[#1a1512] transition-colors"
                >
                    <Plus size={16} /> Agregar servicio
                </button>
            </div>

            {/* Empty state */}
            {pricing.length === 0 && (
                <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-12 text-center">
                    <div className="w-16 h-16 bg-[#FBFAF8] rounded-md border border-[#D9D2C7] flex items-center justify-center text-[#5F7A61] mx-auto mb-4">
                        <Plus size={32} />
                    </div>
                    <h3 className="font-black text-[#241F1B] text-lg mb-2">Tu arancel está vacío</h3>
                    <p className="text-sm text-[#5E554E] mb-6 max-w-md mx-auto leading-relaxed">
                        Agrega los servicios que ofrece tu laboratorio con sus precios.
                        Las clínicas conectadas verán esta información al asignarte trabajos.
                    </p>
                    <button
                        onClick={openAdd}
                        className="px-6 py-3 bg-[#241F1B] text-white rounded-[3px] font-bold text-sm hover:bg-[#1a1512] transition-colors"
                    >
                        Agregar primer servicio
                    </button>
                </div>
            )}

            {/* Servicios agrupados por categoría */}
            {pricing.length > 0 && (
                <div className="space-y-6">
                    {CATEGORIES.map(cat => {
                        const items = filteredPricing.filter(p => p.data?.category === cat.id);
                        if (items.length === 0) return null;
                        return (
                            <div key={cat.id}>
                                <h3 className="text-[11px] uppercase tracking-widest text-[#5E554E] font-black mb-3 ml-1">
                                    {cat.label} <span className="text-[#D9D2C7]">({items.length})</span>
                                </h3>
                                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
                                    {items.map(item => (
                                        <ServiceCard
                                            key={item.id}
                                            item={item}
                                            onEdit={() => openEdit(item)}
                                            onDelete={() => handleDelete(item)}
                                        />
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Modal agregar/editar */}
            {showModal && (
                <PricingModal
                    item={editingItem}
                    onSave={handleSave}
                    notify={notify}
                    onClose={() => { setShowModal(false); setEditingItem(null); }}
                />
            )}

            {/* Modal de confirmación */}
            {confirmModal && (
                <ConfirmModal
                    title={confirmModal.title}
                    message={confirmModal.message}
                    onConfirm={confirmModal.onConfirm}
                    onCancel={() => setConfirmModal(null)}
                />
            )}
        </div>
    );
}

function ServiceCard({ item, onEdit, onDelete }) {
    const d = item.data || {};
    const formatPrice = (n) => new Intl.NumberFormat('es-CL').format(n || 0);

    return (
        <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-4 hover:shadow-sm transition-shadow">
            <div className="flex items-start justify-between gap-2 mb-3">
                <h4 className="font-bold text-[#241F1B] flex-1 leading-tight">{d.name}</h4>
                <div className="flex gap-0.5 shrink-0">
                    <button onClick={onEdit} className="p-1.5 text-[#5E554E] hover:text-[#241F1B] rounded-[3px] hover:bg-[#FBFAF8] transition-colors" title="Editar">
                        <Edit2 size={13} />
                    </button>
                    <button onClick={onDelete} className="p-1.5 text-[#5E554E] hover:text-red-500 rounded-[3px] hover:bg-red-50 transition-colors" title="Eliminar">
                        <Trash2 size={13} />
                    </button>
                </div>
            </div>
            <p className="text-2xl font-black text-[#46523C]">
                ${formatPrice(d.price)}
                <span className="text-xs font-normal text-[#5E554E] ml-1">CLP</span>
            </p>
            {d.estimated_days > 0 && (
                <p className="text-xs text-[#5E554E] mt-1.5">~{d.estimated_days} días de elaboración</p>
            )}
            {d.description && (
                <p className="text-xs text-[#8A7F74] mt-2 leading-relaxed line-clamp-2">{d.description}</p>
            )}
        </div>
    );
}

function PricingModal({ item, onSave, onClose, notify }) {
    const [form, setForm] = useState({
        name:           item?.data?.name           || '',
        category:       item?.data?.category       || 'coronas',
        price:          item?.data?.price          || '',
        estimated_days: item?.data?.estimated_days || '',
        description:    item?.data?.description    || '',
    });

    const set = (key, val) => setForm(f => ({ ...f, [key]: val }));

    const handleSubmit = () => {
        if (!form.name.trim())                       { notify('El nombre es obligatorio', 'error'); return; }
        if (!form.price || parseInt(form.price) <= 0) { notify('Ingresa un precio válido', 'error'); return; }
        onSave(form);
    };

    const inputClass = "w-full px-3 py-3 border border-[#D9D2C7] rounded-[3px] bg-[#FBFAF8] text-[#241F1B] font-medium text-sm focus:outline-none focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors";

    return (
        <div className="fixed inset-0 bg-[#241F1B]/80 z-[200] backdrop-blur-md flex items-center justify-center p-4">
            <div className="bg-white rounded-[3px] max-w-md w-full p-6 shadow-2xl">
                <div className="flex items-center justify-between mb-5">
                    <h2 className="text-xl font-black text-[#241F1B]">
                        {item ? 'Editar servicio' : 'Nuevo servicio'}
                    </h2>
                    <button onClick={onClose} className="p-1.5 text-[#5E554E] hover:text-[#241F1B] rounded-[3px] hover:bg-[#FBFAF8] transition-colors">
                        <X size={20} />
                    </button>
                </div>

                <div className="space-y-3">
                    <Field label="Nombre del servicio">
                        <input type="text" value={form.name} onChange={e => set('name', e.target.value)} placeholder="Ej: Corona de Disilicato de Litio" className={inputClass} />
                    </Field>
                    <Field label="Categoría">
                        <select value={form.category} onChange={e => set('category', e.target.value)} className={inputClass}>
                            {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                        </select>
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Precio (CLP)">
                            <input type="number" value={form.price} onChange={e => set('price', e.target.value)} placeholder="80000" className={inputClass} />
                        </Field>
                        <Field label="Días elaboración">
                            <input type="number" value={form.estimated_days} onChange={e => set('estimated_days', e.target.value)} placeholder="7" className={inputClass} />
                        </Field>
                    </div>
                    <Field label="Descripción (opcional)">
                        <textarea value={form.description} onChange={e => set('description', e.target.value)} rows={3} placeholder="Detalles adicionales del servicio..." className={`${inputClass} resize-none`} />
                    </Field>
                </div>

                <div className="flex gap-3 mt-6">
                    <button onClick={onClose} className="flex-1 py-2.5 border border-[#D9D2C7] text-[#241F1B] font-bold rounded-[3px] hover:bg-[#FBFAF8] transition-colors text-sm">
                        Cancelar
                    </button>
                    <button onClick={handleSubmit} className="flex-1 py-2.5 bg-[#241F1B] text-white font-bold rounded-[3px] hover:bg-[#1a1512] transition-colors text-sm flex items-center justify-center gap-2">
                        <Save size={14} /> Guardar
                    </button>
                </div>
            </div>
        </div>
    );
}

function Field({ label, children }) {
    return (
        <div>
            <label className="block text-[11px] font-black uppercase tracking-widest text-[#5E554E] mb-1.5">{label}</label>
            {children}
        </div>
    );
}
