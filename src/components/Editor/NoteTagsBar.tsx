import { useState } from 'react';
import { Hash, Plus, X } from 'lucide-react';

interface NoteTagsBarProps {
  tags: string[];
  readOnly: boolean;
  onChange: (nextTags: string[]) => void;
}

function normalizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .slice(0, 32);
}

export function NoteTagsBar({ tags, readOnly, onChange }: NoteTagsBarProps) {
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);

  if (readOnly && tags.length === 0) return null;

  const commitDraft = () => {
    const cleaned = normalizeTag(draft);
    if (cleaned && !tags.some((t) => t.toLowerCase() === cleaned)) {
      onChange([...tags, cleaned]);
    }
    setDraft('');
    setAdding(false);
  };

  const removeTag = (target: string) => {
    onChange(tags.filter((t) => t !== target));
  };

  return (
    <div className="no-print mb-3 flex flex-wrap items-center gap-1.5">
      {tags.map((tag) => (
        <span
          key={tag}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/80 px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]"
        >
          <Hash className="h-2.5 w-2.5 opacity-70" />
          <span>{tag}</span>
          {!readOnly && (
            <button
              type="button"
              onClick={() => removeTag(tag)}
              className="ml-0.5 rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
              aria-label={`Remove tag ${tag}`}
            >
              <X className="h-2.5 w-2.5" />
            </button>
          )}
        </span>
      ))}

      {!readOnly &&
        (adding ? (
          <input
            autoFocus
            type="text"
            value={draft}
            onChange={(e) => {
              const val = e.target.value;
              if (val.includes(',')) {
                const parts = val.split(',');
                const added = parts
                  .slice(0, -1)
                  .map(normalizeTag)
                  .filter(
                    (t) =>
                      t.length > 0 &&
                      !tags.some((existing) => existing.toLowerCase() === t),
                  );
                if (added.length > 0) {
                  onChange([...tags, ...Array.from(new Set(added))]);
                }
                setDraft(parts[parts.length - 1] ?? '');
              } else {
                setDraft(val);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitDraft();
              } else if (e.key === 'Escape') {
                setDraft('');
                setAdding(false);
              }
            }}
            onBlur={commitDraft}
            placeholder="tag-name"
            aria-label="Add tag"
            className="h-6 w-28 rounded-full border border-[var(--accent)] bg-[var(--bg-elevated)] px-2.5 text-[11px] text-[var(--text-heading)] outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex h-6 items-center gap-0.5 rounded-full border border-dashed border-[var(--border-subtle)] px-2 text-[11px] font-medium text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--accent-strong)] cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span>Tag</span>
          </button>
        ))}
    </div>
  );
}
