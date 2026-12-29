import { useCallback, useEffect, useMemo, useState } from 'react';

export type UserRole = 'teacher' | 'student';

export interface StudentProfile {
  id: string;
  name: string;
  createdAt: number;
}

const ROLE_KEY = 'foliopro.role.v1';
const STUDENTS_KEY = 'foliopro.students.v1';
const ACTIVE_STUDENT_KEY = 'foliopro.activeStudentId.v1';

function readStoredRole(): UserRole | null {
  try {
    const val = localStorage.getItem(ROLE_KEY);
    return val === 'teacher' || val === 'student' ? val : null;
  } catch {
    return null;
  }
}

function readStoredStudents(): StudentProfile[] {
  try {
    const raw = localStorage.getItem(STUDENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is StudentProfile =>
        typeof s === 'object' &&
        s !== null &&
        typeof s.id === 'string' &&
        typeof s.name === 'string' &&
        s.name.trim().length > 0,
    );
  } catch {
    return [];
  }
}

function readStoredActiveStudentId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_STUDENT_KEY) || null;
  } catch {
    return null;
  }
}

function createStudentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `stu_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `stu_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function useUserRole() {
  const [role, setRole] = useState<UserRole | null>(() => readStoredRole());
  const [students, setStudents] = useState<StudentProfile[]>(() => readStoredStudents());
  const [activeStudentId, setActiveStudentId] = useState<string | null>(() =>
    readStoredActiveStudentId(),
  );

  useEffect(() => {
    try {
      if (role) {
        localStorage.setItem(ROLE_KEY, role);
      } else {
        localStorage.removeItem(ROLE_KEY);
      }
    } catch {
      // ignore storage quota / privacy errors
    }
  }, [role]);

  useEffect(() => {
    try {
      localStorage.setItem(STUDENTS_KEY, JSON.stringify(students));
    } catch {
      // ignore
    }
  }, [students]);

  useEffect(() => {
    try {
      if (activeStudentId) {
        localStorage.setItem(ACTIVE_STUDENT_KEY, activeStudentId);
      } else {
        localStorage.removeItem(ACTIVE_STUDENT_KEY);
      }
    } catch {
      // ignore
    }
  }, [activeStudentId]);

  const activeStudent = useMemo(
    () => students.find((s) => s.id === activeStudentId) ?? null,
    [students, activeStudentId],
  );

  const isTeacher = role === 'teacher';
  const isStudent = role === 'student' && activeStudent !== null;
  const needsRoleSelection = role === null || (role === 'student' && activeStudent === null);

  const selectTeacher = useCallback(() => {
    setRole('teacher');
    setActiveStudentId(null);
  }, []);

  const selectStudent = useCallback((studentId: string) => {
    setRole('student');
    setActiveStudentId(studentId);
  }, []);

  const addStudent = useCallback(
    (rawName: string): { ok: true; student: StudentProfile } | { ok: false; error: string } => {
      const name = rawName.trim();
      if (!name) {
        return { ok: false, error: 'Please enter a student name.' };
      }
      const duplicate = students.some((s) => s.name.toLowerCase() === name.toLowerCase());
      if (duplicate) {
        return { ok: false, error: `"${name}" is already in the student list.` };
      }
      const student: StudentProfile = {
        id: createStudentId(),
        name,
        createdAt: Date.now(),
      };
      setStudents((prev) => [...prev, student]);
      return { ok: true, student };
    },
    [students],
  );

  const renameStudent = useCallback(
    (id: string, rawName: string): { ok: true } | { ok: false; error: string } => {
      const name = rawName.trim();
      if (!name) {
        return { ok: false, error: 'Student name cannot be empty.' };
      }
      const duplicate = students.some(
        (s) => s.id !== id && s.name.toLowerCase() === name.toLowerCase(),
      );
      if (duplicate) {
        return { ok: false, error: `"${name}" is already in the student list.` };
      }
      setStudents((prev) => prev.map((s) => (s.id === id ? { ...s, name } : s)));
      return { ok: true };
    },
    [students],
  );

  const removeStudent = useCallback((id: string) => {
    setStudents((prev) => prev.filter((s) => s.id !== id));
    setActiveStudentId((prev) => (prev === id ? null : prev));
  }, []);

  const switchRole = useCallback(() => {
    setRole(null);
    setActiveStudentId(null);
  }, []);

  return {
    role,
    isTeacher,
    isStudent,
    needsRoleSelection,
    students,
    activeStudent,
    selectTeacher,
    selectStudent,
    addStudent,
    renameStudent,
    removeStudent,
    switchRole,
  };
}
