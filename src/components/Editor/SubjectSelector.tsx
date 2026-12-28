import { useEffect, useRef, useState } from 'react';
import { BookOpen, Check, X } from 'lucide-react';
import { getSubjectColor, SUBJECT_PRESETS } from '../../utils/subjects';

interface SubjectSelectorProps {
  value?: string | null;
  onChange: (subject: string | null) => void;
}

export function SubjectSelector({ value, onChange }: SubjectSelectorProps) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState('');
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const color = getSubjectColor(value);

  return (
    <div ref={ref} className="relative no-print">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium text-[var(--text-primary)] cursor-pointer"
      >
        {value ? (
          <>
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: color }}
            />
            <span className="max-w-[110px] truncate">{value}</span>
          </>
        ) : (
          <>
            <BookOpen className="h-3 w-3 text-[var(--text-muted)]" />
            <span className="text-[var(--text-muted)]">Subject</span>
          </>
        )}
      </button>

      {open && (
        <div className="glass-popover absolute left-0 top-9 z-50 w-56 rounded-2xl p-2">
          <div className="mb-1.5 flex items-center justify-between px-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Assign Subject
            </span>
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setOpen(false);
                }}
                className="inline-flex items-center gap-0.5 text-[10px] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
              >
                <X className="h-3 w-3" />
                Clear
              </button>
            )}
          </div>

          <div className="max-h-48 space-y-0.5 overflow-y-auto">
            {SUBJECT_PRESETS.map((s) => {
              const selected = value === s.name;
              return (
                <button
                  key={s.name}
                  type="button"
                  onClick={() => {
                    onChange(s.name);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    {s.name}
                  </span>
                  {selected && <Check className="h-3 w-3 text-[var(--accent)]" />}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (custom.trim()) {
                onChange(custom.trim());
                setCustom('');
                setOpen(false);
              }
            }}
            className="mt-2 border-t border-[var(--border-subtle)] pt-2"
          >
            <input
              type="text"
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder="Custom subject + Enter…"
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
            />
          </form>
        </div>
      )}
    </div>
  );
}
