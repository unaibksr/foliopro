import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  GraduationCap,
  RotateCcw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  deleteStudyCard,
  listStudyCards,
  reviewStudyCard,
} from '../../db/indexedDb';
import type { StudyCard } from '../../types/note';
import { AiMarkdownMessage } from '../AI/AiMarkdownMessage';

interface StudyDeckModalProps {
  open: boolean;
  activeNoteId: string | null;
  allowedNoteIds?: Set<string>;
  readOnly?: boolean;
  onClose: () => void;
  onCardsChanged: () => void;
}

export function StudyDeckModal({
  open,
  activeNoteId,
  allowedNoteIds,
  readOnly = false,
  onClose,
  onCardsChanged,
}: StudyDeckModalProps) {
  const [cards, setCards] = useState<StudyCard[]>([]);
  const [scope, setScope] = useState<'due' | 'note' | 'all'>('due');
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [pickedOption, setPickedOption] = useState<number | null>(null);

  const load = useCallback(async () => {
    const all = await listStudyCards();
    setCards(
      allowedNoteIds ? all.filter((c) => allowedNoteIds.has(c.noteId)) : all,
    );
  }, [allowedNoteIds]);

  useEffect(() => {
    if (open) {
      void load();
      setIndex(0);
      setRevealed(false);
      setPickedOption(null);
    }
  }, [open, load]);

  const filtered = useMemo(() => {
    const now = Date.now();
    if (scope === 'due') return cards.filter((c) => c.nextReviewAt <= now);
    const stableOrder = (a: StudyCard, b: StudyCard) =>
      a.createdAt - b.createdAt || a.id.localeCompare(b.id);
    if (scope === 'note' && activeNoteId) {
      return cards.filter((c) => c.noteId === activeNoteId).sort(stableOrder);
    }
    return [...cards].sort(stableOrder);
  }, [cards, scope, activeNoteId]);

  const current = filtered[index] ?? filtered[0] ?? null;

  const handleGrade = useCallback(
    async (correct: boolean) => {
      if (!current) return;
      await reviewStudyCard(current.id, correct);
      await load();
      onCardsChanged();
      setRevealed(false);
      setPickedOption(null);
      if (scope === 'due') {
        setIndex((i) => (i >= filtered.length - 1 ? 0 : i));
      } else {
        setIndex((i) => (filtered.length > 1 ? (i + 1) % filtered.length : 0));
      }
    },
    [current, load, onCardsChanged, scope, filtered.length],
  );

  const handleDelete = async (id: string) => {
    if (readOnly) return;
    await deleteStudyCard(id);
    await load();
    onCardsChanged();
    setRevealed(false);
    setPickedOption(null);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (!current) return;

      if (
        e.key === ' ' &&
        current.type === 'flashcard' &&
        !revealed
      ) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && e.key === '1') {
        e.preventDefault();
        void handleGrade(false);
      } else if (revealed && e.key === '2') {
        e.preventDefault();
        void handleGrade(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, current, revealed, onClose, handleGrade]);

  if (!open) return null;

  const dueCount = cards.filter((c) => c.nextReviewAt <= Date.now()).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-md no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-popover flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-[var(--accent)]" />
            <div>
              <h3 className="font-editorial text-base font-bold text-[var(--text-heading)]">
                Spaced-Repetition Study Deck
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Leitner Boxes 1–5 · {dueCount} due · {cards.length} total cards
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scope tabs */}
        <div className="flex items-center gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-5 py-2">
          {(
            [
              { id: 'due', label: `Due Now (${dueCount})` },
              { id: 'note', label: 'Current Note' },
              { id: 'all', label: `All Cards (${cards.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setScope(t.id);
                setIndex(0);
                setRevealed(false);
                setPickedOption(null);
              }}
              className={`rounded-full px-3 py-1 text-xs font-medium cursor-pointer ${
                scope === t.id
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-heading)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Card Stage */}
        <div className="flex-1 overflow-y-auto p-5">
          {!current ? (
            <div className="py-12 text-center">
              <p className="font-editorial text-base text-[var(--text-heading)]">
                {scope === 'due' && cards.length > 0
                  ? 'All caught up for now!'
                  : 'No study cards saved yet.'}
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Ask the AI Study Assistant to generate flashcards or a 5-MCQ quiz, then tap “Save to Deck”.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-5">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span className="flex items-center gap-2">
                  <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent-strong)]">
                    Box {current.leitnerBox}
                  </span>
                  <span className="uppercase tracking-wider">
                    {current.type}
                  </span>
                  {current.subject && <span>· {current.subject}</span>}
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(current.id)}
                    className="rounded p-1 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                    title="Delete card"
                    aria-label="Delete card"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="mt-4 font-editorial text-lg font-semibold leading-snug text-[var(--text-heading)]">
                <AiMarkdownMessage content={current.front} />
              </div>

              {current.type === 'mcq' && current.options?.length ? (
                <div className="mt-4 space-y-2">
                  {current.options.map((opt, optIdx) => {
                    const isPicked = pickedOption === optIdx;
                    const isCorrect = current.correctIndex === optIdx;
                    let cls =
                      'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)]';
                    if (pickedOption !== null) {
                      if (isCorrect) {
                        cls =
                          'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
                      } else if (isPicked) {
                        cls =
                          'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300';
                      }
                    }
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        onClick={() => {
                          setPickedOption(optIdx);
                          setRevealed(true);
                        }}
                        className={`flex w-full items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors cursor-pointer ${cls}`}
                      >
                        <span className="mt-0.5 font-mono text-xs font-semibold opacity-65">
                          {String.fromCharCode(65 + optIdx)}.
                        </span>
                        <div className="min-w-0 flex-1">
                          <AiMarkdownMessage content={opt} />
                        </div>
                      </button>
                    );
                  })}
                  {revealed && current.explanation && (
                    <div className="mt-3 rounded-lg bg-[var(--bg-secondary)] p-3 text-xs leading-relaxed text-[var(--text-primary)]">
                      <AiMarkdownMessage content={current.explanation} />
                    </div>
                  )}
                </div>
              ) : revealed ? (
                <div className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-4 text-sm leading-relaxed text-[var(--text-primary)]">
                  <AiMarkdownMessage content={current.back} />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="mt-5 w-full rounded-xl border border-dashed border-[var(--accent)] bg-[var(--accent-soft)] py-3 text-xs font-semibold text-[var(--accent-strong)] hover:bg-[var(--accent)] hover:text-white cursor-pointer transition-colors"
                >
                  Reveal Answer
                </button>
              )}

              {revealed && (
                <div className="mt-5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleGrade(false)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 py-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-500/20 dark:text-rose-400 cursor-pointer"
                  >
                    <XCircle className="h-4 w-4" />
                    Needs Review (Box 1)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleGrade(true)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Got It (Box {Math.min(5, current.leitnerBox + 1)})
                  </button>
                </div>
              )}

              {filtered.length > 1 && (
                <div className="mt-4 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>
                    Card {Math.min(index + 1, filtered.length)} of {filtered.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIndex((i) => (i + 1) % filtered.length);
                      setRevealed(false);
                      setPickedOption(null);
                    }}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-heading)] cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Skip
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
