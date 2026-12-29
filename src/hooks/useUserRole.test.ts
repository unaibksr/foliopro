import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { createElement } from 'react';
import { RoleGateModal } from '../components/Modals/RoleGateModal';
import { useUserRole } from './useUserRole';

const ROLE_KEY = 'foliopro.role.v1';
const STUDENTS_KEY = 'foliopro.students.v1';
const ACTIVE_STUDENT_KEY = 'foliopro.activeStudentId.v1';

describe('useUserRole and RoleGateModal', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ignores and removes legacy stored role keys on launch', () => {
    localStorage.setItem(ROLE_KEY, 'teacher');
    localStorage.setItem(ACTIVE_STUDENT_KEY, 'stu_legacy');

    const { result } = renderHook(() => useUserRole());

    expect(result.current.role).toBeNull();
    expect(result.current.activeStudent).toBeNull();
    expect(result.current.needsRoleSelection).toBe(true);
    expect(localStorage.getItem(ROLE_KEY)).toBeNull();
    expect(localStorage.getItem(ACTIVE_STUDENT_KEY)).toBeNull();
  });

  it('does not persist teacher selection across app reloads', () => {
    const first = renderHook(() => useUserRole());

    act(() => {
      first.result.current.selectTeacher();
    });

    expect(first.result.current.isTeacher).toBe(true);
    expect(first.result.current.needsRoleSelection).toBe(false);
    expect(localStorage.getItem(ROLE_KEY)).toBeNull();

    first.unmount();

    const reopened = renderHook(() => useUserRole());
    expect(reopened.result.current.role).toBeNull();
    expect(reopened.result.current.isTeacher).toBe(false);
    expect(reopened.result.current.needsRoleSelection).toBe(true);
  });

  it('persists student roster while prompting for role on every launch', () => {
    const first = renderHook(() => useUserRole());
    let createdId = '';

    act(() => {
      const res = first.result.current.addStudent('Ali');
      expect(res.ok).toBe(true);
      if (res.ok) createdId = res.student.id;
    });

    act(() => {
      first.result.current.selectStudent(createdId);
    });

    expect(first.result.current.isStudent).toBe(true);
    expect(first.result.current.activeStudent?.name).toBe('Ali');
    expect(first.result.current.needsRoleSelection).toBe(false);
    expect(localStorage.getItem(ROLE_KEY)).toBeNull();
    expect(localStorage.getItem(ACTIVE_STUDENT_KEY)).toBeNull();
    expect(localStorage.getItem(STUDENTS_KEY)).toContain('Ali');

    first.unmount();

    const reopened = renderHook(() => useUserRole());
    expect(reopened.result.current.students.map((s) => s.name)).toEqual(['Ali']);
    expect(reopened.result.current.role).toBeNull();
    expect(reopened.result.current.isStudent).toBe(false);
    expect(reopened.result.current.needsRoleSelection).toBe(true);
  });

  it('resets RoleGateModal back to the role choice step when reopened', () => {
    const onSelectTeacher = vi.fn();
    const onSelectStudent = vi.fn();
    const students = [{ id: 'stu_1', name: 'Sara', createdAt: 1 }];

    const { rerender } = render(
      createElement(RoleGateModal, {
        open: true,
        students,
        onSelectTeacher,
        onSelectStudent,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /I'm a Student/i }));
    expect(screen.getByText('Sara')).toBeInTheDocument();

    rerender(
      createElement(RoleGateModal, {
        open: false,
        students,
        onSelectTeacher,
        onSelectStudent,
      }),
    );

    rerender(
      createElement(RoleGateModal, {
        open: true,
        students,
        onSelectTeacher,
        onSelectStudent,
      }),
    );

    expect(screen.getByRole('button', { name: /I'm a Teacher/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /I'm a Student/i })).toBeInTheDocument();
  });
});
