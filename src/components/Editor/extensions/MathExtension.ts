import { mergeAttributes, Node } from '@tiptap/core';
import type { NodeView } from '@tiptap/pm/view';
import { renderLatexToHtml } from '../../../utils/katexLoader';

export interface MathEditPayload {
  pos: number;
  latex: string;
  displayMode: boolean;
}

export interface MathExtensionOptions {
  onEditMath?: (payload: MathEditPayload) => void;
}

function createMathNodeView(
  displayMode: boolean,
  onEditMath?: (payload: MathEditPayload) => void,
) {
  return ({
    node,
    getPos,
    editor,
  }: {
    node: { attrs: Record<string, unknown> };
    getPos: () => number | undefined;
    editor: { isEditable: boolean };
  }): NodeView => {
    const dom = document.createElement(displayMode ? 'div' : 'span');
    dom.className = displayMode ? 'folio-math-block' : 'folio-math-inline';
    dom.setAttribute('dir', 'ltr');
    dom.setAttribute('data-type', displayMode ? 'math-block' : 'math-inline');
    dom.contentEditable = 'false';

    let currentLatex = String(node.attrs.latex ?? '');

    const render = async (latex: string) => {
      dom.setAttribute('data-latex', latex);
      if (!latex.trim()) {
        dom.innerHTML = `<span class="text-xs italic opacity-60">${displayMode ? 'Click to add equation' : '$...$'}</span>`;
        return;
      }
      dom.innerHTML = await renderLatexToHtml(latex, displayMode);
    };

    void render(currentLatex);

    const handleClick = (event: Event) => {
      if (!editor.isEditable || !onEditMath) return;
      event.preventDefault();
      event.stopPropagation();
      const pos = getPos();
      if (typeof pos === 'number') {
        onEditMath({ pos, latex: currentLatex, displayMode });
      }
    };

    dom.addEventListener('click', handleClick);

    return {
      dom,
      update(updatedNode) {
        const expected = displayMode ? 'mathBlock' : 'mathInline';
        if (updatedNode.type.name !== expected) return false;
        const nextLatex = String(updatedNode.attrs.latex ?? '');
        if (nextLatex !== currentLatex) {
          currentLatex = nextLatex;
          void render(nextLatex);
        }
        return true;
      },
      destroy() {
        dom.removeEventListener('click', handleClick);
      },
    };
  };
}

export const MathInline = Node.create<MathExtensionOptions>({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,

  addOptions() {
    return {
      onEditMath: undefined,
    };
  },

  addAttributes() {
    return {
      latex: {
        default: 'E = mc^2',
        parseHTML: (element) =>
          element.getAttribute('data-latex') || element.textContent || '',
        renderHTML: (attrs) => ({
          'data-latex': attrs.latex,
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="math-inline"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'math-inline',
        class: 'folio-math-inline',
        dir: 'ltr',
      }),
    ];
  },

  addNodeView() {
    return createMathNodeView(false, this.options.onEditMath);
  },
});

export const MathBlock = Node.create<MathExtensionOptions>({
  name: 'mathBlock',
  group: 'block',
  atom: true,

  addOptions() {
    return {
      onEditMath: undefined,
    };
  },

  addAttributes() {
    return {
      latex: {
        default: '\\int_{a}^{b} f(x)\\,dx',
        parseHTML: (element) =>
          element.getAttribute('data-latex') || element.textContent || '',
        renderHTML: (attrs) => ({
          'data-latex': attrs.latex,
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="math-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'math-block',
        class: 'folio-math-block',
        dir: 'ltr',
      }),
    ];
  },

  addNodeView() {
    return createMathNodeView(true, this.options.onEditMath);
  },
});
