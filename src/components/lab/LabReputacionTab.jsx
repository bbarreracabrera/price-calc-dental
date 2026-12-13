import React, { useEffect, useState } from 'react';
import { Star, Building2, Loader2, MessageSquare } from 'lucide-react';
import StarRating from '../StarRating';

/**
 * Tanda 3 Shining Cloud Labs — Reputación del laboratorio (T3-4)
 * ==============================================================
 * Tab de LabShell: promedio grande, distribución por estrella (5 barras
 * horizontales) y lista de reseñas recibidas (clínica, estrellas,
 * comentario, fecha).
 *
 * PRIVACIDAD: la fuente es public.lab_reviews (RLS: SELECT para
 * autenticados) y SOLO expone el nombre/email de la clínica que evaluó.
 * Nunca muestra datos de pacientes (la tabla no los contiene; ni siquiera
 * se lista el trabajo opcional de data.trabajo_id en esta vista).
 */
const RATING_BARS = [5, 4, 3, 2, 1];

export default function LabReputacionTab({ supabase, labEmail }) {
    const [reviews, setReviews] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!labEmail) return;
        let mounted = true;
        supabase
            .from('lab_reviews')
            .select('id, admin_email, rating, comentario, data, created_at, updated_at')
            .eq('lab_admin_email', labEmail)
            .is('deleted_at', null)
            .order('updated_at', { ascending: false })
            .limit(100)
            .then(({ data, error }) => {
                if (!mounted) return;
                if (error) console.error('[LabReputacion] error cargando reseñas:', error.message);
                setReviews(data || []);
                setLoading(false);
            });
        return () => { mounted = false; };
    }, [labEmail, supabase]);

    const total = reviews.length;
    const promedio = total
        ? reviews.reduce((acc, r) => acc + (r.rating || 0), 0) / total
        : 0;
    const dist = RATING_BARS.reduce((acc, r) => ({ ...acc, [r]: 0 }), {});
    reviews.forEach(r => { dist[r.rating] = (dist[r.rating] || 0) + 1; });

    if (loading) {
        return (
            <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-12 flex items-center justify-center">
                <Loader2 size={22} className="animate-spin text-[#8A7F74]" />
            </div>
        );
    }

    return (
        <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2">
            {/* Resumen: promedio grande + distribución */}
            <div className="bg-white border border-[#D9D2C7] rounded-[3px] p-6">
                {total === 0 ? (
                    <div className="text-center py-6">
                        <div className="w-16 h-16 bg-[#FBFAF8] rounded-full flex items-center justify-center text-[#5E554E] mx-auto mb-4">
                            <Star size={28} />
                        </div>
                        <h3 className="font-black text-[#241F1B] text-lg mb-2">Sin evaluaciones todavía</h3>
                        <p className="text-sm text-[#5E554E] max-w-md mx-auto leading-relaxed">
                            Cuando una clínica con enlace activo te evalúe, su reseña aparecerá acá y en el directorio de labs.
                        </p>
                    </div>
                ) : (
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6">
                        <div className="text-center shrink-0 sm:pr-6 sm:border-r border-[#D9D2C7]/50">
                            <p className="text-5xl font-black tracking-tight text-[#241F1B] leading-none">
                                {promedio.toFixed(1).replace('.', ',')}
                            </p>
                            <div className="mt-2">
                                <StarRating value={promedio} size={16} />
                            </div>
                            <p className="text-[10px] font-black uppercase tracking-widest text-[#5E554E] mt-2">
                                {total} {total === 1 ? 'evaluación' : 'evaluaciones'}
                            </p>
                        </div>
                        <div className="flex-1 w-full space-y-1.5">
                            {RATING_BARS.map(r => {
                                const n = dist[r] || 0;
                                const pct = total ? Math.round((n / total) * 100) : 0;
                                return (
                                    <div key={r} className="flex items-center gap-2">
                                        <span className="w-8 text-[11px] font-black text-[#5E554E] text-right shrink-0">{r}★</span>
                                        <div className="flex-1 h-2.5 bg-[#FBFAF8] border border-[#D9D2C7]/60 rounded-full overflow-hidden">
                                            <div
                                                className="h-full bg-[#D9A86C] rounded-full transition-all"
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>
                                        <span className="w-10 text-[11px] font-bold text-[#5E554E] shrink-0">{n}</span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>

            {/* Lista de reseñas */}
            {total > 0 && (
                <div className="space-y-2">
                    <p className="text-[11px] uppercase tracking-widest text-[#5E554E] font-black ml-1 flex items-center gap-2">
                        <MessageSquare size={12} /> Reseñas de clínicas
                    </p>
                    {reviews.map(r => (
                        <div key={r.id} className="bg-white border border-[#D9D2C7] rounded-[3px] p-5 hover:shadow-sm transition-shadow">
                            <div className="flex items-start justify-between gap-4 flex-wrap">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className="w-10 h-10 bg-[#FBFAF8] border border-[#D9D2C7] rounded-[3px] flex items-center justify-center shrink-0">
                                        <Building2 size={18} className="text-[#8A7F74]" />
                                    </div>
                                    <div className="min-w-0">
                                        <h3 className="font-black text-[#241F1B] truncate text-sm">{r.admin_email}</h3>
                                        <StarRating value={r.rating} size={13} className="mt-0.5" />
                                    </div>
                                </div>
                                <span className="text-[10px] text-[#8A7F74] font-bold uppercase tracking-widest shrink-0">
                                    {new Date(r.updated_at || r.created_at).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', year: 'numeric' })}
                                </span>
                            </div>
                            {Array.isArray(r.data?.categorias) && r.data.categorias.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 mt-3">
                                    {r.data.categorias.map(c => (
                                        <span key={c} className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-[3px] bg-[#46523C]/10 text-[#46523C] border border-[#46523C]/20">
                                            {c}
                                        </span>
                                    ))}
                                </div>
                            )}
                            {r.comentario && (
                                <p className="text-sm text-[#5E554E] font-medium leading-relaxed mt-3 pt-3 border-t border-[#D9D2C7]/50">
                                    “{r.comentario}”
                                </p>
                            )}
                        </div>
                    ))}
                    <p className="text-[10px] text-[#8A7F74] font-bold mt-3 px-1">
                        Privacidad: solo se muestra el nombre de la clínica que evaluó. Nunca datos de pacientes.
                    </p>
                </div>
            )}
        </div>
    );
}
