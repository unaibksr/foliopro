import { useEffect, useMemo, useState } from 'react';
import {
  Code2,
  EyeOff,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  ListTodo,
  Minus,
  Quote,
  Sigma,
  Table,
} from 'lucide-react';
import type { ReactNode } from 'react';

export interface SlashCommandItem {
  id: string;
  label: string;
  description: string;
  keywords: string[];
  icon: ReactNode;
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: 'h1',
    label: 'Heading 1',
    description: 'Large section title',
    keywords: ['h1', 'heading', 'title'],
    icon: <Heading1 className="h-4 w-4" />,
  },
  {
    id: 'h2',
    label: 'Heading 2',
    description: 'Medium subsection heading',
    keywords: ['h2', 'heading', 'subtitle'],
    icon: <Heading2 className="h-4 w-4" />,
  },
  {
    id: 'h3',
    label: 'Heading 3',
    description: 'Small topic heading',
    keywords: ['h3', 'heading'],
    icon: <Heading3 className="h-4 w-4" />,
  },
  {
    id: 'bullet',
    label: 'Bullet List',
    description: 'Simple bulleted points',
    keywords: ['ul', 'bullet', 'list'],
    icon: <List className="h-4 w-4" />,
  },
  {
    id: 'ordered',
    label: 'Numbered List',
    description: 'Ordered step-by-step list',
    keywords: ['ol', 'number', 'ordered', 'list'],
    icon: <ListOrdered className="h-4 w-4" />,
  },
  {
    id: 'checklist',
    label: 'Checklist',
    description: 'Interactive to-do checkboxes',
    keywords: ['todo', 'task', 'checklist', 'checkbox'],
    icon: <ListTodo className="h-4 w-4 text-[var(--accent)]" />,
  },
  {
    id: 'cloze',
    label: 'Cloze Blank',
    description: 'Active-recall hidden term (tap in Study Lock)',
    keywords: ['cloze', 'blank', 'recall', 'hide', 'flashcard'],
    icon: <EyeOff className="h-4 w-4 text-[var(--accent)]" />,
  },
  {
    id: 'math-block',
    label: 'Block Equation ($$)',
    description: 'Centered display LaTeX formula',
    keywords: ['math', 'equation', 'latex', 'block', '$$'],
    icon: <Sigma className="h-4 w-4" />,
  },
  {
    id: 'math-inline',
    label: 'Inline Math ($)',
    description: 'Inline LaTeX expression',
    keywords: ['math', 'inline', 'formula', '$'],
    icon: <Sigma className="h-4 w-4" />,
  },
  {
    id: 'code',
    label: 'Code Block',
    description: 'Syntax-highlighted snippet',
    keywords: ['code', 'snippet', 'pre'],
    icon: <Code2 className="h-4 w-4" />,
  },
  {
    id: 'table',
    label: '3×3 Table',
    description: 'Structured comparison table',
    keywords: ['table', 'grid', 'matrix'],
    icon: <Table className="h-4 w-4" />,
  },
  {
    id: 'quote',
    label: 'Blockquote',
    description: 'Highlighted quote or definition',
    keywords: ['quote', 'blockquote', 'callout'],
    icon: <Quote className="h-4 w-4" />,
  },
  {
    id: 'divider',
    label: 'Divider',
    description: 'Horizontal section rule',
    keywords: ['hr', 'divider', 'line', 'rule'],
    icon: <Minus className="h-4 w-4" />,
  },
];

interface SlashCommandMenuProps {
  query: string;
  position: { top: number; left: number };
  onSelect: (id: string) => void;
  onClose: () => void;
}

export function SlashCommandMenu({
  query,
  position,
  onSelect,
  onClose,
}: SlashCommandMenuProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.includes(q)),
    );
  }, [query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => (items.length ? (i + 1) % items.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) =>
          items.length ? (i - 1 + items.length) % items.length : 0,
        );
      } else if (e.key === 'Enter') {
        if (items[selectedIndex]) {
          e.preventDefault();
          onSelect(items[selectedIndex].id);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [items, selectedIndex, onSelect, onClose]);

  // Clamp inside viewport
  const clampedLeft = Math.min(
    Math.max(12, position.left),
    typeof window !== 'undefined' ? window.innerWidth - 280 : position.left,
  );
  const clampedTop = Math.min(
    Math.max(12, position.top),
    typeof window !== 'undefined' ? window.innerHeight - 320 : position.top,
  );

  return (
    <div
      className="glass-popover fixed z-50 w-64 max-h-72 overflow-y-auto rounded-2xl p-1.5 no-print"
      style={{
        top: clampedTop,
        left: clampedLeft,
      }}
      role="listbox"
      aria-label="Insert block"
    >
      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        Insert block {query ? `· "${query}"` : ''}
      </div>
      {items.length === 0 ? (
        <div className="px-2.5 py-3 text-xs text-[var(--text-muted)]">
          No matching block
        </div>
      ) : (
        items.map((item, idx) => (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={idx === selectedIndex}
            onMouseEnter={() => setSelectedIndex(idx)}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(item.id);
            }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
              idx === selectedIndex
                ? 'bg-[var(--accent-soft)] text-[var(--text-heading)]'
                : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]">
              {item.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-medium">
                {item.label}
              </span>
              <span className="block truncate text-[11px] text-[var(--text-muted)]">
                {item.description}
              </span>
            </span>
          </button>
        ))
      )}
    </div>
  );
}
