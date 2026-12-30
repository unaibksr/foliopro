import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createNote,
  getFullNote,
  listAllNoteBodies,
  listNoteMetas,
  permanentlyDeleteNote,
  purgeExpiredArchive,
  restoreNote,
  saveRevision,
  softDeleteNote,
  subscribeDbBroadcast,
  updateNote,
  type UpdateNoteInput,
} from '../db/indexedDb';
import type { FullNote, NoteMeta } from '../types/note';
import { syncService } from '../services/syncService';
import { escapeHtml, sanitizeHttpUrl } from '../utils/text';

// Lazily load MiniSearch so it stays completely off the initial boot bundle
async function getSearchService() {
  const mod = await import('../services/searchService');
  return mod.searchService;
}

const SEEDED_KEY = 'foliopro-seeded-v1';
let seedInFlight: Promise<void> | null = null;

function seedStarterNotesIfEmpty(): Promise<void> {
  if (localStorage.getItem(SEEDED_KEY)) return Promise.resolve();
  if (seedInFlight) return seedInFlight;

  seedInFlight = (async () => {
    const existing = await listNoteMetas();
    if (existing.length > 0) {
      localStorage.setItem(SEEDED_KEY, '1');
      return;
    }

    const thermodynamics = await createNote({
      title: 'First Law of Thermodynamics',
      subject: 'Physics',
      pinned: true,
      tags: ['physics', 'energy', 'exams'],
      content: [
        '<h1>First Law of Thermodynamics</h1>',
        '<p>Note: Energy cannot be created or destroyed; it only changes form. In thermodynamics, the change in <span data-cloze="true" class="folio-cloze">internal energy (ΔU)</span> equals heat added minus work done by the system.</p>',
        '<div data-type="math-block" data-latex="\\Delta U = Q - W"></div>',
        '<h2>Key Takeaways</h2>',
        '<ul><li><p><strong>Isochoric process:</strong> Volume stays constant, so <span data-type="math-inline" data-latex="W = 0"></span> and <span data-type="math-inline" data-latex="\\Delta U = Q"></span>.</p></li><li><p><strong>Adiabatic process:</strong> No heat exchange (<span data-type="math-inline" data-latex="Q = 0"></span>), so <span data-type="math-inline" data-latex="\\Delta U = -W"></span>.</p></li></ul>',
        '<blockquote><p>"In any closed system, total energy remains conserved across every thermal and mechanical transformation."</p></blockquote>',
      ].join(''),
    });

    await createNote({
      title: 'اردو اور سائنس — Mixed Script Notes',
      subject: 'Urdu',
      tags: ['urdu', 'rtl', 'study'],
      content: [
        '<h1>اردو اور سائنس کے نوٹس</h1>',
        '<p>سائنس کے مطالعے میں اردو پیراگراف کے اندر انگریزی اصطلاحات اور ریاضی کے فارمولے جیسے <span data-type="math-inline" data-latex="E = mc^2"></span> یا <code>F = m * a</code> بالکل درست سمت میں نظر آتے ہیں۔</p>',
        '<p>طالبِ علم <span data-cloze="true" class="folio-cloze">توانائی کے تحفظ کا قانون</span> یاد رکھنے کے لیے Study Lock موڈ استعمال کر سکتے ہیں اور متعلقہ نوٹ دیکھیں: <span data-wikilink-id="' +
          thermodynamics.id +
          '" data-wikilink-label="First Law of Thermodynamics" class="folio-wikilink">↗ First Law of Thermodynamics</span>۔</p>',
      ].join(''),
    });

    localStorage.setItem(SEEDED_KEY, '1');
  })();

  return seedInFlight;
}

export function useNotes() {
  const [metas, setMetas] = useState<NoteMeta[]>([]);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [activeNote, setActiveNote] = useState<FullNote | null>(null);
  const [loading, setLoading] = useState(true);
  const activeNoteIdRef = useRef<string | null>(null);
  activeNoteIdRef.current = activeNoteId;
  const searchIndexedRef = useRef(false);
  const metasRef = useRef<NoteMeta[]>([]);
  metasRef.current = metas;

  const rebuildSearchIndex = useCallback(async (allMetas: NoteMeta[]) => {
    const [svc, bodies] = await Promise.all([
      getSearchService(),
      listAllNoteBodies(),
    ]);
    const map = new Map(bodies.map((b) => [b.id, b.plainText]));
    svc.rebuild(allMetas, map);
    searchIndexedRef.current = true;
  }, []);

  const ensureSearchIndexed = useCallback(async () => {
    if (searchIndexedRef.current) return;
    await rebuildSearchIndex(metasRef.current);
  }, [rebuildSearchIndex]);

  const reloadMetas = useCallback(async () => {
    const all = await listNoteMetas();
    setMetas(all);
    if (activeNoteIdRef.current) {
      const fresh = await getFullNote(activeNoteIdRef.current);
      setActiveNote(fresh ?? null);
    }
    return all;
  }, []);

  // Initial load: purge expired 7d archive, seed starter notes, handle PWA share_target & URL deep link
  useEffect(() => {
    let mounted = true;
    void (async () => {
      await purgeExpiredArchive();
      await seedStarterNotesIfEmpty();

      // Handle PWA share_target (/share-target?title=...&text=...&url=...)
      const url = new URL(window.location.href);
      let sharedCreatedId: string | null = null;
      if (
        url.pathname === '/share-target' ||
        url.searchParams.has('text') ||
        url.searchParams.has('url')
      ) {
        const sTitle = url.searchParams.get('title') || 'Shared Note';
        const sText = url.searchParams.get('text') || '';
        const sUrl = url.searchParams.get('url') || '';
        if (sText || sUrl) {
          const parts: string[] = [];
          if (sText) parts.push(`<p>${escapeHtml(sText)}</p>`);
          if (sUrl) {
            const safeUrl = sanitizeHttpUrl(sUrl);
            if (safeUrl) {
              const escapedUrl = escapeHtml(safeUrl);
              parts.push(
                `<p><a href="${escapedUrl}" rel="noopener noreferrer nofollow" target="_blank">${escapedUrl}</a></p>`,
              );
            } else {
              parts.push(`<p>${escapeHtml(sUrl)}</p>`);
            }
          }
          const created = await createNote({
            title: sTitle,
            content: parts.join(''),
          });
          sharedCreatedId = created.id;
          window.history.replaceState({}, '', `/?note=${created.id}`);
        }
      }

      const all = await listNoteMetas();
      if (!mounted) return;
      setMetas(all);

      const requestedId = sharedCreatedId || url.searchParams.get('note');
      const activeList = all.filter((m) => !m.deleted);
      const initialId =
        (requestedId && all.some((m) => m.id === requestedId)
          ? requestedId
          : activeList[0]?.id) ?? null;

      setActiveNoteId(initialId);
      if (initialId) {
        const full = await getFullNote(initialId);
        if (mounted) setActiveNote(full ?? null);
      }
      if (mounted) setLoading(false);

      // Defer MiniSearch full-body indexing until browser idle so startup never reads all noteBodies
      const scheduleIdle =
        typeof window !== 'undefined' && 'requestIdleCallback' in window
          ? (cb: () => void) =>
              (
                window as unknown as {
                  requestIdleCallback: (
                    fn: () => void,
                    opts?: { timeout: number },
                  ) => void;
                }
              ).requestIdleCallback(cb, { timeout: 1500 })
          : (cb: () => void) => window.setTimeout(cb, 1000);

      scheduleIdle(() => {
        if (mounted && !searchIndexedRef.current) {
          void rebuildSearchIndex(all);
        }
      });
    })();

    return () => {
      mounted = false;
    };
  }, [rebuildSearchIndex]);

  // Load full body strictly for active note when selection changes
  useEffect(() => {
    if (!activeNoteId) {
      setActiveNote(null);
      return;
    }
    let cancelled = false;
    void getFullNote(activeNoteId).then((full) => {
      if (!cancelled) setActiveNote(full ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [activeNoteId]);

  // Cross-tab BroadcastChannel & Realtime sync listener
  useEffect(() => {
    const unsubDb = subscribeDbBroadcast((msg) => {
      if (msg.kind === 'notes' || msg.kind === 'all') {
        void reloadMetas().then((all) => rebuildSearchIndex(all));
      }
    });
    const unsubSync = syncService.onDataChanged(() => {
      void reloadMetas().then((all) => rebuildSearchIndex(all));
    });
    return () => {
      unsubDb();
      unsubSync();
    };
  }, [reloadMetas, rebuildSearchIndex]);

  const addNote = useCallback(
    async (
      opts: {
        folderId?: string | null;
        subject?: string | null;
        title?: string;
        noteVisibility?: 'all' | 'selected' | 'private';
        assignedStudentIds?: string[];
      } = {},
    ) => {
      const created = await createNote({
        folderId: opts.folderId ?? null,
        subject: opts.subject ?? null,
        title: opts.title ?? '',
        noteVisibility: opts.noteVisibility,
        assignedStudentIds: opts.assignedStudentIds,
      });
      setMetas((prev) => [created, ...prev]);
      setActiveNoteId(created.id);
      setActiveNote(created);
      if (searchIndexedRef.current) {
        void getSearchService().then((svc) => svc.upsert(created, created.plainText));
      }
      void syncService.syncNow();
      return created;
    },
    [],
  );

  const editNote = useCallback(
    async (
      id: string,
      patch: UpdateNoteInput,
      options: { saveAutoRevision?: boolean } = {},
    ) => {
      const updated = await updateNote(id, patch, options);
      if (!updated) return;
      setMetas((prev) =>
        prev
          .map((m) => (m.id === id ? { ...m, ...updated } : m))
          .sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return b.updatedAt - a.updatedAt;
          }),
      );
      if (activeNoteIdRef.current === id) {
        setActiveNote(updated);
      }
      if (searchIndexedRef.current) {
        void getSearchService().then((svc) => svc.upsert(updated, updated.plainText));
      }
      void syncService.syncNow();
    },
    [],
  );

  const archiveNote = useCallback(
    async (id: string) => {
      await softDeleteNote(id);
      if (searchIndexedRef.current) {
        void getSearchService().then((svc) => svc.remove(id));
      }
      const all = await reloadMetas();
      if (activeNoteIdRef.current === id) {
        const nextActive = all.find((m) => !m.deleted && m.id !== id);
        setActiveNoteId(nextActive?.id ?? null);
      }
      void syncService.syncNow();
    },
    [reloadMetas],
  );

  const unarchiveNote = useCallback(
    async (id: string) => {
      await restoreNote(id);
      const all = await reloadMetas();
      const restored = await getFullNote(id);
      if (restored && searchIndexedRef.current) {
        void getSearchService().then((svc) => svc.upsert(restored, restored.plainText));
      }
      setActiveNoteId(id);
      void syncService.syncNow();
      return all;
    },
    [reloadMetas],
  );

  const deleteForever = useCallback(
    async (id: string) => {
      await permanentlyDeleteNote(id);
      if (searchIndexedRef.current) {
        void getSearchService().then((svc) => svc.remove(id));
      }
      const all = await reloadMetas();
      if (activeNoteIdRef.current === id) {
        const next = all.find((m) => !m.deleted);
        setActiveNoteId(next?.id ?? null);
      }
      void syncService.syncNow();
    },
    [reloadMetas],
  );

  const snapshotNote = useCallback(
    async (id: string, reason: 'ai-insert' | 'manual' | 'conflict') => {
      const full = await getFullNote(id);
      if (!full) return;
      await saveRevision(id, full.title, full.content, reason);
    },
    [],
  );

  return {
    metas,
    activeNoteId,
    activeNote,
    loading,
    setActiveNoteId,
    addNote,
    editNote,
    archiveNote,
    unarchiveNote,
    deleteForever,
    snapshotNote,
    reloadNotes: reloadMetas,
    rebuildSearchIndex,
    ensureSearchIndexed,
  };
}
