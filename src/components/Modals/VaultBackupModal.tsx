import { useRef, useState } from 'react';
import {
  Cloud,
  Download,
  FileArchive,
  FileJson,
  KeyRound,
  LogOut,
  Upload,
  X,
} from 'lucide-react';
import {
  exportVaultAsJson,
  exportVaultAsZip,
  importVaultFile,
} from '../../services/vaultBackupService';
import { getSupabaseClient, isSupabaseConfigured } from '../../services/supabaseClient';
import {
  getSessionGeminiKey,
  getSessionGroqKey,
  setSessionGeminiKey,
  setSessionGroqKey,
} from '../../services/aiService';

interface VaultBackupModalProps {
  open: boolean;
  userEmail: string | null;
  onClose: () => void;
  onVaultImported: () => void;
}

export function VaultBackupModal({
  open,
  userEmail,
  onClose,
  onVaultImported,
}: VaultBackupModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [geminiKey, setGeminiKey] = useState(() => getSessionGeminiKey());
  const [groqKey, setGroqKey] = useState(() => getSessionGroqKey());

  const [authEmail, setAuthEmail] = useState('');
  const [authSent, setAuthSent] = useState(false);

  if (!open) return null;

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
              Vault Backup, Cloud & AI Keys
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Your notes live offline-first in IndexedDB and are never locked in.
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

        {/* 1-Click Vault Backup & Import */}
        <section className="mt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            1-Click Vault Backup & Restore
          </h4>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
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
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 py-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-strong)] cursor-pointer disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              Import Vault
            </button>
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
                placeholder="AIza… (optional — falls back to Edge Function / Free AI)"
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
