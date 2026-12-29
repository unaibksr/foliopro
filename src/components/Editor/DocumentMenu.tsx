import { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileCode2,
  History,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Palette,
  Printer,
  Quote,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AppearancePreferences, EditorFontFamily } from '../../types/note';

interface DocumentMenuProps {
  appearance: AppearancePreferences;
  fullscreen: boolean;
  readOnly?: boolean;
  onExportMarkdown: () => void;
  onCopyMarkdown: () => void;
  onPrint: () => void;
  onRenderMarkdown: () => void;
  onToggleStudyHighlight: () => void;
  onToggleColonHighlights: () => void;
  onToggleQuoteHighlights: () => void;
  onSetFontFamily: (font: EditorFontFamily) => void;
  onAdjustFontScale: (delta: number | 'reset') => void;
  onOpenRevisions: () => void;
  onToggleFullscreen: () => void;
  onArchiveNote: () => void;
}

const FONT_OPTIONS: Array<{ id: EditorFontFamily; label: string }> = [
  { id: 'serif', label: 'Serif' },
  { id: 'sans', label: 'Sans' },
  { id: 'mono', label: 'Mono' },
  { id: 'urdu', label: 'Urdu' },
];

export function DocumentMenu({
  appearance,
  fullscreen,
  readOnly = false,
  onExportMarkdown,
  onCopyMarkdown,
  onPrint,
  onRenderMarkdown,
  onToggleStudyHighlight,
  onToggleColonHighlights,
  onToggleQuoteHighlights,
  onSetFontFamily,
  onAdjustFontScale,
  onOpenRevisions,
  onToggleFullscreen,
  onArchiveNote,
}: DocumentMenuProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const itemCls =
    'flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors';

  return (
    <div ref={menuRef} className="relative no-print">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="glass-pill inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-heading)] cursor-pointer"
        title="Document actions & typography"
        aria-label="Document menu"
        aria-expanded={open}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>

      {open && (
        <div className="glass-popover absolute right-0 top-10 z-50 max-h-[75dvh] w-64 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl p-2">
          {/* Font Family & Scale */}
          <div className="px-2 py-1.5">
            <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Typography</span>
              <span>{appearance.fontScale}px</span>
            </div>
            <div className="grid grid-cols-4 gap-1 rounded-lg bg-[var(--bg-secondary)] p-1">
              {FONT_OPTIONS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onSetFontFamily(f.id)}
                  className={`rounded-md py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    appearance.fontFamily === f.id
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-heading)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="mt-1.5 flex items-center gap-1">
              <button
                type="button"
                onClick={() => onAdjustFontScale(-1)}
                className="flex-1 rounded-md border border-[var(--border-subtle)] py-1 text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                aria-label="Decrease font size"
              >
                A-
              </button>
              <button
                type="button"
                onClick={() => onAdjustFontScale('reset')}
                className="inline-flex items-center justify-center rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                title="Reset font size"
                aria-label="Reset font size"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => onAdjustFontScale(1)}
                className="flex-1 rounded-md border border-[var(--border-subtle)] py-1 text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
                aria-label="Increase font size"
              >
                A+
              </button>
            </div>
          </div>

          <div className="my-1.5 h-px bg-[var(--border-subtle)]" />

          {/* Visual Highlight Toggles */}
          <button
            type="button"
            className={itemCls}
            onClick={onToggleStudyHighlight}
          >
            <span className="flex items-center gap-2">
              <Palette className="h-3.5 w-3.5 text-[var(--accent)]" />
              Study Highlight Theme
            </span>
            <TogglePill checked={appearance.studyHighlightTheme} />
          </button>

          <button
            type="button"
            className={itemCls}
            onClick={onToggleColonHighlights}
          >
            <span className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              Colon Label Pills
            </span>
            <TogglePill checked={appearance.colonHighlights} />
          </button>

          <button
            type="button"
            className={itemCls}
            onClick={onToggleQuoteHighlights}
          >
            <span className="flex items-center gap-2">
              <Quote className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              Quote Highlights
            </span>
            <TogglePill checked={appearance.quoteHighlights} />
          </button>

          <div className="my-1.5 h-px bg-[var(--border-subtle)]" />

          {/* Document Actions */}
          {!readOnly && (
            <button
              type="button"
              className={itemCls}
              onClick={() => {
                onRenderMarkdown();
                setOpen(false);
              }}
            >
              <span className="flex items-center gap-2">
                <FileCode2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                Render Markdown / LaTeX
              </span>
            </button>
          )}

          <button
            type="button"
            className={itemCls}
            onClick={() => {
              onCopyMarkdown();
              setOpen(false);
            }}
          >
            <span className="flex items-center gap-2">
              <Copy className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              Copy Markdown
            </span>
          </button>

          <button
            type="button"
            className={itemCls}
            onClick={() => {
              onExportMarkdown();
              setOpen(false);
            }}
          >
            <span className="flex items-center gap-2">
              <Download className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              Export .md
            </span>
          </button>

          <button
            type="button"
            className={itemCls}
            onClick={() => {
              onPrint();
              setOpen(false);
            }}
          >
            <span className="flex items-center gap-2">
              <Printer className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              Print / Save as PDF
            </span>
          </button>

          <button
            type="button"
            className={itemCls}
            onClick={() => {
              onOpenRevisions();
              setOpen(false);
            }}
          >
            <span className="flex items-center gap-2">
              <History className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              Revision History
            </span>
          </button>

          <button
            type="button"
            className={itemCls}
            onClick={() => {
              onToggleFullscreen();
              setOpen(false);
            }}
          >
            <span className="flex items-center gap-2">
              {fullscreen ? (
                <Minimize2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              )}
              {fullscreen ? 'Exit Fullscreen' : 'Focus Fullscreen'}
            </span>
          </button>

          {!readOnly && (
            <>
              <div className="my-1.5 h-px bg-[var(--border-subtle)]" />

              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 cursor-pointer"
                onClick={() => {
                  onArchiveNote();
                  setOpen(false);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Move to Archive (7d)
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function TogglePill({ checked }: { checked: boolean }) {
  return (
    <span
      className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
        checked ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
      }`}
    >
      <span
        className={`h-3 w-3 rounded-full bg-white transition-transform ${
          checked ? 'translate-x-3' : 'translate-x-0'
        }`}
      />
    </span>
  );
}
