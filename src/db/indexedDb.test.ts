import { beforeEach, describe, expect, it } from 'vitest';
import {
  ARCHIVE_RETENTION_MS,
  addStudyCards,
  applyRemoteNoteWithConflictCheck,
  createFolder,
  createNote,
  deletePendingMedia,
  getFullNote,
  getNoteBody,
  getNoteMeta,
  getPendingMedia,
  getPendingRemoteDeletes,
  listNoteMetas,
  listPendingMedia,
  listRevisions,
  listStudyCards,
  markNotesSyncedIfUnchanged,
  nextMonotonicTimestamp,
  permanentlyDeleteNote,
  purgeExpiredArchive,
  resetDbForTests,
  reviewStudyCard,
  savePendingMedia,
  saveRevision,
  softDeleteFolder,
  softDeleteNote,
  updateNote,
} from './indexedDb';

describe('indexedDb split stores & reliability rules', () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it('produces strictly monotonic timestamps even under rapid calls', () => {
    const t1 = nextMonotonicTimestamp();
    const t2 = nextMonotonicTimestamp();
    const t3 = nextMonotonicTimestamp();
    expect(t2).toBeGreaterThan(t1);
    expect(t3).toBeGreaterThan(t2);
  });

  it('stores metadata separately from bodies and computes snippet/stats/links', async () => {
    const created = await createNote({
      title: 'Thermodynamics',
      subject: 'Physics',
      content:
        '<p>First law of thermodynamics links to <span data-wikilink-id="note_chem1" data-wikilink-label="Enthalpy">Enthalpy</span>.</p>',
    });

    const meta = await getNoteMeta(created.id);
    const body = await getNoteBody(created.id);
    expect(meta).toBeDefined();
    expect(body).toBeDefined();
    expect((meta as unknown as Record<string, unknown>).content).toBeUndefined();
    expect(meta?.links).toEqual(['note_chem1']);
    expect(meta?.wordCount).toBeGreaterThan(5);
    expect(meta?.readingTime).toBe(1);
    expect(body?.content).toContain('Enthalpy');
  });

  it('stores and removes binary Blobs in pendingMedia queue', async () => {
    const note = await createNote({ title: 'Diagram Note' });
    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' });
    const saved = await savePendingMedia(note.id, blob, 'image/webp');

    const fetched = await getPendingMedia(saved.id);
    expect(fetched?.noteId).toBe(note.id);
    expect(fetched?.mimeType).toBe('image/webp');
    expect((await listPendingMedia(note.id)).length).toBe(1);

    await deletePendingMedia(saved.id);
    expect(await getPendingMedia(saved.id)).toBeUndefined();
  });

  it('preserves unsynced local edits as a Conflict Copy when newer remote arrives', async () => {
    const local = await createNote({
      title: 'Cell Biology',
      content: '<p>Local offline notes about mitochondria</p>',
    });

    const result = await applyRemoteNoteWithConflictCheck({
      id: local.id,
      title: 'Cell Biology',
      content: '<p>Remote updated notes about ATP synthesis</p>',
      folderId: null,
      subject: 'Biology',
      pinned: false,
      tags: [],
      updatedAt: local.updatedAt + 5000,
      serverUpdatedAt: new Date().toISOString(),
      deleted: false,
      deletedAt: null,
    });

    expect(result.applied).toBe(true);
    expect(result.conflict).toBeDefined();
    expect(result.conflict?.localContent).toContain('mitochondria');
    expect(result.conflict?.remoteContent).toContain('ATP synthesis');

    const metas = await listNoteMetas();
    const copy = metas.find((m) => m.title === 'Cell Biology (Conflict Copy)');
    expect(copy).toBeDefined();
    const updatedOriginal = await getFullNote(local.id);
    expect(updatedOriginal?.content).toContain('ATP synthesis');
    expect(updatedOriginal?.synced).toBe(true);
  });

  it('only marks notes synced if updatedAt did not advance during upload', async () => {
    const note = await createNote({ title: 'Draft' });
    const snapshotUpdatedAt = note.updatedAt;
    await updateNote(note.id, { title: 'Edited mid-sync' });

    await markNotesSyncedIfUnchanged([
      { id: note.id, updatedAt: snapshotUpdatedAt },
    ]);
    const after = await getNoteMeta(note.id);
    expect(after?.synced).toBe(false);
  });

  it('caps revisions per note and purges expired archived notes', async () => {
    const note = await createNote({ title: 'History' });
    for (let i = 0; i < 12; i++) {
      await saveRevision(note.id, `Rev ${i}`, `<p>Body ${i}</p>`, 'manual');
    }
    const revs = await listRevisions(note.id);
    expect(revs.length).toBeLessThanOrEqual(8);

    await softDeleteNote(note.id);
    const meta = await getNoteMeta(note.id);
    const futureNow = (meta?.deletedAt ?? Date.now()) + ARCHIVE_RETENTION_MS + 1000;
    const purged = await purgeExpiredArchive(futureNow);
    expect(purged).toContain(note.id);
    expect(await getNoteMeta(note.id)).toBeUndefined();
    expect(await getNoteBody(note.id)).toBeUndefined();
    expect((await listRevisions(note.id)).length).toBe(0);
    expect(getPendingRemoteDeletes().noteIds).toContain(note.id);
  });

  it('unfiles active notes when parent folder is soft-deleted', async () => {
    const folder = await createFolder('Organic Chem', '#059669');
    const note = await createNote({ title: 'Alkanes', folderId: folder.id });
    await softDeleteFolder(folder.id);

    const updated = await getNoteMeta(note.id);
    expect(updated?.folderId).toBeNull();
  });

  it('tracks permanent deletes and prevents remote resurrection', async () => {
    const note = await createNote({ title: 'Temp' });
    await permanentlyDeleteNote(note.id);

    const res = await applyRemoteNoteWithConflictCheck({
      id: note.id,
      title: 'Temp',
      content: '<p>Resurrected?</p>',
      folderId: null,
      pinned: false,
      tags: [],
      updatedAt: Date.now() + 99999,
      deleted: false,
    });
    expect(res.applied).toBe(false);
  });

  it('supports spaced-repetition Leitner boxes for studyDecks', async () => {
    const note = await createNote({ title: 'Flashcard Note', subject: 'Physics' });
    const [card] = await addStudyCards([
      {
        noteId: note.id,
        subject: 'Physics',
        type: 'flashcard',
        front: 'What is F = ma?',
        back: "Newton's Second Law",
      },
    ]);
    expect(card.leitnerBox).toBe(1);

    const promoted = await reviewStudyCard(card.id, true, 1_000_000);
    expect(promoted?.leitnerBox).toBe(2);
    expect(promoted?.nextReviewAt).toBeGreaterThan(1_000_000);

    const reset = await reviewStudyCard(card.id, false, 2_000_000);
    expect(reset?.leitnerBox).toBe(1);
    expect((await listStudyCards({ noteId: note.id })).length).toBe(1);
  });

  it('syncs noteVisibility and assignedStudentIds and preserves existing values when omitted', async () => {
    const local = await createNote({
      title: 'Assigned Note',
      content: '<p>Lesson</p>',
      noteVisibility: 'selected',
      assignedStudentIds: ['stu_8_red'],
    });

    // Omitting assignment fields preserves existing local assignment
    await applyRemoteNoteWithConflictCheck({
      id: local.id,
      title: 'Assigned Note',
      content: '<p>Lesson updated</p>',
      folderId: null,
      pinned: false,
      tags: [],
      updatedAt: local.updatedAt + 1000,
      deleted: false,
    });
    const afterOmitted = await getNoteMeta(local.id);
    expect(afterOmitted?.noteVisibility).toBe('selected');
    expect(afterOmitted?.assignedStudentIds).toEqual(['stu_8_red']);

    // Providing explicit assignment fields updates them
    await applyRemoteNoteWithConflictCheck({
      id: local.id,
      title: 'Assigned Note',
      content: '<p>Lesson reassigned</p>',
      folderId: null,
      noteVisibility: 'selected',
      assignedStudentIds: ['stu_6_purple', 'stu_4_orange'],
      pinned: false,
      tags: [],
      updatedAt: (afterOmitted?.updatedAt ?? local.updatedAt) + 1000,
      deleted: false,
    });
    const afterExplicit = await getNoteMeta(local.id);
    expect(afterExplicit?.noteVisibility).toBe('selected');
    expect(afterExplicit?.assignedStudentIds).toEqual([
      'stu_6_purple',
      'stu_4_orange',
    ]);
  });
});
