import { Lock, Pin, RotateCcw, Trash2, Users } from 'lucide-react';
import type { StudentProfile } from '../../hooks/useUserRole';
import type { NoteMeta } from '../../types/note';
import { getAssignmentSummary } from '../../utils/assignments';
import { getStudentTheme } from '../../utils/studentThemes';
import { getSubjectColor } from '../../utils/subjects';
import { formatRelativeTime } from '../../utils/text';
import { containsRtlScript } from '../../utils/urduNormalize';

interface NoteCardProps {
  note: NoteMeta;
  active: boolean;
  isArchiveView: boolean;
  readOnly?: boolean;
  students?: StudentProfile[];
  onSelect: () => void;
  onTogglePin: () => void;
  onArchive: () => void;
  onRestore: () => void;
  onDeleteForever: () => void;
}

export function NoteCard({
  note,
  active,
  isArchiveView,
  readOnly = false,
  students = [],
  onSelect,
  onTogglePin,
  onArchive,
  onRestore,
  onDeleteForever,
}: NoteCardProps) {
  const titleText = note.title.trim() || 'Untitled Note';
  const isRtlTitle = containsRtlScript(titleText);
  const assignment = !readOnly ? getAssignmentSummary(note, students) : null;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`group relative rounded-2xl border px-3.5 py-2.5 transition-all duration-150 cursor-pointer ${
        active
          ? 'glass-card-active'
          : 'border-transparent hover:border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
      }`}
    >
      {/* Windows 11 Fluent active navigation accent indicator pill */}
      {active && (
        <span
          aria-hidden="true"
          className="absolute left-1 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-full bg-[var(--accent)]"
        />
      )}
      <div className="flex items-start justify-between gap-2">
        <h3
          dir={isRtlTitle ? 'rtl' : 'auto'}
          className={`line-clamp-1 flex-1 text-[13.5px] font-semibold leading-snug text-[var(--text-heading)] ${
            isRtlTitle ? 'font-rtl text-right' : 'font-editorial'
          }`}
        >
          {titleText}
        </h3>

        <div className="flex shrink-0 items-center gap-1">
          {note.pinned && !isArchiveView && (
            <Pin className="h-3 w-3 fill-[var(--accent)] text-[var(--accent)]" />
          )}
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              note.synced ? 'bg-emerald-500/70' : 'bg-amber-500'
            }`}
            title={note.synced ? 'Synced' : 'Local changes pending sync'}
          />
        </div>
      </div>

      {note.snippet && (
        <p
          dir={containsRtlScript(note.snippet) ? 'rtl' : 'auto'}
          className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-[var(--text-muted)]"
        >
          {note.snippet}
        </p>
      )}

      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {note.subject && (
            <span
              className="inline-flex max-w-[115px] items-center gap-1 truncate rounded-full px-2 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: `${getSubjectColor(note.subject)}1c`,
                color: getSubjectColor(note.subject),
              }}
            >
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: getSubjectColor(note.subject) }}
              />
              <span className="truncate">{note.subject}</span>
            </span>
          )}
          {assignment && assignment.mode === 'selected' && (() => {
            const singleTheme =
              assignment.validIds.length === 1
                ? getStudentTheme(
                    students.find((s) => s.id === assignment.validIds[0]),
                  )
                : null;
            return (
              <span
                className={`inline-flex max-w-[105px] items-center gap-1 truncate rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  singleTheme
                    ? singleTheme.badgeClass
                    : 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                }`}
                title={
                  assignment.names.length > 0
                    ? `Assigned to: ${assignment.names.join(', ')}`
                    : 'Assigned to no active student'
                }
              >
                {singleTheme ? (
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${singleTheme.dotClass}`}
                  />
                ) : (
                  <Users className="h-2.5 w-2.5 shrink-0" />
                )}
                <span className="truncate">{assignment.label}</span>
              </span>
            );
          })()}
          {assignment && assignment.mode === 'private' && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-secondary)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)] border border-[var(--border-subtle)]"
              title="Teacher only (hidden from students)"
            >
              <Lock className="h-2.5 w-2.5 shrink-0" />
              <span>Private</span>
            </span>
          )}
          {note.tags.slice(0, 2).map((tag) => (
            <span
              key={tag}
              className="inline-flex max-w-[90px] items-center truncate rounded-full border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/70 px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--text-muted)]"
            >
              #{tag}
            </span>
          ))}
          <span className="text-[10.5px] text-[var(--text-muted)]">
            {formatRelativeTime(note.updatedAt)}
          </span>
        </div>

        {/* Hover Actions */}
        {!readOnly && (
          <div
            className="flex items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
            onClick={(e) => e.stopPropagation()}
          >
            {isArchiveView ? (
              <>
                <button
                  type="button"
                  onClick={onRestore}
                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-emerald-600 cursor-pointer"
                  title="Restore note"
                  aria-label="Restore note"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onDeleteForever}
                  className="rounded p-1 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                  title="Delete permanently"
                  aria-label="Delete permanently"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onTogglePin}
                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] cursor-pointer"
                  title={note.pinned ? 'Unpin' : 'Pin note'}
                  aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
                >
                  <Pin className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onArchive}
                  className="rounded p-1 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                  title="Move to 7-day Archive"
                  aria-label="Archive note"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
