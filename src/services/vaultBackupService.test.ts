// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import {
  addStudyCards,
  createNote,
  getFullNote,
  getNoteBody,
  getPendingMedia,
  listNoteMetas,
  listPendingMedia,
  resetDbForTests,
  savePendingMedia,
  updateNote,
} from '../db/indexedDb';
import { FOLIO_MEDIA_PREFIX } from './imageService';
import {
  exportVaultAsJson,
  exportVaultAsZip,
  importVaultFile,
  type VaultJsonBackup,
} from './vaultBackupService';

// Minimal localStorage shim for Node test environment (avoids happy-dom Blob/fake-indexeddb bug)
const memStorage = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => memStorage.get(k) ?? null,
      setItem: (k: string, v: string) => void memStorage.set(k, String(v)),
      removeItem: (k: string) => void memStorage.delete(k),
      clear: () => void memStorage.clear(),
    },
    configurable: true,
  });
}

describe('vaultBackupService fidelity & student scoping', () => {
  beforeEach(async () => {
    await resetDbForTests();
    localStorage.clear();
  });

  it('scopes student JSON exports strictly to allowedNoteIds and omits roster metadata', async () => {
    localStorage.setItem(
      'foliopro.students.v1',
      JSON.stringify([{ id: 'stu_1', name: 'Ali', createdAt: 1 }]),
    );
    localStorage.setItem('foliopro.customSubjects.v1', JSON.stringify(['Biology']));

    const allowed = await createNote({
      title: 'Shared Note',
      content: '<p>Public lesson</p>',
      noteVisibility: 'selected',
      assignedStudentIds: ['stu_1'],
    });
    const secret = await createNote({
      title: 'Teacher Private',
      content: '<p>Exam key</p>',
      noteVisibility: 'private',
    });

    await addStudyCards([
      {
        noteId: allowed.id,
        type: 'flashcard',
        front: 'Q1',
        back: 'A1',
      },
      {
        noteId: secret.id,
        type: 'flashcard',
        front: 'Secret Q',
        back: 'Secret A',
      },
    ]);

    const blob = await exportVaultAsJson({ allowedNoteIds: new Set([allowed.id]) });
    const parsed = JSON.parse(await blob.text()) as VaultJsonBackup;

    expect(parsed.notes.map((n) => n.id)).toEqual([allowed.id]);
    expect(parsed.studyCards.map((c) => c.noteId)).toEqual([allowed.id]);
    expect(parsed.folders).toEqual([]);
    expect(parsed.students).toBeUndefined();
    expect(parsed.customSubjects).toBeUndefined();
  });

  it('rewrites wiki-links and restores referenced media on ZIP round-trip', async () => {
    const target = await createNote({
      title: 'Target Note',
      content: '<p>Destination content</p>',
    });
    const source = await createNote({
      title: 'Source Note',
      content: '<p>Initial</p>',
    });
    const fakeImg = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' });
    const media = await savePendingMedia(source.id, fakeImg, 'image/webp');

    await updateNote(source.id, {
      content: `<p>See <span data-wikilink-id="${target.id}" data-wikilink-label="Target Note">Target Note</span></p><img src="${FOLIO_MEDIA_PREFIX}${media.id}" />`,
    });

    const zipBlob = await exportVaultAsZip();
    const zipBytes = new Uint8Array(await zipBlob.arrayBuffer());

    // Reset DB to simulate importing into a fresh browser
    await resetDbForTests();

    const file = new File([zipBytes], 'backup.zip', { type: 'application/zip' });
    const result = await importVaultFile(file);
    expect(result.notesImported).toBe(2);

    const metas = await listNoteMetas();
    const importedTarget = metas.find((m) => m.title === 'Target Note');
    const importedSource = metas.find((m) => m.title === 'Source Note');
    expect(importedTarget).toBeDefined();
    expect(importedSource).toBeDefined();
    expect(importedTarget!.id).not.toBe(target.id);

    const body = await getNoteBody(importedSource!.id);
    expect(body?.content).toContain(`data-wikilink-id="${importedTarget!.id}"`);
    expect(body?.content).not.toContain(`data-wikilink-id="${target.id}"`);

    const imgMatch = /folio-media:\/\/([^"']+)/.exec(body?.content ?? '');
    expect(imgMatch).not.toBeNull();
    const newMediaId = imgMatch![1];
    const restoredMedia = await getPendingMedia(newMediaId);
    expect(restoredMedia).toBeDefined();
    expect(restoredMedia?.noteId).toBe(importedSource!.id);

    const fullSource = await getFullNote(importedSource!.id);
    expect(fullSource?.links).toEqual([importedTarget!.id]);
  });

  it('skips unreferenced orphan media blobs on ZIP import', async () => {
    const manifest: VaultJsonBackup = {
      version: 1,
      exportedAt: new Date().toISOString(),
      folders: [],
      notes: [
        {
          id: 'note_old',
          title: 'Clean Note',
          snippet: 'No image here',
          folderId: null,
          pinned: false,
          tags: [],
          links: [],
          wordCount: 3,
          readingTime: 1,
          updatedAt: Date.now(),
          synced: false,
          deleted: false,
          content: '<p>No image here</p>',
          plainText: 'No image here',
        },
      ],
      studyCards: [],
    };
    const zipped = zipSync({
      'foliopro-vault.json': strToU8(JSON.stringify(manifest)),
      'media/orphan_123.webp': new Uint8Array([9, 8, 7]),
    });
    const file = new File([zipped as unknown as BlobPart], 'orphan.zip', {
      type: 'application/zip',
    });

    await importVaultFile(file);
    expect((await listPendingMedia()).length).toBe(0);
  });
});
