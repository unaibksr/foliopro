import { useEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Archive,
  Cloud,
  CloudOff,
  GraduationCap,
  Inbox,
  Layers,
  Moon,
  PanelLeftClose,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  Users,
  X,
} from 'lucide-react';
import type { StudentProfile } from '../../hooks/useUserRole';
import type { NoteMeta, SyncStatus, ThemeMode } from '../../types/note';
import { getStudentTheme } from '../../utils/studentThemes';
import { getSubjectColor } from '../../utils/subjects';
import { NoteCard } from './NoteCard';

export type SidebarFilter = 'all' | 'no-subject' | 'archive';

interface SidebarProps {
  notes: NoteMeta[];
  allActiveSubjects: string[];
  customSubjects?: string[];
  activeFilter: SidebarFilter;
  selectedSubject: string | null;
  selectedStudentId?: string | null;
  students?: StudentProfile[];
  activeNoteId: string | null;
  theme: ThemeMode;
  syncStatus: SyncStatus;
  dueCardsCount: number;
  archivedCount: number;
  readOnly?: boolean;
  onSelectFilter: (filter: SidebarFilter) => void;
  onSelectSubject: (subject: string | null) => void;
  onSelectStudentFilter?: (studentId: string | null) => void;
  onOpenStudentsManager?: () => void;
  onSelectNote: (id: string) => void;
  onNewNote: () => void;
  onCreateSubject?: (name: string) => void;
  onDeleteCustomSubject?: (name: string) => void;
  onTogglePin: (id: string, pinned: boolean) => void;
  onArchiveNote: (id: string) => void;
  onRestoreNote: (id: string) => void;
  onDeleteForever: (id: string) => void;
  onToggleTheme: () => void;
  onOpenSearch: () => void;
  onOpenStudyDeck: () => void;
  onOpenVaultSettings: () => void;
  onTriggerSync: () => void;
  onCollapse?: () => void;
}

export function Sidebar({
  notes,
  allActiveSubjects,
  customSubjects = [],
  activeFilter,
  selectedSubject,
  selectedStudentId = null,
  students = [],
  activeNoteId,
  theme,
  syncStatus,
  dueCardsCount,
  archivedCount,
  readOnly = false,
  onSelectFilter,
  onSelectSubject,
  onSelectStudentFilter,
  onOpenStudentsManager,
  onSelectNote,
  onNewNote,
  onCreateSubject,
  onDeleteCustomSubject,
  onTogglePin,
  onArchiveNote,
  onRestoreNote,
  onDeleteForever,
  onToggleTheme,
  onOpenSearch,
  onOpenStudyDeck,
  onOpenVaultSettings,
  onTriggerSync,
  onCollapse,
}: SidebarProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [creatingSubject, setCreatingSubject] = useState(false);
  const [subjectDraft, setSubjectDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const filterPopoverRef = useRef<HTMLDivElement | null>(null);

  const rowVirtualizer = useVirtualizer({
    count: notes.length,
    getScrollElement: () => listRef.current,
    getItemKey: (index) => notes[index]?.id ?? index,
    estimateSize: () => 104,
    overscan: 8,
  });

  useEffect(() => {
    if (!filtersOpen) return;
    const onDown = (e: MouseEvent) => {
      if (
        filterPopoverRef.current &&
        !filterPopoverRef.current.contains(e.target as Node)
      ) {
        setFiltersOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFiltersOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [filtersOpen]);

  const handleSubjectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = subjectDraft.trim();
    if (!trimmed) return;
    onCreateSubject?.(trimmed);
    setSubjectDraft('');
    setCreatingSubject(false);
  };

  const activeFilterLabel =
    activeFilter === 'all'
      ? null
      : activeFilter === 'no-subject'
        ? 'No Subject'
        : 'Archive (7d)';

  const selectedStudent = selectedStudentId
    ? students.find((s) => s.id === selectedStudentId) ?? null
    : null;
  const selectedStudentLabel = selectedStudent?.name ?? null;
  const selectedStudentTheme = getStudentTheme(selectedStudent);

  const hasActiveFilter = Boolean(
    activeFilterLabel || selectedSubject || selectedStudentLabel,
  );

  const customSubjectSet = new Set(customSubjects.map((s) => s.toLowerCase()));

  const navBtnCls = (active: boolean) =>
    `flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
      active
        ? 'glass-card-active text-[var(--accent-strong)]'
        : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
    }`;

  return (
    <aside className="glass-panel glass-shell-panel no-print relative flex h-full w-full flex-col overflow-hidden md:rounded-2xl">
      {/* Centered Signature Brand Header */}
      <div className="grid grid-cols-[2.25rem_1fr_2.25rem] items-center border-b border-[var(--border-subtle)] bg-[var(--glass-bg-soft)] px-3 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] backdrop-blur-xl md:flex md:items-center md:justify-center md:px-4">
        <div className="md:hidden" aria-hidden="true" />
        <div className="flex min-w-0 flex-wrap items-baseline justify-center gap-x-2 gap-y-0.5 text-center leading-tight tracking-wide">
          <span className="font-editorial text-[18.5px] font-bold tracking-tight text-[var(--text-heading)]">
            Folio<span className="text-[var(--accent)]">Pro</span>
          </span>
          <span className="text-[12px] font-medium tracking-normal text-[var(--text-muted)]">
            by Sir Unaib
          </span>
        </div>
        <div className="flex items-center justify-end md:hidden">
          {!readOnly && onOpenStudentsManager && (
            <button
              type="button"
              onClick={onOpenStudentsManager}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
              title="Manage students"
              aria-label="Manage students"
            >
              <Users className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Subtle Active Filter Chip (only shown when filtered) */}
      {hasActiveFilter && (
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
            {activeFilterLabel && (
              <span className="glass-pill truncate rounded-full px-2.5 py-0.5 font-medium text-[var(--text-heading)]">
                {activeFilterLabel}
              </span>
            )}
            {selectedSubject && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium"
                style={{
                  backgroundColor: `${getSubjectColor(selectedSubject)}1c`,
                  color: getSubjectColor(selectedSubject),
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: getSubjectColor(selectedSubject) }}
                />
                {selectedSubject}
              </span>
            )}
            {selectedStudentLabel && (
              <span
                className={`inline-flex max-w-[140px] items-center gap-1 truncate rounded-full px-2.5 py-0.5 font-medium ${
                  selectedStudentTheme
                    ? selectedStudentTheme.badgeClass
                    : 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                }`}
              >
                {selectedStudentTheme ? (
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${selectedStudentTheme.dotClass}`}
                  />
                ) : (
                  <Users className="h-3 w-3 shrink-0" />
                )}
                <span className="truncate">For: {selectedStudentLabel}</span>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              onSelectFilter('all');
              onSelectSubject(null);
              onSelectStudentFilter?.(null);
            }}
            className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
            title="Clear filter"
            aria-label="Clear filter"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Virtualized Note List — starts right below brand strip */}
      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto px-2 pt-2 pb-24 md:pb-2"
      >
        {notes.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
            <p className="text-xs font-medium text-[var(--text-muted)]">
              {activeFilter === 'archive'
                ? 'Archive is empty. Deleted notes stay here for 7 days.'
                : readOnly
                  ? 'No notes assigned yet.'
                  : 'No notes yet.'}
            </p>
            {!readOnly && activeFilter !== 'archive' && (
              <button
                type="button"
                onClick={onNewNote}
                className="glass-btn-accent mt-3 inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                New Note
              </button>
            )}
          </div>
        ) : (
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualItem) => {
              const note = notes[virtualItem.index];
              if (!note) return null;
              return (
                <div
                  key={note.id}
                  data-index={virtualItem.index}
                  ref={rowVirtualizer.measureElement}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualItem.start}px)`,
                  }}
                  className="pb-1.5"
                >
                  <NoteCard
                    note={note}
                    active={note.id === activeNoteId}
                    isArchiveView={activeFilter === 'archive'}
                    readOnly={readOnly}
                    students={students}
                    onSelect={() => onSelectNote(note.id)}
                    onTogglePin={() => onTogglePin(note.id, !note.pinned)}
                    onArchive={() => onArchiveNote(note.id)}
                    onRestore={() => onRestoreNote(note.id)}
                    onDeleteForever={() => onDeleteForever(note.id)}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Compact Frosted Bottom Dock (Desktop — keeps top 100% dedicated to notes) */}
      <div
        ref={filterPopoverRef}
        className="relative hidden items-center justify-between gap-1 border-t border-[var(--border-subtle)] bg-[var(--glass-bg-soft)] px-2.5 py-1.5 backdrop-blur-xl md:flex"
      >
        {/* Upward Popover for Subjects, Archive & Students */}
        {filtersOpen && (
          <div className="glass-popover absolute bottom-12 left-2 right-2 z-50 max-h-80 overflow-y-auto rounded-2xl p-2.5">
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  onSelectFilter('all');
                  setFiltersOpen(false);
                }}
                className={navBtnCls(activeFilter === 'all')}
              >
                <span className="flex items-center gap-2">
                  <Layers className="h-3.5 w-3.5" />
                  All Notes
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSelectFilter('no-subject');
                  setFiltersOpen(false);
                }}
                className={navBtnCls(activeFilter === 'no-subject')}
              >
                <span className="flex items-center gap-2">
                  <Inbox className="h-3.5 w-3.5" />
                  No Subject
                </span>
              </button>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => {
                    onSelectFilter('archive');
                    setFiltersOpen(false);
                  }}
                  className={navBtnCls(activeFilter === 'archive')}
                >
                  <span className="flex items-center gap-2">
                    <Archive className="h-3.5 w-3.5" />
                    Archive (7d)
                  </span>
                  {archivedCount > 0 && (
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {archivedCount}
                    </span>
                  )}
                </button>
              )}
            </div>

            {activeFilter !== 'archive' && (
              <div className="mt-2.5 border-t border-[var(--border-subtle)] pt-2">
                <div className="mb-1.5 flex items-center justify-between px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <span>Subjects</span>
                  {!readOnly && onCreateSubject && (
                    <button
                      type="button"
                      onClick={() => setCreatingSubject((v) => !v)}
                      className="rounded p-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
                      title="New subject"
                      aria-label="New subject"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {!readOnly && creatingSubject && (
                  <form onSubmit={handleSubjectSubmit} className="mb-2 px-1">
                    <input
                      autoFocus
                      type="text"
                      value={subjectDraft}
                      onChange={(e) => setSubjectDraft(e.target.value)}
                      onBlur={() => {
                        if (!subjectDraft.trim()) setCreatingSubject(false);
                      }}
                      placeholder="New subject name…"
                      className="w-full rounded-lg border border-[var(--accent)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-heading)] outline-none"
                    />
                  </form>
                )}

                {allActiveSubjects.length === 0 ? (
                  <p className="px-2 py-1 text-[11px] text-[var(--text-muted)]">
                    No subjects yet.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 px-1">
                    {allActiveSubjects.map((subj) => {
                      const active = selectedSubject === subj;
                      const isCustom = customSubjectSet.has(subj.toLowerCase());
                      const noteCount = notes.filter(
                        (n) => !n.deleted && n.subject === subj,
                      ).length;
                      const canDelete =
                        !readOnly &&
                        onDeleteCustomSubject &&
                        isCustom &&
                        noteCount === 0 &&
                        !selectedSubject;
                      return (
                        <span
                          key={subj}
                          className="inline-flex items-center gap-0.5"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (activeFilter !== 'all') onSelectFilter('all');
                              onSelectSubject(active ? null : subj);
                              setFiltersOpen(false);
                            }}
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                              active
                                ? 'bg-[var(--text-heading)] text-[var(--bg-canvas)]'
                                : 'glass-pill text-[var(--text-primary)]'
                            }`}
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: getSubjectColor(subj) }}
                            />
                            {subj}
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => onDeleteCustomSubject(subj)}
                              className="rounded-full p-0.5 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                              title={`Delete subject ${subj}`}
                              aria-label={`Delete subject ${subj}`}
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            {!readOnly && activeFilter !== 'archive' && onOpenStudentsManager && (
              <div className="mt-2.5 border-t border-[var(--border-subtle)] pt-2">
                <div className="mb-1.5 flex items-center justify-between px-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Students
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFiltersOpen(false);
                      onOpenStudentsManager();
                    }}
                    className="text-[10px] font-semibold text-[var(--accent-strong)] hover:underline cursor-pointer"
                  >
                    + Add / Manage
                  </button>
                </div>
                {students.length === 0 ? (
                  <p className="px-2 py-1 text-[11px] text-[var(--text-muted)]">
                    No students yet.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 px-1">
                    {students.map((stu) => {
                      const active = selectedStudentId === stu.id;
                      const theme = getStudentTheme(stu);
                      return (
                        <button
                          key={stu.id}
                          type="button"
                          onClick={() => {
                            onSelectStudentFilter?.(active ? null : stu.id);
                            setFiltersOpen(false);
                          }}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                            active
                              ? theme
                                ? theme.pillActiveClass
                                : 'bg-[var(--accent)] text-white'
                              : theme
                                ? theme.pillClass
                                : 'glass-pill text-[var(--text-primary)]'
                          }`}
                        >
                          {theme && !active ? (
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${theme.dotClass}`}
                            />
                          ) : (
                            <Users className="h-2.5 w-2.5" />
                          )}
                          <span className="max-w-[100px] truncate">{stu.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors cursor-pointer ${
              filtersOpen || hasActiveFilter
                ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)]'
            }`}
            title="Subjects, Archive & Students"
            aria-label="Filter notes by subject"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onOpenSearch}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
            title="Search notes (⌘K)"
            aria-label="Search notes"
          >
            <Search className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onOpenStudyDeck}
            className="relative inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
            title="Study Deck"
            aria-label="Open Study Deck"
          >
            <GraduationCap className="h-3.5 w-3.5" />
            {dueCardsCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[8.5px] font-bold text-white">
                {dueCardsCount > 9 ? '9+' : dueCardsCount}
              </span>
            )}
          </button>

          {!readOnly && onOpenStudentsManager && (
            <button
              type="button"
              onClick={onOpenStudentsManager}
              className={`relative inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors cursor-pointer ${
                selectedStudentId
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)]'
              }`}
              title={`Manage Students (${students.length})`}
              aria-label="Manage students"
            >
              <Users className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
            title={
              theme === 'dark'
                ? 'Switch to Editorial Light'
                : 'Switch to AMOLED Dark'
            }
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Moon className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onTriggerSync}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
            title={`Sync status: ${syncStatus === 'unconfigured' ? 'Local' : syncStatus}`}
            aria-label="Sync status"
          >
            {syncStatus === 'syncing' ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
            ) : syncStatus === 'offline' || syncStatus === 'unconfigured' ? (
              <CloudOff className="h-3.5 w-3.5" />
            ) : (
              <Cloud className="h-3.5 w-3.5 text-emerald-500" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenVaultSettings}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
            title="Vault Backup & Settings"
            aria-label="Vault settings"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              className="hidden h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] lg:inline-flex cursor-pointer"
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={onNewNote}
            className="glass-btn-accent inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold cursor-pointer"
            title="New Note (Alt+N)"
            aria-label="New Note"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
          </button>
        )}
      </div>
    </aside>
  );
}
