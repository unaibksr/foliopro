import { Extension } from '@tiptap/core';
import type { BlockDirection } from '../../../types/note';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    blockDirection: {
      setBlockDirection: (dir: BlockDirection) => ReturnType;
    };
  }
}

const TARGET_TYPES = ['paragraph', 'heading', 'blockquote', 'listItem'];

export const BlockDirectionExtension = Extension.create({
  name: 'blockDirection',

  addGlobalAttributes() {
    return [
      {
        types: TARGET_TYPES,
        attributes: {
          dirOverride: {
            default: 'auto',
            parseHTML: (el) => {
              const attr = el.getAttribute('data-dir-override');
              if (attr === 'rtl' || attr === 'ltr') return attr;
              return 'auto';
            },
            renderHTML: (attrs) => {
              const dir = attrs.dirOverride as BlockDirection;
              if (dir === 'rtl') {
                return {
                  'data-dir-override': 'rtl',
                  dir: 'rtl',
                  class: 'folio-rtl',
                };
              }
              if (dir === 'ltr') {
                return {
                  'data-dir-override': 'ltr',
                  dir: 'ltr',
                  class: 'folio-ltr',
                };
              }
              return {};
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setBlockDirection:
        (dir: BlockDirection) =>
        ({ commands }) => {
          return TARGET_TYPES.some((type) =>
            commands.updateAttributes(type, { dirOverride: dir }),
          );
        },
    };
  },
});
