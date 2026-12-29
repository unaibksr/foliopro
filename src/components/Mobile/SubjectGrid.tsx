import { useState } from 'react';
import { Archive, BookOpen, Inbox, Layers, Plus, Trash2 } from 'lucide-react';
import type { NoteMeta } from '../../types/note';
import { getSubjectColor, SUBJECT_PRESETS } from '../../utils/subjects';

interface SubjectGridProps {
  subjects: string[];
  customSubjects: string[];
  notes: NoteMeta[];
  readOnly?: boolean;
  onSelectAll: () => void;
  onSelectNoSubject: () => void;
  onSelectArchive: () => void;
  onSelectSubject: (subject: string) => void;
  onCreateSubject: (name: string) => void;
  onDeleteCustomSubject: (name: string) => void;
}

export function SubjectGrid({
  subjects,
  customSubjects,
  notes,
  readOnly = false,
  onSelectAll,
  onSelectNoSubject,
  onSelectArchive,
  onSelectSubject,
  onCreateSubject,
  onDeleteCustomSubject,
}: SubjectGridProps) {
  const [name, setName] = useState('');
  const activeNotes = notes.filter((n) => !n.deleted);
  const noSubjectCount = activeNotes.filter((n) => !n.subject).length;
  const archivedCount = notes.filter((n) => n.deleted).length;

  const subjectSetLower = new Set(subjects.map((s) => s.toLowerCase()));
  const customSetLower = new Set(customSubjects.map((s) => s.toLowerCase()));

  const visibleSubjects = readOnly
    ? subjects.filter((s) => activeNotes.some((n) => n.subject === s))
    : subjects;

  const availablePresets = SUBJECT_PRESETS.filter(
    (p) => !subjectSetLower.has(p.name.toLowerCase()),
  );

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="border-b border-[var(--border-subtle)] bg-[var(--glass-bg-soft)] px-4 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] text-center backdrop-blur-xl">
        <h2 className="font-editorial text-[18.5px] font-bold tracking-tight text-[var(--text-heading)]">
          Subjects
        </h2>
        <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
          {readOnly
            ? 'Browse your assigned notes by subject.'
            : 'Organize your notes by subject or add a custom subject.'}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-24">
        <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={onSelectAll}
          className="glass-panel flex flex-col items-start rounded-2xl p-4 text-left transition-transform active:scale-[0.98] cursor-pointer"
        >
          <Layers className="h-5 w-5 text-[var(--accent)]" />
          <span className="mt-3 text-sm font-semibold text-[var(--text-heading)]">
            All Notes
          </span>
          <span className="text-xs text-[var(--text-muted)]">
            {activeNotes.length} {activeNotes.length === 1 ? 'note' : 'notes'}
          </span>
        </button>

        {(!readOnly || noSubjectCount > 0) && (
          <button
            type="button"
            onClick={onSelectNoSubject}
            className="glass-panel flex flex-col items-start rounded-2xl p-4 text-left transition-transform active:scale-[0.98] cursor-pointer"
          >
            <Inbox className="h-5 w-5 text-blue-500" />
            <span className="mt-3 text-sm font-semibold text-[var(--text-heading)]">
              No Subject
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              {noSubjectCount} {noSubjectCount === 1 ? 'note' : 'notes'}
            </span>
          </button>
        )}

        {!readOnly && (
          <button
            type="button"
            onClick={onSelectArchive}
            className="glass-panel flex flex-col items-start rounded-2xl p-4 text-left transition-transform active:scale-[0.98] cursor-pointer"
          >
            <Archive className="h-5 w-5 text-rose-500" />
            <span className="mt-3 text-sm font-semibold text-[var(--text-heading)]">
              Archive (7d)
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              {archivedCount} archived
            </span>
          </button>
        )}

        {visibleSubjects.map((subject) => {
          const count = activeNotes.filter((n) => n.subject === subject).length;
          const color = getSubjectColor(subject);
          const canDelete =
            !readOnly &&
            count === 0 &&
            customSetLower.has(subject.toLowerCase());

          return (
            <button
              key={subject}
              type="button"
              onClick={() => onSelectSubject(subject)}
              className="glass-panel relative flex flex-col items-start rounded-2xl p-4 text-left transition-transform active:scale-[0.98] cursor-pointer"
            >
              {canDelete && (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteCustomSubject(subject);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      onDeleteCustomSubject(subject);
                    }
                  }}
                  className="absolute right-2.5 top-2.5 rounded-lg p-1 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                  title={`Delete subject ${subject}`}
                  aria-label={`Delete subject ${subject}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </span>
              )}
              <BookOpen className="h-5 w-5" style={{ color }} />
              <span className="mt-3 line-clamp-1 text-sm font-semibold text-[var(--text-heading)]">
                {subject}
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                {count} {count === 1 ? 'note' : 'notes'}
              </span>
            </button>
          );
        })}
      </div>

      {!readOnly && availablePresets.length > 0 && (
        <div className="mt-5">
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Quick Add Presets
          </div>
          <div className="flex flex-wrap gap-1.5">
            {availablePresets.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => onSelectSubject(preset.name)}
                className="glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: preset.color }}
                />
                <span>{preset.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {!readOnly && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onCreateSubject(name.trim());
            setName('');
          }}
          className="mt-5 flex items-center gap-2"
        >
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New subject name…"
            className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        </form>
      )}
      </div>
    </div>
  );
}
