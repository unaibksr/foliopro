import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Clock,
  Cloud,
  CloudOff,
  Folder as FolderIcon,
  GitCompare,
  Lock,
  LockOpen,
  PanelLeftOpen,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import { listStudyCards } from './db/indexedDb';
import type { ConflictNotice, NoteRevision } from './types/note';
import { useAppearance } from './hooks/useAppearance';
import { useFolders } from './hooks/useFolders';
import { useNotes } from './hooks/useNotes';
import { useSync } from './hooks/useSync';
import { useBackHandler } from './hooks/useBackHandler';
import { Sidebar, type SidebarFilter } from './components/Sidebar/Sidebar';
import type {
  HeadingItem,
  RichTextEditorHandle,
} from './components/Editor/RichTextEditor';
import { DocumentMenu } from './components/Editor/DocumentMenu';
import { SubjectSelector } from './components/Editor/SubjectSelector';
import { OutlinePopover } from './components/Editor/OutlinePopover';
import { FolderGrid } from './components/Mobile/FolderGrid';
import { BottomNav, type MobileTab } from './components/Mobile/BottomNav';
import { PWAUpdateToast } from './components/PWAUpdateToast';
import { htmlToMarkdown } from './utils/markdown';
import { formatRelativeTime } from './utils/text';
import { containsRtlScript } from './utils/urduNormalize';

// Lazy-loaded heavy editor & overlays (keeps initial startup bundle ultra-lean for instant FCP)
const loadRichTextEditor = () =>
  import('./components/Editor/RichTextEditor').then((m) => ({
    default: m.RichTextEditor,
  }));
const RichTextEditor = lazy(loadRichTextEditor);
const StudyAssistant = lazy(() =>
  import('./components/AI/StudyAssistant').then((m) => ({
    default: m.StudyAssistant,
  })),
);
const CommandPalette = lazy(() =>
  import('./components/Modals/CommandPalette').then((m) => ({
    default: m.CommandPalette,
  })),
);
const VaultBackupModal = lazy(() =>
  import('./components/Modals/VaultBackupModal').then((m) => ({
    default: m.VaultBackupModal,
  })),
);
const ConflictDiffModal = lazy(() =>
  import('./components/Modals/ConflictDiffModal').then((m) => ({
    default: m.ConflictDiffModal,
  })),
);
const StudyDeckModal = lazy(() =>
  import('./components/Modals/StudyDeckModal').then((m) => ({
    default: m.StudyDeckModal,
  })),
);
const RevisionHistoryModal = lazy(() =>
  import('./components/Modals/RevisionHistoryModal').then((m) => ({
    default: m.RevisionHistoryModal,
  })),
);

export function App() {
  const {
    appearance,
    toggleTheme,
    setFontFamily,
    adjustFontScale,
    toggleStudyHighlight,
    toggleColonHighlights,
    toggleQuoteHighlights,
  } = useAppearance();

  const { folders, addFolder, removeFolder, reloadFolders } = useFolders();
  const {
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
    reloadNotes,
    rebuildSearchIndex,
    ensureSearchIndexed,
  } = useNotes();

  const { syncStatus, userEmail, conflicts, triggerSync, dismissConflict } =
    useSync();

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeFilter, setActiveFilter] = useState<SidebarFilter>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('folder') || 'all';
  });
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<MobileTab>('notes');
  const [mobileEditorOpen, setMobileEditorOpen] = useState(false);

  const [studyLock, setStudyLock] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [headings, setHeadings] = useState<HeadingItem[]>([]);

  // Modals & AI split pane
  const [aiOpen, setAiOpen] = useState(false);
  const [aiSelection, setAiSelection] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [studyDeckOpen, setStudyDeckOpen] = useState(false);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [activeConflict, setActiveConflict] = useState<ConflictNotice | null>(
    null,
  );
  const [dueCardsCount, setDueCardsCount] = useState(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const editorRef = useRef<RichTextEditorHandle | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  const refreshDueCards = useCallback(async () => {
    const all = await listStudyCards();
    const now = Date.now();
    setDueCardsCount(all.filter((c) => c.nextReviewAt <= now).length);
  }, []);

  useEffect(() => {
    void refreshDueCards();
    // Prefetch the TipTap editor chunk immediately after initial paint for zero-wait editing
    const timer = window.setTimeout(() => {
      void loadRichTextEditor();
    }, 16);
    return () => window.clearTimeout(timer);
  }, [refreshDueCards]);

  useEffect(() => {
    if (searchOpen) {
      void ensureSearchIndexed();
    }
  }, [searchOpen, ensureSearchIndexed]);

  // URL Deep-Link sync (?folder=<id>&note=<id>) — wait until initial hydration finishes
  useEffect(() => {
    if (loading) return;
    const url = new URL(window.location.href);
    if (url.pathname === '/share-target') url.pathname = '/';
    if (activeFilter && activeFilter !== 'all') {
      url.searchParams.set('folder', activeFilter);
    } else {
      url.searchParams.delete('folder');
    }
    if (activeNoteId) {
      url.searchParams.set('note', activeNoteId);
    } else {
      url.searchParams.delete('note');
    }
    window.history.replaceState({}, '', url.toString());
  }, [loading, activeFilter, activeNoteId]);

  const handleCreateNote = useCallback(async () => {
    const folderId =
      activeFilter !== 'all' &&
      activeFilter !== 'unfiled' &&
      activeFilter !== 'archive'
        ? activeFilter
        : null;
    await addNote({
      folderId,
      subject: selectedSubject,
    });
    if (activeFilter === 'archive') setActiveFilter('all');
    setStudyLock(false);
    setMobileEditorOpen(true);
  }, [activeFilter, selectedSubject, addNote]);

  // Global keyboard shortcuts (Ctrl/Cmd+K, Alt+N, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        void handleCreateNote();
      } else if (e.key === 'Escape') {
        if (fullscreen) setFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen, handleCreateNote]);

  // Mobile History API back button handler
  useBackHandler(mobileEditorOpen, () => {
    if (aiOpen) {
      setAiOpen(false);
    } else {
      setMobileEditorOpen(false);
    }
  });

  // Derived lists
  const archivedCount = useMemo(
    () => metas.filter((m) => m.deleted).length,
    [metas],
  );

  const allActiveSubjects = useMemo(() => {
    const set = new Set<string>();
    for (const m of metas) {
      if (!m.deleted && m.subject) set.add(m.subject);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [metas]);

  const filteredNotes = useMemo(() => {
    return metas.filter((m) => {
      if (activeFilter === 'archive') return m.deleted;
      if (m.deleted) return false;
      if (activeFilter === 'unfiled' && m.folderId !== null) return false;
      if (
        activeFilter !== 'all' &&
        activeFilter !== 'unfiled' &&
        m.folderId !== activeFilter
      ) {
        return false;
      }
      if (selectedSubject && m.subject !== selectedSubject) return false;
      return true;
    });
  }, [metas, activeFilter, selectedSubject]);

  // Backlinks: active notes whose `links` array references the current note
  const backlinks = useMemo(() => {
    if (!activeNoteId) return [];
    return metas.filter(
      (m) => !m.deleted && m.id !== activeNoteId && m.links.includes(activeNoteId),
    );
  }, [metas, activeNoteId]);

  const activeFolderName = useMemo(() => {
    if (!activeNote?.folderId) return null;
    return folders.find((f) => f.id === activeNote.folderId)?.name ?? null;
  }, [activeNote, folders]);

  const handleSelectNote = useCallback(
    (id: string) => {
      editorRef.current?.flushSave();
      setActiveNoteId(id);
      setMobileEditorOpen(true);
    },
    [setActiveNoteId],
  );

  const handleExportMarkdown = useCallback(async () => {
    if (!activeNote) return;
    const md = await htmlToMarkdown(activeNote.content);
    const full = `# ${activeNote.title || 'Untitled'}\n\n${md}`;
    const blob = new Blob([full], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(activeNote.title || 'note').replace(/[^a-z0-9-_]+/gi, '_')}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Exported Markdown file');
  }, [activeNote, showToast]);

  const handleCopyMarkdown = useCallback(async () => {
    if (!activeNote) return;
    const md = await htmlToMarkdown(activeNote.content);
    const full = `# ${activeNote.title || 'Untitled'}\n\n${md}`;
    await navigator.clipboard?.writeText(full);
    showToast('Copied Markdown to clipboard');
  }, [activeNote, showToast]);

  const handleAskAi = useCallback((selected: string) => {
    setAiSelection(selected);
    setAiOpen(true);
  }, []);

  const handleInsertFromAi = useCallback(
    async (html: string) => {
      if (!activeNote) return;
      // Save local revision snapshot before AI insertion
      await snapshotNote(activeNote.id, 'ai-insert');
      editorRef.current?.insertHtml(html);
      showToast('Inserted AI reply (snapshot saved)');
    },
    [activeNote, snapshotNote, showToast],
  );

  const handleRestoreRevision = useCallback(
    (rev: NoteRevision) => {
      if (!activeNote) return;
      void editNote(activeNote.id, {
        title: rev.title,
        content: rev.content,
      });
      showToast('Restored revision snapshot');
    },
    [activeNote, editNote, showToast],
  );

  const isRtlTitle = activeNote ? containsRtlScript(activeNote.title) : false;

  return (
    <div className="folio-glass-backdrop wco-safe-shell flex h-dvh w-full overflow-hidden text-[var(--text-primary)] md:gap-2.5 md:p-2.5">
      {/* Desktop Sidebar (Collapsible macOS Vibrancy Glass Panel) */}
      {!fullscreen && sidebarOpen && (
        <div className="hidden h-full w-72 shrink-0 md:block lg:w-80">
          <Sidebar
            notes={filteredNotes}
            allActiveSubjects={allActiveSubjects}
            folders={folders}
            activeFilter={activeFilter}
            selectedSubject={selectedSubject}
            activeNoteId={activeNoteId}
            theme={appearance.theme}
            syncStatus={syncStatus}
            dueCardsCount={dueCardsCount}
            archivedCount={archivedCount}
            onSelectFilter={(f) => {
              setActiveFilter(f);
              setSelectedSubject(null);
            }}
            onSelectSubject={setSelectedSubject}
            onSelectNote={handleSelectNote}
            onNewNote={() => void handleCreateNote()}
            onCreateFolder={(name) => void addFolder(name)}
            onDeleteFolder={(id) => {
              void removeFolder(id);
              if (activeFilter === id) setActiveFilter('all');
            }}
            onTogglePin={(id, pinned) => void editNote(id, { pinned })}
            onArchiveNote={(id) => void archiveNote(id)}
            onRestoreNote={(id) => void unarchiveNote(id)}
            onDeleteForever={(id) => void deleteForever(id)}
            onToggleTheme={toggleTheme}
            onOpenSearch={() => setSearchOpen(true)}
            onOpenStudyDeck={() => setStudyDeckOpen(true)}
            onOpenVaultSettings={() => setVaultOpen(true)}
            onTriggerSync={triggerSync}
            onCollapse={() => setSidebarOpen(false)}
          />
        </div>
      )}

      {/* Mobile List / Folder Grid View (when editor is not stacked on top) */}
      {!mobileEditorOpen && (
        <div className="flex h-full w-full flex-col pb-16 md:hidden">
          {mobileTab === 'notes' ? (
            <Sidebar
              notes={filteredNotes}
              allActiveSubjects={allActiveSubjects}
              folders={folders}
              activeFilter={activeFilter}
              selectedSubject={selectedSubject}
              activeNoteId={activeNoteId}
              theme={appearance.theme}
              syncStatus={syncStatus}
              dueCardsCount={dueCardsCount}
              archivedCount={archivedCount}
              onSelectFilter={(f) => {
                setActiveFilter(f);
                setSelectedSubject(null);
              }}
              onSelectSubject={setSelectedSubject}
              onSelectNote={handleSelectNote}
              onNewNote={() => void handleCreateNote()}
              onCreateFolder={(name) => void addFolder(name)}
              onDeleteFolder={(id) => void removeFolder(id)}
              onTogglePin={(id, pinned) => void editNote(id, { pinned })}
              onArchiveNote={(id) => void archiveNote(id)}
              onRestoreNote={(id) => void unarchiveNote(id)}
              onDeleteForever={(id) => void deleteForever(id)}
              onToggleTheme={toggleTheme}
              onOpenSearch={() => setSearchOpen(true)}
              onOpenStudyDeck={() => setStudyDeckOpen(true)}
              onOpenVaultSettings={() => setVaultOpen(true)}
              onTriggerSync={triggerSync}
            />
          ) : (
            <FolderGrid
              folders={folders}
              notes={metas}
              onSelectFilter={(f) => {
                setActiveFilter(f);
                setMobileTab('notes');
              }}
              onCreateFolder={(name) => void addFolder(name)}
            />
          )}
          <BottomNav
            activeTab={mobileTab}
            onSelectTab={setMobileTab}
            onNewNote={() => void handleCreateNote()}
            onOpenSearch={() => setSearchOpen(true)}
          />
        </div>
      )}

      {/* Main Editor + Docked AI Split Pane */}
      <main
        className={`folio-print-container min-w-0 flex-1 flex-col md:gap-2.5 ${
          mobileEditorOpen ? 'flex' : 'hidden md:flex'
        }`}
      >
        {loading ? (
          <div className="glass-panel flex flex-1 items-center justify-center text-xs text-[var(--text-muted)] md:rounded-2xl">
            Loading your study vault…
          </div>
        ) : !activeNote ? (
          <div className="glass-panel flex flex-1 flex-col items-center justify-center p-8 text-center md:rounded-2xl">
            <h2 className="font-editorial text-2xl font-bold text-[var(--text-heading)]">
              Ready for calm, focused study
            </h2>
            <p className="mt-2 max-w-sm text-sm text-[var(--text-muted)]">
              Create your first note with LaTeX math, Cloze recall blanks, Urdu/Arabic RTL isolation, and a side-by-side AI tutor.
            </p>
            <button
              type="button"
              onClick={() => void handleCreateNote()}
              className="glass-btn-accent mt-5 inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-semibold cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              New Study Note
            </button>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 overflow-hidden md:gap-2.5">
            {/* Editor Frosted Glass Sheet */}
            <div className="glass-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:rounded-2xl">
              {/* Editor Header */}
              <header className="no-print flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--glass-bg-soft)] px-3 py-2 pt-safe backdrop-blur-xl sm:px-5">
                <div className="flex min-w-0 items-center gap-2">
                  {/* Mobile Back Button */}
                  <button
                    type="button"
                    onClick={() => setMobileEditorOpen(false)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] md:hidden cursor-pointer"
                    aria-label="Back to notes"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>

                  {/* Desktop Expand Sidebar */}
                  {!fullscreen && !sidebarOpen && (
                    <button
                      type="button"
                      onClick={() => setSidebarOpen(true)}
                      className="hidden h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] md:inline-flex cursor-pointer"
                      title="Show sidebar"
                      aria-label="Show sidebar"
                    >
                      <PanelLeftOpen className="h-4 w-4" />
                    </button>
                  )}

                  {/* Subject Selector Pill */}
                  <SubjectSelector
                    value={activeNote.subject}
                    onChange={(subject) =>
                      void editNote(activeNote.id, { subject })
                    }
                  />

                  {/* Folder Selector (compact) */}
                  {folders.length > 0 && (
                    <label className="glass-pill hidden items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-[var(--text-muted)] sm:inline-flex">
                      <FolderIcon className="h-3 w-3" />
                      <select
                        value={activeNote.folderId ?? ''}
                        onChange={(e) =>
                          void editNote(activeNote.id, {
                            folderId: e.target.value || null,
                          })
                        }
                        className="max-w-[100px] bg-transparent text-[11px] text-[var(--text-primary)] outline-none cursor-pointer"
                        aria-label="Assign folder"
                      >
                        <option value="">Unfiled</option>
                        {folders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                {/* Right Header Controls: Study Lock, Outline, Docked AI Trigger, Document Menu */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setStudyLock((v) => !v)}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all cursor-pointer ${
                      studyLock
                        ? 'glass-btn-accent'
                        : 'glass-pill text-[var(--text-muted)] hover:text-[var(--text-heading)]'
                    }`}
                    title={
                      studyLock
                        ? 'Study Lock ON — tap Cloze blanks to reveal, select text for Ask AI'
                        : 'Enable Study Lock (Read-Only mode for smooth mobile revision)'
                    }
                    aria-pressed={studyLock}
                  >
                    {studyLock ? (
                      <Lock className="h-3.5 w-3.5" />
                    ) : (
                      <LockOpen className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden sm:inline">
                      {studyLock ? 'Study Lock' : 'Edit'}
                    </span>
                  </button>

                  <OutlinePopover
                    headings={headings}
                    onJump={(pos) => editorRef.current?.scrollToPos(pos)}
                  />

                  <button
                    type="button"
                    onClick={() => setAiOpen((v) => !v)}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all cursor-pointer ${
                      aiOpen
                        ? 'glass-btn-accent'
                        : 'glass-pill text-[var(--text-heading)]'
                    }`}
                    title="Toggle AI Study Assistant split-pane"
                    aria-pressed={aiOpen}
                  >
                    <Sparkles
                      className={`h-3.5 w-3.5 ${aiOpen ? 'text-white' : 'text-[var(--accent)]'}`}
                    />
                    <span className="hidden sm:inline">AI Tutor</span>
                  </button>

                  <DocumentMenu
                    appearance={appearance}
                    fullscreen={fullscreen}
                    onExportMarkdown={() => void handleExportMarkdown()}
                    onCopyMarkdown={() => void handleCopyMarkdown()}
                    onPrint={() => window.print()}
                    onRenderMarkdown={() =>
                      void editorRef.current?.renderMarkdownInPlace()
                    }
                    onToggleStudyHighlight={toggleStudyHighlight}
                    onToggleColonHighlights={toggleColonHighlights}
                    onToggleQuoteHighlights={toggleQuoteHighlights}
                    onSetFontFamily={setFontFamily}
                    onAdjustFontScale={adjustFontScale}
                    onOpenRevisions={() => setRevisionsOpen(true)}
                    onToggleFullscreen={() => setFullscreen((v) => !v)}
                    onArchiveNote={() => void archiveNote(activeNote.id)}
                  />
                </div>
              </header>

              {/* Study Lock Banner */}
              {studyLock && (
                <div className="no-print flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--accent-soft)]/50 px-4 py-1.5 text-[11px] text-[var(--text-heading)]">
                  <span>
                    <strong>Study Lock active:</strong> Tap blurred Cloze terms to reveal · Highlight any text to Ask AI
                  </span>
                  <button
                    type="button"
                    onClick={() => setStudyLock(false)}
                    className="font-semibold text-[var(--accent-strong)] underline cursor-pointer"
                  >
                    Unlock
                  </button>
                </div>
              )}

              {/* Scrollable Note Surface + Optional Fullscreen Outline Rail */}
              <div className="flex min-h-0 flex-1 overflow-hidden">
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <div className="mx-auto w-full max-w-3xl px-5 py-6 sm:px-10">
                    {/* Editable Note Title */}
                    <input
                      type="text"
                      value={activeNote.title}
                      readOnly={studyLock}
                      dir={isRtlTitle ? 'rtl' : 'auto'}
                      onChange={(e) =>
                        void editNote(activeNote.id, { title: e.target.value })
                      }
                      placeholder="Untitled Note"
                      className={`mb-3 w-full bg-transparent text-2xl font-bold tracking-tight text-[var(--text-heading)] outline-none placeholder:text-[var(--text-muted)]/50 sm:text-3xl ${
                        isRtlTitle ? 'font-rtl text-right' : 'font-editorial'
                      }`}
                    />

                    {/* Rich Text Editor (lazy-loaded with instant static preview fallback) */}
                    <Suspense
                      fallback={
                        <div className="folio-editor opacity-90">
                          <div
                            className="ProseMirror"
                            dangerouslySetInnerHTML={{
                              __html: activeNote.content || '<p></p>',
                            }}
                          />
                        </div>
                      }
                    >
                      <RichTextEditor
                        ref={editorRef}
                        noteId={activeNote.id}
                        content={activeNote.content}
                        readOnly={studyLock}
                        fullscreen={fullscreen}
                        appearance={appearance}
                        allNotes={metas}
                        onSave={({ content, plainText }) =>
                          void editNote(
                            activeNote.id,
                            { content, plainText },
                            { saveAutoRevision: true },
                          )
                        }
                        onAskAi={handleAskAi}
                        onOpenWikiLink={handleSelectNote}
                        onHeadingsChange={setHeadings}
                      />
                    </Suspense>

                    {/* Backlinks Section ("Referenced by...") */}
                    {backlinks.length > 0 && (
                      <section className="no-print mt-8 border-t border-[var(--border-subtle)] pt-4">
                        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Referenced by ({backlinks.length})
                        </h4>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {backlinks.map((src) => (
                            <button
                              key={src.id}
                              type="button"
                              onClick={() => handleSelectNote(src.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent-strong)] cursor-pointer"
                            >
                              <ArrowUpRight className="h-3 w-3 text-[var(--accent)]" />
                              {src.title || 'Untitled'}
                            </button>
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                </div>

                {/* Fullscreen Outline Rail */}
                {fullscreen && headings.length > 0 && (
                  <aside className="no-print hidden w-56 shrink-0 overflow-y-auto border-l border-[var(--border-subtle)] bg-[var(--bg-secondary)]/50 p-4 xl:block">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      On This Page
                    </div>
                    <div className="mt-2 space-y-1">
                      {headings.map((h) => (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => editorRef.current?.scrollToPos(h.pos)}
                          style={{ paddingLeft: `${(h.level - 1) * 10}px` }}
                          className="block w-full truncate text-left text-xs text-[var(--text-muted)] hover:text-[var(--accent-strong)] cursor-pointer py-0.5"
                        >
                          {h.text}
                        </button>
                      ))}
                    </div>
                  </aside>
                )}
              </div>

              {/* Minimalist Frosted Note Footer */}
              <footer className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--glass-bg-soft)] px-4 py-1.5 text-[11px] text-[var(--text-muted)] backdrop-blur-md">
                <div className="flex items-center gap-3">
                  <span>{activeNote.wordCount} words</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {activeNote.readingTime} min read ·{' '}
                    {activeNote.readingTime * 3} min study
                  </span>
                  {backlinks.length > 0 && (
                    <span>{backlinks.length} backlinks</span>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <span>Updated {formatRelativeTime(activeNote.updatedAt)}</span>
                  <span className="inline-flex items-center gap-1">
                    {activeNote.synced ? (
                      <>
                        <Cloud className="h-3 w-3 text-emerald-500" />
                        Synced
                      </>
                    ) : (
                      <>
                        <CloudOff className="h-3 w-3 text-amber-500" />
                        Saved locally
                      </>
                    )}
                  </span>
                </div>
              </footer>
            </div>

            {/* Docked Right Split-Pane (Desktop) / Bottom Sheet (Mobile) AI Study Assistant */}
            <Suspense fallback={null}>
              {aiOpen && (
                <StudyAssistant
                  open={aiOpen}
                  noteId={activeNote.id}
                  context={{
                    noteTitle: activeNote.title,
                    folderName: activeFolderName,
                    subject: activeNote.subject,
                    notePlainText: activeNote.plainText,
                    selection: aiSelection,
                  }}
                  initialSelection={aiSelection}
                  onClose={() => setAiOpen(false)}
                  onInsertIntoNote={handleInsertFromAi}
                  onDeckUpdated={() => void refreshDueCards()}
                />
              )}
            </Suspense>
          </div>
        )}
      </main>

      {/* Conflict Copy Toast with Compare Button */}
      {conflicts.length > 0 && !activeConflict && (
        <div className="glass-popover no-print fixed bottom-24 left-4 z-50 flex items-center gap-3 rounded-2xl px-4 py-2.5 text-xs md:bottom-5">
          <GitCompare className="h-4 w-4 text-amber-500" />
          <span className="text-[var(--text-heading)]">
            Conflict copy created for <strong>{conflicts[0].title}</strong>
          </span>
          <button
            type="button"
            onClick={() => setActiveConflict(conflicts[0])}
            className="glass-btn-accent rounded-full px-3 py-1 font-semibold cursor-pointer"
          >
            Compare
          </button>
          <button
            type="button"
            onClick={() => dismissConflict(conflicts[0].id)}
            className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            aria-label="Dismiss conflict notice"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Ephemeral Action Toast */}
      {toastMsg && (
        <div className="glass-popover no-print fixed top-5 left-1/2 z-50 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium text-[var(--text-heading)]">
          <Check className="h-3.5 w-3.5 text-emerald-500" />
          {toastMsg}
        </div>
      )}

      {/* PWA Prompt-based Update Toast */}
      <PWAUpdateToast />

      {/* Lazy-Loaded Modals */}
      <Suspense fallback={null}>
        {searchOpen && (
          <CommandPalette
            open={searchOpen}
            notes={metas}
            theme={appearance.theme}
            onClose={() => setSearchOpen(false)}
            onSelectNote={handleSelectNote}
            onNewNote={() => void handleCreateNote()}
            onToggleTheme={toggleTheme}
            onOpenStudyDeck={() => setStudyDeckOpen(true)}
            onOpenVaultSettings={() => setVaultOpen(true)}
          />
        )}

        {vaultOpen && (
          <VaultBackupModal
            open={vaultOpen}
            userEmail={userEmail}
            onClose={() => setVaultOpen(false)}
            onVaultImported={() => {
              void reloadFolders();
              void reloadNotes().then((all) => rebuildSearchIndex(all));
              void refreshDueCards();
            }}
          />
        )}

        {studyDeckOpen && (
          <StudyDeckModal
            open={studyDeckOpen}
            activeNoteId={activeNoteId}
            onClose={() => setStudyDeckOpen(false)}
            onCardsChanged={() => void refreshDueCards()}
          />
        )}

        {revisionsOpen && activeNote && (
          <RevisionHistoryModal
            open={revisionsOpen}
            noteId={activeNote.id}
            onClose={() => setRevisionsOpen(false)}
            onRestore={handleRestoreRevision}
            onCreateSnapshot={() => snapshotNote(activeNote.id, 'manual')}
          />
        )}

        {activeConflict && (
          <ConflictDiffModal
            conflict={activeConflict}
            onClose={() => {
              dismissConflict(activeConflict.id);
              setActiveConflict(null);
            }}
            onKeepRemote={() => {
              dismissConflict(activeConflict.id);
              setActiveConflict(null);
            }}
            onRestoreLocal={(c) => {
              void editNote(c.originalNoteId, {
                title: c.localTitle,
                content: c.localContent,
              });
              dismissConflict(c.id);
              setActiveConflict(null);
              showToast('Restored local version to original note');
            }}
            onOpenConflictCopy={(conflictNoteId) => {
              handleSelectNote(conflictNoteId);
              dismissConflict(activeConflict.id);
              setActiveConflict(null);
            }}
          />
        )}
      </Suspense>
    </div>
  );
}

export default App;
