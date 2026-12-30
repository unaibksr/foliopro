import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { addStudyCards, createNote, resetDbForTests } from '../../db/indexedDb';
import { StudyDeckModal } from './StudyDeckModal';

describe('StudyDeckModal', () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it('advances across cards when grading in All Cards scope and supports keyboard shortcuts', async () => {
    const note = await createNote({ title: 'Physics' });
    await addStudyCards([
      { noteId: note.id, type: 'flashcard', front: 'Card One', back: 'Answer One' },
      { noteId: note.id, type: 'flashcard', front: 'Card Two', back: 'Answer Two' },
    ]);

    const onClose = vi.fn();
    const onCardsChanged = vi.fn();

    render(
      <StudyDeckModal
        open
        activeNoteId={note.id}
        onClose={onClose}
        onCardsChanged={onCardsChanged}
      />,
    );

    // Switch to All Cards scope
    fireEvent.click(await screen.findByRole('button', { name: /All Cards \(2\)/i }));
    const firstIsOne = Boolean(
      await screen.findByText(/Card (One|Two)/),
    );
    expect(firstIsOne).toBe(true);

    const firstCardLabel = screen.queryByText('Card One') ? 'Card One' : 'Card Two';
    const secondCardLabel = firstCardLabel === 'Card One' ? 'Card Two' : 'Card One';
    const firstAnswerLabel =
      firstCardLabel === 'Card One' ? 'Answer One' : 'Answer Two';

    // Space reveals the answer
    fireEvent.keyDown(window, { key: ' ' });
    expect(await screen.findByText(firstAnswerLabel)).toBeInTheDocument();

    // '2' grades Got It and advances to the second card (not stuck on the first)
    fireEvent.keyDown(window, { key: '2' });
    await waitFor(() => {
      expect(screen.getByText(secondCardLabel)).toBeInTheDocument();
    });
    expect(screen.getByText(/Card 2 of 2/i)).toBeInTheDocument();
    expect(onCardsChanged).toHaveBeenCalled();

    // Escape closes modal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hides delete button in readOnly mode', async () => {
    const note = await createNote({ title: 'Chemistry' });
    await addStudyCards([
      { noteId: note.id, type: 'flashcard', front: 'H2O', back: 'Water' },
    ]);

    render(
      <StudyDeckModal
        open
        activeNoteId={note.id}
        readOnly
        onClose={vi.fn()}
        onCardsChanged={vi.fn()}
      />,
    );

    expect(await screen.findByText('H2O')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete card/i })).toBeNull();
  });
});
