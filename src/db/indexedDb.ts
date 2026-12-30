import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AiChatMessage,
  AiChatRecord,
  ConflictNotice,
  Folder,
  FullNote,
  NoteBody,
  NoteMeta,
  NoteRevision,
  NoteVisibility,
  PendingMedia,
  StudyCard,
} from '../types/note';
import {
  buildSnippet,
  computeWordStats,
  createId,
  extractWikiLinkIds,
  stripHtmlToPlainText,
} from '../utils/text';

export const DB_NAME = 'foliopro-db';
export const DB_VERSION = 3;
export const ARCHIVE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const AUTO_REVISION_INTERVAL_MS = 10 * 60 * 1000;
export const MAX_REVISIONS_PER_NOTE = 8;
export const MAX_AI_MESSAGES = 40;

const PENDING_DELETES_STORAGE_KEY = 'foliopro-pending-remote-deletes';
const BROADCAST_CHANNEL_NAME = 'foliopro-db-sync';

interface FolioProDBSchema extends DBSchema {
  noteMeta: {
    key: string;
    value: NoteMeta;
    indexes: {
      'by-updatedAt': number;
      'by-folderId': string;
      'by-subject': string;
    };
  };
  noteBodies: {
    key: string;
    value: NoteBody;
  };
  folders: {
    key: string;
    value: Folder;
    indexes: {
      'by-updatedAt': number;
    };
  };
  pendingMedia: {
    key: string;
    value: PendingMedia;
    indexes: {
      'by-noteId': string;
    };
  };
  revisions: {
    key: string;
    value: NoteRevision;
    indexes: {
      'by-noteId': string;
    };
  };
  studyDecks: {
    key: string;
    value: StudyCard;
    indexes: {
      'by-noteId': string;
      'by-subject': string;
    };
  };
  aiChats: {
    key: string;
    value: AiChatRecord;
  };
}

export interface DbBroadcastMessage {
  tabId: string;
  kind: 'notes' | 'folders' | 'studyDecks' | 'aiChats' | 'revisions' | 'all';
  entityId?: string;
  at: number;
}

interface PendingRemoteDeletes {
  noteIds: string[];
  folderIds: string[];
}

// Monotonic timestamp state
let lastTimestamp = 0;

export function nextMonotonicTimestamp(): number {
  const now = Date.now();
  lastTimestamp = now > lastTimestamp ? now : lastTimestamp + 1;
  return lastTimestamp;
}

// Cross-tab BroadcastChannel
const TAB_ID = createId('tab');
let channel: BroadcastChannel | null = null;
const listeners = new Set<(msg: DbBroadcastMessage) => void>();

function ensureBroadcastChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent<DbBroadcastMessage>) => {
      const msg = event.data;
      if (!msg || msg.tabId === TAB_ID) return;
      listeners.forEach((fn) => fn(msg));
    };
  }
  return channel;
}

export function broadcastDbChange(
  kind: DbBroadcastMessage['kind'],
  entityId?: string,
): void {
  const ch = ensureBroadcastChannel();
  if (!ch) return;
  try {
    const payload: DbBroadcastMessage = {
      tabId: TAB_ID,
      kind,
      entityId,
      at: Date.now(),
    };
    ch.postMessage(payload);
  } catch {
    // Ignore BroadcastChannel errors in restricted contexts
  }
}

export function subscribeDbBroadcast(
  listener: (msg: DbBroadcastMessage) => void,
): () => void {
  ensureBroadcastChannel();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Persistent pending-remote-delete queue (memory + localStorage)
let pendingDeletesCache: PendingRemoteDeletes | null = null;

function readPendingDeletes(): PendingRemoteDeletes {
  if (pendingDeletesCache) return pendingDeletesCache;
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(PENDING_DELETES_STORAGE_KEY)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PendingRemoteDeletes>;
      pendingDeletesCache = {
        noteIds: Array.isArray(parsed.noteIds) ? parsed.noteIds : [],
        folderIds: Array.isArray(parsed.folderIds) ? parsed.folderIds : [],
      };
      return pendingDeletesCache;
    }
  } catch {
    // Fallback to empty
  }
  pendingDeletesCache = { noteIds: [], folderIds: [] };
  return pendingDeletesCache;
}

function writePendingDeletes(next: PendingRemoteDeletes): void {
  pendingDeletesCache = {
    noteIds: Array.from(new Set(next.noteIds)),
    folderIds: Array.from(new Set(next.folderIds)),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        PENDING_DELETES_STORAGE_KEY,
        JSON.stringify(pendingDeletesCache),
      );
    }
  } catch {
    // Ignore storage quota issues
  }
}

export function getPendingRemoteDeletes(): PendingRemoteDeletes {
  const current = readPendingDeletes();
  return {
    noteIds: [...current.noteIds],
    folderIds: [...current.folderIds],
  };
}

export function queuePendingRemoteDelete(
  type: 'note' | 'folder',
  id: string,
): void {
  const current = readPendingDeletes();
  if (type === 'note') {
    writePendingDeletes({
      ...current,
      noteIds: [...current.noteIds, id],
    });
  } else {
    writePendingDeletes({
      ...current,
      folderIds: [...current.folderIds, id],
    });
  }
}

export function clearPendingRemoteDelete(
  type: 'note' | 'folder',
  ids: string[],
): void {
  if (ids.length === 0) return;
  const set = new Set(ids);
  const current = readPendingDeletes();
  if (type === 'note') {
    writePendingDeletes({
      ...current,
      noteIds: current.noteIds.filter((id) => !set.has(id)),
    });
  } else {
    writePendingDeletes({
      ...current,
      folderIds: current.folderIds.filter((id) => !set.has(id)),
    });
  }
}

export function isPendingRemoteDelete(
  type: 'note' | 'folder',
  id: string,
): boolean {
  const current = readPendingDeletes();
  return type === 'note'
    ? current.noteIds.includes(id)
    : current.folderIds.includes(id);
}

// IndexedDB Connection
let dbPromise: Promise<IDBPDatabase<FolioProDBSchema>> | null = null;

export function getDb(): Promise<IDBPDatabase<FolioProDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<FolioProDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('noteMeta')) {
          const store = db.createObjectStore('noteMeta', { keyPath: 'id' });
          store.createIndex('by-updatedAt', 'updatedAt');
          store.createIndex('by-folderId', 'folderId');
          store.createIndex('by-subject', 'subject');
        }
        if (!db.objectStoreNames.contains('noteBodies')) {
          db.createObjectStore('noteBodies', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('folders')) {
          const store = db.createObjectStore('folders', { keyPath: 'id' });
          store.createIndex('by-updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('pendingMedia')) {
          const store = db.createObjectStore('pendingMedia', { keyPath: 'id' });
          store.createIndex('by-noteId', 'noteId');
        }
        if (!db.objectStoreNames.contains('revisions')) {
          const store = db.createObjectStore('revisions', { keyPath: 'id' });
          store.createIndex('by-noteId', 'noteId');
        }
        if (!db.objectStoreNames.contains('studyDecks')) {
          const store = db.createObjectStore('studyDecks', { keyPath: 'id' });
          store.createIndex('by-noteId', 'noteId');
          store.createIndex('by-subject', 'subject');
        }
        if (!db.objectStoreNames.contains('aiChats')) {
          db.createObjectStore('aiChats', { keyPath: 'noteId' });
        }
      },
    });
  }
  return dbPromise;
}

export async function resetDbForTests(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    db.close();
    dbPromise = null;
  }
  pendingDeletesCache = null;
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(PENDING_DELETES_STORAGE_KEY);
  }
  if (typeof indexedDB !== 'undefined') {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
  }
}

// ============================================================================
// Note Metadata + Body CRUD (Split Stores)
// ============================================================================

export async function listNoteMetas(): Promise<NoteMeta[]> {
  const db = await getDb();
  const metas = await db.getAll('noteMeta');
  return metas.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

export async function getNoteMeta(id: string): Promise<NoteMeta | undefined> {
  const db = await getDb();
  return db.get('noteMeta', id);
}

export async function getNoteBody(id: string): Promise<NoteBody | undefined> {
  const db = await getDb();
  return db.get('noteBodies', id);
}

export async function getFullNote(id: string): Promise<FullNote | undefined> {
  const db = await getDb();
  const tx = db.transaction(['noteMeta', 'noteBodies'], 'readonly');
  const [meta, body] = await Promise.all([
    tx.objectStore('noteMeta').get(id),
    tx.objectStore('noteBodies').get(id),
  ]);
  await tx.done;
  if (!meta) return undefined;
  return {
    ...meta,
    content: body?.content ?? '',
    plainText: body?.plainText ?? '',
  };
}

export async function listAllNoteBodies(): Promise<NoteBody[]> {
  const db = await getDb();
  return db.getAll('noteBodies');
}

export async function createNote(
  partial: Partial<Omit<FullNote, 'id' | 'updatedAt'>> = {},
): Promise<FullNote> {
  const db = await getDb();
  const id = createId('note');
  const now = nextMonotonicTimestamp();
  const content = partial.content ?? '<p></p>';
  const plainText = partial.plainText ?? stripHtmlToPlainText(content);
  const { wordCount, readingTime } = computeWordStats(plainText);

  const meta: NoteMeta = {
    id,
    title: partial.title ?? '',
    snippet: buildSnippet(plainText),
    folderId: partial.folderId ?? null,
    subject: partial.subject ?? null,
    noteVisibility:
      partial.noteVisibility ??
      (partial.assignedStudentIds && partial.assignedStudentIds.length > 0
        ? 'selected'
        : 'private'),
    assignedStudentIds: partial.assignedStudentIds ?? [],
    pinned: partial.pinned ?? false,
    tags: partial.tags ?? [],
    links: partial.links ?? extractWikiLinkIds(content),
    wordCount,
    readingTime,
    updatedAt: now,
    serverUpdatedAt: null,
    synced: false,
    deleted: false,
    deletedAt: null,
  };

  const body: NoteBody = { id, content, plainText };

  const tx = db.transaction(['noteMeta', 'noteBodies'], 'readwrite');
  await Promise.all([
    tx.objectStore('noteMeta').put(meta),
    tx.objectStore('noteBodies').put(body),
  ]);
  await tx.done;

  broadcastDbChange('notes', id);
  return { ...meta, ...body };
}

export interface UpdateNoteInput {
  title?: string;
  content?: string;
  plainText?: string;
  folderId?: string | null;
  subject?: string | null;
  noteVisibility?: NoteVisibility;
  assignedStudentIds?: string[];
  pinned?: boolean;
  tags?: string[];
  deleted?: boolean;
  deletedAt?: number | null;
  synced?: boolean;
}

export async function updateNote(
  id: string,
  patch: UpdateNoteInput,
  options: { saveAutoRevision?: boolean; silentBroadcast?: boolean } = {},
): Promise<FullNote | undefined> {
  const db = await getDb();
  const existing = await getFullNote(id);
  if (!existing) return undefined;

  const content = patch.content !== undefined ? patch.content : existing.content;
  const plainText =
    patch.plainText !== undefined
      ? patch.plainText
      : patch.content !== undefined
        ? stripHtmlToPlainText(content)
        : existing.plainText;

  const stats =
    patch.content !== undefined || patch.plainText !== undefined
      ? computeWordStats(plainText)
      : { wordCount: existing.wordCount, readingTime: existing.readingTime };

  const nextUpdatedAt = nextMonotonicTimestamp();

  const nextMeta: NoteMeta = {
    ...existing,
    title: patch.title !== undefined ? patch.title : existing.title,
    snippet:
      patch.content !== undefined || patch.plainText !== undefined
        ? buildSnippet(plainText)
        : existing.snippet,
    folderId: patch.folderId !== undefined ? patch.folderId : existing.folderId,
    subject: patch.subject !== undefined ? patch.subject : existing.subject,
    noteVisibility:
      patch.noteVisibility !== undefined
        ? patch.noteVisibility
        : existing.noteVisibility,
    assignedStudentIds:
      patch.assignedStudentIds !== undefined
        ? patch.assignedStudentIds
        : existing.assignedStudentIds,
    pinned: patch.pinned !== undefined ? patch.pinned : existing.pinned,
    tags: patch.tags !== undefined ? patch.tags : existing.tags,
    links:
      patch.content !== undefined ? extractWikiLinkIds(content) : existing.links,
    wordCount: stats.wordCount,
    readingTime: stats.readingTime,
    deleted: patch.deleted !== undefined ? patch.deleted : existing.deleted,
    deletedAt:
      patch.deletedAt !== undefined ? patch.deletedAt : existing.deletedAt,
    updatedAt: nextUpdatedAt,
    synced: patch.synced ?? false,
  };

  // Strip body fields before writing to noteMeta
  const { content: _c, plainText: _p, ...cleanMeta } = nextMeta as FullNote;
  void _c;
  void _p;
  const nextBody: NoteBody = { id, content, plainText };

  const tx = db.transaction(['noteMeta', 'noteBodies'], 'readwrite');
  await Promise.all([
    tx.objectStore('noteMeta').put(cleanMeta),
    tx.objectStore('noteBodies').put(nextBody),
  ]);
  await tx.done;

  if (options.saveAutoRevision) {
    await maybeSaveRevision(id, cleanMeta.title, content, 'auto');
  }

  if (!options.silentBroadcast) {
    broadcastDbChange('notes', id);
  }
  return { ...cleanMeta, ...nextBody };
}

export async function removeStudentFromAllNotes(studentId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('noteMeta', 'readwrite');
  const store = tx.objectStore('noteMeta');
  const all = await store.getAll();
  let changed = false;

  for (const meta of all) {
    if (!meta.assignedStudentIds?.includes(studentId)) continue;
    const nextIds = meta.assignedStudentIds.filter((id) => id !== studentId);
    // Keep unassigned notes private; never fall back to 'all'
    const nextVisibility: NoteVisibility =
      nextIds.length === 0 ? 'private' : 'selected';
    await store.put({
      ...meta,
      noteVisibility: nextVisibility,
      assignedStudentIds: nextIds,
      updatedAt: nextMonotonicTimestamp(),
      synced: false,
    });
    changed = true;
  }

  await tx.done;
  if (changed) broadcastDbChange('notes');
}

export async function softDeleteNote(id: string): Promise<NoteMeta | undefined> {
  const now = nextMonotonicTimestamp();
  const updated = await updateNote(id, {
    deleted: true,
    deletedAt: now,
    pinned: false,
    synced: false,
  });
  return updated;
}

export async function restoreNote(id: string): Promise<NoteMeta | undefined> {
  const updated = await updateNote(id, {
    deleted: false,
    deletedAt: null,
    synced: false,
  });
  return updated;
}

export async function permanentlyDeleteNote(
  id: string,
  options: { queueRemote?: boolean } = { queueRemote: true },
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(
    ['noteMeta', 'noteBodies', 'revisions', 'aiChats', 'pendingMedia', 'studyDecks'],
    'readwrite',
  );

  await Promise.all([
    tx.objectStore('noteMeta').delete(id),
    tx.objectStore('noteBodies').delete(id),
    tx.objectStore('aiChats').delete(id),
  ]);

  // Cascade delete revisions, pendingMedia, and studyDecks for this note
  const revKeys = await tx.objectStore('revisions').index('by-noteId').getAllKeys(id);
  for (const k of revKeys) await tx.objectStore('revisions').delete(k);

  const mediaKeys = await tx
    .objectStore('pendingMedia')
    .index('by-noteId')
    .getAllKeys(id);
  for (const k of mediaKeys) await tx.objectStore('pendingMedia').delete(k);

  const deckKeys = await tx
    .objectStore('studyDecks')
    .index('by-noteId')
    .getAllKeys(id);
  for (const k of deckKeys) await tx.objectStore('studyDecks').delete(k);

  await tx.done;

  if (options.queueRemote !== false) {
    queuePendingRemoteDelete('note', id);
  }
  broadcastDbChange('notes', id);
}

export async function purgeExpiredArchive(now = Date.now()): Promise<string[]> {
  const metas = await listNoteMetas();
  const expired = metas.filter(
    (m) => m.deleted && m.deletedAt && now - m.deletedAt >= ARCHIVE_RETENTION_MS,
  );
  const purgedIds: string[] = [];
  for (const note of expired) {
    await permanentlyDeleteNote(note.id, { queueRemote: true });
    purgedIds.push(note.id);
  }
  return purgedIds;
}

/**
 * Mark notes synced ONLY if updatedAt hasn't changed since upload began.
 */
export async function markNotesSyncedIfUnchanged(
  entries: Array<{ id: string; updatedAt: number; serverUpdatedAt?: string | null }>,
): Promise<void> {
  if (entries.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('noteMeta', 'readwrite');
  for (const entry of entries) {
    const current = await tx.store.get(entry.id);
    if (current && current.updatedAt === entry.updatedAt) {
      await tx.store.put({
        ...current,
        synced: true,
        serverUpdatedAt: entry.serverUpdatedAt ?? current.serverUpdatedAt ?? null,
      });
    }
  }
  await tx.done;
}

/**
 * Applies a remote note update while preserving unsynced local edits
 * into `<Title> (Conflict Copy)` if both diverged.
 */
export async function applyRemoteNoteWithConflictCheck(
  remote: {
    id: string;
    title: string;
    content: string;
    folderId: string | null;
    subject?: string | null;
    noteVisibility?: NoteVisibility;
    assignedStudentIds?: string[];
    pinned: boolean;
    tags: string[];
    wordCount?: number;
    readingTime?: number;
    updatedAt: number;
    serverUpdatedAt?: string | null;
    deleted: boolean;
    deletedAt?: number | null;
  },
): Promise<{ applied: boolean; conflict?: ConflictNotice }> {
  if (isPendingRemoteDelete('note', remote.id)) {
    return { applied: false };
  }

  const existing = await getFullNote(remote.id);
  let conflict: ConflictNotice | undefined;

  if (existing && !existing.synced) {
    const titleDiffers = existing.title.trim() !== remote.title.trim();
    const contentDiffers = existing.content.trim() !== remote.content.trim();
    if ((titleDiffers || contentDiffers) && remote.updatedAt >= existing.updatedAt) {
      // Save local version as Conflict Copy and snapshot a revision
      const copyTitle = `${existing.title.trim() || 'Untitled'} (Conflict Copy)`;
      await saveRevision(existing.id, existing.title, existing.content, 'conflict');
      const conflictCopy = await createNote({
        title: copyTitle,
        content: existing.content,
        plainText: existing.plainText,
        folderId: existing.folderId,
        subject: existing.subject,
        pinned: false,
        tags: existing.tags,
      });
      conflict = {
        id: createId('conflict'),
        originalNoteId: remote.id,
        conflictNoteId: conflictCopy.id,
        title: existing.title || 'Untitled',
        localTitle: existing.title || 'Untitled',
        localContent: existing.content,
        remoteTitle: remote.title || 'Untitled',
        remoteContent: remote.content,
        createdAt: Date.now(),
      };
    } else if (existing.updatedAt > remote.updatedAt) {
      // Local unsynced edit is newer — keep local and let push win
      return { applied: false };
    }
  }

  const plainText = stripHtmlToPlainText(remote.content);
  const stats = computeWordStats(plainText);
  const nextMeta: NoteMeta = {
    id: remote.id,
    title: remote.title,
    snippet: buildSnippet(plainText),
    folderId: remote.folderId,
    subject: remote.subject ?? null,
    noteVisibility: remote.noteVisibility ?? existing?.noteVisibility ?? 'private',
    assignedStudentIds:
      remote.assignedStudentIds ?? existing?.assignedStudentIds ?? [],
    pinned: remote.pinned,
    tags: remote.tags ?? [],
    links: extractWikiLinkIds(remote.content),
    wordCount: remote.wordCount ?? stats.wordCount,
    readingTime: remote.readingTime ?? stats.readingTime,
    updatedAt: remote.updatedAt,
    serverUpdatedAt: remote.serverUpdatedAt ?? null,
    synced: true,
    deleted: remote.deleted,
    deletedAt: remote.deletedAt ?? null,
  };

  const nextBody: NoteBody = {
    id: remote.id,
    content: remote.content,
    plainText,
  };

  const db = await getDb();
  const tx = db.transaction(['noteMeta', 'noteBodies'], 'readwrite');
  await Promise.all([
    tx.objectStore('noteMeta').put(nextMeta),
    tx.objectStore('noteBodies').put(nextBody),
  ]);
  await tx.done;

  broadcastDbChange('notes', remote.id);
  return { applied: true, conflict };
}

// ============================================================================
// Folders CRUD (with automatic unfiling on soft-delete)
// ============================================================================

export async function listFolders(): Promise<Folder[]> {
  const db = await getDb();
  const all = await db.getAll('folders');
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

export async function createFolder(
  name: string,
  color: string,
): Promise<Folder> {
  const db = await getDb();
  const folder: Folder = {
    id: createId('fld'),
    name: name.trim() || 'Untitled Folder',
    color,
    updatedAt: nextMonotonicTimestamp(),
    serverUpdatedAt: null,
    synced: false,
    deleted: false,
    deletedAt: null,
  };
  await db.put('folders', folder);
  broadcastDbChange('folders', folder.id);
  return folder;
}

export async function updateFolder(
  id: string,
  patch: Partial<Pick<Folder, 'name' | 'color'>>,
): Promise<Folder | undefined> {
  const db = await getDb();
  const existing = await db.get('folders', id);
  if (!existing) return undefined;
  const next: Folder = {
    ...existing,
    name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
    color: patch.color !== undefined ? patch.color : existing.color,
    updatedAt: nextMonotonicTimestamp(),
    synced: false,
  };
  await db.put('folders', next);
  broadcastDbChange('folders', id);
  return next;
}

export async function unfileNotesInFolder(folderId: string): Promise<void> {
  const db = await getDb();
  const metas = await db.getAllFromIndex('noteMeta', 'by-folderId', folderId);
  if (metas.length === 0) return;
  const tx = db.transaction('noteMeta', 'readwrite');
  for (const m of metas) {
    if (!m.deleted) {
      await tx.store.put({
        ...m,
        folderId: null,
        updatedAt: nextMonotonicTimestamp(),
        synced: false,
      });
    }
  }
  await tx.done;
  broadcastDbChange('notes');
}

export async function softDeleteFolder(id: string): Promise<void> {
  const db = await getDb();
  const existing = await db.get('folders', id);
  if (!existing) return;
  const now = nextMonotonicTimestamp();
  await db.put('folders', {
    ...existing,
    deleted: true,
    deletedAt: now,
    updatedAt: now,
    synced: false,
  });
  await unfileNotesInFolder(id);
  broadcastDbChange('folders', id);
}

export async function applyRemoteFolder(remote: Folder): Promise<void> {
  if (isPendingRemoteDelete('folder', remote.id)) return;
  const db = await getDb();
  const existing = await db.get('folders', remote.id);
  if (existing && !existing.synced && existing.updatedAt > remote.updatedAt) {
    return;
  }
  await db.put('folders', { ...remote, synced: true });
  if (remote.deleted) {
    await unfileNotesInFolder(remote.id);
  }
  broadcastDbChange('folders', remote.id);
}

export async function markFoldersSyncedIfUnchanged(
  entries: Array<{ id: string; updatedAt: number; serverUpdatedAt?: string | null }>,
): Promise<void> {
  if (entries.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('folders', 'readwrite');
  for (const entry of entries) {
    const current = await tx.store.get(entry.id);
    if (current && current.updatedAt === entry.updatedAt) {
      await tx.store.put({
        ...current,
        synced: true,
        serverUpdatedAt: entry.serverUpdatedAt ?? current.serverUpdatedAt ?? null,
      });
    }
  }
  await tx.done;
}

// ============================================================================
// Pending Media (Binary Blobs for Offline Images)
// ============================================================================

export async function savePendingMedia(
  noteId: string,
  blob: Blob,
  mimeType = blob.type || 'image/webp',
  customId?: string,
): Promise<PendingMedia> {
  const db = await getDb();
  const record: PendingMedia = {
    id: customId || createId('media'),
    noteId,
    blob,
    mimeType,
    createdAt: Date.now(),
  };
  await db.put('pendingMedia', record);
  return record;
}

export async function getPendingMedia(id: string): Promise<PendingMedia | undefined> {
  const db = await getDb();
  return db.get('pendingMedia', id);
}

export async function listPendingMedia(noteId?: string): Promise<PendingMedia[]> {
  const db = await getDb();
  if (noteId) {
    return db.getAllFromIndex('pendingMedia', 'by-noteId', noteId);
  }
  return db.getAll('pendingMedia');
}

export async function deletePendingMedia(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('pendingMedia', id);
}

// ============================================================================
// Local Revision Snapshots
// ============================================================================

export async function listRevisions(noteId: string): Promise<NoteRevision[]> {
  const db = await getDb();
  const all = await db.getAllFromIndex('revisions', 'by-noteId', noteId);
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveRevision(
  noteId: string,
  title: string,
  content: string,
  reason: NoteRevision['reason'],
): Promise<NoteRevision> {
  const db = await getDb();
  const rev: NoteRevision = {
    id: createId('rev'),
    noteId,
    title,
    content,
    reason,
    createdAt: nextMonotonicTimestamp(),
  };
  await db.put('revisions', rev);

  // Trim to MAX_REVISIONS_PER_NOTE
  const all = await listRevisions(noteId);
  if (all.length > MAX_REVISIONS_PER_NOTE) {
    const toDelete = all.slice(MAX_REVISIONS_PER_NOTE);
    const tx = db.transaction('revisions', 'readwrite');
    for (const old of toDelete) {
      await tx.store.delete(old.id);
    }
    await tx.done;
  }

  broadcastDbChange('revisions', noteId);
  return rev;
}

export async function maybeSaveRevision(
  noteId: string,
  title: string,
  content: string,
  reason: NoteRevision['reason'] = 'auto',
): Promise<NoteRevision | null> {
  if (reason !== 'auto') {
    return saveRevision(noteId, title, content, reason);
  }
  const existing = await listRevisions(noteId);
  const latest = existing[0];
  if (latest) {
    if (Date.now() - latest.createdAt < AUTO_REVISION_INTERVAL_MS) {
      return null;
    }
    if (latest.content === content && latest.title === title) {
      return null;
    }
  }
  return saveRevision(noteId, title, content, 'auto');
}

// ============================================================================
// Study Decks (Spaced-Repetition Leitner Boxes 1-5)
// ============================================================================

const LEITNER_INTERVAL_DAYS: Record<1 | 2 | 3 | 4 | 5, number> = {
  1: 1,
  2: 2,
  3: 4,
  4: 7,
  5: 14,
};

export async function listStudyCards(filter?: {
  noteId?: string;
  subject?: string;
}): Promise<StudyCard[]> {
  const db = await getDb();
  let cards: StudyCard[];
  if (filter?.noteId) {
    cards = await db.getAllFromIndex('studyDecks', 'by-noteId', filter.noteId);
  } else if (filter?.subject) {
    cards = await db.getAllFromIndex('studyDecks', 'by-subject', filter.subject);
  } else {
    cards = await db.getAll('studyDecks');
  }
  return cards.sort((a, b) => a.nextReviewAt - b.nextReviewAt);
}

export async function addStudyCards(
  cards: Array<
    Omit<StudyCard, 'id' | 'leitnerBox' | 'nextReviewAt' | 'createdAt' | 'updatedAt'>
  >,
): Promise<StudyCard[]> {
  const db = await getDb();
  const now = Date.now();
  const created: StudyCard[] = cards.map((c) => ({
    ...c,
    id: createId('card'),
    leitnerBox: 1,
    nextReviewAt: now,
    createdAt: now,
    updatedAt: now,
  }));
  const tx = db.transaction('studyDecks', 'readwrite');
  for (const card of created) {
    await tx.store.put(card);
  }
  await tx.done;
  broadcastDbChange('studyDecks');
  return created;
}

export async function reviewStudyCard(
  id: string,
  correct: boolean,
  now = Date.now(),
): Promise<StudyCard | undefined> {
  const db = await getDb();
  const card = await db.get('studyDecks', id);
  if (!card) return undefined;
  const nextBox = (
    correct ? Math.min(5, card.leitnerBox + 1) : 1
  ) as StudyCard['leitnerBox'];
  const intervalMs = LEITNER_INTERVAL_DAYS[nextBox] * 24 * 60 * 60 * 1000;
  const updated: StudyCard = {
    ...card,
    leitnerBox: nextBox,
    nextReviewAt: now + intervalMs,
    updatedAt: now,
  };
  await db.put('studyDecks', updated);
  broadcastDbChange('studyDecks', id);
  return updated;
}

export async function deleteStudyCard(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('studyDecks', id);
  broadcastDbChange('studyDecks', id);
}

// ============================================================================
// AI Chats (capped at last 40 messages per note)
// ============================================================================

export async function getAiChat(noteId: string): Promise<AiChatMessage[]> {
  const db = await getDb();
  const record = await db.get('aiChats', noteId);
  return record?.messages ?? [];
}

export async function saveAiChat(
  noteId: string,
  messages: AiChatMessage[],
): Promise<void> {
  const db = await getDb();
  const trimmed = messages.slice(-MAX_AI_MESSAGES);
  await db.put('aiChats', {
    noteId,
    messages: trimmed,
    updatedAt: Date.now(),
  });
  broadcastDbChange('aiChats', noteId);
}

export async function clearAiChat(noteId: string): Promise<void> {
  const db = await getDb();
  await db.delete('aiChats', noteId);
  broadcastDbChange('aiChats', noteId);
}
