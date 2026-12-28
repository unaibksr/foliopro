import { useMemo } from 'react';
import { GitCompare, X } from 'lucide-react';
import type { ConflictNotice } from '../../types/note';
import { stripHtmlToPlainText } from '../../utils/text';

interface ConflictDiffModalProps {
  conflict: ConflictNotice | null;
  onClose: () => void;
  onKeepRemote: () => void;
  onRestoreLocal: (conflict: ConflictNotice) => void;
  onOpenConflictCopy: (conflictNoteId: string) => void;
}

export function ConflictDiffModal({
  conflict,
  onClose,
  onKeepRemote,
  onRestoreLocal,
  onOpenConflictCopy,
}: ConflictDiffModalProps) {
  const localLines = useMemo(
    () =>
      conflict ? stripHtmlToPlainText(conflict.localContent).split('\n') : [],
    [conflict],
  );
  const remoteLines = useMemo(
    () =>
      conflict ? stripHtmlToPlainText(conflict.remoteContent).split('\n') : [],
    [conflict],
  );

  if (!conflict) return null;

  const remoteSet = new Set(remoteLines.map((l) => l.trim()));
  const localSet = new Set(localLines.map((l) => l.trim()));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-md no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-popover flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <GitCompare className="h-4 w-4 text-[var(--accent)]" />
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-heading)]">
                Sync Conflict — {conflict.title}
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Your local offline edits were preserved in a Conflict Copy. Compare and choose how to proceed.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--border-subtle)] overflow-y-auto md:grid-cols-2 md:divide-x md:divide-y-0">
          <div className="p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                Your Local Offline Version
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {conflict.localTitle}
              </span>
            </div>
            <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-editorial text-xs leading-relaxed">
              {localLines.map((line, i) => {
                const unique = line.trim() && !remoteSet.has(line.trim());
                return (
                  <p
                    key={i}
                    className={
                      unique
                        ? 'rounded bg-amber-500/15 px-1.5 py-0.5 text-[var(--text-heading)]'
                        : 'px-1.5 py-0.5 text-[var(--text-primary)]'
                    }
                  >
                    {line || '\u00A0'}
                  </p>
                );
              })}
            </div>
          </div>

          <div className="p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                Incoming Cloud Version
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {conflict.remoteTitle}
              </span>
            </div>
            <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-editorial text-xs leading-relaxed">
              {remoteLines.map((line, i) => {
                const unique = line.trim() && !localSet.has(line.trim());
                return (
                  <p
                    key={i}
                    className={
                      unique
                        ? 'rounded bg-emerald-500/15 px-1.5 py-0.5 text-[var(--text-heading)]'
                        : 'px-1.5 py-0.5 text-[var(--text-primary)]'
                    }
                  >
                    {line || '\u00A0'}
                  </p>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-5 py-3">
          <button
            type="button"
            onClick={() => {
              onOpenConflictCopy(conflict.conflictNoteId);
              onClose();
            }}
            className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            Open Conflict Copy
          </button>
          <button
            type="button"
            onClick={() => {
              onRestoreLocal(conflict);
              onClose();
            }}
            className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 cursor-pointer"
          >
            Overwrite Original with Local
          </button>
          <button
            type="button"
            onClick={() => {
              onKeepRemote();
              onClose();
            }}
            className="rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-strong)] cursor-pointer"
          >
            Keep Cloud + Conflict Copy
          </button>
        </div>
      </div>
    </div>
  );
}
