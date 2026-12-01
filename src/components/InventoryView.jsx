import React, { useState, useMemo } from 'react';
import { Search, Plus, AlertTriangle, Box, Minus, Edit3, PackageOpen, Barcode, Archive, PlayCircle, Clock, AlertCircle, ShoppingCart } from 'lucide-react';
import { supabase } from '../supabase';
import { useDialog } from './DialogProvider';

export default function InventoryView({
    themeMode, t, inventory, setInventory, 
    inventorySearch, setInventorySearch, setNewItem, setModal, saveToSupabase,
    session, team, notify, config
}) {
    const { prompt } = useDialog();
    const [activeFilter, setActiveFilter] = useState('all'); // 'all', 'lowStock', 'nearExpiry'

    const getFilteredInventory = useMemo(() => {
        const today = new Date();
        const nextMonth = new Date();
        nextMonth.setDate(today.getDate() + 30);

        return inventory.filter(item => {
            const matchName = item.name.toLowerCase().includes(inventorySearch.toLowerCase());
            const matchBarcode = item.batches?.some(b => b.barcode && b.barcode.includes(inventorySearch));
            const passesSearch = inventorySearch ? (matchName || matchBarcode) : true;

            if (!passesSearch) return false;

            if (activeFilter === 'lowStock') {
                const totalStock = item.batches ? item.batches.reduce((sum, b) => sum + b.qty, 0) : (item.stock || 0);
                return totalStock <= (item.min || 5);
            } else if (activeFilter === 'nearExpiry') {
                const batches = item.batches || [];
                return batches.some(batch => {
                    const expiryDate = batch.expiry ? new Date(batch.expiry) : null;
                    return expiryDate && expiryDate > today && expiryDate <= nextMonth;
                });
            }
            return true;
        });
    }, [inventory, inventorySearch, activeFilter]);

    const displayInventory = getFilteredInventory;

    const handleOpenBatch = async (item, batchIndex) => {
        let updatedItem = { ...item };
        let batches = [...(updatedItem.batches || [])];
        let sourceBatch = { ...batches[batchIndex] };

        if (sourceBatch.qty > 0) {
            sourceBatch.qty -= 1;
            
            let useBatchIndex = batches.findIndex(b => b.barcode === sourceBatch.barcode && b.expiry === sourceBatch.expiry && b.status === 'en_uso');

            if (useBatchIndex >= 0) {
                batches[useBatchIndex] = { ...batches[useBatchIndex], qty: batches[useBatchIndex].qty + 1 };
            } else {
                batches.push({ ...sourceBatch, id: 'b_' + Date.now(), qty: 1, status: 'en_uso' });
            }

            if (sourceBatch.qty === 0) batches.splice(batchIndex, 1);
            else batches[batchIndex] = sourceBatch;

            updatedItem.batches = batches;
            updatedItem.stock = batches.reduce((sum, b) => sum + b.qty, 0);
            updatedItem.last_modified_by = session?.user?.email || 'Desconocido';

            setInventory(inventory.map(i => i.id === updatedItem.id ? updatedItem : i));
            await saveToSupabase('inventory', updatedItem.id, updatedItem);
            notify('Unidad movida a Box / En Uso', 'success');
        }
    };

    const handleConsume = async (item, batchIndex) => {
        let updatedItem = { ...item };
        let batches = [...(updatedItem.batches || [])];
        
        if (batchIndex === null) { // Para insumos sin lotes
            updatedItem.stock = Math.max(0, (updatedItem.stock || 0) - 1);
            updatedItem.last_modified_by = session?.user?.email || 'Desconocido';
            setInventory(inventory.map(i => i.id === updatedItem.id ? updatedItem : i));
            await saveToSupabase('inventory', updatedItem.id, updatedItem);
            notify('Unidad descontada', 'success');
            return;
        }

        let targetBatch = { ...batches[batchIndex] };

        if (targetBatch.qty > 0) {
            targetBatch.qty -= 1;
            
            if (targetBatch.qty === 0) batches.splice(batchIndex, 1);
            else batches[batchIndex] = targetBatch;

            updatedItem.batches = batches;
            updatedItem.stock = batches.reduce((sum, b) => sum + b.qty, 0);
            updatedItem.last_modified_by = session?.user?.email || 'Desconocido';

            setInventory(inventory.map(i => i.id === updatedItem.id ? updatedItem : i));
            await saveToSupabase('inventory', updatedItem.id, updatedItem);
            notify('Unidad descontada del lote', 'success');
        }
    };

    const handleQuickOrder = async (item) => {
        let phone = config?.phone_comercial || '';

        if (!phone || phone.trim() === '') {
            const userPhone = await prompt(
                "Para coordinar el despacho por WhatsApp, ingresa tu número de contacto:",
                '',
                { placeholder: '+56912345678' }
            );
            
            if (!userPhone || userPhone.trim() === '') {
                notify("Necesitamos un teléfono para procesar la orden.", 'info');
                return;
            }
            phone = userPhone;
        }

        const orderAmount = (item.min || 5) * 2;
        const orderDetail = {
            item_name: item.name,
            quantity: orderAmount,
            unit: item.unit || 'u',
            clinic_email: session?.user?.email,
            phone_contact: phone,
            request_date: new Date().toISOString()
        };

        try {
            const { error } = await supabase.from('supply_orders').insert([{
                admin_email: session?.user?.email,
                order_details: orderDetail,
                total_amount: 0,
                status: 'pending'
            }]);

            if (error) throw error;
            notify(`Orden enviada. Te contactaremos al ${phone}`, 'success');
        } catch (error) {
            console.error("Error:", error);
            notify("Error al enviar la orden.", 'error');
        }
    };

    return (
        <div className="space-y-8 animate-in fade-in h-full flex flex-col pb-10">
            
            <div className="flex flex-col md:flex-row justify-between md:items-end gap-6 pb-6 border-b border-[#D9D2C7]/50 shrink-0">
                <div>
                    <div className="flex items-center gap-2 mb-2">
                        <Box size={14} className="text-[#8A7F74]"/>
                        <p className="text-[11px] font-black uppercase tracking-widest text-[#5E554E]">Logística y Materiales</p>
                    </div>
                    <h2 className="text-4xl font-black text-[#241F1B] tracking-tighter">Inventario Clínico</h2>
                </div>
                <button 
                    onClick={()=>{setNewItem({name:'', stock:0, min:5, unit:'u', id:null, batches: []}); setModal('addItem');}}
                    className="flex items-center gap-2 px-5 py-3 bg-[#241F1B] text-white font-black text-[11px] uppercase tracking-widest rounded-[3px] hover:bg-[#1a1512] transition-all shadow-lg shadow-[#241F1B]/20 w-full sm:w-auto justify-center"
                >
                    <Plus size={16}/> Registrar Insumo / Compra
                </button>
            </div>

            <div className="relative shrink-0 group">
                <Barcode className="absolute left-5 top-1/2 -translate-y-1/2 text-[#8A7F74] group-focus-within:text-[#D3A9A0] transition-colors" size={20}/>
                <input 
                    type="text" 
                    placeholder="Escribe el nombre o escanea un código de barras..." 
                    value={inventorySearch} 
                    onChange={e=>setInventorySearch(e.target.value)} 
                    className="w-full p-4 pl-14 rounded-[3px] bg-white border border-[#D9D2C7] outline-none font-bold text-[#241F1B] focus:border-[#D3A9A0] focus:ring-4 focus:ring-[#D3A9A0]/10 transition-colors shadow-sm"
                    autoFocus
                />
                <span className="absolute right-5 top-1/2 -translate-y-1/2 text-[11px] font-black uppercase tracking-widest text-[#5E554E] bg-[#FBFAF8] px-2 py-1 rounded-[3px] border border-[#D9D2C7]/50">Listo para escanear</span>
            </div>

            <div className="flex flex-wrap gap-2 mt-2 shrink-0">
                <button 
                    onClick={() => setActiveFilter('all')}
                    className={`px-4 py-2 rounded-[3px] text-xs font-black uppercase tracking-widest transition-all ${activeFilter === 'all' ? 'bg-[#241F1B] text-white' : 'bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7]/50 hover:bg-[#D9D2C7]/30'}`}
                >
                    Todos
                </button>
                <button 
                    onClick={() => setActiveFilter('lowStock')}
                    className={`px-4 py-2 rounded-[3px] text-xs font-black uppercase tracking-widest transition-all ${activeFilter === 'lowStock' ? 'bg-red-500 text-white' : 'bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7]/50 hover:bg-[#D9D2C7]/30'}`}
                >
                    Stock Bajo
                </button>
                <button 
                    onClick={() => setActiveFilter('nearExpiry')}
                    className={`px-4 py-2 rounded-[3px] text-xs font-black uppercase tracking-widest transition-all ${activeFilter === 'nearExpiry' ? 'bg-amber-500 text-white' : 'bg-[#FBFAF8] text-[#5E554E] border border-[#D9D2C7]/50 hover:bg-[#D9D2C7]/30'}`}
                >
                    Próximo a Vencer
                </button>
            </div>

            <div className="flex-1 overflow-y-auto custom-scrollbar pr-2">
                {inventory.length === 0 ? (
                    <div className="p-12 border border-dashed border-[#D9D2C7] bg-[#FBFAF8]/50 rounded-[3px] text-center flex flex-col items-center gap-5 mt-4">
                        <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center shadow-sm border border-[#D9D2C7]/50 text-[#D3A9A0]">
                            <PackageOpen size={32} strokeWidth={1.5}/>
                        </div>
                        <div>
                            <h3 className="font-black text-[#241F1B] text-2xl tracking-tight">Tu inventario está vacío</h3>
                                    <p className="text-xs text-[#5E554E] mt-2 font-bold">Agrega tu primer insumo para activar alertas de stock y vencimientos.</p>
                            <p className="text-sm text-[#5E554E] mt-2 font-bold max-w-md mx-auto leading-relaxed">
                                Comienza a registrar tus resinas, anestesias y guantes. Usa un lector de códigos de barras para mayor velocidad.
                            </p>
                        </div>
                    </div>
                ) : displayInventory.length === 0 ? (
                    <div className="text-center py-20">
                        <p className="text-lg font-bold text-[#8A7F74]">No se encontraron insumos.</p>
                        <p className="text-xs font-medium text-[#5E554E] mt-2">Intenta con otra palabra clave o vuelve a escanear.</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {displayInventory.map(item => { 
                            const totalStock = item.batches ? item.batches.reduce((sum, b) => sum + b.qty, 0) : (item.stock || 0);
                            const isLow = totalStock <= (item.min || 5); 
                            const batches = item.batches || [];
                            const today = new Date();
                            const nextMonth = new Date();
                            nextMonth.setDate(today.getDate() + 30);

                            return (
                                <div key={item.id} className={`group flex flex-col p-5 rounded-[3px] border transition-all gap-4 ${isLow ? 'bg-red-50/50 border-red-200 shadow-sm' : 'bg-white border-[#D9D2C7]/50 hover:border-[#8A7F74] shadow-sm'}`}>
                                    
                                    <div className="flex justify-between items-start">
                                        <div className="flex items-center gap-4">
                                            <div className={`w-12 h-12 rounded-[3px] flex items-center justify-center shadow-sm shrink-0 transition-colors ${isLow ? 'bg-red-500 text-white animate-pulse' : 'bg-[#FBFAF8] border border-[#D9D2C7]/50 text-[#8A7F74] group-hover:bg-[#D3A9A0] group-hover:text-white'}`}>
                                                {isLow ? <AlertTriangle size={24}/> : <Box size={24}/>}
                                            </div>
                                            <div>
                                                <h4 className={`font-black text-xl leading-tight ${isLow ? 'text-red-700' : 'text-[#241F1B]'}`}>{item.name}</h4>
                                                <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 mt-1.5">
                                                    <div className="flex items-center gap-2">
                                                        <span className={`text-[11px] font-black uppercase tracking-widest px-2 py-0.5 rounded-[3px] border ${isLow ? 'bg-red-100 text-red-600 border-red-200' : 'bg-[#FBFAF8] text-[#5E554E] border-[#D9D2C7]/50'}`}>
                                                            Total: {totalStock} {item.unit}
                                                        </span>
                                                        <span className={`text-[11px] font-bold uppercase tracking-widest ${isLow ? 'text-red-400' : 'text-[#8A7F74]/70'}`}>
                                                            Min: {item.min}
                                                        </span>
                                                    </div>
                                                    
                                                    {/* BOTÓN DE REPOSICIÓN B2B (Solo aparece si el stock es bajo) */}
                                                    {isLow && (
                                                        <button 
                                                            onClick={() => handleQuickOrder(item)}
                                                            className="flex items-center gap-1.5 px-3 py-1 bg-[#d8f0d8] text-[#3d5a3d] border border-[#9fdca4] hover:bg-[#c1e8c1] rounded-[3px] text-[11px] font-black uppercase tracking-widest transition-all shadow-sm"
                                                        >
                                                            <ShoppingCart size={12} />
                                                            Reabastecer con Supply
                                                        </button>
                                                    )}
                                                    {totalStock > 0 && !batches.length && (
                                                        <button 
                                                            onClick={() => handleConsume(item, null)}
                                                            className="flex items-center gap-1.5 px-3 py-1 bg-[#D3A9A0] text-white border border-[#D3A9A0] hover:bg-[#b8958d] rounded-[3px] text-[11px] font-black uppercase tracking-widest transition-all shadow-sm"
                                                            title="Descontar 1 unidad"
                                                        >
                                                            <Minus size={12} /> Usar 1
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                        <button onClick={()=>{setNewItem(item); setModal('editItem');}} className="p-2 rounded-[3px] text-[#D3A9A0] hover:text-[#b8958d] hover:bg-[#FBFAF8]"><Edit3 size={16}/></button>
                                    </div>

                                    {batches.length > 0 && (
                                        <div className="flex flex-col gap-2 mt-4 border-t border-[#D9D2C7]/30 pt-4">
                                            {batches.map((batch, idx) => {
                                                const expiryDate = batch.expiry ? new Date(batch.expiry) : null;
                                                const isExpired = expiryDate && expiryDate <= today;
                                                const isNearExpiry = expiryDate && expiryDate > today && expiryDate <= nextMonth;

                                                return (
                                                    <div key={idx} className={`flex items-center justify-between p-3 rounded-[3px] border transition-all ${
                                                                                    isExpired ? 'bg-red-50 border-red-300 shadow-sm' : 
                                                                                    isNearExpiry ? 'bg-amber-50 border-amber-300' : 
                                                                                    batch.status === 'en_uso' ? 'bg-[#46523C]/10 border-[#46523C]/40 ring-2 ring-[#46523C]/50' : 'bg-[#FBFAF8] border-[#D9D2C7]/60'
                                                                                }`}>
                                                                                    
                                                        <div className="flex items-center gap-3">
                                                            <div className={`p-2 rounded-[3px] shadow-sm ${
                                                                isExpired ? 'bg-red-500 text-white animate-pulse' : 
                                                                isNearExpiry ? 'bg-amber-500 text-white' :
                                                                batch.status === 'en_uso' ? 'bg-[#46523C] text-white' : 'bg-[#D9D2C7]/20 text-[#8A7F74]'
                                                            }`}>
                                                                {isExpired ? <AlertCircle size={16}/> : isNearExpiry ? <Clock size={16}/> : batch.status === 'en_uso' ? <PlayCircle size={16}/> : <Archive size={16}/>}
                                                            </div>
                                                            <div>
                                                                <div className="flex items-center gap-2">
                                                                    <p className={`text-xs font-black uppercase tracking-wider ${isExpired ? 'text-red-700' : isNearExpiry ? 'text-amber-800' : batch.status === 'en_uso' ? 'text-[#241F1B]' : 'text-[#5E554E]'}`}>
                                                                        {batch.status === 'en_uso' ? 'En Uso (Box)' : 'En Bodega'} 
                                                                    </p>
                                                                    <span className={`text-[11px] font-black ${isExpired ? 'text-red-600' : isNearExpiry ? 'text-amber-600' : batch.status === 'en_uso' ? 'text-[#46523C]' : 'text-[#8A7F74]'}`}>x{batch.qty}</span>
                                                                </div>
                                                                <div className="flex flex-wrap items-center gap-2 mt-1">
                                                                    {batch.barcode && <span className="text-[11px] font-bold text-[#8A7F74] uppercase tracking-widest bg-white px-1.5 py-0.5 rounded border border-[#D9D2C7]/50">Cod: {batch.barcode}</span>}
                                                                    {batch.expiry && (
                                                                        <span className={`text-[11px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded border ${isExpired ? 'bg-red-100 text-red-600 border-red-200' : isNearExpiry ? 'bg-amber-100 text-amber-600 border-amber-200' : 'bg-white text-[#8A7F74] border-[#D9D2C7]/50'}`}>
                                                                            Vence: {new Date(batch.expiry).toLocaleDateString()}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>
                                                        <div className="flex items-center gap-2 mt-2">
                                                            {batch.status === 'bodega' && !isExpired && (
                                                                <button 
                                                                    onClick={() => handleOpenBatch(item, idx)}
                                                                    className="px-3 py-1.5 bg-white border border-[#D9D2C7] text-[#241F1B] hover:border-[#46523C] hover:text-[#46523C] rounded-[3px] text-[11px] font-black uppercase tracking-widest shadow-sm transition-all"
                                                                    title="Mover una unidad a Box / En Uso"
                                                                >
                                                                    Abrir 1
                                                                </button>
                                                            )}
                                                            <button 
                                                                onClick={() => handleConsume(item, idx)}
                                                                className="p-1.5 bg-white border border-red-100 text-red-400 hover:bg-red-50 hover:text-red-600 rounded-[3px] shadow-sm transition-all"
                                                                title="Consumir / Desechar"
                                                            >
                                                                <Minus size={16}/>
                                                            </button>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}
