import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { createElement } from 'react';
import { RoleGateModal } from '../components/Modals/RoleGateModal';
import { getStudentTheme, inferStudentTheme } from '../utils/studentThemes';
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
    expect(reopened.result.current.students.map((s) => s.name)).toEqual([
      '8 Red',
      '6 Purple',
      '4 Orange',
      'Ali',
    ]);
    expect(reopened.result.current.role).toBeNull();
    expect(reopened.result.current.isStudent).toBe(false);
    expect(reopened.result.current.needsRoleSelection).toBe(true);
  });

  it('pre-populates 8 Red, 6 Purple, and 4 Orange with matching themes on fresh launch', () => {
    const { result } = renderHook(() => useUserRole());

    expect(
      result.current.students.map((s) => ({ id: s.id, name: s.name, theme: s.theme })),
    ).toEqual([
      { id: 'stu_8_red', name: '8 Red', theme: 'red' },
      { id: 'stu_6_purple', name: '6 Purple', theme: 'purple' },
      { id: 'stu_4_orange', name: '4 Orange', theme: 'orange' },
    ]);
  });

  it('preserves existing 8 red student ID without duplicating and seeds missing defaults', () => {
    localStorage.setItem(
      STUDENTS_KEY,
      JSON.stringify([{ id: 'stu_existing', name: '8 red', createdAt: 100 }]),
    );

    const { result } = renderHook(() => useUserRole());

    expect(
      result.current.students.map((s) => ({ id: s.id, name: s.name, theme: s.theme })),
    ).toEqual([
      { id: 'stu_existing', name: '8 red', theme: 'red' },
      { id: 'stu_6_purple', name: '6 Purple', theme: 'purple' },
      { id: 'stu_4_orange', name: '4 Orange', theme: 'orange' },
    ]);
  });

  it('persists removal of a default student across reloads and clears dismissal if re-added', () => {
    const first = renderHook(() => useUserRole());

    act(() => {
      first.result.current.removeStudent('stu_6_purple');
    });
    expect(first.result.current.students.map((s) => s.id)).toEqual([
      'stu_8_red',
      'stu_4_orange',
    ]);
    first.unmount();

    const reopened = renderHook(() => useUserRole());
    expect(reopened.result.current.students.map((s) => s.id)).toEqual([
      'stu_8_red',
      'stu_4_orange',
    ]);

    act(() => {
      const res = reopened.result.current.addStudent('6 Purple');
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.student.theme).toBe('purple');
    });
    expect(localStorage.getItem('foliopro.dismissedDefaultStudents.v1')).toBeNull();
  });

  it('infers all 8 color themes and gives every student a deterministic palette', () => {
    expect(inferStudentTheme('8 Red')).toBe('red');
    expect(inferStudentTheme('7 Red')).toBe('red');
    expect(inferStudentTheme('Six Purple')).toBe('purple');
    expect(inferStudentTheme('4 orange')).toBe('orange');
    expect(inferStudentTheme('5 Blue')).toBe('blue');
    expect(inferStudentTheme('7 Green')).toBe('green');
    expect(inferStudentTheme('9 Pink')).toBe('pink');
    expect(inferStudentTheme('3 Teal')).toBe('teal');
    expect(inferStudentTheme('2 Yellow')).toBe('yellow');
    expect(inferStudentTheme('Ali')).toBeNull();
    expect(getStudentTheme(null)).toBeNull();
    const aliFirst = getStudentTheme({ name: 'Ali' });
    const aliSecond = getStudentTheme({ name: 'ali' });
    expect(aliFirst).not.toBeNull();
    expect(aliFirst?.key).toBe(aliSecond?.key);
    expect(getStudentTheme({ name: '7 Red' })?.key).toBe('red');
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

  it('renders themed red, purple, and orange student cards in RoleGateModal', () => {
    render(
      createElement(RoleGateModal, {
        open: true,
        students: [
          { id: 'stu_8_red', name: '8 Red', theme: 'red', createdAt: 1 },
          { id: 'stu_6_purple', name: '6 Purple', theme: 'purple', createdAt: 2 },
          { id: 'stu_4_orange', name: '4 Orange', theme: 'orange', createdAt: 3 },
        ],
        onSelectTeacher: vi.fn(),
        onSelectStudent: vi.fn(),
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /I'm a Student/i }));

    expect(screen.getByRole('button', { name: /8 Red/i }).className).toContain(
      'border-red-500/30',
    );
    expect(screen.getByRole('button', { name: /6 Purple/i }).className).toContain(
      'border-purple-500/30',
    );
    expect(screen.getByRole('button', { name: /4 Orange/i }).className).toContain(
      'border-orange-500/30',
    );
  });

  it('supports optional Teacher PIN set, verify, and clear', async () => {
    const { result } = renderHook(() => useUserRole());
    expect(result.current.hasTeacherPin).toBe(false);

    let badRes: { ok: boolean; error?: string } = { ok: false };
    await act(async () => {
      badRes = await result.current.setTeacherPin('12');
    });
    expect(badRes.ok).toBe(false);

    let okRes: { ok: boolean } = { ok: false };
    await act(async () => {
      okRes = await result.current.setTeacherPin('1234');
    });
    expect(okRes.ok).toBe(true);
    expect(result.current.hasTeacherPin).toBe(true);

    expect(await result.current.verifyTeacherPin('9999')).toBe(false);
    expect(await result.current.verifyTeacherPin('1234')).toBe(true);

    act(() => {
      result.current.clearTeacherPin();
    });
    expect(result.current.hasTeacherPin).toBe(false);
  });

  it('prompts for Teacher PIN in RoleGateModal when enabled', async () => {
    const onSelectTeacher = vi.fn();
    const onVerifyTeacherPin = vi.fn(async (pin: string) => pin === '4321');

    render(
      createElement(RoleGateModal, {
        open: true,
        students: [],
        hasTeacherPin: true,
        onVerifyTeacherPin,
        onSelectTeacher,
        onSelectStudent: vi.fn(),
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /I'm a Teacher/i }));
    expect(onSelectTeacher).not.toHaveBeenCalled();

    const input = screen.getByLabelText('Teacher PIN');
    fireEvent.change(input, { target: { value: '0000' } });
    fireEvent.click(screen.getByRole('button', { name: /Unlock Teacher Mode/i }));
    expect(await screen.findByText(/Incorrect Teacher PIN/i)).toBeInTheDocument();
    expect(onSelectTeacher).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '4321' } });
    fireEvent.click(screen.getByRole('button', { name: /Unlock Teacher Mode/i }));
    await vi.waitFor(() => {
      expect(onSelectTeacher).toHaveBeenCalledTimes(1);
    });
  });
});
