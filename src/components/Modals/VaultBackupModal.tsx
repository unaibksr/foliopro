import { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Cloud,
  Download,
  Eye,
  FileArchive,
  FileJson,
  GraduationCap,
  KeyRound,
  LogOut,
  Pencil,
  PenLine,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  exportVaultAsJson,
  exportVaultAsZip,
  importVaultFile,
} from '../../services/vaultBackupService';
import { getSupabaseClient, isSupabaseConfigured } from '../../services/supabaseClient';
import {
  clearAiProviderCooldowns,
  getSessionGeminiKey,
  getSessionGroqKey,
  getSessionOpenRouterKey,
  setSessionGeminiKey,
  setSessionGroqKey,
  setSessionOpenRouterKey,
} from '../../services/aiService';
import type { StudentProfile, UserRole } from '../../hooks/useUserRole';
import { getStudentTheme } from '../../utils/studentThemes';

interface VaultBackupModalProps {
  open: boolean;
  userEmail: string | null;
  role: UserRole | null;
  activeStudent: StudentProfile | null;
  students: StudentProfile[];
  onAddStudent: (name: string) => { ok: true; student: StudentProfile } | { ok: false; error: string };
  onRenameStudent: (id: string, name: string) => { ok: true } | { ok: false; error: string };
  onRemoveStudent: (id: string) => void;
  onSelectTeacher: () => void;
  onSelectStudent: (studentId: string) => void;
  onSwitchRole: () => void;
  onClose: () => void;
  onVaultImported: () => void;
}

export function VaultBackupModal({
  open,
  userEmail,
  role,
  activeStudent,
  students,
  onAddStudent,
  onRenameStudent,
  onRemoveStudent,
  onSelectTeacher,
  onSelectStudent,
  onSwitchRole,
  onClose,
  onVaultImported,
}: VaultBackupModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [geminiKey, setGeminiKey] = useState(() => getSessionGeminiKey());
  const [groqKey, setGroqKey] = useState(() => getSessionGroqKey());
  const [openRouterKey, setOpenRouterKey] = useState(() =>
    getSessionOpenRouterKey(),
  );

  const [authEmail, setAuthEmail] = useState('');
  const [authSent, setAuthSent] = useState(false);

  const [studentDraft, setStudentDraft] = useState('');
  const [studentError, setStudentError] = useState<string | null>(null);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editingStudentName, setEditingStudentName] = useState('');

  if (!open) return null;

  const isTeacher = role === 'teacher';

  const handleAddStudentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onAddStudent(studentDraft);
    if (!res.ok) {
      setStudentError(res.error);
      return;
    }
    setStudentDraft('');
    setStudentError(null);
  };

  const handleRenameSubmit = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    const res = onRenameStudent(id, editingStudentName);
    if (!res.ok) {
      setStudentError(res.error);
      return;
    }
    setEditingStudentId(null);
    setEditingStudentName('');
    setStudentError(null);
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportZip = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const blob = await exportVaultAsZip();
      const date = new Date().toISOString().slice(0, 10);
      triggerDownload(blob, `foliopro-vault-${date}.zip`);
      setStatusMsg('Exported Markdown + media .zip backup.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportJson = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const blob = await exportVaultAsJson();
      const date = new Date().toISOString().slice(0, 10);
      triggerDownload(blob, `foliopro-vault-${date}.json`);
      setStatusMsg('Exported full .json vault backup.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (file: File) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await importVaultFile(file);
      setStatusMsg(
        `Imported ${res.notesImported} notes, ${res.foldersImported} folders, and ${res.cardsImported} study cards.`,
      );
      onVaultImported();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveKeys = (e: React.FormEvent) => {
    e.preventDefault();
    setSessionGeminiKey(geminiKey.trim());
    setSessionGroqKey(groqKey.trim());
    setSessionOpenRouterKey(openRouterKey.trim());
    clearAiProviderCooldowns();
    setStatusMsg('Session API keys saved (cleared automatically when tab closes).');
  };

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = await getSupabaseClient();
    if (!supabase || !authEmail.trim()) return;
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({
      email: authEmail.trim(),
      options: { emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (error) {
      setStatusMsg(error.message);
    } else {
      setAuthSent(true);
      setStatusMsg('Check your email for the Supabase sign-in link.');
    }
  };

  const handleSignOut = async () => {
    const supabase = await getSupabaseClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    setStatusMsg('Signed out of cloud sync.');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-md no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-popover max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-3xl p-5">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
          <div>
            <h3 className="font-editorial text-lg font-bold text-[var(--text-heading)]">
              Settings, Students & Vault Backup
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Manage teacher/student access, student names, and offline backups.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Role & Manage Students */}
        <section className="mt-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-strong)]">
                {isTeacher ? (
                  <PenLine className="h-3.5 w-3.5" />
                ) : (
                  <GraduationCap className="h-3.5 w-3.5" />
                )}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[var(--text-heading)] truncate">
                  {isTeacher
                    ? 'Teacher Mode'
                    : activeStudent
                      ? `Student: ${activeStudent.name}`
                      : 'Student Mode'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {isTeacher
                    ? 'Full access to create, edit & manage students'
                    : 'View-only access to notes'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onSwitchRole();
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-1.5 text-[11px] font-semibold text-[var(--text-heading)] hover:border-[var(--accent)] hover:text-[var(--accent-strong)] cursor-pointer"
            >
              <ArrowLeftRight className="h-3 w-3" />
              Switch Role
            </button>
          </div>

          {/* Direct Switch Between Teacher & Students */}
          <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Switch Mode
            </h4>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                aria-pressed={isTeacher}
                onClick={() => {
                  onSelectTeacher();
                  onClose();
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  isTeacher
                    ? 'bg-[var(--accent)] text-white shadow-xs'
                    : 'border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent-strong)]'
                }`}
              >
                <PenLine className="h-3 w-3 shrink-0" />
                <span>Teacher</span>
              </button>

              {students.map((student) => {
                const isActive = !isTeacher && activeStudent?.id === student.id;
                const theme = getStudentTheme(student);
                return (
                  <button
                    key={student.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      onSelectStudent(student.id);
                      onClose();
                    }}
                    className={`inline-flex max-w-[160px] items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      isActive
                        ? theme
                          ? theme.pillActiveClass
                          : 'bg-[var(--accent)] text-white shadow-xs'
                        : theme
                          ? theme.pillClass
                          : 'border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent-strong)]'
                    }`}
                  >
                    {theme && !isActive ? (
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${theme.dotClass}`}
                      />
                    ) : (
                      <GraduationCap className="h-3 w-3 shrink-0" />
                    )}
                    <span className="truncate">{student.name}</span>
                  </button>
                );
              })}
            </div>
            {students.length === 0 && (
              <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                {isTeacher
                  ? 'Add a student below to switch to a student view.'
                  : 'No students available yet.'}
              </p>
            )}
          </div>

          {isTeacher ? (
            <div className="mt-3.5 border-t border-[var(--border-subtle)] pt-3">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Manage Students ({students.length})
              </h4>

              <form onSubmit={handleAddStudentSubmit} className="mt-2 flex items-center gap-2">
                <input
                  type="text"
                  value={studentDraft}
                  onChange={(e) => {
                    setStudentDraft(e.target.value);
                    if (studentError) setStudentError(null);
                  }}
                  placeholder="Enter student name…"
                  aria-label="New student name"
                  className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-strong)] cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Add Student
                </button>
              </form>

              {studentError && (
                <p className="mt-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                  {studentError}
                </p>
              )}

              {students.length === 0 ? (
                <p className="mt-2.5 text-[11px] text-[var(--text-muted)]">
                  No students added yet. Add a student above so they can select their name on startup.
                </p>
              ) : (
                <ul className="mt-2.5 max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
                  {students.map((student) => (
                    <li
                      key={student.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5"
                    >
                      {editingStudentId === student.id ? (
                        <form
                          onSubmit={(e) => handleRenameSubmit(e, student.id)}
                          className="flex flex-1 items-center gap-1.5"
                        >
                          <input
                            autoFocus
                            type="text"
                            value={editingStudentName}
                            onChange={(e) => {
                              setEditingStudentName(e.target.value);
                              if (studentError) setStudentError(null);
                            }}
                            aria-label="Edit student name"
                            className="min-w-0 flex-1 rounded-md border border-[var(--accent)] bg-[var(--bg-canvas)] px-2 py-0.5 text-xs text-[var(--text-heading)] outline-none"
                          />
                          <button
                            type="submit"
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[var(--accent)] text-white hover:bg-[var(--accent-strong)] cursor-pointer"
                            title="Save name"
                            aria-label="Save student name"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStudentId(null);
                              setEditingStudentName('');
                              setStudentError(null);
                            }}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                            title="Cancel"
                            aria-label="Cancel rename"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <div className="flex min-w-0 items-center gap-2">
                            {(() => {
                              const avatarTheme = getStudentTheme(student);
                              return (
                                <span
                                  className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold ${
                                    avatarTheme
                                      ? avatarTheme.avatarClass
                                      : 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                                  }`}
                                >
                                  {student.name.trim().charAt(0).toUpperCase()}
                                </span>
                              );
                            })()}
                            <span className="truncate text-xs font-medium text-[var(--text-heading)]">
                              {student.name}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStudentId(student.id);
                                setEditingStudentName(student.name);
                                setStudentError(null);
                              }}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
                              title={`Rename ${student.name}`}
                              aria-label={`Rename ${student.name}`}
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveStudent(student.id)}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                              title={`Remove ${student.name}`}
                              aria-label={`Remove ${student.name}`}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <Eye className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>You are browsing in read-only student mode. Switch to Teacher to edit notes or manage students.</span>
            </div>
          )}
        </section>

        {/* 1-Click Vault Backup & Import */}
        <section className="mt-5 border-t border-[var(--border-subtle)] pt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            1-Click Vault Backup{isTeacher ? ' & Restore' : ''}
          </h4>
          <div className={`mt-2 grid grid-cols-1 gap-2 ${isTeacher ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExportZip()}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-xs font-medium text-[var(--text-heading)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
            >
              <FileArchive className="h-4 w-4 text-[var(--accent)]" />
              Export .zip
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExportJson()}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5 text-xs font-medium text-[var(--text-heading)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
            >
              <FileJson className="h-4 w-4 text-[var(--accent)]" />
              Export .json
            </button>
            {isTeacher && (
              <button
                type="button"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 py-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-strong)] cursor-pointer disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                Import Vault
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".zip,.json,.md,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                void handleImport(f);
                e.target.value = '';
              }
            }}
          />
          <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
            Supports FolioPro `.zip` (Markdown + images), `.json` vault snapshots, or individual `.md` notes.
          </p>
        </section>

        {/* Session-Scoped AI Keys */}
        <section className="mt-5 border-t border-[var(--border-subtle)] pt-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <KeyRound className="h-3.5 w-3.5" />
            Optional Session AI Keys (`sessionStorage` only)
          </div>
          <form onSubmit={handleSaveKeys} className="mt-2 space-y-2.5">
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-primary)]">
                Gemini API Key (Tier 1 direct streaming)
              </label>
              <input
                type="password"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder="AIza… (optional — falls back to Edge Function / Multi-Provider Free AI)"
                className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-primary)]">
                Groq API Key (Optional direct Whisper voice fallback)
              </label>
              <input
                type="password"
                value={groqKey}
                onChange={(e) => setGroqKey(e.target.value)}
                placeholder="gsk_… (never bundled — stored only in this tab session)"
                className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-primary)]">
                OpenRouter API Key (Optional free auto-router fallback)
              </label>
              <input
                type="password"
                value={openRouterKey}
                onChange={(e) => setOpenRouterKey(e.target.value)}
                placeholder="sk-or-… (free openrouter/free auto-router — optional)"
                className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-medium text-[var(--text-heading)] hover:border-[var(--accent)] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Save Session Keys
            </button>
          </form>
        </section>

        {/* Supabase Cloud Sync */}
        <section className="mt-5 border-t border-[var(--border-subtle)] pt-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            <Cloud className="h-3.5 w-3.5" />
            Supabase Cloud Sync
          </div>
          {!isSupabaseConfigured() ? (
            <p className="mt-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-muted)]">
              Running in pure local offline-first mode. Set <code className="font-mono">VITE_SUPABASE_URL</code> and <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> in <code className="font-mono">.env</code> to enable cross-device sync.
            </p>
          ) : userEmail ? (
            <div className="mt-2 flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3">
              <div>
                <div className="text-xs font-medium text-[var(--text-heading)]">
                  Signed in as {userEmail}
                </div>
                <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                  Realtime delta sync active
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleMagicLink(e)} className="mt-2 flex gap-2">
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="you@university.edu"
                className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={busy || authSent}
                className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-strong)] cursor-pointer disabled:opacity-50"
              >
                {authSent ? 'Link Sent' : 'Send Magic Link'}
              </button>
            </form>
          )}
        </section>

        {statusMsg && (
          <div className="mt-4 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-xs text-[var(--text-heading)]">
            {statusMsg}
          </div>
        )}
      </div>
    </div>
  );
}
