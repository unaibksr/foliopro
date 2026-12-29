import { useEffect, useRef, useState } from 'react';
import { Check, Lock, UserPlus, Users } from 'lucide-react';
import type { StudentProfile } from '../../hooks/useUserRole';
import type { NoteVisibility } from '../../types/note';
import { getAssignmentSummary } from '../../utils/assignments';
import { getStudentTheme } from '../../utils/studentThemes';

interface StudentAssignmentSelectorProps {
  noteVisibility?: NoteVisibility;
  assignedStudentIds?: string[];
  students: StudentProfile[];
  onChange: (patch: {
    noteVisibility: NoteVisibility;
    assignedStudentIds: string[];
  }) => void;
  onAddStudent: (
    name: string,
  ) => { ok: true; student: StudentProfile } | { ok: false; error: string };
}

export function StudentAssignmentSelector({
  noteVisibility,
  assignedStudentIds,
  students,
  onChange,
  onAddStudent,
}: StudentAssignmentSelectorProps) {
  const [open, setOpen] = useState(false);
  const [newStudentName, setNewStudentName] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const summary = getAssignmentSummary(
    { noteVisibility, assignedStudentIds },
    students,
  );
  const selectedSet = new Set(summary.validIds);

  const toggleStudent = (studentId: string) => {
    const next = new Set(selectedSet);
    if (next.has(studentId)) {
      next.delete(studentId);
    } else {
      next.add(studentId);
    }
    const nextIds = Array.from(next);
    if (nextIds.length === 0) {
      // If teacher unchecks the last student, keep it private until reassigned
      onChange({ noteVisibility: 'private', assignedStudentIds: [] });
    } else {
      onChange({ noteVisibility: 'selected', assignedStudentIds: nextIds });
    }
  };

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onAddStudent(newStudentName);
    if (!res.ok) {
      setAddError(res.error);
      return;
    }
    // Automatically assign this note to the newly added student
    const nextIds = Array.from(new Set([...selectedSet, res.student.id]));
    onChange({ noteVisibility: 'selected', assignedStudentIds: nextIds });
    setNewStudentName('');
    setAddError(null);
  };

  const isRestricted = summary.mode !== 'all';
  const singleStudentTheme =
    summary.mode === 'selected' && summary.validIds.length === 1
      ? getStudentTheme(students.find((s) => s.id === summary.validIds[0]))
      : null;

  return (
    <div ref={ref} className="md:relative no-print">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
          summary.mode === 'selected'
            ? singleStudentTheme
              ? singleStudentTheme.pillClass
              : 'border border-[var(--accent)]/35 bg-[var(--accent-soft)]/80 text-[var(--accent-strong)] hover:border-[var(--accent)]'
            : summary.mode === 'private'
              ? 'border border-[var(--border-strong)] bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-heading)]'
              : 'glass-pill text-[var(--text-primary)]'
        }`}
        title={
          summary.mode === 'selected' && summary.names.length > 0
            ? `Assigned to: ${summary.names.join(', ')}`
            : 'Teacher only — hidden from students until assigned'
        }
        aria-label="Assign note to students"
        aria-expanded={open}
      >
        {summary.mode === 'private' ? (
          <Lock className="h-3 w-3 shrink-0" />
        ) : singleStudentTheme ? (
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${singleStudentTheme.dotClass}`}
          />
        ) : (
          <Users
            className={`h-3 w-3 shrink-0 ${
              isRestricted ? 'text-[var(--accent-strong)]' : 'text-[var(--text-muted)]'
            }`}
          />
        )}
        <span className="max-w-[115px] truncate">{summary.label}</span>
      </button>

      {open && (
        <div className="glass-popover absolute inset-x-3 top-full z-50 mx-auto mt-1.5 max-w-xs rounded-2xl p-2 md:inset-x-auto md:left-0 md:top-9 md:mx-0 md:mt-0 md:w-64">
          <div className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Assign Note To
          </div>

          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                onChange({ noteVisibility: 'private', assignedStudentIds: [] });
                setOpen(false);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Lock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span>Teacher only (unassigned)</span>
              </span>
              {summary.mode === 'private' && (
                <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
              )}
            </button>

            {students.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onChange({
                    noteVisibility: 'selected',
                    assignedStudentIds: students.map((s) => s.id),
                  });
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Users className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Assign to all students</span>
                </span>
                {summary.mode === 'selected' &&
                  selectedSet.size === students.length && (
                    <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                  )}
              </button>
            )}
          </div>

          <div className="my-2 h-px bg-[var(--border-subtle)]" />

          <div className="mb-1 flex items-center justify-between px-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Specific Students
            </span>
            {summary.mode === 'selected' && summary.validIds.length > 0 && (
              <span className="text-[10px] font-medium text-[var(--accent-strong)]">
                {summary.validIds.length} selected
              </span>
            )}
          </div>

          {students.length === 0 ? (
            <p className="px-2 py-1.5 text-[11px] text-[var(--text-muted)]">
              No students yet. Add one below to assign this note.
            </p>
          ) : (
            <div className="max-h-44 space-y-0.5 overflow-y-auto">
              {students.map((student) => {
                const checked =
                  summary.mode === 'selected' && selectedSet.has(student.id);
                const theme = getStudentTheme(student);
                return (
                  <button
                    key={student.id}
                    type="button"
                    onClick={() => toggleStudent(student.id)}
                    aria-pressed={checked}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                      checked
                        ? 'bg-[var(--accent-soft)]/70 text-[var(--text-heading)] font-medium'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                          theme
                            ? theme.avatarClass
                            : 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                        }`}
                      >
                        {student.name.trim().charAt(0).toUpperCase()}
                      </span>
                      <span className="truncate">{student.name}</span>
                    </span>
                    <span
                      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                        checked
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-[var(--border-strong)] bg-transparent'
                      }`}
                    >
                      {checked && <Check className="h-2.5 w-2.5" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Quick inline add student */}
          <form
            onSubmit={handleQuickAdd}
            className="mt-2 border-t border-[var(--border-subtle)] pt-2"
          >
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newStudentName}
                onChange={(e) => {
                  setNewStudentName(e.target.value);
                  if (addError) setAddError(null);
                }}
                placeholder="New student name…"
                aria-label="Quick add student"
                className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-white hover:bg-[var(--accent-strong)] cursor-pointer"
                title="Add student & assign this note"
                aria-label="Add and assign student"
              >
                <UserPlus className="h-3.5 w-3.5" />
              </button>
            </div>
            {addError && (
              <p className="mt-1 px-0.5 text-[10.5px] text-rose-600 dark:text-rose-400">
                {addError}
              </p>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
