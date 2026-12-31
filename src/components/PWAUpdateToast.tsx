import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';

const UPDATE_CHECK_INTERVAL_MS = 60 * 1000;

export function PWAUpdateToast() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [updateSwFn, setUpdateSwFn] = useState<(() => Promise<void>) | null>(
    null,
  );

  useEffect(() => {
    let intervalId: number | undefined;
    let cleanupListeners: (() => void) | undefined;

    try {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          setNeedRefresh(true);
        },
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;

          const checkForUpdate = () => {
            if (typeof navigator !== 'undefined' && !navigator.onLine) return;
            if (registration.installing) return;
            void registration.update().catch(() => {
              // Ignore transient network errors during update checks
            });
          };

          const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
              checkForUpdate();
            }
          };

          intervalId = window.setInterval(() => {
            if (document.visibilityState === 'visible') {
              checkForUpdate();
            }
          }, UPDATE_CHECK_INTERVAL_MS);

          document.addEventListener('visibilitychange', handleVisibilityChange);
          window.addEventListener('focus', checkForUpdate);
          window.addEventListener('online', checkForUpdate);

          cleanupListeners = () => {
            document.removeEventListener(
              'visibilitychange',
              handleVisibilityChange,
            );
            window.removeEventListener('focus', checkForUpdate);
            window.removeEventListener('online', checkForUpdate);
          };
        },
      });
      setUpdateSwFn(() => () => updateSW(true));
    } catch {
      // Ignore in test / unsupported environments
    }

    return () => {
      if (intervalId !== undefined) window.clearInterval(intervalId);
      cleanupListeners?.();
    };
  }, []);

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      className="glass-popover no-print fixed inset-x-3 bottom-24 z-[110] flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs md:inset-x-auto md:bottom-5 md:right-4"
    >
      <span className="text-[var(--text-heading)] font-medium">
        Update available — Refresh to see the latest changes
      </span>
      <button
        type="button"
        onClick={() => void updateSwFn?.()}
        className="glass-btn-accent inline-flex items-center gap-1 rounded-full px-3 py-1 font-semibold cursor-pointer"
      >
        <RefreshCw className="h-3 w-3" />
        Refresh
      </button>
      <button
        type="button"
        onClick={() => setNeedRefresh(false)}
        className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
        aria-label="Dismiss update notification"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
