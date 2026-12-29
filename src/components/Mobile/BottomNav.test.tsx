import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BottomNav } from './BottomNav';
import { VaultBackupModal } from '../Modals/VaultBackupModal';

const STUDENTS = [
  { id: 'stu_1', name: '8 red', createdAt: 1 },
  { id: 'stu_2', name: 'Ali', createdAt: 2 },
];

describe('BottomNav and Settings role switcher', () => {
  it('renders Settings instead of Search on the bottom right and invokes onOpenSettings', () => {
    const onOpenSettings = vi.fn();

    render(
      <BottomNav
        activeTab="notes"
        onSelectTab={vi.fn()}
        onNewNote={vi.fn()}
        onOpenSettings={onOpenSettings}
      />,
    );

    expect(screen.getByRole('button', { name: /Notes/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Folders/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Search/i })).toBeNull();

    const settingsBtn = screen.getByRole('button', { name: /Settings/i });
    fireEvent.click(settingsBtn);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('switches directly between Teacher and students from Settings in Teacher mode', () => {
    const onSelectTeacher = vi.fn();
    const onSelectStudent = vi.fn();
    const onClose = vi.fn();

    render(
      <VaultBackupModal
        open={true}
        userEmail={null}
        role="teacher"
        activeStudent={null}
        students={STUDENTS}
        onAddStudent={vi.fn()}
        onRenameStudent={vi.fn()}
        onRemoveStudent={vi.fn()}
        onSelectTeacher={onSelectTeacher}
        onSelectStudent={onSelectStudent}
        onSwitchRole={vi.fn()}
        onClose={onClose}
        onVaultImported={vi.fn()}
      />,
    );

    const teacherPill = screen.getByRole('button', { name: /^Teacher$/i });
    const redPill = screen.getByRole('button', { name: /^8 red$/i });
    const aliPill = screen.getByRole('button', { name: /^Ali$/i });

    expect(teacherPill).toHaveAttribute('aria-pressed', 'true');
    expect(redPill).toHaveAttribute('aria-pressed', 'false');
    expect(aliPill).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(redPill);
    expect(onSelectStudent).toHaveBeenCalledWith('stu_1');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('allows switching back to Teacher or another student from Settings in Student mode', () => {
    const onSelectTeacher = vi.fn();
    const onSelectStudent = vi.fn();
    const onClose = vi.fn();

    render(
      <VaultBackupModal
        open={true}
        userEmail={null}
        role="student"
        activeStudent={STUDENTS[0]}
        students={STUDENTS}
        onAddStudent={vi.fn()}
        onRenameStudent={vi.fn()}
        onRemoveStudent={vi.fn()}
        onSelectTeacher={onSelectTeacher}
        onSelectStudent={onSelectStudent}
        onSwitchRole={vi.fn()}
        onClose={onClose}
        onVaultImported={vi.fn()}
      />,
    );

    const teacherPill = screen.getByRole('button', { name: /^Teacher$/i });
    const redPill = screen.getByRole('button', { name: /^8 red$/i });
    const aliPill = screen.getByRole('button', { name: /^Ali$/i });

    expect(redPill).toHaveAttribute('aria-pressed', 'true');
    expect(teacherPill).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(aliPill);
    expect(onSelectStudent).toHaveBeenCalledWith('stu_2');

    fireEvent.click(teacherPill);
    expect(onSelectTeacher).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
