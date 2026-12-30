import { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Download,
  Eye,
  FileArchive,
  FileJson,
  GraduationCap,
  KeyRound,
  Lock,
  LogOut,
  Moon,
  Palette,
  Pencil,
  PenLine,
  Settings,
  Sun,
  Trash2,
  Type,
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
import type { EditorFontFamily, ThemeMode } from '../../types/note';
import { getStudentTheme } from '../../utils/studentThemes';

const FONT_OPTIONS: { id: EditorFontFamily; label: string }[] = [
  { id: 'serif', label: 'Serif' },
  { id: 'sans', label: 'Sans' },
  { id: 'mono', label: 'Mono' },
  { id: 'urdu', label: 'Urdu' },
];

interface VaultBackupModalProps {
  open: boolean;
  userEmail: string | null;
  role: UserRole | null;
  activeStudent: StudentProfile | null;
  students: StudentProfile[];
  allowedNoteIds?: Set<string>;
  hasTeacherPin?: boolean;
  onSetTeacherPin?: (pin: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onClearTeacherPin?: () => void;
  onVerifyTeacherPin?: (pin: string) => Promise<boolean>;
  theme?: ThemeMode;
  fontFamily?: EditorFontFamily;
  fontScale?: number;
  studyHighlightTheme?: boolean;
  onSetTheme?: (theme: ThemeMode) => void;
  onSetFontFamily?: (font: EditorFontFamily) => void;
  onAdjustFontScale?: (delta: number | 'reset') => void;
  onToggleStudyHighlight?: () => void;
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
  allowedNoteIds,
  hasTeacherPin = false,
  onSetTeacherPin,
  onClearTeacherPin,
  onVerifyTeacherPin,
  theme = 'light',
  fontFamily = 'serif',
  fontScale = 16,
  studyHighlightTheme = false,
  onSetTheme,
  onSetFontFamily,
  onAdjustFontScale,
  onToggleStudyHighlight,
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
  const [activeTab, setActiveTab] = useState<'general' | 'sync'>('general');
  const [showAiKeys, setShowAiKeys] = useState(false);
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

  const [pinDraft, setPinDraft] = useState('');
  const [pinMsg, setPinMsg] = useState<string | null>(null);
  const [showTeacherPinPrompt, setShowTeacherPinPrompt] = useState(false);
  const [unlockPinInput, setUnlockPinInput] = useState('');
  const [unlockPinError, setUnlockPinError] = useState<string | null>(null);

  if (!open) return null;

  const isTeacher = role === 'teacher';
  const activeStudentTheme = !isTeacher && activeStudent ? getStudentTheme(activeStudent) : null;
  const activeThemeLabel = theme === 'dark' ? 'AMOLED Dark' : 'Editorial Light';
  const hasTypographyControls = Boolean(
    onSetFontFamily || onAdjustFontScale || onToggleStudyHighlight,
  );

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
      const blob = await exportVaultAsZip(
        allowedNoteIds ? { allowedNoteIds } : undefined,
      );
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
      const blob = await exportVaultAsJson(
        allowedNoteIds ? { allowedNoteIds } : undefined,
      );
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-md sm:items-center sm:p-4 no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="glass-popover flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl sm:max-h-[86vh] sm:max-w-lg sm:rounded-3xl"
      >
        {/* Sticky Top Header */}
        <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--glass-bg-soft)] px-5 pt-2.5 pb-3.5 backdrop-blur-xl sm:pt-4">
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" aria-hidden="true" />
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-strong)]">
                <Settings className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0">
                <h3 className="font-editorial text-lg font-bold leading-tight text-[var(--text-heading)]">
                  Settings
                </h3>
                <p className="truncate text-[11.5px] text-[var(--text-muted)]">
                  Theme, reading style, roles &amp; cloud backup
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
              aria-label="Close settings"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* 2-Tab Segmented Switcher */}
          <div
            role="tablist"
            aria-label="Settings sections"
            className="mt-3.5 grid grid-cols-2 gap-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/75 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'general'}
              onClick={() => setActiveTab('general')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'general'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-heading)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-heading)]'
              }`}
            >
              <Palette className="h-3.5 w-3.5" />
              <span>General</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'sync'}
              onClick={() => setActiveTab('sync')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'sync'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-heading)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-heading)]'
              }`}
            >
              <Cloud className="h-3.5 w-3.5" />
              <span>Sync &amp; Backup</span>
              {userEmail && (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                  title="Cloud sync connected"
                />
              )}
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 pb-safe">
          {activeTab === 'general' ? (
            <>
              {/* Theme & Appearance Card */}
              <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Palette className="h-4 w-4 text-[var(--accent)]" />
                    <h4 className="text-xs font-semibold text-[var(--text-heading)]">
                      Theme &amp; Appearance
                    </h4>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-strong)]">
                    {theme === 'dark' ? (
                      <Moon className="h-3 w-3" />
                    ) : (
                      <Sun className="h-3 w-3" />
                    )}
                    {activeThemeLabel}
                  </span>
                </div>

                {/* Visual Light / Dark Preview Cards */}
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    aria-pressed={theme === 'light'}
                    onClick={() => onSetTheme?.('light')}
                    className={`group relative flex flex-col overflow-hidden rounded-2xl border p-2.5 text-left transition-all cursor-pointer ${
                      theme === 'light'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]/35 ring-2 ring-[var(--accent)]/25'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="relative h-14 w-full overflow-hidden rounded-xl border border-black/10 bg-[#f5f3ee] p-2">
                      <div className="h-1.5 w-10 rounded-full bg-[#b8701d]/80" />
                      <div className="mt-2 space-y-1.5">
                        <div className="h-1.5 w-full rounded-full bg-[#2a2825]/15" />
                        <div className="h-1.5 w-3/4 rounded-full bg-[#2a2825]/10" />
                      </div>
                      {theme === 'light' && (
                        <span className="absolute right-1.5 top-1.5 inline-flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-xs">
                          <Check className="h-2.5 w-2.5" />
                        </span>
                      )}
                    </div>
                    <div className="mt-2 flex items-center gap-1.5">
                      <Sun className="h-3.5 w-3.5 text-amber-600" />
                      <span className="text-xs font-semibold text-[var(--text-heading)]">
                        Editorial Light
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-pressed={theme === 'dark'}
                    onClick={() => onSetTheme?.('dark')}
                    className={`group relative flex flex-col overflow-hidden rounded-2xl border p-2.5 text-left transition-all cursor-pointer ${
                      theme === 'dark'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]/35 ring-2 ring-[var(--accent)]/25'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="relative h-14 w-full overflow-hidden rounded-xl border border-white/15 bg-[#09090d] p-2">
                      <div className="h-1.5 w-10 rounded-full bg-[#dfa038]" />
                      <div className="mt-2 space-y-1.5">
                        <div className="h-1.5 w-full rounded-full bg-white/25" />
                        <div className="h-1.5 w-3/4 rounded-full bg-white/15" />
                      </div>
                      {theme === 'dark' && (
                        <span className="absolute right-1.5 top-1.5 inline-flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-xs">
                          <Check className="h-2.5 w-2.5" />
                        </span>
                      )}
                    </div>
                    <div className="mt-2 flex items-center gap-1.5">
                      <Moon className="h-3.5 w-3.5 text-indigo-400" />
                      <span className="text-xs font-semibold text-[var(--text-heading)]">
                        AMOLED Dark
                      </span>
                    </div>
                  </button>
                </div>

                {/* Reading Typography Controls */}
                {hasTypographyControls && (
                  <div className="mt-3.5 space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
                    <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      <Type className="h-3.5 w-3.5" />
                      <span>Reading Typography</span>
                    </div>

                    {onSetFontFamily && (
                      <div className="grid grid-cols-4 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-1">
                        {FONT_OPTIONS.map((option) => (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={fontFamily === option.id}
                            onClick={() => onSetFontFamily(option.id)}
                            className={`rounded-lg py-1.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                              fontFamily === option.id
                                ? 'bg-[var(--bg-elevated)] text-[var(--text-heading)] shadow-xs'
                                : 'text-[var(--text-muted)] hover:text-[var(--text-heading)]'
                            }`}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {onAdjustFontScale && (
                        <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-1">
                          <button
                            type="button"
                            onClick={() => onAdjustFontScale(-1)}
                            className="inline-flex h-7 w-8 items-center justify-center rounded-lg text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                            aria-label="Decrease font size"
                          >
                            A−
                          </button>
                          <button
                            type="button"
                            onClick={() => onAdjustFontScale('reset')}
                            className="inline-flex h-7 min-w-[3.25rem] items-center justify-center rounded-lg px-2 text-xs font-semibold text-[var(--text-heading)] hover:bg-[var(--bg-hover)] cursor-pointer"
                            title="Reset text size to 16px"
                          >
                            {fontScale}px
                          </button>
                          <button
                            type="button"
                            onClick={() => onAdjustFontScale(1)}
                            className="inline-flex h-7 w-8 items-center justify-center rounded-lg text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                            aria-label="Increase font size"
                          >
                            A+
                          </button>
                        </div>
                      )}

                      {onToggleStudyHighlight && (
                        <button
                          type="button"
                          aria-pressed={studyHighlightTheme}
                          onClick={onToggleStudyHighlight}
                          className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors cursor-pointer ${
                            studyHighlightTheme
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <Palette className="h-3.5 w-3.5" />
                          <span>Study Colors</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </section>

              {/* Account & Mode Switcher Card */}
              <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                        activeStudentTheme
                          ? activeStudentTheme.avatarClass
                          : 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                      }`}
                    >
                      {isTeacher ? (
                        <PenLine className="h-4 w-4" />
                      ) : (
                        <GraduationCap className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-[var(--text-heading)]">
                        {isTeacher
                          ? 'Teacher Mode'
                          : activeStudent
                            ? `Student: ${activeStudent.name}`
                            : 'Student Mode'}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {isTeacher
                          ? 'Full access to create, edit & manage students'
                          : 'View-only access to assigned notes'}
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
                  <h4 className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Switch Mode
                  </h4>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      aria-pressed={isTeacher}
                      onClick={() => {
                        if (!isTeacher && hasTeacherPin && onVerifyTeacherPin) {
                          setShowTeacherPinPrompt((v) => !v);
                          setUnlockPinInput('');
                          setUnlockPinError(null);
                          return;
                        }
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
                      {!isTeacher && hasTeacherPin && (
                        <Lock className="h-2.5 w-2.5 shrink-0 opacity-75" />
                      )}
                    </button>

                    {students.map((student) => {
                      const isActive = !isTeacher && activeStudent?.id === student.id;
                      const stuTheme = getStudentTheme(student);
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
                              ? stuTheme
                                ? stuTheme.pillActiveClass
                                : 'bg-[var(--accent)] text-white shadow-xs'
                              : stuTheme
                                ? stuTheme.pillClass
                                : 'border border-[var(--border-subtle)] bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent-strong)]'
                          }`}
                        >
                          {stuTheme && !isActive ? (
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${stuTheme.dotClass}`}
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

                  {!isTeacher && showTeacherPinPrompt && onVerifyTeacherPin && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void onVerifyTeacherPin(unlockPinInput).then((ok) => {
                          if (!ok) {
                            setUnlockPinError('Incorrect Teacher PIN.');
                            setUnlockPinInput('');
                            return;
                          }
                          setShowTeacherPinPrompt(false);
                          setUnlockPinInput('');
                          setUnlockPinError(null);
                          onSelectTeacher();
                          onClose();
                        });
                      }}
                      className="mt-2.5 space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-2.5"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          autoFocus
                          type="password"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={8}
                          value={unlockPinInput}
                          onChange={(e) => {
                            setUnlockPinInput(e.target.value.replace(/\D/g, ''));
                            if (unlockPinError) setUnlockPinError(null);
                          }}
                          placeholder="Enter Teacher PIN"
                          aria-label="Teacher PIN to unlock"
                          className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
                        />
                        <button
                          type="submit"
                          disabled={unlockPinInput.length < 4}
                          className="shrink-0 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-strong)] cursor-pointer disabled:opacity-50"
                        >
                          Unlock
                        </button>
                      </div>
                      {unlockPinError && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400">
                          {unlockPinError}
                        </p>
                      )}
                    </form>
                  )}
                </div>

                {isTeacher ? (
                  <div className="mt-3.5 border-t border-[var(--border-subtle)] pt-3">
                    <h4 className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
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
                        className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
                      />
                      <button
                        type="submit"
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-strong)] cursor-pointer"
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
                      <ul className="mt-2.5 max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
                        {students.map((student) => {
                          const avatarTheme = getStudentTheme(student);
                          return (
                            <li
                              key={student.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2"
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
                                    className="min-w-0 flex-1 rounded-lg border border-[var(--accent)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-heading)] outline-none"
                                  />
                                  <button
                                    type="submit"
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent)] text-white hover:bg-[var(--accent-strong)] cursor-pointer"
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
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                                    title="Cancel"
                                    aria-label="Cancel rename"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </form>
                              ) : (
                                <>
                                  <div className="flex min-w-0 items-center gap-2">
                                    <span
                                      className={`inline-flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold ${
                                        avatarTheme
                                          ? avatarTheme.avatarClass
                                          : 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                                      }`}
                                    >
                                      {student.name.trim().charAt(0).toUpperCase()}
                                    </span>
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
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
                                      title={`Rename ${student.name}`}
                                      aria-label={`Rename ${student.name}`}
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onRemoveStudent(student.id)}
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                                      title={`Remove ${student.name}`}
                                      aria-label={`Remove ${student.name}`}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {/* Optional Teacher PIN Lock */}
                    {onSetTeacherPin && (
                      <div className="mt-3.5 border-t border-[var(--border-subtle)] pt-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                            <Lock className="h-3 w-3 text-[var(--accent)]" />
                            Teacher PIN Lock
                          </span>
                          <span className="text-[10.5px] text-[var(--text-muted)]">
                            {hasTeacherPin ? 'Enabled' : 'Off'}
                          </span>
                        </div>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void onSetTeacherPin(pinDraft).then((res) => {
                              if (!res.ok) {
                                setPinMsg(res.error);
                                return;
                              }
                              setPinDraft('');
                              setPinMsg(
                                hasTeacherPin
                                  ? 'Teacher PIN updated.'
                                  : 'Teacher PIN enabled.',
                              );
                            });
                          }}
                          className="mt-2 flex items-center gap-2"
                        >
                          <input
                            type="password"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            maxLength={8}
                            value={pinDraft}
                            onChange={(e) => {
                              setPinDraft(e.target.value.replace(/\D/g, ''));
                              if (pinMsg) setPinMsg(null);
                            }}
                            placeholder={
                              hasTeacherPin ? 'New 4–8 digit PIN' : 'Set 4–8 digit PIN'
                            }
                            aria-label="Set Teacher PIN"
                            className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
                          />
                          <button
                            type="submit"
                            className="shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-heading)] hover:border-[var(--accent)] cursor-pointer"
                          >
                            {hasTeacherPin ? 'Change' : 'Set PIN'}
                          </button>
                          {hasTeacherPin && onClearTeacherPin && (
                            <button
                              type="button"
                              onClick={() => {
                                onClearTeacherPin();
                                setPinDraft('');
                                setPinMsg('Teacher PIN removed.');
                              }}
                              className="shrink-0 rounded-xl px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </form>
                        {pinMsg && (
                          <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                            {pinMsg}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-3 py-2 text-[11px] text-[var(--text-muted)]">
                    <Eye className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span>
                      You are browsing in read-only student mode. Switch to Teacher to edit notes or manage students.
                    </span>
                  </div>
                )}
              </section>
            </>
          ) : (
            <>
              {/* Supabase Cloud Sync Card */}
              <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Cloud className="h-4 w-4 text-[var(--accent)]" />
                    <h4 className="text-xs font-semibold text-[var(--text-heading)]">
                      Supabase Cloud Sync
                    </h4>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                      !isSupabaseConfigured()
                        ? 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                        : userEmail
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {!isSupabaseConfigured()
                      ? 'Offline Only'
                      : userEmail
                        ? 'Connected'
                        : 'Signed Out'}
                  </span>
                </div>

                {!isSupabaseConfigured() ? (
                  <p className="mt-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-muted)]">
                    Running in pure local offline-first mode. Set{' '}
                    <code className="font-mono text-[11px]">VITE_SUPABASE_URL</code> and{' '}
                    <code className="font-mono text-[11px]">VITE_SUPABASE_ANON_KEY</code> in{' '}
                    <code className="font-mono text-[11px]">.env</code> to enable cross-device sync.
                  </p>
                ) : userEmail ? (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-[var(--text-heading)]">
                        Signed in as {userEmail}
                      </div>
                      <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                        Realtime delta sync active
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSignOut()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign out
                    </button>
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleMagicLink(e)} className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                    <input
                      type="email"
                      required
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      placeholder="you@university.edu"
                      className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
                    />
                    <button
                      type="submit"
                      disabled={busy || authSent}
                      className="shrink-0 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-strong)] cursor-pointer disabled:opacity-50"
                    >
                      {authSent ? 'Link Sent' : 'Send Magic Link'}
                    </button>
                  </form>
                )}
              </section>

              {/* Vault Backup & Restore Card */}
              <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-4">
                <div className="flex items-center gap-2">
                  <FileArchive className="h-4 w-4 text-[var(--accent)]" />
                  <h4 className="text-xs font-semibold text-[var(--text-heading)]">
                    1-Click Vault Backup{isTeacher ? ' & Restore' : ''}
                  </h4>
                </div>
                <div className={`mt-3 grid grid-cols-1 gap-2 ${isTeacher ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleExportZip()}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2.5 text-xs font-medium text-[var(--text-heading)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
                  >
                    <FileArchive className="h-4 w-4 text-[var(--accent)]" />
                    Export .zip
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleExportJson()}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2.5 text-xs font-medium text-[var(--text-heading)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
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
                <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                  Supports FolioPro <code className="font-mono text-[10.5px]">.zip</code> (Markdown + images),{' '}
                  <code className="font-mono text-[10.5px]">.json</code> vault snapshots, or individual{' '}
                  <code className="font-mono text-[10.5px]">.md</code> notes.
                </p>
              </section>

              {/* Collapsible Session-Scoped AI Keys Card */}
              <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-4">
                <button
                  type="button"
                  aria-expanded={showAiKeys}
                  onClick={() => setShowAiKeys((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <KeyRound className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--text-heading)]">
                        Optional Session AI Keys
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Stored in <code className="font-mono text-[10.5px]">sessionStorage</code> only — cleared when tab closes
                      </div>
                    </div>
                  </div>
                  {showAiKeys ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  )}
                </button>

                {showAiKeys && (
                  <form onSubmit={handleSaveKeys} className="mt-3 space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-primary)]">
                        Gemini API Key (Tier 1 direct streaming)
                      </label>
                      <input
                        type="password"
                        value={geminiKey}
                        onChange={(e) => setGeminiKey(e.target.value)}
                        placeholder="AIza… (optional — falls back to free providers)"
                        className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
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
                        placeholder="gsk_… (never bundled — tab session only)"
                        className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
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
                        placeholder="sk-or-… (free auto-router — optional)"
                        className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-heading)] hover:border-[var(--accent)] cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Save Session Keys
                    </button>
                  </form>
                )}
              </section>
            </>
          )}
        </div>

        {/* Sticky Feedback Banner */}
        {statusMsg && (
          <div
            role="status"
            className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--accent)]/25 bg-[var(--accent-soft)]/70 px-5 py-2.5 text-xs font-medium text-[var(--accent-strong)]"
          >
            <span className="min-w-0 flex-1">{statusMsg}</span>
            <button
              type="button"
              onClick={() => setStatusMsg(null)}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-[var(--bg-hover)] cursor-pointer"
              aria-label="Dismiss status message"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
