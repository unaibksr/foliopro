import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  applyRemoteFolder,
  applyRemoteNoteWithConflictCheck,
  clearPendingRemoteDelete,
  deletePendingMedia,
  getFullNote,
  getNoteMeta,
  getPendingRemoteDeletes,
  listFolders,
  listNoteMetas,
  listPendingMedia,
  markFoldersSyncedIfUnchanged,
  markNotesSyncedIfUnchanged,
  permanentlyDeleteNote,
  updateNote,
} from '../db/indexedDb';
import type { ConflictNotice, Folder, NoteVisibility, SyncStatus } from '../types/note';
import {
  FOLIO_MEDIA_PREFIX,
  revokeCachedMediaUrl,
  uploadPendingMediaBlob,
} from './imageService';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';

const CURSOR_STORAGE_KEY = 'foliopro-sync-cursors-v1';
const CURSOR_OVERLAP_MS = 2000;
const FULL_RECONCILE_INTERVAL_MS = 10 * 60 * 1000;
const BODY_FETCH_CHUNK = 50;
const FOLDER_PUSH_CHUNK = 100;
const NOTE_PUSH_CHUNK = 25;

interface SyncCursors {
  foldersCursor: string | null;
  notesCursor: string | null;
  lastFullReconcileAt: number;
}

interface RemoteFolderRow {
  id: string;
  name: string;
  color: string;
  updated_at: number;
  server_updated_at: string;
  deleted: boolean;
  deleted_at: number | null;
}

interface RemoteNoteMetaRow {
  id: string;
  updated_at: number;
  server_updated_at: string;
  deleted: boolean;
}

interface RemoteNoteFullRow {
  id: string;
  title: string;
  content: string;
  folder_id: string | null;
  subject: string | null;
  note_visibility?: NoteVisibility | null;
  assigned_student_ids?: string[] | null;
  pinned: boolean;
  tags: string[] | null;
  word_count: number | null;
  reading_time: number | null;
  updated_at: number;
  server_updated_at: string;
  deleted: boolean;
  deleted_at: number | null;
}

function readCursors(): SyncCursors {
  try {
    const raw = localStorage.getItem(CURSOR_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SyncCursors>;
      return {
        foldersCursor: parsed.foldersCursor ?? null,
        notesCursor: parsed.notesCursor ?? null,
        lastFullReconcileAt: parsed.lastFullReconcileAt ?? 0,
      };
    }
  } catch {
    // ignore
  }
  return { foldersCursor: null, notesCursor: null, lastFullReconcileAt: 0 };
}

function writeCursors(cursors: SyncCursors): void {
  try {
    localStorage.setItem(CURSOR_STORAGE_KEY, JSON.stringify(cursors));
  } catch {
    // ignore
  }
}

function subtractOverlapIso(iso: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return new Date(Math.max(0, ms - CURSOR_OVERLAP_MS)).toISOString();
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

type StatusListener = (status: SyncStatus, error?: string | null) => void;
type ConflictListener = (notice: ConflictNotice) => void;
type DataChangedListener = () => void;

class FolioSyncService {
  private status: SyncStatus = isSupabaseConfigured() ? 'idle' : 'unconfigured';
  private lastError: string | null = null;
  private running = false;
  private rerunQueued = false;
  private realtimeChannel: RealtimeChannel | null = null;
  private statusListeners = new Set<StatusListener>();
  private conflictListeners = new Set<ConflictListener>();
  private dataListeners = new Set<DataChangedListener>();

  public getStatus(): SyncStatus {
    return this.status;
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public onStatus(cb: StatusListener): () => void {
    this.statusListeners.add(cb);
    cb(this.status, this.lastError);
    return () => this.statusListeners.delete(cb);
  }

  public onConflict(cb: ConflictListener): () => void {
    this.conflictListeners.add(cb);
    return () => this.conflictListeners.delete(cb);
  }

  public onDataChanged(cb: DataChangedListener): () => void {
    this.dataListeners.add(cb);
    return () => this.dataListeners.delete(cb);
  }

  private setStatus(next: SyncStatus, error: string | null = null): void {
    this.status = next;
    this.lastError = error;
    this.statusListeners.forEach((cb) => cb(next, error));
  }

  private emitConflict(notice: ConflictNotice): void {
    this.conflictListeners.forEach((cb) => cb(notice));
  }

  private emitDataChanged(): void {
    this.dataListeners.forEach((cb) => cb());
  }

  /**
   * Triggers a de-duplicated sync run. If a sync is already in flight,
   * queues a single follow-up run so concurrent mutations are never dropped.
   */
  public async syncNow(options: { forceFullReconcile?: boolean } = {}): Promise<void> {
    if (!isSupabaseConfigured()) {
      this.setStatus('unconfigured');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.setStatus('offline');
      return;
    }

    if (this.running) {
      this.rerunQueued = true;
      return;
    }

    this.running = true;
    this.setStatus('syncing');

    try {
      await this.executeWithSingleRetry(() =>
        this.runSyncCycle(Boolean(options.forceFullReconcile)),
      );
      this.setStatus('synced');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sync failed';
      this.setStatus('error', message);
    } finally {
      this.running = false;
      if (this.rerunQueued) {
        this.rerunQueued = false;
        void this.syncNow();
      }
    }
  }

  private async executeWithSingleRetry(fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 600));
      await fn();
    }
  }

  private async runSyncCycle(forceFullReconcile: boolean): Promise<void> {
    const supabase = await getSupabaseClient();
    if (!supabase) return;

    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user?.id;
    if (!userId) {
      this.setStatus('idle');
      return;
    }

    // 1. Upload pending offline media blobs and rewrite note HTML placeholders
    await this.flushPendingMedia();

    // 2. Push pending permanent remote deletes
    await this.pushPendingDeletes(userId);

    // 3. Push unsynced folders (chunks of 100) then notes (chunks of 25)
    await this.pushUnsyncedFolders(userId);
    await this.pushUnsyncedNotes(userId);

    // 4. Delta pull using server_updated_at cursors
    const cursors = readCursors();
    const localMetas = await listNoteMetas();
    const needsFullReconcile =
      forceFullReconcile ||
      localMetas.length === 0 ||
      Date.now() - cursors.lastFullReconcileAt >= FULL_RECONCILE_INTERVAL_MS;

    const nextFoldersCursor = await this.pullFoldersDelta(
      userId,
      needsFullReconcile ? null : cursors.foldersCursor,
    );
    const nextNotesCursor = await this.pullNotesDelta(
      userId,
      needsFullReconcile ? null : cursors.notesCursor,
    );

    if (needsFullReconcile) {
      await this.reconcileDeletedRemoteNotes(userId);
      cursors.lastFullReconcileAt = Date.now();
    }

    if (nextFoldersCursor) cursors.foldersCursor = nextFoldersCursor;
    if (nextNotesCursor) cursors.notesCursor = nextNotesCursor;
    writeCursors(cursors);
  }

  private async flushPendingMedia(): Promise<void> {
    const pending = await listPendingMedia();
    if (pending.length === 0) return;

    // Group by noteId so we rewrite note HTML once per note
    const byNote = new Map<string, typeof pending>();
    for (const item of pending) {
      const list = byNote.get(item.noteId) ?? [];
      list.push(item);
      byNote.set(item.noteId, list);
    }

    for (const [noteId, items] of byNote.entries()) {
      const note = await getFullNote(noteId);
      if (!note) {
        // Orphaned media for a deleted note
        for (const item of items) {
          await deletePendingMedia(item.id);
          revokeCachedMediaUrl(item.id);
        }
        continue;
      }

      let updatedHtml = note.content;
      let changed = false;
      for (const item of items) {
        const publicUrl = await uploadPendingMediaBlob(item);
        if (!publicUrl) continue;
        const placeholder = `${FOLIO_MEDIA_PREFIX}${item.id}`;
        if (updatedHtml.includes(placeholder)) {
          updatedHtml = updatedHtml.split(placeholder).join(publicUrl);
          changed = true;
        }
        await deletePendingMedia(item.id);
        revokeCachedMediaUrl(item.id);
      }

      if (changed) {
        await updateNote(noteId, { content: updatedHtml, synced: false });
      }
    }
  }

  private async pushPendingDeletes(userId: string): Promise<void> {
    const supabase = await getSupabaseClient();
    if (!supabase) return;
    const pending = getPendingRemoteDeletes();

    if (pending.noteIds.length > 0) {
      const { error } = await supabase
        .from('notes')
        .delete()
        .eq('user_id', userId)
        .in('id', pending.noteIds);
      if (!error) {
        clearPendingRemoteDelete('note', pending.noteIds);
      }
    }

    if (pending.folderIds.length > 0) {
      const { error } = await supabase
        .from('folders')
        .delete()
        .eq('user_id', userId)
        .in('id', pending.folderIds);
      if (!error) {
        clearPendingRemoteDelete('folder', pending.folderIds);
      }
    }
  }

  private async pushUnsyncedFolders(userId: string): Promise<void> {
    const supabase = await getSupabaseClient();
    if (!supabase) return;
    const folders = (await listFolders()).filter((f) => !f.synced);
    if (folders.length === 0) return;

    for (const chunk of chunkArray(folders, FOLDER_PUSH_CHUNK)) {
      const rows = chunk.map((f) => ({
        id: f.id,
        user_id: userId,
        name: f.name,
        color: f.color,
        updated_at: f.updatedAt,
        deleted: f.deleted,
        deleted_at: f.deletedAt ?? null,
      }));

      const { data, error } = await supabase
        .from('folders')
        .upsert(rows, { onConflict: 'id' })
        .select('id, server_updated_at');

      if (!error && data) {
        const serverMap = new Map(
          data.map((d: { id: string; server_updated_at: string }) => [
            d.id,
            d.server_updated_at,
          ]),
        );
        await markFoldersSyncedIfUnchanged(
          chunk.map((f) => ({
            id: f.id,
            updatedAt: f.updatedAt,
            serverUpdatedAt: serverMap.get(f.id) ?? null,
          })),
        );
      } else {
        // Fallback to single-row upserts on batch failure
        for (const f of chunk) {
          const single = await supabase
            .from('folders')
            .upsert(
              {
                id: f.id,
                user_id: userId,
                name: f.name,
                color: f.color,
                updated_at: f.updatedAt,
                deleted: f.deleted,
                deleted_at: f.deletedAt ?? null,
              },
              { onConflict: 'id' },
            )
            .select('id, server_updated_at')
            .single();
          if (!single.error) {
            await markFoldersSyncedIfUnchanged([
              {
                id: f.id,
                updatedAt: f.updatedAt,
                serverUpdatedAt:
                  (single.data as { server_updated_at?: string } | null)
                    ?.server_updated_at ?? null,
              },
            ]);
          }
        }
      }
    }
  }

  private async pushUnsyncedNotes(userId: string): Promise<void> {
    const supabase = await getSupabaseClient();
    if (!supabase) return;
    const metas = (await listNoteMetas()).filter((m) => !m.synced);
    if (metas.length === 0) return;

    for (const chunk of chunkArray(metas, NOTE_PUSH_CHUNK)) {
      const fullNotes = (
        await Promise.all(chunk.map((m) => getFullNote(m.id)))
      ).filter((n): n is NonNullable<typeof n> => Boolean(n));

      const rows = fullNotes.map((n) => ({
        id: n.id,
        user_id: userId,
        title: n.title,
        content: n.content,
        folder_id: n.folderId,
        subject: n.subject ?? null,
        note_visibility: n.noteVisibility ?? 'private',
        assigned_student_ids: n.assignedStudentIds ?? [],
        pinned: n.pinned,
        tags: n.tags,
        word_count: n.wordCount,
        reading_time: n.readingTime,
        updated_at: n.updatedAt,
        deleted: n.deleted,
        deleted_at: n.deletedAt ?? null,
      }));

      const { data, error } = await supabase
        .from('notes')
        .upsert(rows, { onConflict: 'id' })
        .select('id, server_updated_at');

      if (!error && data) {
        const serverMap = new Map(
          data.map((d: { id: string; server_updated_at: string }) => [
            d.id,
            d.server_updated_at,
          ]),
        );
        await markNotesSyncedIfUnchanged(
          fullNotes.map((n) => ({
            id: n.id,
            updatedAt: n.updatedAt,
            serverUpdatedAt: serverMap.get(n.id) ?? null,
          })),
        );
      } else {
        // Fallback to single-row upserts on batch failure
        for (const n of fullNotes) {
          const single = await supabase
            .from('notes')
            .upsert(
              {
                id: n.id,
                user_id: userId,
                title: n.title,
                content: n.content,
                folder_id: n.folderId,
                subject: n.subject ?? null,
                note_visibility: n.noteVisibility ?? 'private',
                assigned_student_ids: n.assignedStudentIds ?? [],
                pinned: n.pinned,
                tags: n.tags,
                word_count: n.wordCount,
                reading_time: n.readingTime,
                updated_at: n.updatedAt,
                deleted: n.deleted,
                deleted_at: n.deletedAt ?? null,
              },
              { onConflict: 'id' },
            )
            .select('id, server_updated_at')
            .single();
          if (!single.error) {
            await markNotesSyncedIfUnchanged([
              {
                id: n.id,
                updatedAt: n.updatedAt,
                serverUpdatedAt:
                  (single.data as { server_updated_at?: string } | null)
                    ?.server_updated_at ?? null,
              },
            ]);
          }
        }
      }
    }
  }

  private async pullFoldersDelta(
    userId: string,
    cursor: string | null,
  ): Promise<string | null> {
    const supabase = await getSupabaseClient();
    if (!supabase) return cursor;

    let query = supabase
      .from('folders')
      .select('id, name, color, updated_at, server_updated_at, deleted, deleted_at')
      .eq('user_id', userId)
      .order('server_updated_at', { ascending: true });

    const since = subtractOverlapIso(cursor);
    if (since) {
      query = query.gte('server_updated_at', since);
    }

    const { data, error } = await query;
    if (error) throw error;

    let maxCursor = cursor;
    const rows = (data ?? []) as RemoteFolderRow[];
    for (const row of rows) {
      const folder: Folder = {
        id: row.id,
        name: row.name,
        color: row.color,
        updatedAt: Number(row.updated_at),
        serverUpdatedAt: row.server_updated_at,
        synced: true,
        deleted: Boolean(row.deleted),
        deletedAt: row.deleted_at ? Number(row.deleted_at) : null,
      };
      await applyRemoteFolder(folder);
      if (!maxCursor || row.server_updated_at > maxCursor) {
        maxCursor = row.server_updated_at;
      }
    }
    if (rows.length > 0) this.emitDataChanged();
    return maxCursor;
  }

  private async pullNotesDelta(
    userId: string,
    cursor: string | null,
  ): Promise<string | null> {
    const supabase = await getSupabaseClient();
    if (!supabase) return cursor;

    // 1. Pull lightweight metadata first
    let metaQuery = supabase
      .from('notes')
      .select('id, updated_at, server_updated_at, deleted')
      .eq('user_id', userId)
      .order('server_updated_at', { ascending: true });

    const since = subtractOverlapIso(cursor);
    if (since) {
      metaQuery = metaQuery.gte('server_updated_at', since);
    }

    const { data: metaData, error: metaError } = await metaQuery;
    if (metaError) throw metaError;

    const rows = (metaData ?? []) as RemoteNoteMetaRow[];
    let maxCursor = cursor;
    const idsToFetch: string[] = [];

    for (const row of rows) {
      if (!maxCursor || row.server_updated_at > maxCursor) {
        maxCursor = row.server_updated_at;
      }
      const local = await getNoteMeta(row.id);
      if (
        !local ||
        Number(row.updated_at) > local.updatedAt ||
        row.server_updated_at !== local.serverUpdatedAt
      ) {
        idsToFetch.push(row.id);
      }
    }

    // 2. Fetch full note bodies in chunks of 50 only for new or newer remote rows
    let appliedAny = false;
    for (const idChunk of chunkArray(idsToFetch, BODY_FETCH_CHUNK)) {
      const { data: fullData, error: fullError } = await supabase
        .from('notes')
        .select(
          'id, title, content, folder_id, subject, note_visibility, assigned_student_ids, pinned, tags, word_count, reading_time, updated_at, server_updated_at, deleted, deleted_at',
        )
        .eq('user_id', userId)
        .in('id', idChunk);

      if (fullError) throw fullError;
      for (const row of (fullData ?? []) as RemoteNoteFullRow[]) {
        const res = await applyRemoteNoteWithConflictCheck({
          id: row.id,
          title: row.title,
          content: row.content,
          folderId: row.folder_id,
          subject: row.subject,
          noteVisibility: row.note_visibility ?? undefined,
          assignedStudentIds: Array.isArray(row.assigned_student_ids)
            ? row.assigned_student_ids
            : undefined,
          pinned: Boolean(row.pinned),
          tags: row.tags ?? [],
          wordCount: row.word_count ?? undefined,
          readingTime: row.reading_time ?? undefined,
          updatedAt: Number(row.updated_at),
          serverUpdatedAt: row.server_updated_at,
          deleted: Boolean(row.deleted),
          deletedAt: row.deleted_at ? Number(row.deleted_at) : null,
        });
        if (res.applied) appliedAny = true;
        if (res.conflict) this.emitConflict(res.conflict);
      }
    }

    if (appliedAny) this.emitDataChanged();
    return maxCursor;
  }

  private async reconcileDeletedRemoteNotes(userId: string): Promise<void> {
    const supabase = await getSupabaseClient();
    if (!supabase) return;

    const { data, error } = await supabase
      .from('notes')
      .select('id')
      .eq('user_id', userId);
    if (error || !data) return;

    const remoteIds = new Set(data.map((r: { id: string }) => r.id));
    const localMetas = await listNoteMetas();
    let removedAny = false;
    for (const meta of localMetas) {
      if (meta.synced && !remoteIds.has(meta.id)) {
        await permanentlyDeleteNote(meta.id, { queueRemote: false });
        removedAny = true;
      }
    }
    if (removedAny) this.emitDataChanged();
  }

  public async startRealtime(): Promise<void> {
    const supabase = await getSupabaseClient();
    if (!supabase || this.realtimeChannel) return;

    this.realtimeChannel = supabase
      .channel('foliopro-realtime-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notes' },
        () => {
          void this.syncNow();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'folders' },
        () => {
          void this.syncNow();
        },
      )
      .subscribe();
  }

  public async stopRealtime(): Promise<void> {
    const supabase = await getSupabaseClient();
    if (supabase && this.realtimeChannel) {
      void supabase.removeChannel(this.realtimeChannel);
      this.realtimeChannel = null;
    }
  }
}

export const syncService = new FolioSyncService();
