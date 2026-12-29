import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';

export function PWAUpdateToast() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [updateSwFn, setUpdateSwFn] = useState<(() => Promise<void>) | null>(
    null,
  );

  useEffect(() => {
    try {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          setNeedRefresh(true);
        },
      });
      setUpdateSwFn(() => () => updateSW(true));
    } catch {
      // Ignore in test / unsupported environments
    }
  }, []);

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      className="glass-popover no-print fixed inset-x-3 bottom-24 z-50 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs md:inset-x-auto md:bottom-5 md:right-4"
    >
      <span className="text-[var(--text-heading)] font-medium">
        Update available — Refresh when ready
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
