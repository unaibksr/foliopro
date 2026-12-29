import { useEffect, useRef, useState } from 'react';
import { ListTree } from 'lucide-react';
import type { HeadingItem } from './RichTextEditor';

interface OutlinePopoverProps {
  headings: HeadingItem[];
  onJump: (pos: number) => void;
}

export function OutlinePopover({ headings, onJump }: OutlinePopoverProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  return (
    <div ref={ref} className="md:relative no-print">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-all cursor-pointer ${
          open
            ? 'glass-btn-accent'
            : 'glass-pill text-[var(--text-muted)] hover:text-[var(--text-heading)]'
        }`}
        title="Note Outline (Table of Contents)"
        aria-label="Note Outline"
      >
        <ListTree className="h-4 w-4" />
      </button>

      {open && (
        <div className="glass-popover absolute inset-x-3 top-full z-50 mx-auto mt-1.5 max-h-80 max-w-xs overflow-y-auto rounded-2xl p-2 md:inset-x-auto md:right-0 md:top-10 md:mx-0 md:mt-0 md:w-64">
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Outline (H1–H3)
          </div>
          {headings.length === 0 ? (
            <div className="px-2 py-3 text-xs text-[var(--text-muted)]">
              Add H1–H3 headings to jump through long study notes.
            </div>
          ) : (
            <div className="mt-1 space-y-0.5">
              {headings.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => {
                    onJump(h.pos);
                    setOpen(false);
                  }}
                  style={{ paddingLeft: `${(h.level - 1) * 12 + 8}px` }}
                  className="block w-full truncate rounded-md py-1.5 pr-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-strong)] cursor-pointer"
                >
                  {h.text}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
