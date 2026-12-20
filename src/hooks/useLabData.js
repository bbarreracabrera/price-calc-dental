import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../supabase';

const mergeJob = (job) => ({
    ...job,
    ...(job.data || {}),
    id: job.id,
    lab_email: job.lab_email,
    admin_email: job.admin_email,
    status: job.status,
    deleted_at: job.deleted_at,
    created_at: job.created_at,
});

export function useLabData(session) {
    const [jobs, setJobs] = useState([]);
    const [pricing, setPricing] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState(null);
    // C7: contador de trabajos nuevos (INSERTs de realtime no vistos todavía)
    const [newJobsCount, setNewJobsCount] = useState(0);
    const countedNewIdsRef = useRef(new Set());
    const channelRef = useRef(null);

    const labEmail = session?.user?.email;

    const fetchJobs = useCallback(async () => {
        if (!labEmail) return;

        const { data, error } = await supabase
            .from('lab_works')
            .select('*')
            .eq('lab_email', labEmail)
            .is('deleted_at', null)
            .order('created_at', { ascending: false });

        if (error) {
            console.error('Error fetching lab jobs:', error);
            setError(error);
            return;
        }

        setJobs((data || []).map(mergeJob));
    }, [labEmail]);

    const fetchPricing = useCallback(async () => {
        if (!labEmail) return;

        const { data, error } = await supabase
            .from('lab_pricing')
            .select('*')
            .eq('lab_email', labEmail)
            .is('deleted_at', null);

        if (error) {
            if (error.code === '42P01') {
                setPricing([]);
                return;
            }
            console.error('Error fetching pricing:', error);
            return;
        }

        setPricing(data || []);
    }, [labEmail]);

    useEffect(() => {
        let mounted = true;

        const loadAll = async () => {
            if (!labEmail) {
                setIsLoading(false);
                return;
            }
            setIsLoading(true);
            await Promise.all([fetchJobs(), fetchPricing()]);
            if (mounted) setIsLoading(false);
        };

        loadAll();

        return () => { mounted = false; };
    }, [labEmail, fetchJobs, fetchPricing]);

    // ── C7: REALTIME PORTAL LAB ─────────────────────────────────────────
    // Suscripción a lab_works filtrada por el email del laboratorio (mismo
    // patrón postgres_changes que useRealtimeNotifications.js). Cualquier
    // cambio (INSERT/UPDATE/DELETE) dispara fetchJobs(); los INSERT de
    // trabajos nuevos incrementan el contador de no vistos.
    useEffect(() => {
        if (!labEmail) return;

        // Limpiar canal anterior si existe
        if (channelRef.current) {
            supabase.removeChannel(channelRef.current);
        }

        const channel = supabase
            .channel(`lab-works-realtime-${labEmail}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'lab_works',
                    filter: `lab_email=eq.${labEmail}`,
                },
                (payload) => {
                    if (payload.eventType === 'INSERT' && payload.new?.id) {
                        const id = payload.new.id;
                        if (!countedNewIdsRef.current.has(id)) {
                            countedNewIdsRef.current.add(id);
                            setNewJobsCount(prev => prev + 1);
                        }
                    }
                    fetchJobs();
                }
            )
            .subscribe((status) => {
                if (status === 'SUBSCRIBED') {
                    console.log('[Realtime] Canal lab_works activo');
                }
            });

        channelRef.current = channel;

        return () => {
            if (channelRef.current) {
                supabase.removeChannel(channelRef.current);
                channelRef.current = null;
            }
        };
    }, [labEmail, fetchJobs]);

    // C7: marcar los trabajos nuevos como vistos (resetea el badge)
    const markNewJobsSeen = useCallback(() => {
        countedNewIdsRef.current = new Set();
        setNewJobsCount(0);
    }, []);

    return {
        jobs,
        pricing,
        isLoading,
        error,
        refreshJobs: fetchJobs,
        refreshPricing: fetchPricing,
        newJobsCount,
        markNewJobsSeen,
    };
}
