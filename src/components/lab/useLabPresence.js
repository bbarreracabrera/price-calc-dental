// src/components/lab/useLabPresence.js
// Hook del heartbeat de presencia (portal del laboratorio invitado).
// Late al montar, cada PRESENCE_HEARTBEAT_MS, al volver a la pestaña y al
// recuperar conexión. No guarda estado: no provoca renders innecesarios.
import { useEffect } from 'react';
import { PRESENCE_HEARTBEAT_MS } from './labPresence.js';
import { sendPresenceHeartbeat } from './labPresenceService.js';

export function useLabPresence(supabase, email, enabled = true, { tenant = false } = {}) {
    useEffect(() => {
        if (!enabled || !email || !supabase) return undefined;
        let cancelled = false;

        const latir = () => {
            if (cancelled) return;
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            sendPresenceHeartbeat(supabase, email, Date.now(), { includeTenant: tenant }).catch((e) => {
                console.warn('[labPresence] heartbeat falló:', e?.message || e);
            });
        };

        latir();
        const timer = setInterval(latir, PRESENCE_HEARTBEAT_MS);
        const onVisible = () => { if (document.visibilityState === 'visible') latir(); };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('online', latir);

        return () => {
            cancelled = true;
            clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('online', latir);
        };
    }, [supabase, email, enabled, tenant]);
}
