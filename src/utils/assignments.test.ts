import { describe, expect, it } from 'vitest';
import type { StudentProfile } from '../hooks/useUserRole';
import type { NoteMeta } from '../types/note';
import {
  countNotesForStudent,
  getAssignmentSummary,
  getEffectiveVisibility,
  isNoteVisibleToStudent,
} from './assignments';

const STUDENTS: StudentProfile[] = [
  { id: 'stu_1', name: '8 red', createdAt: 1 },
  { id: 'stu_2', name: 'Ali', createdAt: 2 },
  { id: 'stu_3', name: 'Zara', createdAt: 3 },
];

function makeNote(overrides: Partial<NoteMeta> = {}): NoteMeta {
  return {
    id: overrides.id ?? 'note_1',
    title: 'Test Note',
    snippet: '',
    folderId: null,
    subject: null,
    pinned: false,
    tags: [],
    links: [],
    wordCount: 0,
    readingTime: 1,
    updatedAt: 1,
    synced: false,
    deleted: false,
    ...overrides,
  };
}

describe('note assignment utilities', () => {
  it('hides unassigned and legacy all notes from all students', () => {
    const missingVisibility = makeNote({ id: 'legacy_missing' });
    const legacyAll = makeNote({
      id: 'legacy_all',
      noteVisibility: 'all',
      assignedStudentIds: [],
    });

    expect(getEffectiveVisibility(missingVisibility)).toBe('private');
    expect(getEffectiveVisibility(legacyAll)).toBe('private');
    expect(isNoteVisibleToStudent(missingVisibility, 'stu_1')).toBe(false);
    expect(isNoteVisibleToStudent(legacyAll, 'stu_1')).toBe(false);
    expect(getAssignmentSummary(missingVisibility, STUDENTS).label).toBe('Teacher only');
    expect(getAssignmentSummary(legacyAll, STUDENTS).label).toBe('Teacher only');
  });

  it('hides private notes from all students even with stale assignedStudentIds', () => {
    const priv = makeNote({
      noteVisibility: 'private',
      assignedStudentIds: ['stu_1', 'stu_2'],
    });
    expect(getEffectiveVisibility(priv)).toBe('private');
    expect(isNoteVisibleToStudent(priv, 'stu_1')).toBe(false);
    expect(isNoteVisibleToStudent(priv, 'stu_2')).toBe(false);
    expect(getAssignmentSummary(priv, STUDENTS).label).toBe('Teacher only');
  });

  it('restricts assigned notes exclusively to assigned students', () => {
    const assigned = makeNote({
      noteVisibility: 'selected',
      assignedStudentIds: ['stu_1', 'stu_2'],
    });
    expect(getEffectiveVisibility(assigned)).toBe('selected');
    expect(isNoteVisibleToStudent(assigned, 'stu_1')).toBe(true);
    expect(isNoteVisibleToStudent(assigned, 'stu_2')).toBe(true);
    expect(isNoteVisibleToStudent(assigned, 'stu_3')).toBe(false);
    expect(getAssignmentSummary(assigned, STUDENTS).label).toBe('8 red +1');
  });

  it('shows only the 1 assigned topic to 8 red out of 4 notes', () => {
    const notes: NoteMeta[] = [
      makeNote({ id: 'n1', noteVisibility: 'all', assignedStudentIds: [] }),
      makeNote({ id: 'n2', noteVisibility: 'private', assignedStudentIds: [] }),
      makeNote({ id: 'n3' }),
      makeNote({
        id: 'n4',
        title: 'Assigned Topic',
        noteVisibility: 'selected',
        assignedStudentIds: ['stu_1'],
      }),
    ];

    const visibleTo8Red = notes.filter((n) => isNoteVisibleToStudent(n, 'stu_1'));
    expect(visibleTo8Red.map((n) => n.id)).toEqual(['n4']);
    expect(countNotesForStudent(notes, 'stu_1')).toEqual({
      assigned: 1,
      shared: 0,
      total: 1,
    });
    expect(countNotesForStudent(notes, 'stu_2')).toEqual({
      assigned: 0,
      shared: 0,
      total: 0,
    });
  });

  it('summarizes assignment labels accurately across all cases', () => {
    const single = makeNote({
      noteVisibility: 'selected',
      assignedStudentIds: ['stu_1'],
    });
    const subset = makeNote({
      noteVisibility: 'selected',
      assignedStudentIds: ['stu_1', 'stu_2'],
    });
    const everyone = makeNote({
      noteVisibility: 'selected',
      assignedStudentIds: ['stu_1', 'stu_2', 'stu_3'],
    });
    const staleOnly = makeNote({
      noteVisibility: 'selected',
      assignedStudentIds: ['deleted_student'],
    });

    expect(getAssignmentSummary(single, STUDENTS).label).toBe('8 red');
    expect(getAssignmentSummary(subset, STUDENTS).label).toBe('8 red +1');
    expect(getAssignmentSummary(everyone, STUDENTS).label).toBe('All students');
    expect(getAssignmentSummary(staleOnly, STUDENTS)).toEqual({
      mode: 'private',
      label: 'Teacher only',
      validIds: [],
      names: [],
    });
  });
});
