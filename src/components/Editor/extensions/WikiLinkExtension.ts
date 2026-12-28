import { mergeAttributes, Node } from '@tiptap/core';

export interface WikiLinkOptions {
  onOpenNote?: (noteId: string) => void;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    wikiLink: {
      insertWikiLink: (attrs: { noteId: string; label: string }) => ReturnType;
    };
  }
}

export const WikiLinkExtension = Node.create<WikiLinkOptions>({
  name: 'wikiLink',
  group: 'inline',
  inline: true,
  atom: true,

  addOptions() {
    return {
      onOpenNote: undefined,
    };
  },

  addAttributes() {
    return {
      noteId: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-wikilink-id') || '',
        renderHTML: (attrs) => ({ 'data-wikilink-id': attrs.noteId }),
      },
      label: {
        default: '',
        parseHTML: (el) =>
          el.getAttribute('data-wikilink-label') || el.textContent || '',
        renderHTML: (attrs) => ({ 'data-wikilink-label': attrs.label }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-wikilink-id]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const label = String(node.attrs.label || 'Note');
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        class: 'folio-wikilink',
        role: 'link',
        tabindex: '0',
      }),
      `↗ ${label}`,
    ];
  },

  addCommands() {
    return {
      insertWikiLink:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs,
          }),
    };
  },

  addNodeView() {
    const onOpenNote = this.options.onOpenNote;
    return ({ node }) => {
      const span = document.createElement('span');
      span.className = 'folio-wikilink';
      span.setAttribute('data-wikilink-id', String(node.attrs.noteId ?? ''));
      span.setAttribute('data-wikilink-label', String(node.attrs.label ?? ''));
      span.setAttribute('role', 'link');
      span.contentEditable = 'false';
      span.textContent = `↗ ${String(node.attrs.label || 'Untitled')}`;

      const handleClick = (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const noteId = String(node.attrs.noteId ?? '');
        if (noteId && onOpenNote) {
          onOpenNote(noteId);
        }
      };

      span.addEventListener('click', handleClick);

      return {
        dom: span,
        destroy() {
          span.removeEventListener('click', handleClick);
        },
      };
    };
  },
});
