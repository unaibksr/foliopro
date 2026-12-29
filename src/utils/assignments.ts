import type { StudentProfile } from '../hooks/useUserRole';
import type { NoteMeta, NoteVisibility } from '../types/note';

export function getEffectiveVisibility(
  note: Pick<NoteMeta, 'noteVisibility' | 'assignedStudentIds'>,
): NoteVisibility {
  if (note.noteVisibility === 'private') return 'private';
  if (note.noteVisibility === 'selected') return 'selected';
  if (note.noteVisibility === 'all') return 'all';
  // Backwards compatibility: if assignedStudentIds has entries without explicit visibility
  if (note.assignedStudentIds && note.assignedStudentIds.length > 0) {
    return 'selected';
  }
  return 'all';
}

export function isNoteVisibleToStudent(
  note: Pick<NoteMeta, 'noteVisibility' | 'assignedStudentIds'>,
  studentId: string,
): boolean {
  const mode = getEffectiveVisibility(note);
  if (mode === 'private') return false;
  if (mode === 'all') return true;
  return Boolean(note.assignedStudentIds?.includes(studentId));
}

export function getAssignmentSummary(
  note: Pick<NoteMeta, 'noteVisibility' | 'assignedStudentIds'>,
  students: StudentProfile[],
): { mode: NoteVisibility; label: string; validIds: string[]; names: string[] } {
  const mode = getEffectiveVisibility(note);
  if (mode === 'private') {
    return { mode, label: 'Teacher only', validIds: [], names: [] };
  }
  if (mode === 'all') {
    return { mode, label: 'All students', validIds: [], names: [] };
  }

  const studentMap = new Map(students.map((s) => [s.id, s.name]));
  const ids = note.assignedStudentIds ?? [];
  const validIds = ids.filter((id) => studentMap.has(id));
  const names = validIds.map((id) => studentMap.get(id)!);

  if (names.length === 0) {
    return { mode: 'selected', label: 'No student', validIds: [], names: [] };
  }
  if (names.length === 1) {
    return { mode: 'selected', label: names[0], validIds, names };
  }
  return {
    mode: 'selected',
    label: `${names[0]} +${names.length - 1}`,
    validIds,
    names,
  };
}

export function countNotesForStudent(
  notes: NoteMeta[],
  studentId: string,
): { assigned: number; shared: number; total: number } {
  let assigned = 0;
  let shared = 0;
  for (const n of notes) {
    if (n.deleted) continue;
    const mode = getEffectiveVisibility(n);
    if (mode === 'selected' && n.assignedStudentIds?.includes(studentId)) {
      assigned++;
    } else if (mode === 'all') {
      shared++;
    }
  }
  return { assigned, shared, total: assigned + shared };
}
