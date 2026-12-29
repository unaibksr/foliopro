import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  addStudyCards,
  createFolder,
  createNote,
  listAllNoteBodies,
  listFolders,
  listNoteMetas,
  listPendingMedia,
  listStudyCards,
  savePendingMedia,
} from '../db/indexedDb';
import type { Folder, FullNote, StudyCard } from '../types/note';
import { htmlToMarkdown, markdownToHtml } from '../utils/markdown';

export interface VaultJsonBackup {
  version: 1;
  exportedAt: string;
  folders: Folder[];
  notes: FullNote[];
  studyCards: StudyCard[];
}

export async function exportVaultAsJson(): Promise<Blob> {
  const [metas, bodies, folders, studyCards] = await Promise.all([
    listNoteMetas(),
    listAllNoteBodies(),
    listFolders(),
    listStudyCards(),
  ]);

  const bodyMap = new Map(bodies.map((b) => [b.id, b]));
  const notes: FullNote[] = metas
    .filter((m) => !m.deleted)
    .map((m) => ({
      ...m,
      content: bodyMap.get(m.id)?.content ?? '',
      plainText: bodyMap.get(m.id)?.plainText ?? '',
    }));

  const payload: VaultJsonBackup = {
    version: 1,
    exportedAt: new Date().toISOString(),
    folders: folders.filter((f) => !f.deleted),
    notes,
    studyCards,
  };

  return new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
}

export async function exportVaultAsZip(): Promise<Blob> {
  const [metas, bodies, folders, pendingMedia] = await Promise.all([
    listNoteMetas(),
    listAllNoteBodies(),
    listFolders(),
    listPendingMedia(),
  ]);

  const bodyMap = new Map(bodies.map((b) => [b.id, b]));
  const folderMap = new Map(folders.map((f) => [f.id, f.name]));
  const files: Record<string, Uint8Array> = {};

  const usedNames = new Set<string>();
  for (const meta of metas) {
    if (meta.deleted) continue;
    const folderPrefix = meta.folderId
      ? `${sanitizeFilename(folderMap.get(meta.folderId) ?? 'Folder')}/`
      : '';
    let base = sanitizeFilename(meta.title || 'Untitled');
    let candidate = `${folderPrefix}${base}.md`;
    let counter = 2;
    while (usedNames.has(candidate)) {
      candidate = `${folderPrefix}${base}-${counter}.md`;
      counter++;
    }
    usedNames.add(candidate);

    const html = bodyMap.get(meta.id)?.content ?? '';
    const md = await htmlToMarkdown(html);
    const frontmatter = [
      '---',
      `title: "${(meta.title || 'Untitled').replace(/"/g, '\\"')}"`,
      meta.subject ? `subject: "${meta.subject}"` : null,
      meta.tags.length > 0 ? `tags: [${meta.tags.map((t) => `"${t}"`).join(', ')}]` : null,
      `updatedAt: ${new Date(meta.updatedAt).toISOString()}`,
      '---',
      '',
    ]
      .filter((line) => line !== null)
      .join('\n');

    files[candidate] = strToU8(`${frontmatter}${md}`);
  }

  for (const media of pendingMedia) {
    const ext = media.mimeType.split('/')[1] || 'webp';
    const buf = new Uint8Array(await media.blob.arrayBuffer());
    files[`media/${media.id}.${ext}`] = buf;
  }

  // Also include manifest JSON for lossless re-import
  const jsonBlob = await exportVaultAsJson();
  files['foliopro-vault.json'] = new Uint8Array(await jsonBlob.arrayBuffer());

  const zipped = zipSync(files, { level: 6 });
  return new Blob([zipped as unknown as BlobPart], { type: 'application/zip' });
}

export async function importVaultFile(
  file: File,
): Promise<{ notesImported: number; foldersImported: number; cardsImported: number }> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.json')) {
    const text = await file.text();
    return importVaultJson(JSON.parse(text) as VaultJsonBackup);
  }

  if (name.endsWith('.zip')) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const entries = unzipSync(bytes);

    // Prefer lossless foliopro-vault.json inside the zip if present
    if (entries['foliopro-vault.json']) {
      const parsed = JSON.parse(
        strFromU8(entries['foliopro-vault.json']),
      ) as VaultJsonBackup;
      const result = await importVaultJson(parsed);
      // Restore offline media blobs if present
      for (const [entryPath, data] of Object.entries(entries)) {
        if (entryPath.startsWith('media/')) {
          const ext = entryPath.split('.').pop() || 'webp';
          const mime = ext === 'png' ? 'image/png' : ext === 'jpg' ? 'image/jpeg' : 'image/webp';
          await savePendingMedia('imported', new Blob([data as unknown as BlobPart], { type: mime }), mime);
        }
      }
      return result;
    }

    // Generic markdown zip import
    let notesImported = 0;
    for (const [entryPath, data] of Object.entries(entries)) {
      if (!entryPath.toLowerCase().endsWith('.md')) continue;
      const md = strFromU8(data);
      const rawTitle = entryPath.split('/').pop()?.replace(/\.md$/i, '') || 'Imported Note';
      const html = await markdownToHtml(md, { forEditor: true });
      await createNote({ title: rawTitle, content: html });
      notesImported++;
    }
    return { notesImported, foldersImported: 0, cardsImported: 0 };
  }

  if (name.endsWith('.md') || name.endsWith('.txt')) {
    const md = await file.text();
    const title = file.name.replace(/\.(md|txt)$/i, '');
    const html = await markdownToHtml(md, { forEditor: true });
    await createNote({ title, content: html });
    return { notesImported: 1, foldersImported: 0, cardsImported: 0 };
  }

  throw new Error('Unsupported backup format. Choose a .zip, .json, or .md file.');
}

async function importVaultJson(
  payload: VaultJsonBackup,
): Promise<{ notesImported: number; foldersImported: number; cardsImported: number }> {
  const folderIdMap = new Map<string, string>();
  let foldersImported = 0;

  for (const f of payload.folders ?? []) {
    const created = await createFolder(f.name, f.color || '#B46E1E');
    folderIdMap.set(f.id, created.id);
    foldersImported++;
  }

  const noteIdMap = new Map<string, string>();
  let notesImported = 0;
  for (const n of payload.notes ?? []) {
    const mappedFolder = n.folderId ? folderIdMap.get(n.folderId) ?? null : null;
    const created = await createNote({
      title: n.title,
      content: n.content,
      plainText: n.plainText,
      folderId: mappedFolder,
      subject: n.subject ?? null,
      noteVisibility: n.noteVisibility,
      assignedStudentIds: Array.isArray(n.assignedStudentIds)
        ? n.assignedStudentIds
        : undefined,
      pinned: Boolean(n.pinned),
      tags: Array.isArray(n.tags) ? n.tags : [],
    });
    noteIdMap.set(n.id, created.id);
    notesImported++;
  }

  let cardsImported = 0;
  if (Array.isArray(payload.studyCards) && payload.studyCards.length > 0) {
    const mapped = payload.studyCards.map((c) => ({
      noteId: noteIdMap.get(c.noteId) ?? c.noteId,
      subject: c.subject ?? null,
      type: c.type,
      front: c.front,
      back: c.back,
      options: c.options,
      correctIndex: c.correctIndex,
      explanation: c.explanation,
    }));
    await addStudyCards(mapped);
    cardsImported = mapped.length;
  }

  return { notesImported, foldersImported, cardsImported };
}

function sanitizeFilename(input: string): string {
  return (
    input
      .replace(/[<>:"/\\|?*]+/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'Untitled'
  );
}
