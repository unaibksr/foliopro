import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_STUDENTS,
  inferStudentTheme,
  isStudentThemeKey,
  matchDefaultStudentSpec,
  normalizeStudentName,
  type StudentThemeKey,
} from '../utils/studentThemes';

export type UserRole = 'teacher' | 'student';

export interface StudentProfile {
  id: string;
  name: string;
  createdAt: number;
  theme?: StudentThemeKey;
}

const ROLE_KEY = 'foliopro.role.v1';
const STUDENTS_KEY = 'foliopro.students.v1';
const ACTIVE_STUDENT_KEY = 'foliopro.activeStudentId.v1';
const DISMISSED_DEFAULTS_KEY = 'foliopro.dismissedDefaultStudents.v1';
const TEACHER_PIN_HASH_KEY = 'foliopro.teacherPinHash.v1';

async function hashTeacherPin(pin: string): Promise<string> {
  const salted = `foliopro-pin-v1:${pin}`;
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const data = new TextEncoder().encode(salted);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic FNV-1a fallback when SubtleCrypto is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < salted.length; i++) {
    const c = salted.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `fnv:${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function readTeacherPinHash(): string | null {
  try {
    const raw = localStorage.getItem(TEACHER_PIN_HASH_KEY);
    return raw && raw.trim().length > 0 ? raw : null;
  } catch {
    return null;
  }
}

function readDismissedDefaultIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISSED_DEFAULTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

function writeDismissedDefaultIds(ids: Set<string>): void {
  try {
    if (ids.size === 0) {
      localStorage.removeItem(DISMISSED_DEFAULTS_KEY);
    } else {
      localStorage.setItem(DISMISSED_DEFAULTS_KEY, JSON.stringify(Array.from(ids)));
    }
  } catch {
    // ignore storage errors
  }
}

function readStoredStudents(): StudentProfile[] {
  let existing: StudentProfile[] = [];
  try {
    const raw = localStorage.getItem(STUDENTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        existing = parsed
          .filter(
            (s): s is StudentProfile =>
              typeof s === 'object' &&
              s !== null &&
              typeof s.id === 'string' &&
              typeof s.name === 'string' &&
              s.name.trim().length > 0,
          )
          .map((s) => {
            const theme = isStudentThemeKey(s.theme)
              ? s.theme
              : (inferStudentTheme(s.name) ?? undefined);
            return {
              id: s.id,
              name: s.name,
              createdAt: typeof s.createdAt === 'number' ? s.createdAt : Date.now(),
              ...(theme ? { theme } : {}),
            };
          });
      }
    }
  } catch {
    existing = [];
  }

  const dismissed = readDismissedDefaultIds();
  const merged = existing.map((s) => ({ ...s }));
  const now = Date.now();

  DEFAULT_STUDENTS.forEach((spec, idx) => {
    if (dismissed.has(spec.id)) return;
    const matchIdx = merged.findIndex(
      (s) =>
        s.id === spec.id || spec.aliases.includes(normalizeStudentName(s.name)),
    );
    if (matchIdx >= 0) {
      if (!merged[matchIdx].theme) {
        merged[matchIdx] = { ...merged[matchIdx], theme: spec.theme };
      }
      return;
    }
    merged.push({
      id: spec.id,
      name: spec.name,
      theme: spec.theme,
      createdAt: now + idx,
    });
  });

  return merged;
}

function createStudentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `stu_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `stu_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function useUserRole() {
  const [role, setRole] = useState<UserRole | null>(null);
  const [students, setStudents] = useState<StudentProfile[]>(() => readStoredStudents());
  const [activeStudentId, setActiveStudentId] = useState<string | null>(null);
  const [teacherPinHash, setTeacherPinHash] = useState<string | null>(() =>
    readTeacherPinHash(),
  );
  const studentsRef = useRef(students);
  studentsRef.current = students;

  useEffect(() => {
    try {
      localStorage.removeItem(ROLE_KEY);
      localStorage.removeItem(ACTIVE_STUDENT_KEY);
    } catch {
      // ignore storage quota / privacy errors
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STUDENTS_KEY, JSON.stringify(students));
    } catch {
      // ignore
    }
  }, [students]);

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
      const spec = matchDefaultStudentSpec({ name });
      if (spec) {
        const dismissed = readDismissedDefaultIds();
        if (dismissed.delete(spec.id)) {
          writeDismissedDefaultIds(dismissed);
        }
      }
      const inferredTheme = inferStudentTheme(name) ?? undefined;
      const student: StudentProfile = {
        id: createStudentId(),
        name,
        createdAt: Date.now(),
        ...(inferredTheme ? { theme: inferredTheme } : {}),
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
      const inferred = inferStudentTheme(name);
      setStudents((prev) =>
        prev.map((s) =>
          s.id === id ? { ...s, name, theme: inferred ?? s.theme } : s,
        ),
      );
      return { ok: true };
    },
    [students],
  );

  const removeStudent = useCallback((id: string) => {
    const target = studentsRef.current.find((s) => s.id === id);
    if (target) {
      const spec = matchDefaultStudentSpec(target);
      if (spec) {
        const dismissed = readDismissedDefaultIds();
        dismissed.add(spec.id);
        writeDismissedDefaultIds(dismissed);
      }
    }
    setStudents((prev) => prev.filter((s) => s.id !== id));
    setActiveStudentId((prev) => (prev === id ? null : prev));
  }, []);

  const switchRole = useCallback(() => {
    setRole(null);
    setActiveStudentId(null);
  }, []);

  const reloadStudents = useCallback(() => {
    setStudents(readStoredStudents());
  }, []);

  const setTeacherPin = useCallback(
    async (
      rawPin: string,
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      const pin = rawPin.trim();
      if (!/^\d{4,8}$/.test(pin)) {
        return { ok: false, error: 'PIN must be 4 to 8 digits.' };
      }
      const hash = await hashTeacherPin(pin);
      try {
        localStorage.setItem(TEACHER_PIN_HASH_KEY, hash);
      } catch {
        return { ok: false, error: 'Unable to save PIN in browser storage.' };
      }
      setTeacherPinHash(hash);
      return { ok: true };
    },
    [],
  );

  const clearTeacherPin = useCallback(() => {
    try {
      localStorage.removeItem(TEACHER_PIN_HASH_KEY);
    } catch {
      // ignore storage errors
    }
    setTeacherPinHash(null);
  }, []);

  const verifyTeacherPin = useCallback(
    async (rawPin: string): Promise<boolean> => {
      const stored = teacherPinHash ?? readTeacherPinHash();
      if (!stored) return true;
      const hash = await hashTeacherPin(rawPin.trim());
      return hash === stored;
    },
    [teacherPinHash],
  );

  return {
    role,
    isTeacher,
    isStudent,
    needsRoleSelection,
    students,
    activeStudent,
    hasTeacherPin: Boolean(teacherPinHash),
    selectTeacher,
    selectStudent,
    addStudent,
    renameStudent,
    removeStudent,
    reloadStudents,
    setTeacherPin,
    clearTeacherPin,
    verifyTeacherPin,
    switchRole,
  };
}
