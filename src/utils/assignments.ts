import type { StudentProfile } from '../hooks/useUserRole';
import type { NoteMeta, NoteVisibility } from '../types/note';

export function getEffectiveVisibility(
  note: Pick<NoteMeta, 'noteVisibility' | 'assignedStudentIds'>,
): NoteVisibility {
  if (note.noteVisibility === 'private') return 'private';
  if (note.assignedStudentIds && note.assignedStudentIds.length > 0) {
    return 'selected';
  }
  return 'private';
}

export function isNoteVisibleToStudent(
  note: Pick<NoteMeta, 'noteVisibility' | 'assignedStudentIds'>,
  studentId: string,
): boolean {
  if (note.noteVisibility === 'private') return false;
  return Boolean(note.assignedStudentIds?.includes(studentId));
}

export function getAssignmentSummary(
  note: Pick<NoteMeta, 'noteVisibility' | 'assignedStudentIds'>,
  students: StudentProfile[],
): { mode: NoteVisibility; label: string; validIds: string[]; names: string[] } {
  if (note.noteVisibility === 'private') {
    return { mode: 'private', label: 'Teacher only', validIds: [], names: [] };
  }

  const studentMap = new Map(students.map((s) => [s.id, s.name]));
  const ids = note.assignedStudentIds ?? [];
  const validIds = ids.filter((id) => studentMap.has(id));
  const names = validIds.map((id) => studentMap.get(id)!);

  if (validIds.length === 0) {
    return { mode: 'private', label: 'Teacher only', validIds: [], names: [] };
  }
  if (names.length === 1) {
    return { mode: 'selected', label: names[0], validIds, names };
  }
  if (students.length > 1 && names.length === students.length) {
    return { mode: 'selected', label: 'All students', validIds, names };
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
  for (const n of notes) {
    if (n.deleted) continue;
    if (isNoteVisibleToStudent(n, studentId)) {
      assigned++;
    }
  }
  return { assigned, shared: 0, total: assigned };
}
