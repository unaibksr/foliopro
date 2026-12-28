import { useEffect, useState } from 'react';
import { History, RotateCcw, X } from 'lucide-react';
import { listRevisions } from '../../db/indexedDb';
import type { NoteRevision } from '../../types/note';
import { formatRelativeTime, stripHtmlToPlainText } from '../../utils/text';

interface RevisionHistoryModalProps {
  open: boolean;
  noteId: string | null;
  onClose: () => void;
  onRestore: (revision: NoteRevision) => void;
  onCreateSnapshot: () => Promise<void>;
}

export function RevisionHistoryModal({
  open,
  noteId,
  onClose,
  onRestore,
  onCreateSnapshot,
}: RevisionHistoryModalProps) {
  const [revisions, setRevisions] = useState<NoteRevision[]>([]);
  const [selected, setSelected] = useState<NoteRevision | null>(null);

  useEffect(() => {
    if (!open || !noteId) return;
    void listRevisions(noteId).then((list) => {
      setRevisions(list);
      setSelected(list[0] ?? null);
    });
  }, [open, noteId]);

  if (!open || !noteId) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-md no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-popover flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[var(--accent)]" />
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-heading)]">
                Local Revision Snapshots
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Saved automatically every ~10 min, before AI inserts, and on sync conflicts.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await onCreateSnapshot();
                const fresh = await listRevisions(noteId);
                setRevisions(fresh);
                setSelected(fresh[0] ?? null);
              }}
              className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
            >
              Save Snapshot Now
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[var(--border-subtle)] md:grid-cols-3 md:divide-x md:divide-y-0">
          <div className="overflow-y-auto p-2">
            {revisions.length === 0 ? (
              <p className="p-4 text-xs text-[var(--text-muted)]">
                No snapshots yet. Click “Save Snapshot Now” to bookmark this version.
              </p>
            ) : (
              revisions.map((rev) => (
                <button
                  key={rev.id}
                  type="button"
                  onClick={() => setSelected(rev)}
                  className={`mb-1 flex w-full flex-col rounded-lg px-3 py-2 text-left cursor-pointer ${
                    selected?.id === rev.id
                      ? 'bg-[var(--accent-soft)]'
                      : 'hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span className="truncate text-xs font-semibold text-[var(--text-heading)]">
                    {rev.title || 'Untitled'}
                  </span>
                  <span className="mt-0.5 flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
                    <span className="capitalize">{rev.reason}</span>
                    <span>{formatRelativeTime(rev.createdAt)}</span>
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="flex flex-col md:col-span-2">
            {selected ? (
              <>
                <div className="flex-1 overflow-y-auto p-4">
                  <div className="font-editorial text-base font-bold text-[var(--text-heading)]">
                    {selected.title || 'Untitled'}
                  </div>
                  <p className="mt-2 whitespace-pre-wrap font-editorial text-sm leading-relaxed text-[var(--text-primary)]">
                    {stripHtmlToPlainText(selected.content) || '(Empty note)'}
                  </p>
                </div>
                <div className="flex justify-end border-t border-[var(--border-subtle)] px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      onRestore(selected);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-strong)] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restore This Revision
                  </button>
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-xs text-[var(--text-muted)]">
                Select a snapshot to preview.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
