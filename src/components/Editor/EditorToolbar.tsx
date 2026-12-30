import { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import {
  Bold,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  ListTodo,
  Redo2,
  Sigma,
  Underline,
  Undo2,
} from 'lucide-react';

interface EditorToolbarProps {
  editor: Editor | null;
  readOnly: boolean;
  onInsertMath: () => void;
  onUploadImage: (file: File) => void;
}

export function EditorToolbar({
  editor,
  readOnly,
  onInsertMath,
  onUploadImage,
}: EditorToolbarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [keyboardOffset, setKeyboardOffset] = useState(0);

  // Pin mobile formatting bar above virtual keyboard using visualViewport
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const updateOffset = () => {
      const diff = window.innerHeight - (vv.height + vv.offsetTop);
      setKeyboardOffset(diff > 40 ? Math.round(diff) : 0);
    };
    vv.addEventListener('resize', updateOffset);
    vv.addEventListener('scroll', updateOffset);
    return () => {
      vv.removeEventListener('resize', updateOffset);
      vv.removeEventListener('scroll', updateOffset);
    };
  }, []);

  if (!editor || readOnly) return null;

  const btnCls = (active = false) =>
    `inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm transition-all cursor-pointer active:scale-95 ${
      active
        ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)] shadow-xs'
        : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)]'
    } disabled:opacity-35 disabled:cursor-not-allowed`;

  const sep = <span className="mx-1 h-4 w-px shrink-0 bg-[var(--border-subtle)]" />;

  return (
    <>
      <div
        className="no-print mx-auto mb-4 flex w-fit max-w-full items-center gap-0.5 overflow-x-auto rounded-full glass-pill px-2 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:static"
        style={
          keyboardOffset > 0
            ? {
                position: 'fixed',
                left: '12px',
                right: '12px',
                bottom: `${keyboardOffset + 8}px`,
                zIndex: 45,
                marginBottom: 0,
              }
            : undefined
        }
        role="toolbar"
        aria-label="Formatting toolbar"
      >
        <button
          type="button"
          className={btnCls()}
          onClick={() => editor.chain().focus().undo().run()}
          disabled={!editor.can().undo()}
          title="Undo"
          aria-label="Undo"
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={btnCls()}
          onClick={() => editor.chain().focus().redo().run()}
          disabled={!editor.can().redo()}
          title="Redo"
          aria-label="Redo"
        >
          <Redo2 className="h-4 w-4" />
        </button>

        {sep}

        <button
          type="button"
          className={btnCls(editor.isActive('heading', { level: 1 }))}
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          title="Heading 1"
          aria-label="Heading 1"
        >
          <Heading1 className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={btnCls(editor.isActive('heading', { level: 2 }))}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          title="Heading 2"
          aria-label="Heading 2"
        >
          <Heading2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={btnCls(editor.isActive('heading', { level: 3 }))}
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          title="Heading 3"
          aria-label="Heading 3"
        >
          <Heading3 className="h-4 w-4" />
        </button>

        {sep}

        <button
          type="button"
          className={btnCls(editor.isActive('bold'))}
          onClick={() => editor.chain().focus().toggleBold().run()}
          title="Bold"
          aria-label="Bold"
        >
          <Bold className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={btnCls(editor.isActive('italic'))}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          title="Italic"
          aria-label="Italic"
        >
          <Italic className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={btnCls(editor.isActive('underline'))}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          title="Underline"
          aria-label="Underline"
        >
          <Underline className="h-4 w-4" />
        </button>

        {sep}

        <button
          type="button"
          className={btnCls(editor.isActive('bulletList'))}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          title="Bullet list"
          aria-label="Bullet list"
        >
          <List className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={btnCls(editor.isActive('orderedList'))}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          title="Numbered list"
          aria-label="Numbered list"
        >
          <ListOrdered className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={btnCls(editor.isActive('taskList'))}
          onClick={() => editor.chain().focus().toggleTaskList().run()}
          title="Checklist"
          aria-label="Checklist"
        >
          <ListTodo className="h-4 w-4" />
        </button>

        {sep}

        <button
          type="button"
          className={btnCls()}
          onClick={onInsertMath}
          title="Insert Math Equation"
          aria-label="Insert Math Equation"
        >
          <Sigma className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={btnCls()}
          onClick={() => fileInputRef.current?.click()}
          title="Insert Image"
          aria-label="Insert Image"
        >
          <ImagePlus className="h-4 w-4" />
        </button>

        <span className="ml-2 hidden whitespace-nowrap pl-2 pr-1 text-[11px] text-[var(--text-muted)] 2xl:inline">
          Type <kbd className="rounded border border-[var(--border-subtle)] px-1 font-mono text-[10px]">/</kbd> for blocks · <kbd className="rounded border border-[var(--border-subtle)] px-1 font-mono text-[10px]">[[</kbd> to link
        </span>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            onUploadImage(file);
            e.target.value = '';
          }
        }}
      />
    </>
  );
}
