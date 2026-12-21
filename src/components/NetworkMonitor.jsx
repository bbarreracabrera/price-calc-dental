import React, { useState, useEffect } from 'react';
import { WifiOff, RefreshCcw, CheckCircle } from 'lucide-react';
import { supabase } from '../supabase';
import { getVaultItem, setVaultItem } from '../utils/cryptoVault';

export default function NetworkMonitor() {
    const [isOnline, setIsOnline] = useState(navigator.onLine);
    const [syncing, setSyncing] = useState(false);
    const [pendingItems, setPendingItems] = useState(0);

    // Revisar cuántos elementos hay en la bóveda cifrada
    const checkQueue = async () => {
        const { data: { session } } = await supabase.auth.getSession();
        const userId = session?.user?.id;
        if (!userId) { setPendingItems(0); return; }
        const queue = await getVaultItem('offline_queue', userId) || [];
        setPendingItems(queue.length);
    };

    useEffect(() => {
        checkQueue();

        const handleOnline = () => {
            setIsOnline(true);
            syncOfflineData(); // Iniciar sincronización automática al volver internet
        };
        const handleOffline = () => {
            setIsOnline(false);
            checkQueue();
        };

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);

        // Intentar sincronizar al cargar la app si hay internet
        if (navigator.onLine) syncOfflineData();

        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, []);

    // Tablas con columnas propias (no genéricas id/data/admin_email jsonb).
    // Para estas, el payload real está en item.data y se debe esparcir tal cual
    // sobre sus propias columnas — nunca envolverlo en un campo "data".
    const REAL_SCHEMA_TABLES = new Set(['clinical_evolutions', 'sterilization_inventory']);

    // El motor que vacía la bóveda cifrada
    const syncOfflineData = async () => {
        const { data: { session } } = await supabase.auth.getSession();
        const userId = session?.user?.id;
        const currentEmail = session?.user?.email;
        if (!userId) return;

        const queue = await getVaultItem('offline_queue', userId) || [];
        if (queue.length === 0) return;

        setSyncing(true);

        const failedItems = [];

        for (const item of queue) {
            try {
                let payload = { id: item.id };

                if (item.table === 'clinic_config') {
                    // Se descartan credenciales de MP y flags de cobro antes de
                    // sincronizar; el prefijo _ marca las variables no usadas a
                    // propósito (el alias conserva el nombre real de la clave).
                    const {
                        mp_access_token: _mp_access_token,
                        mp_refresh_token: _mp_refresh_token,
                        mp_user_id: _mp_user_id,
                        mp_public_key: _mp_public_key,
                        mp_connected_at: _mp_connected_at,
                        appointment_price: _appointment_price,
                        require_payment_at_booking: _require_payment_at_booking,
                        ...safeData
                    } = item.data || {};
                    payload = { id: item.id, ...safeData };
                } else if (REAL_SCHEMA_TABLES.has(item.table)) {
                    payload = { id: item.id, ...item.data };
                } else {
                    payload.data = item.data;
                    // P1-7d: usar el email del tenant estampado al ENCOLAR el
                    // dato (mismo criterio que saveToSupabase), no el email
                    // global de la sesión actual. Fallback a la sesión sólo
                    // para colas legacy sin admin_email estampado.
                    const tenantEmail = item.admin_email || currentEmail;
                    if (tenantEmail) payload.admin_email = tenantEmail;
                }

                // settings multi-tenant: PK (id, admin_email). En replay offline
                // hay que declarar la PK completa igual que en saveToSupabase;
                // el resto de tablas mantiene el upsert por PK por defecto.
                const upsertOptions = item.table === 'settings'
                    ? { onConflict: 'id,admin_email' }
                    : undefined;
                const { error } = await supabase.from(item.table).upsert([payload], upsertOptions);
                if (error) throw error;
            } catch (err) {
                console.error("Error sincronizando ítem:", err);
                failedItems.push(item);
            }
        }

        // Re-cifrar solo los ítems que fallaron
        await setVaultItem('offline_queue', failedItems, userId);
        setPendingItems(failedItems.length);
        setSyncing(false);
    };
    // Si hay internet y no hay nada que sincronizar, nos hacemos invisibles
    if (isOnline && pendingItems === 0 && !syncing) return null;

    return (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[500] animate-in slide-in-from-bottom">
            {!isOnline ? (
                <div className="bg-red-500 text-white px-6 py-3 rounded-full shadow-lg flex items-center gap-3 font-black text-[11px] uppercase tracking-widest">
                    <WifiOff size={16} className="animate-pulse" />
                    Sin Conexión
                    {pendingItems > 0 && <span className="bg-white/20 px-2 py-0.5 rounded-md ml-2">{pendingItems} Guardados Localmente</span>}
                </div>
            ) : syncing ? (
                <div className="bg-amber-500 text-white px-6 py-3 rounded-full shadow-lg flex items-center gap-3 font-black text-[11px] uppercase tracking-widest">
                    <RefreshCcw size={16} className="animate-spin" />
                    Sincronizando la Nube ({pendingItems})...
                </div>
            ) : pendingItems > 0 ? (
                <div className="bg-emerald-500 text-white px-6 py-3 rounded-full shadow-lg flex items-center gap-3 font-black text-[11px] uppercase tracking-widest">
                    <CheckCircle size={16} />
                    ¡Sincronización Completada!
                </div>
            ) : null}
        </div>
    );
}
