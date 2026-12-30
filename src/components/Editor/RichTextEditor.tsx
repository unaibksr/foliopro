import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { Color, FontFamily, TextStyle } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import Link from '@tiptap/extension-link';
import Underline from '@tiptap/extension-underline';
import Placeholder from '@tiptap/extension-placeholder';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Code,
  EyeOff,
  Link2,
  Sparkles,
  Strikethrough,
} from 'lucide-react';
import type {
  AppearancePreferences,
  BlockDirection,
  NoteMeta,
} from '../../types/note';
import { processAndStoreImage } from '../../services/imageService';
import { markdownToHtml } from '../../utils/markdown';
import { curatedLowlight } from './extensions/curatedLowlight';
import { MathBlock, MathInline, type MathEditPayload } from './extensions/MathExtension';
import { ClozeExtension } from './extensions/ClozeExtension';
import { WikiLinkExtension } from './extensions/WikiLinkExtension';
import { ResizableImage } from './extensions/ResizableImage';
import { BlockDirectionExtension } from './extensions/BlockDirectionExtension';
import { MobileMarkdownPaste } from './extensions/MobileMarkdownPaste';
import {
  SMART_DECORATIONS_KEY,
  SmartDecorations,
} from './extensions/SmartDecorations';
import { useReadingSelection, type CaretPoint } from '../../hooks/useReadingSelection';
import { EditorToolbar } from './EditorToolbar';
import { SlashCommandMenu } from './SlashCommandMenu';
import { MathLinkDialog, type DialogMode } from './MathLinkDialog';

export interface HeadingItem {
  id: string;
  level: 1 | 2 | 3;
  text: string;
  pos: number;
}

export interface RichTextEditorHandle {
  insertHtml: (html: string) => void;
  renderMarkdownInPlace: () => Promise<void>;
  scrollToPos: (pos: number) => void;
  getHeadings: () => HeadingItem[];
  flushSave: () => void;
}

interface RichTextEditorProps {
  noteId: string;
  content: string;
  readOnly: boolean;
  fullscreen: boolean;
  appearance: AppearancePreferences;
  allNotes: NoteMeta[];
  onSave: (payload: { content: string; plainText: string }) => void;
  onAskAi: (selectedText: string) => void;
  onOpenWikiLink: (noteId: string) => void;
  onHeadingsChange?: (headings: HeadingItem[]) => void;
}

const SAVE_DEBOUNCE_MS = 450;
const REMOTE_DEFER_WINDOW_MS = 1500;

const TEXT_COLORS = [
  { label: 'Default', value: '' },
  { label: 'Amber', value: '#B46E1E' },
  { label: 'Rose', value: '#E11D48' },
  { label: 'Blue', value: '#2563EB' },
  { label: 'Emerald', value: '#059669' },
  { label: 'Purple', value: '#7C3AED' },
];

export const RichTextEditor = forwardRef<
  RichTextEditorHandle,
  RichTextEditorProps
>(function RichTextEditor(
  {
    noteId,
    content,
    readOnly,
    fullscreen,
    appearance,
    allNotes,
    onSave,
    onAskAi,
    onOpenWikiLink,
    onHeadingsChange,
  },
  ref,
) {
  const fullscreenRef = useRef(fullscreen);
  fullscreenRef.current = fullscreen;

  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;

  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  const onOpenWikiLinkRef = useRef(onOpenWikiLink);
  onOpenWikiLinkRef.current = onOpenWikiLink;

  const lastTypedAtRef = useRef(0);
  const saveTimerRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  const lastEmittedHtmlRef = useRef(content);

  const [dialogMode, setDialogMode] = useState<DialogMode | null>(null);
  const [slashState, setSlashState] = useState<{
    query: string;
    from: number;
    to: number;
    pos: { top: number; left: number };
  } | null>(null);
  const [wikiState, setWikiState] = useState<{
    query: string;
    from: number;
    to: number;
    pos: { top: number; left: number };
  } | null>(null);
  const editorSurfaceRef = useRef<HTMLDivElement | null>(null);

  const handleEditMath = useCallback((payload: MathEditPayload) => {
    setDialogMode({
      kind: 'math',
      latex: payload.latex,
      displayMode: payload.displayMode,
      isEditing: true,
      pos: payload.pos,
    });
  }, []);

  const editorRef = useRef<Editor | null>(null);
  const programmaticUpdateRef = useRef(false);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        link: false,
        underline: false,
      }),
      CodeBlockLowlight.configure({
        lowlight: curatedLowlight,
      }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem.configure({ nested: true }),
      TextStyle,
      Color,
      FontFamily,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Underline,
      Link.configure({
        openOnClick: true,
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      }),
      Placeholder.configure({
        placeholder:
          'Start writing your study notes… Type / for equations, cloze blanks, tables, or [[ to link notes.',
      }),
      ResizableImage.configure({
        isFullscreen: () => fullscreenRef.current,
      }),
      MathInline.configure({ onEditMath: handleEditMath }),
      MathBlock.configure({ onEditMath: handleEditMath }),
      ClozeExtension,
      WikiLinkExtension.configure({
        onOpenNote: (id) => onOpenWikiLinkRef.current(id),
      }),
      BlockDirectionExtension,
      SmartDecorations.configure({
        colonHighlights: appearance.colonHighlights,
        quoteHighlights: appearance.quoteHighlights,
      }),
      MobileMarkdownPaste.configure({
        isProgrammaticUpdate: () => programmaticUpdateRef.current,
      }),
    ],
    content,
    editable: !readOnly,
    editorProps: {
      handlePaste(view, event) {
        if (!view.editable) return false;
        const files = event.clipboardData?.files;
        if (files && files.length > 0) {
          const imgFile = Array.from(files).find((f) =>
            f.type.startsWith('image/'),
          );
          if (imgFile) {
            event.preventDefault();
            void processAndStoreImage(imgFile, noteIdRef.current).then((src) => {
              editorRef.current?.chain().focus().setImage({ src }).run();
            });
            return true;
          }
        }
        return false;
      },
      handleDrop(view, event) {
        if (!view.editable) return false;
        const files = event.dataTransfer?.files;
        if (files && files.length > 0) {
          const imgFile = Array.from(files).find((f) =>
            f.type.startsWith('image/'),
          );
          if (imgFile) {
            event.preventDefault();
            void processAndStoreImage(imgFile, noteIdRef.current).then((src) => {
              editorRef.current?.chain().focus().setImage({ src }).run();
            });
            return true;
          }
        }
        return false;
      },
    },
    onUpdate({ editor: ed }) {
      lastTypedAtRef.current = Date.now();
      dirtyRef.current = true;

      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        flushSaveInternal(ed);
      }, SAVE_DEBOUNCE_MS);

      detectTriggers(ed);
      emitHeadings(ed);
    },
    onSelectionUpdate({ editor: ed }) {
      detectTriggers(ed);
    },
  });
  editorRef.current = editor;

  const flushSaveInternal = useCallback((ed: typeof editor) => {
    if (!ed || !dirtyRef.current) return;
    dirtyRef.current = false;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const html = ed.getHTML();
    const plainText = ed.state.doc.textBetween(
      0,
      ed.state.doc.content.size,
      '\n',
      ' ',
    );
    lastEmittedHtmlRef.current = html;
    onSaveRef.current({ content: html, plainText });
  }, []);

  const emitHeadings = useCallback(
    (ed: typeof editor) => {
      if (!ed || !onHeadingsChange) return;
      const list: HeadingItem[] = [];
      ed.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading') {
          const level = Number(node.attrs.level) as 1 | 2 | 3;
          if (level >= 1 && level <= 3) {
            const text = node.textContent.trim();
            if (text) {
              list.push({ id: `h-${pos}`, level, text, pos });
            }
          }
        }
      });
      onHeadingsChange(list);
    },
    [onHeadingsChange],
  );

  // Detect `/` slash menu and `[[` wiki-link menu triggers
  const detectTriggers = useCallback((ed: typeof editor) => {
    if (!ed || !ed.isEditable) {
      setSlashState(null);
      setWikiState(null);
      return;
    }
    const { selection } = ed.state;
    if (!selection.empty) {
      setSlashState(null);
      setWikiState(null);
      return;
    }
    const $from = selection.$from;
    const textBefore = $from.parent.textBetween(
      0,
      $from.parentOffset,
      undefined,
      '\ufffc',
    );
    const parentStart = $from.pos - $from.parentOffset;

    const coords = ed.view.coordsAtPos($from.pos);

    const wikiMatch = /\[\[([^\]]{0,40})$/.exec(textBefore);
    if (wikiMatch) {
      setSlashState(null);
      setWikiState({
        query: wikiMatch[1],
        from: parentStart + wikiMatch.index,
        to: $from.pos,
        pos: { top: coords.bottom + 6, left: coords.left },
      });
      return;
    }
    setWikiState(null);

    const slashMatch = /(?:^|\s)\/([a-zA-Z0-9-]{0,20})$/.exec(textBefore);
    if (slashMatch) {
      const slashStart =
        parentStart +
        slashMatch.index +
        (slashMatch[0].startsWith(' ') ? 1 : 0);
      setSlashState({
        query: slashMatch[1],
        from: slashStart,
        to: $from.pos,
        pos: { top: coords.bottom + 6, left: coords.left },
      });
      return;
    }
    setSlashState(null);
  }, []);

  // Sync readOnly state
  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
    if (readOnly) {
      setSlashState(null);
      setWikiState(null);
    }
  }, [editor, readOnly]);

  // Sync SmartDecorations toggles without recreating editor
  useEffect(() => {
    if (!editor) return;
    const tr = editor.state.tr.setMeta(SMART_DECORATIONS_KEY, {
      colonHighlights: appearance.colonHighlights,
      quoteHighlights: appearance.quoteHighlights,
    });
    editor.view.dispatch(tr);
  }, [editor, appearance.colonHighlights, appearance.quoteHighlights]);

  // Sync incoming note switches or remote updates (deferring remote if user typed within 1.5s while focused)
  const prevNoteIdRef = useRef(noteId);
  useEffect(() => {
    if (!editor) return;

    const switchedNote = prevNoteIdRef.current !== noteId;
    if (switchedNote) {
      prevNoteIdRef.current = noteId;
      dirtyRef.current = false;
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      lastEmittedHtmlRef.current = content;
      programmaticUpdateRef.current = true;
      try {
        editor.commands.setContent(content || '<p></p>', { emitUpdate: false });
      } finally {
        programmaticUpdateRef.current = false;
      }
      emitHeadings(editor);
      return;
    }

    if (content !== lastEmittedHtmlRef.current && content !== editor.getHTML()) {
      const recentlyTyped =
        editor.isFocused && Date.now() - lastTypedAtRef.current < REMOTE_DEFER_WINDOW_MS;
      if (recentlyTyped) {
        const deferTimer = window.setTimeout(() => {
          if (!dirtyRef.current && content !== editor.getHTML()) {
            lastEmittedHtmlRef.current = content;
            programmaticUpdateRef.current = true;
            try {
              editor.commands.setContent(content || '<p></p>', { emitUpdate: false });
            } finally {
              programmaticUpdateRef.current = false;
            }
            emitHeadings(editor);
          }
        }, REMOTE_DEFER_WINDOW_MS);
        return () => window.clearTimeout(deferTimer);
      }
      lastEmittedHtmlRef.current = content;
      programmaticUpdateRef.current = true;
      try {
        editor.commands.setContent(content || '<p></p>', { emitUpdate: false });
      } finally {
        programmaticUpdateRef.current = false;
      }
      emitHeadings(editor);
    }
  }, [editor, noteId, content, emitHeadings]);

  // Flush save immediately on blur, visibilitychange, and pagehide
  useEffect(() => {
    if (!editor) return;
    const handleBlur = () => flushSaveInternal(editor);
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushSaveInternal(editor);
    };
    const handlePageHide = () => flushSaveInternal(editor);

    editor.on('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      editor.off('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      flushSaveInternal(editor);
    };
  }, [editor, flushSaveInternal]);

  // Custom reading-mode selection (blocks native Copy / Select All; Ask AI only)
  const fallbackResolver = useCallback(
    (clientX: number, clientY: number): CaretPoint | null => {
      if (!editor) return null;
      const coords = editor.view.posAtCoords({ left: clientX, top: clientY });
      if (!coords) return null;
      try {
        const dom = editor.view.domAtPos(coords.pos);
        if (dom.node.nodeType === Node.TEXT_NODE) {
          return { node: dom.node as Text, offset: dom.offset };
        }
        const walker = document.createTreeWalker(dom.node, NodeFilter.SHOW_TEXT);
        const firstText = walker.nextNode();
        if (firstText) {
          return { node: firstText as Text, offset: 0 };
        }
      } catch {
        return null;
      }
      return null;
    },
    [editor],
  );

  const {
    selection: readingSelection,
    clearSelection: clearReadingSelection,
    startHandleDrag,
  } = useReadingSelection({
    containerRef: editorSurfaceRef,
    enabled: readOnly,
    resetKey: `${noteId}:${readOnly ? 1 : 0}`,
    fallbackResolver,
  });

  useImperativeHandle(
    ref,
    () => ({
      insertHtml(html: string) {
        if (!editor) return;
        programmaticUpdateRef.current = true;
        try {
          editor.chain().focus('end').insertContent(html).run();
        } finally {
          programmaticUpdateRef.current = false;
        }
        dirtyRef.current = true;
        flushSaveInternal(editor);
      },
      async renderMarkdownInPlace() {
        if (!editor) return;
        const plain = editor.state.doc.textBetween(
          0,
          editor.state.doc.content.size,
          '\n',
          ' ',
        );
        const converted = await markdownToHtml(plain, { forEditor: true });
        if (converted) {
          programmaticUpdateRef.current = true;
          try {
            editor.commands.setContent(converted, { emitUpdate: true });
          } finally {
            programmaticUpdateRef.current = false;
          }
          dirtyRef.current = true;
          flushSaveInternal(editor);
        }
      },
      scrollToPos(pos: number) {
        if (!editor) return;
        try {
          const dom = editor.view.domAtPos(pos + 1);
          const el =
            dom.node instanceof HTMLElement
              ? dom.node
              : dom.node.parentElement;
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch {
          // ignore invalid pos
        }
      },
      getHeadings() {
        if (!editor) return [];
        const list: HeadingItem[] = [];
        editor.state.doc.descendants((node, pos) => {
          if (node.type.name === 'heading') {
            const level = Number(node.attrs.level) as 1 | 2 | 3;
            const text = node.textContent.trim();
            if (level >= 1 && level <= 3 && text) {
              list.push({ id: `h-${pos}`, level, text, pos });
            }
          }
        });
        return list;
      },
      flushSave() {
        flushSaveInternal(editor);
      },
    }),
    [editor, flushSaveInternal],
  );

  const handleSlashSelect = useCallback(
    (id: string) => {
      if (!editor || !slashState) return;
      editor
        .chain()
        .focus()
        .deleteRange({ from: slashState.from, to: slashState.to })
        .run();
      setSlashState(null);

      switch (id) {
        case 'h1':
          editor.chain().focus().toggleHeading({ level: 1 }).run();
          break;
        case 'h2':
          editor.chain().focus().toggleHeading({ level: 2 }).run();
          break;
        case 'h3':
          editor.chain().focus().toggleHeading({ level: 3 }).run();
          break;
        case 'bullet':
          editor.chain().focus().toggleBulletList().run();
          break;
        case 'ordered':
          editor.chain().focus().toggleOrderedList().run();
          break;
        case 'checklist':
          editor.chain().focus().toggleTaskList().run();
          break;
        case 'cloze':
          editor
            .chain()
            .focus()
            .insertContent('<span data-cloze="true" class="folio-cloze">key term</span> ')
            .run();
          break;
        case 'math-block':
          setDialogMode({
            kind: 'math',
            latex: '\\sum_{i=1}^{n} x_i',
            displayMode: true,
            isEditing: false,
          });
          break;
        case 'math-inline':
          setDialogMode({
            kind: 'math',
            latex: 'E = mc^2',
            displayMode: false,
            isEditing: false,
          });
          break;
        case 'code':
          editor.chain().focus().toggleCodeBlock().run();
          break;
        case 'table':
          editor
            .chain()
            .focus()
            .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
            .run();
          break;
        case 'quote':
          editor.chain().focus().toggleBlockquote().run();
          break;
        case 'divider':
          editor.chain().focus().setHorizontalRule().run();
          break;
      }
    },
    [editor, slashState],
  );

  const wikiCandidates = useMemo(() => {
    if (!wikiState) return [];
    const q = wikiState.query.trim().toLowerCase();
    return allNotes
      .filter((n) => !n.deleted && n.id !== noteId)
      .filter((n) => !q || (n.title || 'Untitled').toLowerCase().includes(q))
      .slice(0, 8);
  }, [wikiState, allNotes, noteId]);

  const handleInsertWikiLink = useCallback(
    (target: NoteMeta) => {
      if (!editor || !wikiState) return;
      editor
        .chain()
        .focus()
        .deleteRange({ from: wikiState.from, to: wikiState.to })
        .insertWikiLink({ noteId: target.id, label: target.title || 'Untitled' })
        .insertContent(' ')
        .run();
      setWikiState(null);
    },
    [editor, wikiState],
  );

  const handleUploadImage = useCallback(
    (file: File) => {
      void processAndStoreImage(file, noteIdRef.current).then((src) => {
        editor?.chain().focus().setImage({ src }).run();
      });
    },
    [editor],
  );

  const editorClasses = [
    'folio-editor',
    `font-mode-${appearance.fontFamily}`,
    appearance.studyHighlightTheme ? 'study-highlight-theme' : '',
    readOnly ? 'study-lock-active' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <EditorToolbar
        editor={editor}
        readOnly={readOnly}
        onInsertMath={() =>
          setDialogMode({
            kind: 'math',
            latex: 'E = mc^2',
            displayMode: false,
            isEditing: false,
          })
        }
        onUploadImage={handleUploadImage}
      />

      {/* Contextual Liquid Glass BubbleMenu (Edit Mode) */}
      {editor && !readOnly && (
        <BubbleMenu
          editor={editor}
          className="glass-popover no-print flex flex-wrap items-center gap-0.5 rounded-full px-2 py-1"
        >
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={`rounded-md p-1.5 cursor-pointer ${
              editor.isActive('strike')
                ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
            }`}
            title="Strikethrough"
          >
            <Strikethrough className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleCode().run()}
            className={`rounded-md p-1.5 cursor-pointer ${
              editor.isActive('code')
                ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
            }`}
            title="Inline code"
          >
            <Code className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              setDialogMode({
                kind: 'link',
                href: (editor.getAttributes('link').href as string) || '',
                isEditing: editor.isActive('link'),
              })
            }
            className={`rounded-md p-1.5 cursor-pointer ${
              editor.isActive('link')
                ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
            }`}
            title="Link"
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleCloze().run()}
            className={`rounded-md p-1.5 cursor-pointer ${
              editor.isActive('cloze')
                ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
            }`}
            title="Toggle Cloze active-recall blank"
          >
            <EyeOff className="h-3.5 w-3.5" />
          </button>

          <span className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />

          {/* Text Color Dots */}
          <div className="flex items-center gap-1 px-1">
            {TEXT_COLORS.map((c) => (
              <button
                key={c.label}
                type="button"
                title={`Text color: ${c.label}`}
                onClick={() =>
                  c.value
                    ? editor.chain().focus().setColor(c.value).run()
                    : editor.chain().focus().unsetColor().run()
                }
                className="h-3.5 w-3.5 rounded-full border border-[var(--border-strong)] cursor-pointer transition-transform hover:scale-110"
                style={{
                  backgroundColor: c.value || 'var(--text-primary)',
                }}
              />
            ))}
          </div>

          <span className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />

          {/* Alignment */}
          <button
            type="button"
            onClick={() => editor.chain().focus().setTextAlign('left').run()}
            className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            title="Align left"
          >
            <AlignLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().setTextAlign('center').run()}
            className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            title="Align center"
          >
            <AlignCenter className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().setTextAlign('right').run()}
            className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            title="Align right"
          >
            <AlignRight className="h-3.5 w-3.5" />
          </button>

          <span className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />

          {/* Manual Block Direction Override */}
          {(['auto', 'ltr', 'rtl'] as BlockDirection[]).map((dir) => (
            <button
              key={dir}
              type="button"
              onClick={() => editor.chain().focus().setBlockDirection(dir).run()}
              className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
              title={`Block direction: ${dir.toUpperCase()}`}
            >
              {dir}
            </button>
          ))}

          <span className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />

          {/* Ask AI */}
          <button
            type="button"
            onClick={() => {
              const { from, to } = editor.state.selection;
              const selected = editor.state.doc.textBetween(from, to, ' ').trim();
              onAskAi(selected);
            }}
            className="glass-btn-accent inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
          >
            <Sparkles className="h-3 w-3" />
            Ask AI
          </button>
        </BubbleMenu>
      )}

      {/* Study Lock Floating Ask AI Pill (only option on text selection) */}
      {readOnly && readingSelection && readingSelection.pillVisible && (
        <button
          type="button"
          data-reading-selection-ui="true"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const selected = readingSelection.text;
            clearReadingSelection();
            onAskAi(selected);
          }}
          style={{
            top: readingSelection.pillPos.top,
            left: readingSelection.pillPos.left,
          }}
          className="glass-btn-accent fixed z-50 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer no-print"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Ask AI
        </button>
      )}

      {/* Main Editor Canvas */}
      <div
        ref={editorSurfaceRef}
        className={`${editorClasses} relative`}
        onContextMenu={(e) => {
          if (readOnly) e.preventDefault();
        }}
      >
        {readOnly && readingSelection && (
          <>
            {/* Custom Highlight Rects (immune to Safari ::highlight() user-select: none bug) */}
            <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden no-print">
              {readingSelection.rects.map((rect, idx) => (
                <div
                  key={`${idx}-${rect.top}-${rect.left}`}
                  className="absolute rounded-[3px] bg-[var(--accent)]/25 dark:bg-[var(--accent)]/32"
                  style={{
                    top: rect.top,
                    left: rect.left,
                    width: rect.width,
                    height: rect.height,
                  }}
                />
              ))}
            </div>

            {/* Draggable Selection Start Handle */}
            <button
              type="button"
              data-reading-selection-ui="true"
              aria-label="Adjust selection start"
              onPointerDown={(e) => startHandleDrag('start', e)}
              className="absolute z-20 flex -translate-x-1/2 touch-none cursor-ew-resize flex-col items-center no-print"
              style={{
                top: readingSelection.startHandle.top,
                left: readingSelection.startHandle.left,
              }}
            >
              <span
                className="block w-[2px] bg-[var(--accent)]"
                style={{ height: readingSelection.startHandle.height }}
              />
              <span className="-mt-0.5 block h-3.5 w-3.5 rounded-full rounded-tr-none bg-[var(--accent)] shadow-sm ring-2 ring-white/80 dark:ring-black/70" />
            </button>

            {/* Draggable Selection End Handle */}
            <button
              type="button"
              data-reading-selection-ui="true"
              aria-label="Adjust selection end"
              onPointerDown={(e) => startHandleDrag('end', e)}
              className="absolute z-20 flex -translate-x-1/2 touch-none cursor-ew-resize flex-col items-center no-print"
              style={{
                top: readingSelection.endHandle.top,
                left: readingSelection.endHandle.left,
              }}
            >
              <span
                className="block w-[2px] bg-[var(--accent)]"
                style={{ height: readingSelection.endHandle.height }}
              />
              <span className="-mt-0.5 block h-3.5 w-3.5 rounded-full rounded-tl-none bg-[var(--accent)] shadow-sm ring-2 ring-white/80 dark:ring-black/70" />
            </button>
          </>
        )}

        <EditorContent editor={editor} />
      </div>

      {/* Slash Command Menu */}
      {slashState && (
        <SlashCommandMenu
          query={slashState.query}
          position={slashState.pos}
          onSelect={handleSlashSelect}
          onClose={() => setSlashState(null)}
        />
      )}

      {/* Wiki-Link Inline Autocomplete */}
      {wikiState && (
        <div
          className="glass-popover fixed z-50 w-64 rounded-2xl p-1.5 no-print"
          style={{
            top: Math.min(wikiState.pos.top, window.innerHeight - 240),
            left: Math.min(wikiState.pos.left, window.innerWidth - 270),
          }}
        >
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Link to note
          </div>
          {wikiCandidates.length === 0 ? (
            <div className="px-2.5 py-2 text-xs text-[var(--text-muted)]">
              No matching notes
            </div>
          ) : (
            wikiCandidates.map((n) => (
              <button
                key={n.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleInsertWikiLink(n);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--accent-soft)] cursor-pointer"
              >
                <span className="truncate font-medium">
                  {n.title || 'Untitled'}
                </span>
                {n.subject && (
                  <span className="ml-2 shrink-0 text-[10px] text-[var(--text-muted)]">
                    {n.subject}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      )}

      {/* Math & Link Dialog */}
      <MathLinkDialog
        mode={dialogMode}
        onClose={() => setDialogMode(null)}
        onConfirmMath={(latex, displayMode, pos) => {
          if (!editor) return;
          const nodeType = displayMode ? 'mathBlock' : 'mathInline';
          if (typeof pos === 'number') {
            const existing = editor.state.doc.nodeAt(pos);
            if (existing) {
              editor.view.dispatch(
                editor.state.tr.replaceWith(
                  pos,
                  pos + existing.nodeSize,
                  editor.schema.nodes[nodeType].create({ latex }),
                ),
              );
              return;
            }
          }
          editor
            .chain()
            .focus()
            .insertContent({ type: nodeType, attrs: { latex } })
            .run();
        }}
        onDeleteMath={(pos) => {
          if (!editor) return;
          const existing = editor.state.doc.nodeAt(pos);
          if (existing) {
            editor.view.dispatch(
              editor.state.tr.delete(pos, pos + existing.nodeSize),
            );
          }
        }}
        onConfirmLink={(href) => {
          if (!editor) return;
          if (!href) {
            editor.chain().focus().unsetLink().run();
          } else {
            editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
          }
        }}
      />
    </div>
  );
});
