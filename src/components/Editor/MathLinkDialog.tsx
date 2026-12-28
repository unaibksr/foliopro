import { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { renderLatexToHtml } from '../../utils/katexLoader';

export type DialogMode =
  | {
      kind: 'math';
      latex: string;
      displayMode: boolean;
      isEditing: boolean;
      pos?: number;
    }
  | {
      kind: 'link';
      href: string;
      isEditing: boolean;
    };

interface MathLinkDialogProps {
  mode: DialogMode | null;
  onClose: () => void;
  onConfirmMath: (latex: string, displayMode: boolean, pos?: number) => void;
  onDeleteMath?: (pos: number) => void;
  onConfirmLink: (href: string) => void;
}

export function MathLinkDialog({
  mode,
  onClose,
  onConfirmMath,
  onDeleteMath,
  onConfirmLink,
}: MathLinkDialogProps) {
  const [value, setValue] = useState('');
  const [displayMode, setDisplayMode] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');

  useEffect(() => {
    if (!mode) return;
    if (mode.kind === 'math') {
      setValue(mode.latex);
      setDisplayMode(mode.displayMode);
    } else {
      setValue(mode.href);
    }
  }, [mode]);

  useEffect(() => {
    if (!mode || mode.kind !== 'math') return;
    let active = true;
    void renderLatexToHtml(value || '\\text{Preview}', displayMode).then(
      (html) => {
        if (active) setPreviewHtml(html);
      },
    );
    return () => {
      active = false;
    };
  }, [mode, value, displayMode]);

  if (!mode) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode.kind === 'math') {
      if (value.trim()) {
        onConfirmMath(value.trim(), displayMode, mode.pos);
      }
      onClose();
    } else {
      onConfirmLink(value.trim());
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-md no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="glass-popover w-full max-w-md rounded-3xl p-5"
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[var(--text-heading)]">
            {mode.kind === 'math'
              ? mode.isEditing
                ? 'Edit LaTeX Equation'
                : 'Insert LaTeX Equation'
              : 'Edit Link'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode.kind === 'math' ? (
          <>
            <div className="mb-2 flex gap-2">
              <button
                type="button"
                onClick={() => setDisplayMode(false)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  !displayMode
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                }`}
              >
                Inline ($...$)
              </button>
              <button
                type="button"
                onClick={() => setDisplayMode(true)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  displayMode
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                }`}
              >
                Block ($$...$$)
              </button>
            </div>

            <textarea
              autoFocus
              rows={3}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="e.g. E = mc^2 or \frac{-b \pm \sqrt{b^2-4ac}}{2a}"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 font-mono text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
              dir="ltr"
            />

            <div className="mt-3 min-h-[54px] overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-3 text-center">
              <div
                dir="ltr"
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            </div>
          </>
        ) : (
          <input
            autoFocus
            type="url"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="https://example.com"
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
          />
        )}

        <div className="mt-4 flex items-center justify-between gap-2">
          {mode.kind === 'math' &&
          mode.isEditing &&
          typeof mode.pos === 'number' &&
          onDeleteMath ? (
            <button
              type="button"
              onClick={() => {
                onDeleteMath(mode.pos!);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-strong)] cursor-pointer"
            >
              {mode.isEditing ? 'Update' : 'Insert'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
