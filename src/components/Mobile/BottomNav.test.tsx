import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { NoteMeta } from '../../types/note';
import { BottomNav } from './BottomNav';
import { SubjectGrid } from './SubjectGrid';
import { VaultBackupModal } from '../Modals/VaultBackupModal';

const STUDENTS = [
  { id: 'stu_1', name: '8 red', createdAt: 1 },
  { id: 'stu_2', name: 'Ali', createdAt: 2 },
];

function makeNote(overrides: Partial<NoteMeta>): NoteMeta {
  return {
    id: overrides.id ?? 'note_1',
    title: 'Sample',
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

describe('BottomNav, SubjectGrid, and Settings role switcher', () => {
  it('renders Notes, Subjects, and Settings (no Folders or Search)', () => {
    const onSelectTab = vi.fn();
    const onOpenSettings = vi.fn();

    render(
      <BottomNav
        activeTab="notes"
        onSelectTab={onSelectTab}
        onNewNote={vi.fn()}
        onOpenSettings={onOpenSettings}
      />,
    );

    expect(screen.getByRole('button', { name: /Notes/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Folders/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Search/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Subjects/i }));
    expect(onSelectTab).toHaveBeenCalledWith('subjects');

    fireEvent.click(screen.getByRole('button', { name: /Settings/i }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('shows all subjects, Archive, and add-subject form in Teacher SubjectGrid', () => {
    const onCreateSubject = vi.fn();
    const onSelectSubject = vi.fn();
    const notes = [
      makeNote({ id: '1', subject: 'Physics' }),
      makeNote({ id: '2', subject: 'Physics' }),
      makeNote({ id: '3', subject: null }),
      makeNote({ id: '4', subject: 'Chemistry', deleted: true }),
    ];

    render(
      <SubjectGrid
        subjects={['Physics', 'Biology']}
        customSubjects={['Biology']}
        notes={notes}
        onSelectAll={vi.fn()}
        onSelectNoSubject={vi.fn()}
        onSelectArchive={vi.fn()}
        onSelectSubject={onSelectSubject}
        onCreateSubject={onCreateSubject}
        onDeleteCustomSubject={vi.fn()}
      />,
    );

    expect(screen.getByText('All Notes')).toBeInTheDocument();
    expect(screen.getByText('No Subject')).toBeInTheDocument();
    expect(screen.getByText('Archive (7d)')).toBeInTheDocument();
    expect(screen.getByText('2 notes')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Physics/i }));
    expect(onSelectSubject).toHaveBeenCalledWith('Physics');

    const input = screen.getByPlaceholderText('New subject name…');
    fireEvent.change(input, { target: { value: 'Geography' } });
    fireEvent.click(screen.getByRole('button', { name: /^Add$/i }));
    expect(onCreateSubject).toHaveBeenCalledWith('Geography');
  });

  it('shows only subjects with assigned notes in Student (readOnly) SubjectGrid', () => {
    const onSelectSubject = vi.fn();
    const notes = [
      makeNote({ id: '1', subject: 'Physics' }),
    ];

    render(
      <SubjectGrid
        subjects={['Physics', 'Biology']}
        customSubjects={['Biology']}
        notes={notes}
        readOnly={true}
        onSelectAll={vi.fn()}
        onSelectNoSubject={vi.fn()}
        onSelectArchive={vi.fn()}
        onSelectSubject={onSelectSubject}
        onCreateSubject={vi.fn()}
        onDeleteCustomSubject={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /Physics/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Biology/i })).toBeNull();
    expect(screen.queryByText('Archive (7d)')).toBeNull();
    expect(screen.queryByPlaceholderText('New subject name…')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Physics/i }));
    expect(onSelectSubject).toHaveBeenCalledWith('Physics');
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

  it('displays active Light/Dark theme in Settings without student color-theme banner and allows switching theme', () => {
    const onSetTheme = vi.fn();

    render(
      <VaultBackupModal
        open={true}
        userEmail={null}
        role="student"
        activeStudent={{ id: 'stu_8_red', name: '8 Red', theme: 'red', createdAt: 1 }}
        students={STUDENTS}
        theme="light"
        onSetTheme={onSetTheme}
        onAddStudent={vi.fn()}
        onRenameStudent={vi.fn()}
        onRemoveStudent={vi.fn()}
        onSelectTeacher={vi.fn()}
        onSelectStudent={vi.fn()}
        onSwitchRole={vi.fn()}
        onClose={vi.fn()}
        onVaultImported={vi.fn()}
      />,
    );

    const lightCard = screen.getByRole('button', { name: /Editorial Light/i });
    const darkCard = screen.getByRole('button', { name: /AMOLED Dark/i });

    expect(lightCard).toHaveAttribute('aria-pressed', 'true');
    expect(darkCard).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText('Red Theme')).toBeNull();
    expect(screen.queryByText('Active for 8 Red')).toBeNull();

    fireEvent.click(darkCard);
    expect(onSetTheme).toHaveBeenCalledWith('dark');
  });

  it('switches to Sync & Backup tab in Settings and shows backup and sync sections', () => {
    render(
      <VaultBackupModal
        open={true}
        userEmail="teacher@example.com"
        role="teacher"
        activeStudent={null}
        students={STUDENTS}
        theme="dark"
        onSetTheme={vi.fn()}
        onAddStudent={vi.fn()}
        onRenameStudent={vi.fn()}
        onRemoveStudent={vi.fn()}
        onSelectTeacher={vi.fn()}
        onSelectStudent={vi.fn()}
        onSwitchRole={vi.fn()}
        onClose={vi.fn()}
        onVaultImported={vi.fn()}
      />,
    );

    const syncTab = screen.getByRole('tab', { name: /Sync & Backup/i });
    fireEvent.click(syncTab);

    expect(syncTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/Supabase Cloud Sync/i)).toBeInTheDocument();
    expect(screen.getByText(/1-Click Vault Backup/i)).toBeInTheDocument();
    expect(screen.getByText(/Optional Session AI Keys/i)).toBeInTheDocument();
  });
});
