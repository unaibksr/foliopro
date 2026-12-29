import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  Eye,
  GraduationCap,
  PenLine,
  UserRound,
} from 'lucide-react';
import type { StudentProfile } from '../../hooks/useUserRole';
import { getStudentTheme } from '../../utils/studentThemes';

interface RoleGateModalProps {
  open: boolean;
  students: StudentProfile[];
  studentNoteCounts?: Record<string, number>;
  onSelectTeacher: () => void;
  onSelectStudent: (studentId: string) => void;
}

export function RoleGateModal({
  open,
  students,
  studentNoteCounts,
  onSelectTeacher,
  onSelectStudent,
}: RoleGateModalProps) {
  const [step, setStep] = useState<'role' | 'student'>('role');

  useEffect(() => {
    if (open) setStep('role');
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="folio-glass-backdrop !fixed inset-0" aria-hidden="true" />
      <div className="glass-popover relative z-10 w-full max-w-lg rounded-3xl p-6 sm:p-7">
        {/* Brand Header */}
        <div className="text-center">
          <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-strong)]">
            <BookOpen className="h-5 w-5" />
          </div>
          <h1 className="mt-3 font-editorial text-2xl font-bold tracking-tight text-[var(--text-heading)]">
            FolioPro
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {step === 'role'
              ? 'Who is using FolioPro today?'
              : 'Select your name to open notes in view-only mode.'}
          </p>
        </div>

        {step === 'role' ? (
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Teacher Card */}
            <button
              type="button"
              onClick={onSelectTeacher}
              className="group flex flex-col items-start rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4 text-left transition-all hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40 cursor-pointer"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent)] text-white shadow-xs transition-transform group-hover:scale-105">
                <PenLine className="h-5 w-5" />
              </span>
              <span className="mt-3 text-base font-semibold text-[var(--text-heading)]">
                I&apos;m a Teacher
              </span>
              <span className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                Create, edit, organize notes, and manage the student list in Settings.
              </span>
            </button>

            {/* Student Card */}
            <button
              type="button"
              onClick={() => setStep('student')}
              className="group flex flex-col items-start rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4 text-left transition-all hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40 cursor-pointer"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-secondary)] text-[var(--accent-strong)] border border-[var(--border-subtle)] transition-transform group-hover:scale-105">
                <GraduationCap className="h-5 w-5" />
              </span>
              <span className="mt-3 text-base font-semibold text-[var(--text-heading)]">
                I&apos;m a Student
              </span>
              <span className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                Select your name to read study notes in view-only mode.
              </span>
            </button>
          </div>
        ) : (
          <div className="mt-5">
            <button
              type="button"
              onClick={() => setStep('role')}
              className="mb-3 inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>

            {students.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)]/60 p-5 text-center">
                <UserRound className="mx-auto h-7 w-7 text-[var(--text-muted)]/70" />
                <p className="mt-2 text-sm font-medium text-[var(--text-heading)]">
                  No students added yet
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Ask your teacher to sign in as <strong>Teacher</strong> and add your name in <strong>Settings → Manage Students</strong>.
                </p>
                <button
                  type="button"
                  onClick={onSelectTeacher}
                  className="glass-btn-accent mt-4 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  <PenLine className="h-3.5 w-3.5" />
                  Continue as Teacher
                </button>
              </div>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {students.map((student) => {
                  const count = studentNoteCounts?.[student.id];
                  const theme = getStudentTheme(student);
                  return (
                    <button
                      key={student.id}
                      type="button"
                      onClick={() => onSelectStudent(student.id)}
                      className={`group flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-all cursor-pointer ${
                        theme
                          ? theme.cardClass
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                            theme
                              ? theme.avatarClass
                              : 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                          }`}
                        >
                          {student.name.trim().charAt(0).toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-[var(--text-heading)]">
                            {student.name}
                          </span>
                          {count !== undefined && (
                            <span className="block text-[10.5px] text-[var(--text-muted)]">
                              {count} {count === 1 ? 'note' : 'notes'}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--text-muted)] group-hover:text-[var(--text-heading)]">
                        <Eye className="h-3.5 w-3.5" />
                        <span>View only</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <p className="mt-5 text-center text-[11px] text-[var(--text-muted)]">
          You can switch roles anytime from Settings.
        </p>
      </div>
    </div>
  );
}
