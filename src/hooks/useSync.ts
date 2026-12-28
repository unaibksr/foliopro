import { useCallback, useEffect, useState } from 'react';
import type { ConflictNotice, SyncStatus } from '../types/note';
import { syncService } from '../services/syncService';
import { getSupabaseClient, isSupabaseConfigured } from '../services/supabaseClient';

export function useSync() {
  const [status, setStatus] = useState<SyncStatus>(() =>
    syncService.getStatus(),
  );
  const [lastError, setLastError] = useState<string | null>(() =>
    syncService.getLastError(),
  );
  const [conflicts, setConflicts] = useState<ConflictNotice[]>([]);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  useEffect(() => {
    const unsubStatus = syncService.onStatus((next, err) => {
      setStatus(next);
      setLastError(err ?? null);
    });
    const unsubConflict = syncService.onConflict((notice) => {
      setConflicts((prev) => [notice, ...prev]);
    });

    const onOnline = () => void syncService.syncNow();
    const onOffline = () => setStatus('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    let authSub: { unsubscribe: () => void } | null = null;
    let active = true;
    if (isSupabaseConfigured()) {
      void getSupabaseClient().then((supabase) => {
        if (!supabase || !active) return;
        void supabase.auth.getSession().then(({ data }) => {
          if (!active) return;
          setUserEmail(data.session?.user?.email ?? null);
          if (data.session) {
            void syncService.startRealtime();
            void syncService.syncNow();
          }
        });

        const { data } = supabase.auth.onAuthStateChange((_event, session) => {
          if (!active) return;
          setUserEmail(session?.user?.email ?? null);
          if (session) {
            void syncService.startRealtime();
            void syncService.syncNow({ forceFullReconcile: true });
          } else {
            void syncService.stopRealtime();
          }
        });
        authSub = data.subscription;
      });
    }

    return () => {
      active = false;
      unsubStatus();
      unsubConflict();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      authSub?.unsubscribe();
      void syncService.stopRealtime();
    };
  }, []);

  const triggerSync = useCallback(() => {
    void syncService.syncNow();
  }, []);

  const dismissConflict = useCallback((id: string) => {
    setConflicts((prev) => prev.filter((c) => c.id !== id));
  }, []);

  return {
    syncStatus: status,
    syncError: lastError,
    isCloudConfigured: isSupabaseConfigured(),
    userEmail,
    conflicts,
    triggerSync,
    dismissConflict,
  };
}
