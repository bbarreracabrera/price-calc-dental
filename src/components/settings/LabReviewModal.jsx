import React, { useEffect, useState } from 'react';
import { supabase } from '../../supabase';
import { X, Star, Loader2, Save, MessageSquare, FlaskConical } from 'lucide-react';

/**
 * Tanda 3 Shining Cloud Labs — Evaluar laboratorio (T3-3, lado clínica)
 * ====================================================================
 * Modal boutique con 5 estrellas clicables + comentario opcional +
 * categorías (calidad, puntualidad, comunicación). Guard: solo se abre
 * desde un enlace 'activa' (FindLabsSection) y RLS lo refuerza
 * server-side (política INSERT con EXISTS contra clinic_labs).
 *
 * Upsert manual sobre el índice UNIQUE parcial (admin_email,
 * lab_admin_email) WHERE deleted_at IS NULL: si la clínica ya evaluó,
 * se carga su reseña previa editable y el guardado es un UPDATE
 * (re-evaluar reemplaza); PostgREST no puede expresar ON CONFLICT con
 * índices parciales, por eso check-then-write.
 */
const CATEGORIAS = [
    { id: 'calidad', label: 'Calidad' },
    { id: 'puntualidad', label: 'Puntualidad' },
    { id: 'comunicacion', label: 'Comunicación' },
];

export default function LabReviewModal({ lab, linkEstado, clinicEmail, notify, onClose }) {
    // loading parte en false si no hay nada que cargar (evita setState
    // síncrono en el effect; regla react-hooks/set-state-in-effect).
    const [loading, setLoading] = useState(Boolean(clinicEmail && lab?.admin_email));
    const [existing, setExisting] = useState(null);
    const [rating, setRating] = useState(0);
    const [hover, setHover] = useState(0);
    const [comentario, setComentario] = useState('');
    const [categorias, setCategorias] = useState([]);
    const [saving, setSaving] = useState(false);

    // Cargar la reseña previa de esta clínica para este lab (editable)
    useEffect(() => {
        if (!clinicEmail || !lab?.admin_email) return;
        let mounted = true;
        supabase
            .from('lab_reviews')
            .select('id, rating, comentario, data, created_at, updated_at')
            .eq('admin_email', clinicEmail)
            .eq('lab_admin_email', lab.admin_email)
            .is('deleted_at', null)
            .maybeSingle()
            .then(({ data }) => {
                if (!mounted) return;
                if (data) {
                    setExisting(data);
                    setRating(data.rating || 0);
                    setComentario(data.comentario || '');
                    setCategorias(Array.isArray(data.data?.categorias) ? data.data.categorias : []);
                }
                setLoading(false);
            });
        return () => { mounted = false; };
    }, [clinicEmail, lab?.admin_email]);

    const toggleCategoria = (id) => {
        setCategorias(prev => prev.includes(id) ? prev.filter(c => c !== id) : [...prev, id]);
    };

    const guardar = async () => {
        if (linkEstado !== 'activa') {
            notify('Solo puedes evaluar laboratorios con enlace activo', 'error');
            return;
        }
        if (!rating) {
            notify('Selecciona de 1 a 5 estrellas', 'error');
            return;
        }
        setSaving(true);
        const payload = {
            rating,
            comentario: comentario.trim() || null,
            data: { ...(existing?.data || {}), categorias },
        };
        const { error } = existing
            ? await supabase
                .from('lab_reviews')
                .update(payload)
                .eq('id', existing.id)
            : await supabase
                .from('lab_reviews')
                .insert({
                    id: `rev_${Date.now()}`,
                    admin_email: clinicEmail,
                    lab_admin_email: lab.admin_email,
                    ...payload,
                });
        setSaving(false);
        if (error) {
            console.error('[LabReview] error guardando evaluación:', error.message);
            notify('No se pudo guardar la evaluación: ' + error.message, 'error');
            return;
        }
        notify(existing ? 'Evaluación actualizada' : `Evaluación enviada a ${lab.data?.name || lab.admin_email}`);
        onClose();
    };

    return (
        <div className="fixed inset-0 z-[150] bg-[#241F1B]/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200" onClick={onClose}>
            <div
                className="w-full max-w-lg bg-white border border-[#D9D2C7]/50 rounded-[3px] shadow-2xl p-7 animate-in zoom-in-95 duration-200 overflow-y-auto max-h-[90vh] custom-scrollbar"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex justify-between items-center mb-5 pb-4 border-b border-[#D9D2C7]/50">
                    <div>
                        <h3 className="font-black text-xl text-[#241F1B] tracking-tight flex items-center gap-2">
                            <Star className="text-[#D3A9A0] fill-[#D3A9A0]" size={20} />
                            Evaluar laboratorio
                        </h3>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mt-1 truncate flex items-center gap-1.5">
                            <FlaskConical size={12} /> {lab?.data?.name || lab?.admin_email}
                        </p>
                    </div>
                    <button onClick={onClose} className="p-2 text-[#5E554E] hover:bg-[#FBFAF8] hover:text-[#241F1B] rounded-[3px] transition-all">
                        <X size={18} />
                    </button>
                </div>

                {loading ? (
                    <div className="py-10 flex justify-center"><Loader2 size={22} className="animate-spin text-[#8A7F74]" /></div>
                ) : linkEstado !== 'activa' ? (
                    <div className="py-8 text-center">
                        <p className="text-sm font-bold text-[#5E554E]">Solo puedes evaluar laboratorios con enlace activo.</p>
                    </div>
                ) : (
                    <div className="space-y-5">
                        {existing && (
                            <p className="text-[11px] font-bold text-[#9A6E2C] bg-[#D9A86C]/10 border border-[#D9A86C]/25 rounded-[3px] px-3 py-2">
                                Ya evaluaste este laboratorio{existing.updated_at ? ` el ${new Date(existing.updated_at).toLocaleDateString('es-CL')}` : ''}. Tu evaluación es editable: al guardar se reemplaza la anterior.
                            </p>
                        )}

                        {/* Estrellas clicables */}
                        <div>
                            <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-1 mb-2 block">Tu evaluación *</label>
                            <div className="flex items-center gap-1.5" onMouseLeave={() => setHover(0)}>
                                {[1, 2, 3, 4, 5].map(i => (
                                    <button
                                        key={i}
                                        type="button"
                                        onMouseEnter={() => setHover(i)}
                                        onClick={() => setRating(i)}
                                        className="p-1 transition-transform hover:scale-110"
                                        title={`${i} estrella${i === 1 ? '' : 's'}`}
                                    >
                                        <Star
                                            size={30}
                                            strokeWidth={1.5}
                                            className={(hover || rating) >= i
                                                ? 'text-[#D9A86C] fill-[#D9A86C]'
                                                : 'text-[#D9D2C7] fill-[#D9D2C7] hover:text-[#D9A86C]/60'}
                                        />
                                    </button>
                                ))}
                                {rating > 0 && (
                                    <span className="ml-2 text-sm font-black text-[#241F1B]">{rating}/5</span>
                                )}
                            </div>
                        </div>

                        {/* Categorías */}
                        <div>
                            <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-1 mb-2 block">¿Qué destacar? (opcional)</label>
                            <div className="flex flex-wrap gap-2">
                                {CATEGORIAS.map(c => {
                                    const on = categorias.includes(c.id);
                                    return (
                                        <button
                                            key={c.id}
                                            type="button"
                                            onClick={() => toggleCategoria(c.id)}
                                            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-[3px] border text-xs font-bold transition-all ${on ? 'bg-[#241F1B] text-white border-[#241F1B]' : 'bg-[#FBFAF8] text-[#5E554E] border-[#D9D2C7] hover:border-[#8A7F74]'}`}
                                        >
                                            <Star size={12} className={on ? 'fill-white' : ''} /> {c.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Comentario */}
                        <div>
                            <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-1 mb-2 block">Comentario (opcional)</label>
                            <textarea
                                className="w-full p-3.5 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] text-sm focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors resize-none h-24"
                                placeholder="Ej: Excelente ajuste de la corona, entregaron un día antes…"
                                value={comentario}
                                onChange={e => setComentario(e.target.value)}
                                maxLength={600}
                            />
                            <p className="text-[10px] text-[#8A7F74] font-bold mt-1 flex items-center gap-1">
                                <MessageSquare size={11} /> Visible en la Reputación del laboratorio (sin datos de pacientes).
                            </p>
                        </div>

                        <div className="flex gap-3 pt-2">
                            <button
                                onClick={onClose}
                                className="px-5 py-3 rounded-[3px] font-black text-[11px] uppercase tracking-widest text-[#5E554E] bg-[#FBFAF8] border border-[#D9D2C7] hover:text-[#241F1B] transition-colors"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={guardar}
                                disabled={saving || !rating}
                                className="flex-1 py-3 rounded-[3px] font-black text-[11px] uppercase tracking-widest text-white bg-[#241F1B] hover:bg-black shadow-md shadow-[#241F1B]/15 transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
                            >
                                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                {existing ? 'Actualizar evaluación' : 'Enviar evaluación'}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
