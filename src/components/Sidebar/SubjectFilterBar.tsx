import { getSubjectColor } from '../../utils/subjects';

interface SubjectFilterBarProps {
  subjects: string[];
  selectedSubject: string | null;
  onSelectSubject: (subject: string | null) => void;
}

export function SubjectFilterBar({
  subjects,
  selectedSubject,
  onSelectSubject,
}: SubjectFilterBarProps) {
  if (subjects.length === 0) return null;

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto px-3 py-2 border-b border-[var(--border-subtle)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <button
        type="button"
        onClick={() => onSelectSubject(null)}
        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-all cursor-pointer ${
          selectedSubject === null
            ? 'glass-btn-accent'
            : 'glass-pill text-[var(--text-muted)] hover:text-[var(--text-heading)]'
        }`}
      >
        All
      </button>
      {subjects.map((subj) => {
        const active = selectedSubject === subj;
        const color = getSubjectColor(subj);
        return (
          <button
            key={subj}
            type="button"
            onClick={() => onSelectSubject(active ? null : subj)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-all cursor-pointer ${
              active
                ? 'bg-[var(--text-heading)] text-[var(--bg-canvas)] shadow-xs'
                : 'glass-pill text-[var(--text-primary)]'
            }`}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: color }}
            />
            {subj}
          </button>
        );
      })}
    </div>
  );
}
