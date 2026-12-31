import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  Eye,
  GraduationCap,
  Lock,
  PenLine,
  UserRound,
} from 'lucide-react';
import type { StudentProfile } from '../../hooks/useUserRole';
import { getStudentTheme } from '../../utils/studentThemes';

interface RoleGateModalProps {
  open: boolean;
  students: StudentProfile[];
  studentNoteCounts?: Record<string, number>;
  hasTeacherPin?: boolean;
  onVerifyTeacherPin?: (pin: string) => Promise<boolean>;
  onSelectTeacher: () => void;
  onSelectStudent: (studentId: string) => void;
}

export function RoleGateModal({
  open,
  students,
  studentNoteCounts,
  hasTeacherPin = false,
  onVerifyTeacherPin,
  onSelectTeacher,
  onSelectStudent,
}: RoleGateModalProps) {
  const [step, setStep] = useState<'role' | 'student' | 'teacher-pin'>('role');
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [checkingPin, setCheckingPin] = useState(false);

  useEffect(() => {
    if (open) {
      setStep('role');
      setPinInput('');
      setPinError(null);
      setCheckingPin(false);
    }
  }, [open]);

  if (!open) return null;

  const handleTeacherClick = () => {
    if (hasTeacherPin && onVerifyTeacherPin) {
      setPinInput('');
      setPinError(null);
      setStep('teacher-pin');
      return;
    }
    onSelectTeacher();
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onVerifyTeacherPin || checkingPin) return;
    setCheckingPin(true);
    setPinError(null);
    const ok = await onVerifyTeacherPin(pinInput);
    setCheckingPin(false);
    if (!ok) {
      setPinError('Incorrect Teacher PIN. Please try again.');
      setPinInput('');
      return;
    }
    onSelectTeacher();
  };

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
              : step === 'teacher-pin'
                ? 'Enter the Teacher PIN to unlock editing.'
                : 'Select your name to open notes in view-only mode.'}
          </p>
        </div>

        {step === 'role' ? (
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Teacher Card */}
            <button
              type="button"
              onClick={handleTeacherClick}
              className="group flex flex-col items-start rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4 text-left transition-all hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40 cursor-pointer"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent)] text-white shadow-xs transition-transform group-hover:scale-105">
                <PenLine className="h-5 w-5" />
              </span>
              <span className="mt-3 flex items-center gap-1.5 text-base font-semibold text-[var(--text-heading)]">
                I&apos;m a Teacher
                {hasTeacherPin && (
                  <Lock className="h-3.5 w-3.5 text-[var(--accent)]" aria-label="PIN protected" />
                )}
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
        ) : step === 'teacher-pin' ? (
          <div className="mt-5">
            <button
              type="button"
              onClick={() => {
                setStep('role');
                setPinInput('');
                setPinError(null);
              }}
              className="mb-3 inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>
            <form
              onSubmit={(e) => void handlePinSubmit(e)}
              className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-4 space-y-3"
            >
              <label className="block text-xs font-medium text-[var(--text-primary)]">
                Teacher PIN
              </label>
              <input
                autoFocus
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={8}
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value.replace(/\D/g, ''));
                  if (pinError) setPinError(null);
                }}
                placeholder="Enter 4–8 digit PIN"
                aria-label="Teacher PIN"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-center font-mono text-base tracking-[0.35em] text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
              />
              {pinError && (
                <p className="text-center text-xs text-rose-600 dark:text-rose-400">
                  {pinError}
                </p>
              )}
              <button
                type="submit"
                disabled={checkingPin || pinInput.length < 4}
                className="glass-btn-accent w-full rounded-full py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {checkingPin ? 'Verifying…' : 'Unlock Teacher Mode'}
              </button>
            </form>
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
                  onClick={handleTeacherClick}
                  className="glass-btn-accent mt-4 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  <PenLine className="h-3.5 w-3.5" />
                  Continue as Teacher
                </button>
              </div>
            ) : (
              <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
                {students.map((student) => {
                  const count = studentNoteCounts?.[student.id];
                  const theme = getStudentTheme(student);
                  return (
                    <button
                      key={student.id}
                      type="button"
                      onClick={() => onSelectStudent(student.id)}
                      className={`group flex min-h-[72px] w-full items-center justify-between gap-3 rounded-2xl border px-5 py-4 text-left transition-all cursor-pointer ${
                        theme
                          ? theme.cardClass
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-3.5">
                        <span
                          className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-base font-bold ${
                            theme
                              ? theme.avatarClass
                              : 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                          }`}
                        >
                          {student.name.trim().charAt(0).toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-lg font-semibold leading-snug text-[var(--text-heading)]">
                            {student.name}
                          </span>
                          {count !== undefined && (
                            <span className="mt-0.5 block text-xs text-[var(--text-muted)]">
                              {count} {count === 1 ? 'note' : 'notes'}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-[var(--text-muted)] group-hover:text-[var(--text-heading)]">
                        <Eye className="h-4 w-4" />
                        <span>View only</span>
                        <ChevronRight className="h-4 w-4" />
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
