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
  Bot,
  Check,
  Clock,
  Cloud,
  CloudOff,
  Eye,
  GitCompare,
  GraduationCap,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  PanelLeftOpen,
  Plus,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { listStudyCards, removeStudentFromAllNotes } from './db/indexedDb';
import type { ConflictNotice, NoteRevision } from './types/note';
import { useAppearance } from './hooks/useAppearance';
import { useNotes } from './hooks/useNotes';
import { useSubjects } from './hooks/useSubjects';
import { useSync } from './hooks/useSync';
import { useBackHandler } from './hooks/useBackHandler';
import { useUserRole } from './hooks/useUserRole';
import { useVoiceCapture } from './hooks/useVoiceCapture';
import { Sidebar, type SidebarFilter } from './components/Sidebar/Sidebar';
import type {
  HeadingItem,
  RichTextEditorHandle,
} from './components/Editor/RichTextEditor';
import { DocumentMenu } from './components/Editor/DocumentMenu';
import { NoteTagsBar } from './components/Editor/NoteTagsBar';
import { SubjectSelector } from './components/Editor/SubjectSelector';
import { StudentAssignmentSelector } from './components/Editor/StudentAssignmentSelector';
import { OutlinePopover } from './components/Editor/OutlinePopover';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RoleGateModal } from './components/Modals/RoleGateModal';
import { SubjectGrid } from './components/Mobile/SubjectGrid';
import { BottomNav, type MobileTab } from './components/Mobile/BottomNav';
import { PWAUpdateToast } from './components/PWAUpdateToast';
import {
  countNotesForStudent,
  isNoteVisibleToStudent,
} from './utils/assignments';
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
const ManageStudentsModal = lazy(() =>
  import('./components/Modals/ManageStudentsModal').then((m) => ({
    default: m.ManageStudentsModal,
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
    setTheme,
    setFontFamily,
    adjustFontScale,
    toggleStudyHighlight,
    toggleColonHighlights,
    toggleQuoteHighlights,
  } = useAppearance();

  const { customSubjects, addSubject, removeSubject, reloadSubjects } =
    useSubjects();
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

  const {
    role,
    isStudent,
    needsRoleSelection,
    students,
    activeStudent,
    hasTeacherPin,
    selectTeacher,
    selectStudent,
    addStudent,
    renameStudent,
    removeStudent,
    reloadStudents,
    setTeacherPin,
    clearTeacherPin,
    verifyTeacherPin,
    switchRole,
  } = useUserRole();

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeFilter, setActiveFilter] = useState<SidebarFilter>(() => {
    const params = new URLSearchParams(window.location.search);
    const view = params.get('view');
    return view === 'archive' || view === 'no-subject' ? view : 'all';
  });
  const [selectedSubject, setSelectedSubject] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('subject') || null;
  });
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<MobileTab>('notes');
  const [mobileEditorOpen, setMobileEditorOpen] = useState(false);

  const [fullscreen, setFullscreen] = useState(false);
  const [headings, setHeadings] = useState<HeadingItem[]>([]);

  // Modals & AI split pane
  const [aiOpen, setAiOpen] = useState(false);
  const [aiSelection, setAiSelection] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const [studentsModalOpen, setStudentsModalOpen] = useState(false);
  const [studyDeckOpen, setStudyDeckOpen] = useState(false);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [activeConflict, setActiveConflict] = useState<ConflictNotice | null>(
    null,
  );
  const [dueCardsCount, setDueCardsCount] = useState(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [pendingVoicePrompt, setPendingVoicePrompt] = useState<{
    id: number;
    text: string;
  } | null>(null);

  const editorRef = useRef<RichTextEditorHandle | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  const {
    recording: voiceRecording,
    transcribing: voiceTranscribing,
    toggleRecording: toggleVoiceAsk,
  } = useVoiceCapture({
    onTranscript: (text) => {
      setPendingVoicePrompt({ id: Date.now(), text });
      setAiOpen(true);
    },
    onError: (msg) => {
      showToast(msg);
    },
  });

  // Strict note visibility: students only see notes explicitly assigned to them
  const visibleNotes = useMemo(() => {
    if (isStudent && activeStudent) {
      return metas.filter(
        (m) => !m.deleted && isNoteVisibleToStudent(m, activeStudent.id),
      );
    }
    return metas;
  }, [metas, isStudent, activeStudent]);

  const visibleNoteIds = useMemo(
    () => new Set(visibleNotes.map((n) => n.id)),
    [visibleNotes],
  );

  const displayedNote = isStudent
    ? activeNote && visibleNoteIds.has(activeNote.id)
      ? activeNote
      : null
    : activeNote;

  const refreshDueCards = useCallback(async () => {
    const all = await listStudyCards();
    const now = Date.now();
    const scoped = isStudent
      ? all.filter((c) => visibleNoteIds.has(c.noteId))
      : all;
    setDueCardsCount(scoped.filter((c) => c.nextReviewAt <= now).length);
  }, [isStudent, visibleNoteIds]);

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

  // URL Deep-Link sync (?subject=<name>&view=<filter>&note=<id>) — wait until initial hydration finishes
  useEffect(() => {
    if (loading) return;
    const url = new URL(window.location.href);
    if (url.pathname === '/share-target') url.pathname = '/';
    url.searchParams.delete('folder');
    if (activeFilter !== 'all') {
      url.searchParams.set('view', activeFilter);
    } else {
      url.searchParams.delete('view');
    }
    if (selectedSubject) {
      url.searchParams.set('subject', selectedSubject);
    } else {
      url.searchParams.delete('subject');
    }
    if (activeNoteId) {
      url.searchParams.set('note', activeNoteId);
    } else {
      url.searchParams.delete('note');
    }
    window.history.replaceState(window.history.state, '', url.toString());
  }, [loading, activeFilter, selectedSubject, activeNoteId]);

  const handleCreateNote = useCallback(async () => {
    if (isStudent) return;
    await addNote({
      subject: selectedSubject,
      ...(selectedStudentId
        ? { noteVisibility: 'selected', assignedStudentIds: [selectedStudentId] }
        : {}),
    });
    if (activeFilter === 'archive' || activeFilter === 'no-subject') {
      setActiveFilter('all');
    }
    setMobileEditorOpen(true);
  }, [isStudent, activeFilter, selectedSubject, selectedStudentId, addNote]);

  const handleRemoveStudent = useCallback(
    (id: string) => {
      removeStudent(id);
      setSelectedStudentId((prev) => (prev === id ? null : prev));
      void removeStudentFromAllNotes(id).then(() => reloadNotes());
    },
    [removeStudent, reloadNotes],
  );

  // Global keyboard shortcuts (Ctrl/Cmd+K, Alt+N, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.altKey && e.key.toLowerCase() === 'n') {
        if (isStudent) return;
        e.preventDefault();
        void handleCreateNote();
      } else if (e.key === 'Escape') {
        if (fullscreen) {
          setFullscreen(false);
          if (isStudent) setMobileEditorOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen, isStudent, handleCreateNote]);

  // Mobile History API back button handler
  // Teachers: AI sheet -> fullscreen -> mobile editor
  // Students: AI sheet -> all notes (skip non-fullscreen note view)
  const backStateRef = useRef({ aiOpen, fullscreen, mobileEditorOpen, isStudent });
  backStateRef.current = { aiOpen, fullscreen, mobileEditorOpen, isStudent };
  const backLayerDepth = isStudent
    ? (mobileEditorOpen || fullscreen ? 1 : 0) + (aiOpen ? 1 : 0)
    : (mobileEditorOpen ? 1 : 0) + (fullscreen ? 1 : 0) + (aiOpen ? 1 : 0);

  useBackHandler(backLayerDepth, () => {
    if (backStateRef.current.aiOpen) {
      backStateRef.current.aiOpen = false;
      setAiOpen(false);
    } else if (
      backStateRef.current.isStudent &&
      (backStateRef.current.fullscreen || backStateRef.current.mobileEditorOpen)
    ) {
      backStateRef.current.fullscreen = false;
      backStateRef.current.mobileEditorOpen = false;
      setFullscreen(false);
      setMobileEditorOpen(false);
    } else if (backStateRef.current.fullscreen) {
      backStateRef.current.fullscreen = false;
      setFullscreen(false);
    } else if (backStateRef.current.mobileEditorOpen) {
      backStateRef.current.mobileEditorOpen = false;
      backStateRef.current.fullscreen = false;
      setFullscreen(false);
      setMobileEditorOpen(false);
    }
  });

  // Never keep fullscreen active when no note is displayed
  useEffect(() => {
    if (!displayedNote && fullscreen) {
      setFullscreen(false);
    }
  }, [displayedNote, fullscreen]);

  // Ensure students never remain viewing a note they aren't allowed to see
  useEffect(() => {
    if (loading || !isStudent) return;
    if (activeNoteId && visibleNotes.some((n) => n.id === activeNoteId)) return;
    setActiveNoteId(visibleNotes[0]?.id ?? null);
  }, [loading, isStudent, activeNoteId, visibleNotes, setActiveNoteId]);

  const studentNoteCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of students) {
      counts[s.id] = countNotesForStudent(metas, s.id).total;
    }
    return counts;
  }, [students, metas]);

  // Derived lists
  const archivedCount = useMemo(
    () => metas.filter((m) => m.deleted).length,
    [metas],
  );

  const allActiveSubjects = useMemo(() => {
    const set = new Set<string>();
    for (const m of visibleNotes) {
      if (!m.deleted && m.subject) set.add(m.subject);
    }
    if (!isStudent) {
      for (const name of customSubjects) {
        if (name.trim()) set.add(name.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [visibleNotes, isStudent, customSubjects]);

  const filteredNotes = useMemo(() => {
    return visibleNotes.filter((m) => {
      if (activeFilter === 'archive') return m.deleted;
      if (m.deleted) return false;
      if (activeFilter === 'no-subject' && m.subject) return false;
      if (selectedSubject && m.subject !== selectedSubject) return false;
      if (
        !isStudent &&
        selectedStudentId &&
        !isNoteVisibleToStudent(m, selectedStudentId)
      ) {
        return false;
      }
      return true;
    });
  }, [visibleNotes, activeFilter, selectedSubject, isStudent, selectedStudentId]);

  // Backlinks: active visible notes whose `links` array references the current note
  const backlinks = useMemo(() => {
    if (!activeNoteId) return [];
    return visibleNotes.filter(
      (m) => !m.deleted && m.id !== activeNoteId && m.links.includes(activeNoteId),
    );
  }, [visibleNotes, activeNoteId]);

  const handleSelectNote = useCallback(
    (id: string) => {
      if (isStudent && !visibleNoteIds.has(id)) return;
      editorRef.current?.flushSave();
      setActiveNoteId(id);
      setMobileEditorOpen(true);
      if (isStudent) {
        setAiOpen(false);
        setFullscreen(true);
      }
    },
    [isStudent, visibleNoteIds, setActiveNoteId],
  );

  const handleExportMarkdown = useCallback(async () => {
    if (!displayedNote) return;
    const { htmlToMarkdown } = await import('./utils/markdown');
    const md = await htmlToMarkdown(displayedNote.content);
    const full = `# ${displayedNote.title || 'Untitled'}\n\n${md}`;
    const blob = new Blob([full], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(displayedNote.title || 'note').replace(/[^a-z0-9-_]+/gi, '_')}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Exported Markdown file');
  }, [displayedNote, showToast]);

  const handleCopyMarkdown = useCallback(async () => {
    if (!displayedNote) return;
    const { htmlToMarkdown } = await import('./utils/markdown');
    const md = await htmlToMarkdown(displayedNote.content);
    const full = `# ${displayedNote.title || 'Untitled'}\n\n${md}`;
    await navigator.clipboard?.writeText(full);
    showToast('Copied Markdown to clipboard');
  }, [displayedNote, showToast]);

  const handleAskAi = useCallback((selected: string) => {
    setAiSelection(selected);
    setAiOpen(true);
  }, []);

  const handleInsertFromAi = useCallback(
    async (html: string) => {
      if (isStudent || !displayedNote) return;
      // Save local revision snapshot before AI insertion
      await snapshotNote(displayedNote.id, 'ai-insert');
      editorRef.current?.insertHtml(html);
      showToast('Inserted AI reply (snapshot saved)');
    },
    [isStudent, displayedNote, snapshotNote, showToast],
  );

  const handleRestoreRevision = useCallback(
    (rev: NoteRevision) => {
      if (isStudent || !displayedNote) return;
      void editNote(displayedNote.id, {
        title: rev.title,
        content: rev.content,
      });
      showToast('Restored revision snapshot');
    },
    [isStudent, displayedNote, editNote, showToast],
  );

  const isRtlTitle = displayedNote ? containsRtlScript(displayedNote.title) : false;

  // Smoothly fade out the persistent pre-React boot splash once notes are ready
  useEffect(() => {
    if (loading) return;
    const splash = document.getElementById('foliopro-boot-splash');
    if (!splash) return;
    let timerId: number | undefined;
    const rafId = window.requestAnimationFrame(() => {
      splash.classList.add('foliopro-splash--hide');
      timerId = window.setTimeout(() => {
        splash.remove();
      }, 360);
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [loading]);

  return (
    <div
      className={`folio-glass-backdrop wco-safe-shell flex h-dvh w-full overflow-hidden text-[var(--text-primary)] ${
        fullscreen ? 'gap-0 p-0' : 'md:gap-2.5 md:p-2.5'
      }`}
    >
      {/* Desktop Sidebar (Collapsible macOS Vibrancy Glass Panel) */}
      {!fullscreen && sidebarOpen && (
        <div className="hidden h-full w-72 shrink-0 md:block lg:w-80">
          <Sidebar
            notes={filteredNotes}
            allActiveSubjects={allActiveSubjects}
            customSubjects={customSubjects}
            activeFilter={activeFilter}
            selectedSubject={selectedSubject}
            selectedStudentId={selectedStudentId}
            students={students}
            activeNoteId={activeNoteId}
            theme={appearance.theme}
            syncStatus={syncStatus}
            dueCardsCount={dueCardsCount}
            archivedCount={archivedCount}
            readOnly={isStudent}
            onSelectFilter={(f) => {
              setActiveFilter(f);
              setSelectedSubject(null);
            }}
            onSelectSubject={(subj) => {
              setActiveFilter('all');
              setSelectedSubject(subj);
            }}
            onSelectStudentFilter={setSelectedStudentId}
            onOpenStudentsManager={() => setStudentsModalOpen(true)}
            onSelectNote={handleSelectNote}
            onNewNote={() => void handleCreateNote()}
            onCreateSubject={(name) => {
              const created = addSubject(name);
              if (created) {
                setActiveFilter('all');
                setSelectedSubject(created);
              }
            }}
            onDeleteCustomSubject={(name) => {
              removeSubject(name);
              if (selectedSubject?.toLowerCase() === name.toLowerCase()) {
                setSelectedSubject(null);
              }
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

      {/* Mobile List / Subject Grid View (when editor is not stacked on top) */}
      {!mobileEditorOpen && (
        <div className="flex h-full w-full flex-col md:hidden">
          {mobileTab === 'notes' ? (
            <Sidebar
              notes={filteredNotes}
              allActiveSubjects={allActiveSubjects}
              customSubjects={customSubjects}
              activeFilter={activeFilter}
              selectedSubject={selectedSubject}
              selectedStudentId={selectedStudentId}
              students={students}
              activeNoteId={activeNoteId}
              theme={appearance.theme}
              syncStatus={syncStatus}
              dueCardsCount={dueCardsCount}
              archivedCount={archivedCount}
              readOnly={isStudent}
              onSelectFilter={(f) => {
                setActiveFilter(f);
                setSelectedSubject(null);
              }}
              onSelectSubject={(subj) => {
                setActiveFilter('all');
                setSelectedSubject(subj);
              }}
              onSelectStudentFilter={setSelectedStudentId}
              onOpenStudentsManager={() => setStudentsModalOpen(true)}
              onSelectNote={handleSelectNote}
              onNewNote={() => void handleCreateNote()}
              onCreateSubject={(name) => {
                const created = addSubject(name);
                if (created) {
                  setActiveFilter('all');
                  setSelectedSubject(created);
                }
              }}
              onDeleteCustomSubject={(name) => {
                removeSubject(name);
                if (selectedSubject?.toLowerCase() === name.toLowerCase()) {
                  setSelectedSubject(null);
                }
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
            />
          ) : (
            <SubjectGrid
              subjects={allActiveSubjects}
              customSubjects={customSubjects}
              notes={visibleNotes}
              readOnly={isStudent}
              onSelectAll={() => {
                setActiveFilter('all');
                setSelectedSubject(null);
                setMobileTab('notes');
              }}
              onSelectNoSubject={() => {
                setActiveFilter('no-subject');
                setSelectedSubject(null);
                setMobileTab('notes');
              }}
              onSelectArchive={() => {
                setActiveFilter('archive');
                setSelectedSubject(null);
                setMobileTab('notes');
              }}
              onSelectSubject={(subj) => {
                addSubject(subj);
                setActiveFilter('all');
                setSelectedSubject(subj);
                setMobileTab('notes');
              }}
              onCreateSubject={(name) => {
                const created = addSubject(name);
                if (created) {
                  setActiveFilter('all');
                  setSelectedSubject(created);
                }
              }}
              onDeleteCustomSubject={(name) => {
                removeSubject(name);
                if (selectedSubject?.toLowerCase() === name.toLowerCase()) {
                  setSelectedSubject(null);
                }
              }}
            />
          )}
          <BottomNav
            activeTab={mobileTab}
            readOnly={isStudent}
            onSelectTab={setMobileTab}
            onNewNote={() => void handleCreateNote()}
            onOpenSettings={() => setVaultOpen(true)}
          />
        </div>
      )}

      {/* Main Editor + Docked AI Split Pane */}
      <main
        className={`folio-print-container min-w-0 flex-1 flex-col md:gap-2.5 ${
          mobileEditorOpen ? 'flex' : 'hidden md:flex'
        }`}
      >
        {loading ? null : !displayedNote ? (
          <div className="glass-panel glass-shell-panel flex flex-1 flex-col items-center justify-center p-8 text-center md:rounded-2xl">
            <h2 className="font-editorial text-2xl font-bold text-[var(--text-heading)]">
              {isStudent
                ? activeStudent
                  ? `No notes for ${activeStudent.name} yet`
                  : 'No study notes yet'
                : 'Ready for calm, focused study'}
            </h2>
            <p className="mt-2 max-w-sm text-sm text-[var(--text-muted)]">
              {isStudent
                ? 'Your teacher has not assigned any notes to you yet. Check back soon!'
                : 'Create your first note with LaTeX math, Cloze recall blanks, Urdu/Arabic RTL isolation, and a side-by-side AI tutor.'}
            </p>
            {!isStudent && (
              <button
                type="button"
                onClick={() => void handleCreateNote()}
                className="glass-btn-accent mt-5 inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-semibold cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                New Study Note
              </button>
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 overflow-hidden md:gap-2.5">
            {/* Editor Frosted Glass Sheet */}
            <div
              className={`glass-panel glass-shell-panel relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${
                fullscreen ? 'is-fullscreen' : 'md:rounded-2xl'
              }`}
            >
              {/* Editor Header */}
              {!fullscreen && (
                <header className="no-print relative z-30 flex flex-col gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--glass-bg-soft)] px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur-xl md:flex-row md:items-center md:justify-between md:gap-2 md:px-5 md:py-2">
                  {/* Action Bar Wrapper (Top row on mobile with centered controls, right side on desktop) */}
                  <div className="order-1 grid grid-cols-[2.25rem_1fr_2.25rem] items-center gap-1.5 md:order-2 md:flex md:shrink-0 md:items-center md:gap-1.5">
                    {/* Mobile Back Button */}
                    <div className="flex items-center justify-start md:hidden">
                      <button
                        type="button"
                        onClick={() => {
                          setFullscreen(false);
                          setMobileEditorOpen(false);
                        }}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                        aria-label="Back to notes"
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Center Action Controls: Fullscreen, Outline, Docked AI Trigger */}
                    <div className="flex items-center justify-center gap-2 md:gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAiOpen(false);
                          setFullscreen(true);
                        }}
                        className="glass-btn-accent inline-flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full text-xs font-semibold shadow-sm transition-all hover:brightness-105 cursor-pointer sm:w-auto sm:px-3.5"
                        title="Enter fullscreen reading mode (hides all editing tools)"
                        aria-label="Fullscreen"
                      >
                        <Maximize2 className="h-4 w-4 text-white" strokeWidth={2.25} />
                        <span className="hidden sm:inline">Fullscreen</span>
                      </button>

                      <OutlinePopover
                        headings={headings}
                        onJump={(pos) => editorRef.current?.scrollToPos(pos)}
                      />

                      <button
                        type="button"
                        onClick={() => setAiOpen((v) => !v)}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer sm:w-auto sm:px-3 ${
                          aiOpen
                            ? 'glass-btn-accent'
                            : 'glass-pill text-[var(--text-heading)]'
                        }`}
                        title="Toggle AI Study Assistant split-pane"
                        aria-label="AI Tutor"
                        aria-pressed={aiOpen}
                      >
                        <Sparkles
                          className={`h-3.5 w-3.5 ${aiOpen ? 'text-white' : 'text-[var(--accent)]'}`}
                        />
                        <span className="hidden sm:inline">AI Tutor</span>
                      </button>
                    </div>

                    {/* Document Menu (Right-aligned) */}
                    <div className="flex items-center justify-end">
                      <DocumentMenu
                        appearance={appearance}
                        fullscreen={fullscreen}
                        readOnly={isStudent}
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
                        onToggleFullscreen={() => {
                          if (!fullscreen) {
                            setAiOpen(false);
                            setFullscreen(true);
                          } else {
                            setFullscreen(false);
                          }
                        }}
                        onArchiveNote={() => void archiveNote(displayedNote.id)}
                      />
                    </div>
                  </div>

                  {/* Metadata Bar Wrapper (Centered sub-row on mobile, left side on desktop) */}
                  <div className="order-2 flex min-w-0 flex-wrap items-center justify-center gap-1.5 border-t border-[var(--border-subtle)]/50 pt-1.5 md:order-1 md:flex-nowrap md:justify-start md:gap-2 md:border-t-0 md:pt-0">
                    {/* Desktop Expand Sidebar */}
                    {!sidebarOpen && (
                      <button
                        type="button"
                        onClick={() => setSidebarOpen(true)}
                        className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] md:inline-flex cursor-pointer"
                        title="Show sidebar"
                        aria-label="Show sidebar"
                      >
                        <PanelLeftOpen className="h-4 w-4" />
                      </button>
                    )}

                    {/* Subject Selector Pill */}
                    {isStudent ? (
                      displayedNote.subject && (
                        <span className="glass-pill inline-flex h-7 items-center rounded-full px-3 text-[11px] font-medium text-[var(--text-primary)]">
                          {displayedNote.subject}
                        </span>
                      )
                    ) : (
                      <SubjectSelector
                        value={displayedNote.subject}
                        customSubjects={customSubjects}
                        onChange={(subject) =>
                          void editNote(displayedNote.id, { subject })
                        }
                        onAddCustomSubject={(name) => {
                          addSubject(name);
                        }}
                      />
                    )}

                    {/* Student Assignment Selector (teacher only) */}
                    {!isStudent && (
                      <StudentAssignmentSelector
                        noteVisibility={displayedNote.noteVisibility}
                        assignedStudentIds={displayedNote.assignedStudentIds}
                        students={students}
                        onChange={(patch) =>
                          void editNote(displayedNote.id, patch)
                        }
                        onAddStudent={addStudent}
                      />
                    )}

                    {/* Student View-Only Badge */}
                    {isStudent && activeStudent && (
                      <button
                        type="button"
                        onClick={() => setVaultOpen(true)}
                        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--accent-soft)]/70 px-2.5 text-[11px] font-medium text-[var(--accent-strong)] hover:border-[var(--accent)] cursor-pointer"
                        title="Viewing as student (read-only). Click to open Settings or switch role."
                      >
                        <GraduationCap className="h-3.5 w-3.5 shrink-0" />
                        <span className="max-w-[110px] truncate">{activeStudent.name}</span>
                        <span className="hidden items-center gap-0.5 border-l border-[var(--accent)]/25 pl-1.5 text-[10px] opacity-85 sm:inline-flex">
                          <Eye className="h-2.5 w-2.5" />
                          View only
                        </span>
                      </button>
                    )}
                  </div>
                </header>
              )}

              {/* Scrollable Note Surface + Optional Fullscreen Outline Rail */}
              <div className="flex min-h-0 flex-1 overflow-hidden">
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <div
                    className={`mx-auto w-full max-w-3xl px-5 sm:px-10 ${
                      fullscreen
                        ? 'pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]'
                        : 'py-6'
                    }`}
                  >
                    {/* Note Title (h1 in read-only modes so mobile OS never shows Copy/Select All) */}
                    {fullscreen || isStudent ? (
                      <h1
                        dir={isRtlTitle ? 'rtl' : 'auto'}
                        onContextMenu={(e) => e.preventDefault()}
                        style={{
                          WebkitTouchCallout: 'none',
                          WebkitUserSelect: 'none',
                        }}
                        className={`mb-3 w-full select-none text-2xl font-bold tracking-tight text-[var(--text-heading)] sm:text-3xl ${
                          isRtlTitle ? 'font-rtl text-right' : 'font-editorial'
                        }`}
                      >
                        {displayedNote.title || 'Untitled Note'}
                      </h1>
                    ) : (
                      <input
                        type="text"
                        value={displayedNote.title}
                        dir={isRtlTitle ? 'rtl' : 'auto'}
                        onChange={(e) =>
                          void editNote(displayedNote.id, { title: e.target.value })
                        }
                        placeholder="Untitled Note"
                        className={`mb-3 w-full bg-transparent text-2xl font-bold tracking-tight text-[var(--text-heading)] outline-none placeholder:text-[var(--text-muted)]/50 sm:text-3xl ${
                          isRtlTitle ? 'font-rtl text-right' : 'font-editorial'
                        }`}
                      />
                    )}

                    {/* Note Tags Bar */}
                    {!fullscreen && (
                      <NoteTagsBar
                        tags={displayedNote.tags}
                        readOnly={isStudent}
                        onChange={(tags) =>
                          void editNote(displayedNote.id, { tags })
                        }
                      />
                    )}

                    {/* Rich Text Editor (lazy-loaded with safe plain-text preview fallback) */}
                    <ErrorBoundary compact>
                      <Suspense
                        fallback={
                          <div
                            className={`folio-editor opacity-90 ${
                              fullscreen || isStudent ? 'study-lock-active select-none' : ''
                            }`}
                          >
                            <div className="ProseMirror whitespace-pre-wrap">
                              {displayedNote.plainText || ''}
                            </div>
                          </div>
                        }
                      >
                        <RichTextEditor
                          ref={editorRef}
                          noteId={displayedNote.id}
                          content={displayedNote.content}
                          readOnly={fullscreen || isStudent}
                          fullscreen={fullscreen}
                          appearance={appearance}
                          allNotes={visibleNotes}
                          onSave={({ content, plainText }) =>
                            void editNote(
                              displayedNote.id,
                              { content, plainText },
                              { saveAutoRevision: true },
                            )
                          }
                          onAskAi={handleAskAi}
                          onOpenWikiLink={handleSelectNote}
                          onHeadingsChange={setHeadings}
                        />
                      </Suspense>
                    </ErrorBoundary>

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
              {!fullscreen && (
                <footer className="no-print pb-safe flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--glass-bg-soft)] px-4 py-1.5 text-[11px] text-[var(--text-muted)] backdrop-blur-md">
                  <div className="flex items-center gap-3">
                    <span>{displayedNote.wordCount} words</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {displayedNote.readingTime} min read ·{' '}
                      {displayedNote.readingTime * 3} min study
                    </span>
                    {backlinks.length > 0 && (
                      <span>{backlinks.length} backlinks</span>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <span>Updated {formatRelativeTime(displayedNote.updatedAt)}</span>
                    <span className="inline-flex items-center gap-1">
                      {displayedNote.synced ? (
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
              )}
              {/* Floating AI Helper Button (round robotic icon at bottom-left) */}
              {(fullscreen || isStudent) && (
                <button
                  type="button"
                  onClick={() => setAiOpen((v) => !v)}
                  className={`no-print absolute left-5 bottom-5 z-30 h-12 w-12 items-center justify-center rounded-full shadow-md transition-all cursor-pointer ${
                    aiOpen
                      ? 'glass-btn-accent text-white'
                      : 'glass-popover text-[var(--accent)] hover:scale-105 hover:bg-[var(--bg-hover)]'
                  } ${aiOpen ? 'hidden md:inline-flex' : 'inline-flex'}`}
                  title="AI Helper"
                  aria-label="AI Helper"
                  aria-pressed={aiOpen}
                >
                  <Bot className="h-6 w-6" strokeWidth={2} />
                </button>
              )}

              {/* Floating Voice-Ask Mic Button (bottom-right) */}
              {(fullscreen || isStudent) && (
                <button
                  type="button"
                  onClick={() => void toggleVoiceAsk()}
                  disabled={voiceTranscribing}
                  className={`no-print absolute bottom-5 z-30 h-12 w-12 items-center justify-center rounded-full shadow-md transition-all cursor-pointer disabled:opacity-75 ${
                    isStudent ? 'right-5' : 'right-[4.5rem]'
                  } ${
                    voiceRecording
                      ? 'bg-rose-500 text-white animate-pulse'
                      : 'glass-popover text-[var(--accent)] hover:scale-105 hover:bg-[var(--bg-hover)]'
                  } ${aiOpen ? 'hidden md:inline-flex' : 'inline-flex'}`}
                  title={
                    voiceTranscribing
                      ? 'Transcribing your question…'
                      : voiceRecording
                        ? 'Stop recording and ask AI'
                        : 'Speak a question to AI'
                  }
                  aria-label={
                    voiceTranscribing
                      ? 'Transcribing your question'
                      : voiceRecording
                        ? 'Stop recording and ask AI'
                        : 'Speak a question to AI'
                  }
                  aria-pressed={voiceRecording}
                >
                  {voiceTranscribing ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : voiceRecording ? (
                    <Square className="h-4 w-4 fill-current" />
                  ) : (
                    <Mic className="h-5 w-5" strokeWidth={2.1} />
                  )}
                </button>
              )}

              {/* Floating Exit Fullscreen Button scoped to editor sheet (teachers only) */}
              {fullscreen && !isStudent && (
                <button
                  type="button"
                  onClick={() => setFullscreen(false)}
                  className={`glass-popover no-print absolute right-5 bottom-5 z-30 h-11 w-11 items-center justify-center rounded-full text-[var(--text-heading)] hover:bg-[var(--bg-hover)] transition-all cursor-pointer ${
                    aiOpen ? 'hidden md:inline-flex' : 'inline-flex'
                  }`}
                  title="Exit fullscreen (Esc)"
                  aria-label="Exit fullscreen"
                >
                  <Minimize2 className="h-5 w-5 text-[var(--accent)]" strokeWidth={2.25} />
                </button>
              )}
            </div>

            {/* Docked Right Split-Pane (Desktop) / Bottom Sheet (Mobile) AI Study Assistant */}
            <Suspense fallback={null}>
              {aiOpen && (
                <StudyAssistant
                  open={aiOpen}
                  noteId={displayedNote.id}
                  readOnly={isStudent}
                  autoPrompt={pendingVoicePrompt}
                  onAutoPromptConsumed={() => setPendingVoicePrompt(null)}
                  context={{
                    noteTitle: displayedNote.title,
                    subject: displayedNote.subject,
                    notePlainText: displayedNote.plainText,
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
        <div className="glass-popover no-print fixed inset-x-3 bottom-24 z-50 flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs md:inset-x-auto md:bottom-5 md:left-4">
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
        <div className="glass-popover no-print fixed bottom-24 left-1/2 z-50 max-w-[calc(100vw-2rem)] -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium text-[var(--text-heading)] md:bottom-12">
          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
          <span className="truncate">{toastMsg}</span>
        </div>
      )}

      {/* PWA Prompt-based Update Toast */}
      <PWAUpdateToast />

      {/* Lazy-Loaded Modals */}
      <Suspense fallback={null}>
        {searchOpen && (
          <CommandPalette
            open={searchOpen}
            notes={visibleNotes}
            theme={appearance.theme}
            readOnly={isStudent}
            onClose={() => setSearchOpen(false)}
            onSelectNote={handleSelectNote}
            onNewNote={() => void handleCreateNote()}
            onToggleTheme={toggleTheme}
            onOpenStudyDeck={() => setStudyDeckOpen(true)}
            onOpenVaultSettings={() => setVaultOpen(true)}
          />
        )}

        {studentsModalOpen && !isStudent && (
          <ManageStudentsModal
            open={studentsModalOpen}
            students={students}
            notes={metas}
            selectedStudentId={selectedStudentId}
            onAddStudent={addStudent}
            onRenameStudent={renameStudent}
            onRemoveStudent={handleRemoveStudent}
            onFilterByStudent={setSelectedStudentId}
            onClose={() => setStudentsModalOpen(false)}
          />
        )}

        {vaultOpen && (
          <VaultBackupModal
            open={vaultOpen}
            userEmail={userEmail}
            role={role}
            activeStudent={activeStudent}
            students={students}
            allowedNoteIds={isStudent ? visibleNoteIds : undefined}
            hasTeacherPin={hasTeacherPin}
            onSetTeacherPin={setTeacherPin}
            onClearTeacherPin={clearTeacherPin}
            onVerifyTeacherPin={verifyTeacherPin}
            theme={appearance.theme}
            fontFamily={appearance.fontFamily}
            fontScale={appearance.fontScale}
            studyHighlightTheme={appearance.studyHighlightTheme}
            onSetTheme={setTheme}
            onSetFontFamily={setFontFamily}
            onAdjustFontScale={adjustFontScale}
            onToggleStudyHighlight={toggleStudyHighlight}
            onAddStudent={addStudent}
            onRenameStudent={renameStudent}
            onRemoveStudent={handleRemoveStudent}
            onSelectTeacher={() => {
              setFullscreen(false);
              setActiveFilter('all');
              setSelectedStudentId(null);
              setMobileEditorOpen(false);
              selectTeacher();
              showToast('Signed in as Teacher');
            }}
            onSelectStudent={(id) => {
              setFullscreen(false);
              setActiveFilter('all');
              setSelectedStudentId(null);
              setMobileEditorOpen(false);
              selectStudent(id);
              const student = students.find((s) => s.id === id);
              if (student) showToast(`Viewing as ${student.name} (read-only)`);
            }}
            onSwitchRole={() => {
              setFullscreen(false);
              setActiveFilter('all');
              setSelectedStudentId(null);
              setMobileEditorOpen(false);
              switchRole();
            }}
            onClose={() => setVaultOpen(false)}
            onVaultImported={() => {
              reloadStudents();
              reloadSubjects();
              void reloadNotes().then((all) => rebuildSearchIndex(all));
              void refreshDueCards();
            }}
          />
        )}

        {studyDeckOpen && (
          <StudyDeckModal
            open={studyDeckOpen}
            activeNoteId={displayedNote?.id ?? null}
            allowedNoteIds={isStudent ? visibleNoteIds : undefined}
            readOnly={isStudent}
            onClose={() => setStudyDeckOpen(false)}
            onCardsChanged={() => void refreshDueCards()}
          />
        )}

        {revisionsOpen && displayedNote && (
          <RevisionHistoryModal
            open={revisionsOpen}
            noteId={displayedNote.id}
            onClose={() => setRevisionsOpen(false)}
            onRestore={handleRestoreRevision}
            onCreateSnapshot={() => snapshotNote(displayedNote.id, 'manual')}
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

      {/* Startup Teacher / Student Role Picker */}
      <RoleGateModal
        open={needsRoleSelection}
        students={students}
        studentNoteCounts={studentNoteCounts}
        hasTeacherPin={hasTeacherPin}
        onVerifyTeacherPin={verifyTeacherPin}
        onSelectTeacher={() => {
          selectTeacher();
          showToast('Signed in as Teacher');
        }}
        onSelectStudent={(id) => {
          setActiveFilter('all');
          setSelectedStudentId(null);
          selectStudent(id);
          const student = students.find((s) => s.id === id);
          if (student) showToast(`Viewing as ${student.name} (read-only)`);
        }}
      />
    </div>
  );
}

export default App;
