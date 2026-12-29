import { useEffect, useMemo, useState } from 'react';
import {
  FileText,
  GraduationCap,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import type { NoteMeta, ThemeMode } from '../../types/note';
import { searchService } from '../../services/searchService';
import { getSubjectColor } from '../../utils/subjects';
import { normalizeScriptForSearch } from '../../utils/urduNormalize';

interface CommandPaletteProps {
  open: boolean;
  notes: NoteMeta[];
  theme: ThemeMode;
  readOnly?: boolean;
  onClose: () => void;
  onSelectNote: (id: string) => void;
  onNewNote: () => void;
  onToggleTheme: () => void;
  onOpenStudyDeck: () => void;
  onOpenVaultSettings: () => void;
}

export function CommandPalette({
  open,
  notes,
  theme,
  readOnly = false,
  onClose,
  onSelectNote,
  onNewNote,
  onToggleTheme,
  onOpenStudyDeck,
  onOpenVaultSettings,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
    }
  }, [open]);

  const noteMap = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);

  const hits = useMemo(() => {
    if (!query.trim()) {
      return notes
        .filter((n) => !n.deleted)
        .slice(0, 8)
        .map((n) => ({
          id: n.id,
          note: n,
          excerpt: n.snippet,
          terms: [] as string[],
        }));
    }
    return searchService
      .search(query, 15)
      .map((h) => {
        const note = noteMap.get(h.id);
        return note && !note.deleted
          ? { id: h.id, note, excerpt: h.excerpt, terms: h.terms }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [query, notes, noteMap]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => (hits.length ? (i + 1) % hits.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) =>
          hits.length ? (i - 1 + hits.length) % hits.length : 0,
        );
      } else if (e.key === 'Enter' && hits[selectedIndex]) {
        e.preventDefault();
        onSelectNote(hits[selectedIndex].id);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, hits, selectedIndex, onSelectNote, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-4 pt-[12vh] backdrop-blur-md no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search notes"
        className="glass-popover w-full max-w-xl overflow-hidden rounded-3xl"
      >
        {/* Search Input */}
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes in English, Urdu, or Arabic (fuzzy + script-aware)…"
            className="flex-1 bg-transparent text-sm text-[var(--text-heading)] outline-none placeholder:text-[var(--text-muted)]"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            aria-label="Close search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick Actions when query is empty */}
        {!query.trim() && (
          <div className="flex flex-wrap gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)]/60 px-3 py-2">
            {!readOnly && (
              <button
                type="button"
                onClick={() => {
                  onNewNote();
                  onClose();
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
                New Note
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onOpenStudyDeck();
                onClose();
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
            >
              <GraduationCap className="h-3.5 w-3.5 text-[var(--accent)]" />
              Study Deck
            </button>
            <button
              type="button"
              onClick={() => {
                onToggleTheme();
                onClose();
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
              {theme === 'dark' ? 'Light Theme' : 'AMOLED Dark'}
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenVaultSettings();
                onClose();
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5" />
              Vault Backup
            </button>
          </div>
        )}

        {/* Results */}
        <div className="max-h-80 overflow-y-auto p-2">
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            {query.trim() ? `Matches (${hits.length})` : 'Recent Notes'}
          </div>
          {hits.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-[var(--text-muted)]">
              No notes matched “{query}”.
            </div>
          ) : (
            hits.map((hit, idx) => (
              <button
                key={hit.id}
                type="button"
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => {
                  onSelectNote(hit.id);
                  onClose();
                }}
                className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  idx === selectedIndex
                    ? 'bg-[var(--accent-soft)]'
                    : 'hover:bg-[var(--bg-hover)]'
                }`}
              >
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-editorial text-sm font-semibold text-[var(--text-heading)]">
                      {hit.note.title || 'Untitled Note'}
                    </span>
                    {hit.note.subject && (
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: `${getSubjectColor(hit.note.subject)}1c`,
                          color: getSubjectColor(hit.note.subject),
                        }}
                      >
                        {hit.note.subject}
                      </span>
                    )}
                  </div>
                  {hit.excerpt && (
                    <p className="mt-0.5 line-clamp-2 text-xs text-[var(--text-muted)]">
                      <HighlightedExcerpt
                        text={hit.excerpt}
                        terms={hit.terms}
                      />
                    </p>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function HighlightedExcerpt({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length) return <>{text}</>;
  const normalizedTerms = terms
    .map((t) => normalizeScriptForSearch(t))
    .filter((t) => t.length >= 2);
  if (!normalizedTerms.length) return <>{text}</>;

  const words = text.split(/(\s+)/);
  return (
    <>
      {words.map((part, i) => {
        const norm = normalizeScriptForSearch(part);
        const matched =
          norm &&
          normalizedTerms.some((t) => norm.includes(t) || t.includes(norm));
        return matched ? (
          <mark
            key={i}
            className="rounded bg-[var(--accent-soft)] px-0.5 text-[var(--text-heading)] font-medium"
          >
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        );
      })}
    </>
  );
}
