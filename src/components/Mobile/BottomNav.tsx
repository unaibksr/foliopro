import { BookOpen, FileText, Plus, Settings } from 'lucide-react';

export type MobileTab = 'notes' | 'subjects';

interface BottomNavProps {
  activeTab: MobileTab;
  readOnly?: boolean;
  onSelectTab: (tab: MobileTab) => void;
  onNewNote: () => void;
  onOpenSettings: () => void;
}

export function BottomNav({
  activeTab,
  readOnly = false,
  onSelectTab,
  onNewNote,
  onOpenSettings,
}: BottomNavProps) {
  return (
    <nav
      className="no-print fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 flex items-center justify-around gap-1 rounded-full glass-popover px-2 py-1.5 md:hidden"
      aria-label="Mobile navigation"
    >
      <button
        type="button"
        onClick={() => onSelectTab('notes')}
        className={`flex min-w-0 flex-1 max-w-[88px] flex-col items-center gap-0.5 rounded-full px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
          activeTab === 'notes'
            ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
            : 'text-[var(--text-muted)]'
        }`}
      >
        <FileText className="h-4.5 w-4.5" />
        <span className="truncate">Notes</span>
      </button>

      <button
        type="button"
        onClick={() => onSelectTab('subjects')}
        className={`flex min-w-0 flex-1 max-w-[88px] flex-col items-center gap-0.5 rounded-full px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
          activeTab === 'subjects'
            ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
            : 'text-[var(--text-muted)]'
        }`}
      >
        <BookOpen className="h-4.5 w-4.5" />
        <span className="truncate">Subjects</span>
      </button>

      {!readOnly && (
        <button
          type="button"
          onClick={onNewNote}
          className="glass-btn-accent flex h-11 w-11 shrink-0 items-center justify-center rounded-full cursor-pointer"
          aria-label="New Note"
        >
          <Plus className="h-5 w-5" />
        </button>
      )}

      <button
        type="button"
        onClick={onOpenSettings}
        className="flex min-w-0 flex-1 max-w-[88px] flex-col items-center gap-0.5 rounded-full px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
        aria-label="Settings"
      >
        <Settings className="h-4.5 w-4.5" />
        <span className="truncate">Settings</span>
      </button>
    </nav>
  );
}
