import { useState } from 'react';
import {
  Check,
  FileText,
  Pencil,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { StudentProfile } from '../../hooks/useUserRole';
import type { NoteMeta } from '../../types/note';
import { countNotesForStudent } from '../../utils/assignments';
import { getStudentTheme } from '../../utils/studentThemes';

interface ManageStudentsModalProps {
  open: boolean;
  students: StudentProfile[];
  notes: NoteMeta[];
  selectedStudentId: string | null;
  onAddStudent: (
    name: string,
  ) => { ok: true; student: StudentProfile } | { ok: false; error: string };
  onRenameStudent: (
    id: string,
    name: string,
  ) => { ok: true } | { ok: false; error: string };
  onRemoveStudent: (id: string) => void;
  onFilterByStudent: (studentId: string | null) => void;
  onClose: () => void;
}

export function ManageStudentsModal({
  open,
  students,
  notes,
  selectedStudentId,
  onAddStudent,
  onRenameStudent,
  onRemoveStudent,
  onFilterByStudent,
  onClose,
}: ManageStudentsModalProps) {
  const [draftName, setDraftName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  if (!open) return null;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onAddStudent(draftName);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setDraftName('');
    setError(null);
  };

  const handleRename = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    const res = onRenameStudent(id, editingName);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setEditingId(null);
    setEditingName('');
    setError(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-md no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Manage students"
        className="glass-popover max-h-[86vh] w-full max-w-md overflow-y-auto rounded-3xl p-5"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-strong)]">
              <Users className="h-4.5 w-4.5" />
            </span>
            <div>
              <h3 className="font-editorial text-lg font-bold text-[var(--text-heading)]">
                Students ({students.length})
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Add students and view notes assigned to each one.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            aria-label="Close students manager"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Add Student Form */}
        <form onSubmit={handleAdd} className="mt-4 flex items-center gap-2">
          <input
            autoFocus
            type="text"
            value={draftName}
            onChange={(e) => {
              setDraftName(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Enter student name…"
            aria-label="Student name"
            className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            className="glass-btn-accent inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Add Student
          </button>
        </form>

        {error && (
          <p className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-400">
            {error}
          </p>
        )}

        {/* Student List */}
        {students.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)]/55 p-6 text-center">
            <Users className="mx-auto h-7 w-7 text-[var(--text-muted)]/60" />
            <p className="mt-2 text-xs font-medium text-[var(--text-heading)]">
              No students added yet
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Add a student above, then assign notes to them from the top bar of any note.
            </p>
          </div>
        ) : (
          <ul className="mt-4 space-y-2">
            {students.map((student) => {
              const counts = countNotesForStudent(notes, student.id);
              const isFiltered = selectedStudentId === student.id;
              const theme = getStudentTheme(student);
              return (
                <li
                  key={student.id}
                  className={`flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 transition-colors ${
                    isFiltered
                      ? 'border-[var(--accent)]/45 bg-[var(--accent-soft)]/50'
                      : theme
                        ? theme.cardClass
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70'
                  }`}
                >
                  {editingId === student.id ? (
                    <form
                      onSubmit={(e) => handleRename(e, student.id)}
                      className="flex flex-1 items-center gap-1.5"
                    >
                      <input
                        autoFocus
                        type="text"
                        value={editingName}
                        onChange={(e) => {
                          setEditingName(e.target.value);
                          if (error) setError(null);
                        }}
                        aria-label="Edit student name"
                        className="min-w-0 flex-1 rounded-lg border border-[var(--accent)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-heading)] outline-none"
                      />
                      <button
                        type="submit"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent)] text-white hover:bg-[var(--accent-strong)] cursor-pointer"
                        aria-label="Save student name"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setEditingName('');
                          setError(null);
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                        aria-label="Cancel rename"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                            theme
                              ? theme.avatarClass
                              : 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                          }`}
                        >
                          {student.name.trim().charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[var(--text-heading)]">
                            {student.name}
                          </div>
                          <div className="text-[10.5px] text-[var(--text-muted)]">
                            {counts.assigned} {counts.assigned === 1 ? 'note' : 'notes'} assigned
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onFilterByStudent(isFiltered ? null : student.id);
                            onClose();
                          }}
                          className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[10.5px] font-medium transition-colors cursor-pointer ${
                            isFiltered
                              ? 'bg-[var(--accent)] text-white'
                              : 'border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent-strong)]'
                          }`}
                          title={
                            isFiltered
                              ? 'Clear student filter'
                              : `Show notes for ${student.name}`
                          }
                        >
                          <FileText className="h-3 w-3" />
                          <span>{isFiltered ? 'Showing' : 'Notes'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(student.id);
                            setEditingName(student.name);
                            setError(null);
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
                          title={`Rename ${student.name}`}
                          aria-label={`Rename ${student.name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveStudent(student.id)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                          title={`Remove ${student.name}`}
                          aria-label={`Remove ${student.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <p className="mt-4 text-[11px] leading-relaxed text-[var(--text-muted)]">
          Tip: While filtering notes by a student, clicking <strong>+ New</strong> automatically assigns the new note to them.
        </p>
      </div>
    </div>
  );
}
