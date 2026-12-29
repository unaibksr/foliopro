import { useState } from 'react';
import { Archive, Folder as FolderIcon, FolderPlus, Inbox, Layers } from 'lucide-react';
import type { Folder, NoteMeta } from '../../types/note';
import type { SidebarFilter } from '../Sidebar/Sidebar';

interface FolderGridProps {
  folders: Folder[];
  notes: NoteMeta[];
  readOnly?: boolean;
  onSelectFilter: (filter: SidebarFilter) => void;
  onCreateFolder: (name: string) => void;
}

export function FolderGrid({
  folders,
  notes,
  readOnly = false,
  onSelectFilter,
  onCreateFolder,
}: FolderGridProps) {
  const [name, setName] = useState('');
  const activeNotes = notes.filter((n) => !n.deleted);
  const unfiledCount = activeNotes.filter((n) => !n.folderId).length;
  const archivedCount = notes.filter((n) => n.deleted).length;
  const visibleFolders = readOnly
    ? folders.filter((f) => activeNotes.some((n) => n.folderId === f.id))
    : folders;

  return (
    <div className="flex h-full flex-col overflow-y-auto p-4 pb-24">
      <h2 className="font-editorial text-xl font-bold text-[var(--text-heading)]">
        Folders & Collections
      </h2>
      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
        {readOnly
          ? 'Browse folders containing your assigned notes.'
          : 'Organize your notes by course, exam, or topic.'}
      </p>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onSelectFilter('all')}
          className="glass-panel flex flex-col items-start rounded-2xl p-4 text-left transition-transform active:scale-[0.98] cursor-pointer"
        >
          <Layers className="h-5 w-5 text-[var(--accent)]" />
          <span className="mt-3 text-sm font-semibold text-[var(--text-heading)]">
            All Notes
          </span>
          <span className="text-xs text-[var(--text-muted)]">
            {activeNotes.length} notes
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectFilter('unfiled')}
          className="glass-panel flex flex-col items-start rounded-2xl p-4 text-left transition-transform active:scale-[0.98] cursor-pointer"
        >
          <Inbox className="h-5 w-5 text-blue-500" />
          <span className="mt-3 text-sm font-semibold text-[var(--text-heading)]">
            Unfiled
          </span>
          <span className="text-xs text-[var(--text-muted)]">
            {unfiledCount} notes
          </span>
        </button>

        {!readOnly && (
          <button
            type="button"
            onClick={() => onSelectFilter('archive')}
            className="glass-panel flex flex-col items-start rounded-2xl p-4 text-left transition-transform active:scale-[0.98] cursor-pointer"
          >
            <Archive className="h-5 w-5 text-rose-500" />
            <span className="mt-3 text-sm font-semibold text-[var(--text-heading)]">
              Archive (7d)
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              {archivedCount} archived
            </span>
          </button>
        )}

        {visibleFolders.map((f) => {
          const count = activeNotes.filter((n) => n.folderId === f.id).length;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => onSelectFilter(f.id)}
              className="glass-panel flex flex-col items-start rounded-2xl p-4 text-left transition-transform active:scale-[0.98] cursor-pointer"
            >
              <FolderIcon className="h-5 w-5" style={{ color: f.color }} />
              <span className="mt-3 line-clamp-1 text-sm font-semibold text-[var(--text-heading)]">
                {f.name}
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                {count} notes
              </span>
            </button>
          );
        })}
      </div>

      {!readOnly && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onCreateFolder(name.trim());
            setName('');
          }}
          className="mt-5 flex items-center gap-2"
        >
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New folder name…"
            className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <FolderPlus className="h-4 w-4" />
            Add
          </button>
        </form>
      )}
    </div>
  );
}
