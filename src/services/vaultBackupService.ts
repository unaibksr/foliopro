import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  addStudyCards,
  createFolder,
  createNote,
  getNoteBody,
  listAllNoteBodies,
  listFolders,
  listNoteMetas,
  listPendingMedia,
  listStudyCards,
  savePendingMedia,
  updateNote,
} from '../db/indexedDb';
import type { StudentProfile } from '../hooks/useUserRole';
import type { Folder, FullNote, StudyCard } from '../types/note';
import { htmlToMarkdown, markdownToHtml } from '../utils/markdown';
import { FOLIO_MEDIA_PREFIX } from './imageService';

const STUDENTS_STORAGE_KEY = 'foliopro.students.v1';
const CUSTOM_SUBJECTS_STORAGE_KEY = 'foliopro.customSubjects.v1';

export interface VaultExportOptions {
  allowedNoteIds?: Set<string>;
}

export interface VaultJsonBackup {
  version: 1;
  exportedAt: string;
  folders: Folder[];
  notes: FullNote[];
  studyCards: StudyCard[];
  students?: StudentProfile[];
  customSubjects?: string[];
}

function readLocalJsonArray<T>(key: string): T[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeLocalJson(key: string, value: unknown): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota / privacy errors
  }
}

function mergeImportedStudents(incoming?: StudentProfile[]): void {
  if (!Array.isArray(incoming) || incoming.length === 0) return;
  const existing = readLocalJsonArray<StudentProfile>(STUDENTS_STORAGE_KEY);
  const seenIds = new Set(existing.map((s) => s.id));
  const seenNames = new Set(existing.map((s) => s.name.trim().toLowerCase()));
  let changed = false;

  for (const s of incoming) {
    if (!s || typeof s.id !== 'string' || typeof s.name !== 'string') continue;
    const trimmed = s.name.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seenIds.has(s.id) || seenNames.has(lower)) continue;
    existing.push({
      id: s.id,
      name: trimmed,
      createdAt: typeof s.createdAt === 'number' ? s.createdAt : Date.now(),
      ...(s.theme ? { theme: s.theme } : {}),
    });
    seenIds.add(s.id);
    seenNames.add(lower);
    changed = true;
  }

  if (changed) {
    writeLocalJson(STUDENTS_STORAGE_KEY, existing);
  }
}

function mergeImportedSubjects(incoming?: string[]): void {
  if (!Array.isArray(incoming) || incoming.length === 0) return;
  const existing = readLocalJsonArray<string>(CUSTOM_SUBJECTS_STORAGE_KEY);
  const seen = new Set(existing.map((s) => s.trim().toLowerCase()));
  let changed = false;

  for (const s of incoming) {
    if (typeof s !== 'string') continue;
    const trimmed = s.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    existing.push(trimmed);
    seen.add(lower);
    changed = true;
  }

  if (changed) {
    writeLocalJson(CUSTOM_SUBJECTS_STORAGE_KEY, existing);
  }
}

export async function exportVaultAsJson(
  options: VaultExportOptions = {},
): Promise<Blob> {
  const { allowedNoteIds } = options;
  const isScoped = allowedNoteIds !== undefined;

  const [metas, bodies, folders, studyCards] = await Promise.all([
    listNoteMetas(),
    listAllNoteBodies(),
    isScoped ? Promise.resolve([] as Folder[]) : listFolders(),
    listStudyCards(),
  ]);

  const bodyMap = new Map(bodies.map((b) => [b.id, b]));
  const notes: FullNote[] = metas
    .filter((m) => !m.deleted && (!allowedNoteIds || allowedNoteIds.has(m.id)))
    .map((m) => ({
      ...m,
      content: bodyMap.get(m.id)?.content ?? '',
      plainText: bodyMap.get(m.id)?.plainText ?? '',
    }));

  const scopedCards = allowedNoteIds
    ? studyCards.filter((c) => allowedNoteIds.has(c.noteId))
    : studyCards;

  const payload: VaultJsonBackup = {
    version: 1,
    exportedAt: new Date().toISOString(),
    folders: isScoped ? [] : folders.filter((f) => !f.deleted),
    notes,
    studyCards: scopedCards,
    ...(isScoped
      ? {}
      : {
          students: readLocalJsonArray<StudentProfile>(STUDENTS_STORAGE_KEY),
          customSubjects: readLocalJsonArray<string>(CUSTOM_SUBJECTS_STORAGE_KEY),
        }),
  };

  return new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
}

export async function exportVaultAsZip(
  options: VaultExportOptions = {},
): Promise<Blob> {
  const { allowedNoteIds } = options;
  const isScoped = allowedNoteIds !== undefined;

  const [metas, bodies, folders, pendingMedia] = await Promise.all([
    listNoteMetas(),
    listAllNoteBodies(),
    isScoped ? Promise.resolve([] as Folder[]) : listFolders(),
    listPendingMedia(),
  ]);

  const bodyMap = new Map(bodies.map((b) => [b.id, b]));
  const folderMap = new Map(folders.map((f) => [f.id, f.name]));
  const files: Record<string, Uint8Array> = {};

  const usedNames = new Set<string>();
  const exportedNoteIds = new Set<string>();
  for (const meta of metas) {
    if (meta.deleted) continue;
    if (allowedNoteIds && !allowedNoteIds.has(meta.id)) continue;
    exportedNoteIds.add(meta.id);

    const folderPrefix =
      !isScoped && meta.folderId
        ? `${sanitizeFilename(folderMap.get(meta.folderId) ?? 'Folder')}/`
        : '';
    const base = sanitizeFilename(meta.title || 'Untitled');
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
    if (allowedNoteIds && !exportedNoteIds.has(media.noteId)) continue;
    const ext = media.mimeType.split('/')[1] || 'webp';
    const buf = new Uint8Array(await media.blob.arrayBuffer());
    files[`media/${media.id}.${ext}`] = buf;
  }

  // Also include manifest JSON for lossless re-import
  const jsonBlob = await exportVaultAsJson(options);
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
    const res = await importVaultJson(JSON.parse(text) as VaultJsonBackup);
    return {
      notesImported: res.notesImported,
      foldersImported: res.foldersImported,
      cardsImported: res.cardsImported,
    };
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

      // Load current content for all imported notes to resolve media references
      const noteContents = new Map<string, string>();
      await Promise.all(
        Array.from(result.noteIdMap.values()).map(async (newNoteId) => {
          const body = await getNoteBody(newNoteId);
          if (body) noteContents.set(newNoteId, body.content);
        }),
      );

      const dirtyNoteIds = new Set<string>();

      // Restore offline media blobs ONLY if referenced by at least one imported note
      for (const [entryPath, data] of Object.entries(entries)) {
        if (!entryPath.startsWith('media/')) continue;
        const filename = entryPath.slice('media/'.length);
        const dotIdx = filename.lastIndexOf('.');
        const oldMediaId = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
        const ext = (dotIdx > 0 ? filename.slice(dotIdx + 1) : 'webp').toLowerCase();
        if (!oldMediaId) continue;

        const oldPlaceholder = `${FOLIO_MEDIA_PREFIX}${oldMediaId}`;
        const referencingNoteIds: string[] = [];
        for (const [newNoteId, html] of noteContents.entries()) {
          if (html.includes(oldPlaceholder)) {
            referencingNoteIds.push(newNoteId);
          }
        }
        if (referencingNoteIds.length === 0) {
          // Skip unreferenced orphan media blobs so syncService doesn't clean them up
          continue;
        }

        const mime =
          ext === 'png'
            ? 'image/png'
            : ext === 'jpg' || ext === 'jpeg'
              ? 'image/jpeg'
              : ext === 'gif'
                ? 'image/gif'
                : 'image/webp';
        const blob = new Blob([data as unknown as BlobPart], { type: mime });
        const saved = await savePendingMedia(referencingNoteIds[0], blob, mime);
        const newPlaceholder = `${FOLIO_MEDIA_PREFIX}${saved.id}`;

        for (const targetNoteId of referencingNoteIds) {
          const currentHtml = noteContents.get(targetNoteId);
          if (!currentHtml) continue;
          noteContents.set(
            targetNoteId,
            currentHtml.split(oldPlaceholder).join(newPlaceholder),
          );
          dirtyNoteIds.add(targetNoteId);
        }
      }

      for (const noteId of dirtyNoteIds) {
        const updatedHtml = noteContents.get(noteId);
        if (updatedHtml !== undefined) {
          await updateNote(noteId, { content: updatedHtml }, { silentBroadcast: true });
        }
      }

      return {
        notesImported: result.notesImported,
        foldersImported: result.foldersImported,
        cardsImported: result.cardsImported,
      };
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
): Promise<{
  notesImported: number;
  foldersImported: number;
  cardsImported: number;
  noteIdMap: Map<string, string>;
}> {
  const folderIdMap = new Map<string, string>();
  let foldersImported = 0;

  for (const f of payload.folders ?? []) {
    const created = await createFolder(f.name, f.color || '#B46E1E');
    folderIdMap.set(f.id, created.id);
    foldersImported++;
  }

  const noteIdMap = new Map<string, string>();
  const importedNotes: Array<{ newId: string; content: string }> = [];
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
    importedNotes.push({ newId: created.id, content: created.content });
    notesImported++;
  }

  // Rewrite wiki-link IDs in imported notes so internal links keep working
  if (noteIdMap.size > 0) {
    const wikiAttrRegex = /(data-wikilink-id=["'])([^"']+)(["'])/gi;
    for (const item of importedNotes) {
      if (!item.content.includes('data-wikilink-id')) continue;
      let changed = false;
      const rewritten = item.content.replace(
        wikiAttrRegex,
        (match, prefix: string, oldId: string, suffix: string) => {
          const mappedId = noteIdMap.get(oldId);
          if (mappedId && mappedId !== oldId) {
            changed = true;
            return `${prefix}${mappedId}${suffix}`;
          }
          return match;
        },
      );
      if (changed) {
        await updateNote(item.newId, { content: rewritten }, { silentBroadcast: true });
      }
    }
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

  mergeImportedStudents(payload.students);
  mergeImportedSubjects(payload.customSubjects);

  return { notesImported, foldersImported, cardsImported, noteIdMap };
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
