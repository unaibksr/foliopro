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
  { id: 'stu_1', name: 'Ayesha', createdAt: 1 },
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
  it('treats legacy notes without visibility fields as visible to all students', () => {
    const legacy = makeNote();
    expect(getEffectiveVisibility(legacy)).toBe('all');
    expect(isNoteVisibleToStudent(legacy, 'stu_1')).toBe(true);
    expect(getAssignmentSummary(legacy, STUDENTS).label).toBe('All students');
  });

  it('hides private (teacher-only) notes from all students', () => {
    const priv = makeNote({ noteVisibility: 'private', assignedStudentIds: [] });
    expect(isNoteVisibleToStudent(priv, 'stu_1')).toBe(false);
    expect(isNoteVisibleToStudent(priv, 'stu_2')).toBe(false);
    expect(getAssignmentSummary(priv, STUDENTS).label).toBe('Teacher only');
  });

  it('restricts selected notes exclusively to assigned students', () => {
    const assigned = makeNote({
      noteVisibility: 'selected',
      assignedStudentIds: ['stu_1', 'stu_2'],
    });
    expect(isNoteVisibleToStudent(assigned, 'stu_1')).toBe(true);
    expect(isNoteVisibleToStudent(assigned, 'stu_2')).toBe(true);
    expect(isNoteVisibleToStudent(assigned, 'stu_3')).toBe(false);
    expect(getAssignmentSummary(assigned, STUDENTS).label).toBe('Ayesha +1');
  });

  it('does not leak selected notes with empty assignedStudentIds', () => {
    const orphaned = makeNote({
      noteVisibility: 'selected',
      assignedStudentIds: [],
    });
    expect(isNoteVisibleToStudent(orphaned, 'stu_1')).toBe(false);
    expect(getAssignmentSummary(orphaned, STUDENTS).label).toBe('No student');
  });

  it('counts assigned and shared active notes accurately per student', () => {
    const notes: NoteMeta[] = [
      makeNote({ id: 'a', noteVisibility: 'all' }),
      makeNote({ id: 'b', noteVisibility: 'private' }),
      makeNote({ id: 'c', noteVisibility: 'selected', assignedStudentIds: ['stu_1'] }),
      makeNote({ id: 'd', noteVisibility: 'selected', assignedStudentIds: ['stu_2'] }),
      makeNote({
        id: 'e',
        noteVisibility: 'selected',
        assignedStudentIds: ['stu_1'],
        deleted: true,
      }),
    ];
    expect(countNotesForStudent(notes, 'stu_1')).toEqual({
      assigned: 1,
      shared: 1,
      total: 2,
    });
    expect(countNotesForStudent(notes, 'stu_3')).toEqual({
      assigned: 0,
      shared: 1,
      total: 1,
    });
  });
});
