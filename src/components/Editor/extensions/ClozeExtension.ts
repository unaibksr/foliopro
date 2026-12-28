import { Mark, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    cloze: {
      setCloze: () => ReturnType;
      toggleCloze: () => ReturnType;
      unsetCloze: () => ReturnType;
    };
  }
}

export const ClozeExtension = Mark.create({
  name: 'cloze',

  parseHTML() {
    return [
      { tag: 'span[data-cloze]' },
      { tag: 'span.folio-cloze' },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-cloze': 'true',
        class: 'folio-cloze',
      }),
      0,
    ];
  },

  addCommands() {
    return {
      setCloze:
        () =>
        ({ commands }) =>
          commands.setMark(this.name),
      toggleCloze:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
      unsetCloze:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('folio-cloze-reveal'),
        props: {
          handleClick: (view, _pos, event) => {
            // Only toggle blur/reveal in Study Lock (Read-Only) mode
            if (view.editable) return false;
            const target = event.target as HTMLElement | null;
            const clozeEl = target?.closest?.('.folio-cloze') as HTMLElement | null;
            if (!clozeEl) return false;

            const isRevealed = clozeEl.getAttribute('data-revealed') === 'true';
            if (isRevealed) {
              clozeEl.removeAttribute('data-revealed');
            } else {
              clozeEl.setAttribute('data-revealed', 'true');
            }
            return true;
          },
        },
      }),
    ];
  },
});
