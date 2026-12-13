import React from 'react';
import { X, Save } from 'lucide-react';

export default function CatalogModal({ 
    themeMode, newCatalogItem, setNewCatalogItem, 
    catalog, setCatalog, setModal, clinicOwner, notify, saveToSupabase 
}) {
    return (
        <div className="fixed inset-0 z-[100] bg-[#241F1B]/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-white border border-[#D9D2C7]/50 rounded-[3px] shadow-2xl p-8 animate-in zoom-in-95 duration-200">
                
                <div className="flex justify-between items-center mb-6 pb-4 border-b border-[#D9D2C7]/50">
                    <div>
                        <h3 className="font-black text-2xl text-[#241F1B] tracking-tight">
                            {newCatalogItem.id ? 'Editar Valor' : 'Nuevo Tratamiento'}
                        </h3>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] mt-1">Configuración de Arancel</p>
                    </div>
                    <button onClick={() => setModal(null)} className="p-2 text-[#5E554E] hover:bg-[#FBFAF8] hover:text-[#241F1B] rounded-[3px] transition-all">
                        <X size={20}/>
                    </button>
                </div>
                
                <div className="space-y-5">
                    <div>
                        <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-2 mb-2 block">Nombre del Tratamiento</label>
                        <input 
                            className="w-full p-4 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors" 
                            placeholder="Ej: Endodoncia Birradicular" 
                            value={newCatalogItem.name} 
                            onChange={e=>setNewCatalogItem({...newCatalogItem, name:e.target.value})}
                        />
                    </div>

                    <div>
                        <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-2 mb-2 block">Categoría de Especialidad</label>
                        <select 
                            className="w-full p-4 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors appearance-none cursor-pointer"
                            value={newCatalogItem.category || 'Otros'}
                            onChange={e => setNewCatalogItem({...newCatalogItem, category: e.target.value})}
                        >
                            <option value="Examen">Examen / Diagnóstico</option>
                            <option value="Preventivo">Preventivo</option>
                            <option value="Cirugía">Cirugía</option>
                            <option value="Endodoncia">Endodoncia</option>
                            <option value="Implantología">Implantología</option>
                            <option value="Rehabilitación">Rehabilitación</option>
                            <option value="Periodoncia">Periodoncia</option>
                            <option value="Ortodoncia">Ortodoncia</option>
                            <option value="Odontopediatría">Odontopediatría</option>
                            <option value="Otros">Otros</option>
                        </select>
                    </div>
                    
                    <div>
                        <label className="text-[11px] font-black uppercase tracking-widest text-[#5E554E] ml-2 mb-2 block">Precio Fijo Clínico</label>
                        <div className="relative">
                            <span className="absolute left-4 top-1/2 -translate-y-1/2 font-black text-[#8A7F74]">$</span>
                            <input 
                                type="number" 
                                className="w-full p-4 pl-8 rounded-[3px] bg-[#FBFAF8] border border-[#D9D2C7] outline-none font-black text-xl text-[#46523C] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors" 
                                placeholder="00.000" 
                                value={newCatalogItem.price} 
                                onChange={e=>setNewCatalogItem({...newCatalogItem, price:e.target.value})}
                            />
                        </div>
                    </div>
                    
                    <button 
                        className="w-full mt-4 py-4 rounded-[3px] font-black text-[11px] uppercase tracking-widest text-white bg-[#241F1B] hover:bg-[#1a1512] shadow-lg shadow-[#241F1B]/20 active:scale-95 transition-all flex items-center justify-center gap-2" 
                        onClick={async()=>{
                            if(newCatalogItem.name && newCatalogItem.price){
                                // B6: misma clave natural que CatalogView
                                // (nombre normalizado + categoría). Si el usuario
                                // crea un ítem cuya clave ya existe, resolvemos a
                                // la id existente (upsert) en vez de generar una id
                                // por timestamp que duplicaría la fila en Supabase.
                                const norm = (s) => (s || '').toString().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
                                const clave = (n, c) => `${norm(n)}|${norm(c || 'Otros')}`;
                                const existente = catalog.find(c => clave(c.name, c.category) === clave(newCatalogItem.name, newCatalogItem.category));
                                const id = newCatalogItem.id || existente?.id || Date.now().toString();
                                const itemData = { ...newCatalogItem, category: newCatalogItem.category || 'Otros', price: Number(newCatalogItem.price), id, admin_email: clinicOwner, ...(existente && !newCatalogItem.id ? { updated_at: new Date().toISOString() } : {}) };
                                if (newCatalogItem.id || existente) { setCatalog(catalog.map(c => c.id === id ? itemData : c)); } 
                                else { setCatalog([...catalog, itemData]); }
                                await saveToSupabase('catalog', id, itemData);
                                setModal(null); setNewCatalogItem({name:'', price:'', category:'Examen', id:null}); notify(existente && !newCatalogItem.id ? "Tratamiento existente actualizado" : "Guardado en Arancel");
                            }
                        }}
                    >
                        <Save size={16}/> GUARDAR EN ARANCEL
                    </button>
                </div>
            </div>
        </div>
    );
}