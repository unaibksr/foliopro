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
      className="no-print fixed inset-x-3 bottom-3 z-30 flex items-center justify-around rounded-full glass-popover px-2 py-2 md:hidden"
      aria-label="Mobile navigation"
    >
      <button
        type="button"
        onClick={() => onSelectTab('notes')}
        className={`flex flex-col items-center gap-0.5 rounded-full px-4 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
          activeTab === 'notes'
            ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
            : 'text-[var(--text-muted)]'
        }`}
      >
        <FileText className="h-4.5 w-4.5" />
        <span>Notes</span>
      </button>

      <button
        type="button"
        onClick={() => onSelectTab('subjects')}
        className={`flex flex-col items-center gap-0.5 rounded-full px-4 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
          activeTab === 'subjects'
            ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
            : 'text-[var(--text-muted)]'
        }`}
      >
        <BookOpen className="h-4.5 w-4.5" />
        <span>Subjects</span>
      </button>

      {!readOnly && (
        <button
          type="button"
          onClick={onNewNote}
          className="glass-btn-accent flex h-11 w-11 items-center justify-center rounded-full cursor-pointer"
          aria-label="New Note"
        >
          <Plus className="h-5 w-5" />
        </button>
      )}

      <button
        type="button"
        onClick={onOpenSettings}
        className="flex flex-col items-center gap-0.5 rounded-full px-4 py-1 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
        aria-label="Settings"
      >
        <Settings className="h-4.5 w-4.5" />
        <span>Settings</span>
      </button>
    </nav>
  );
}
