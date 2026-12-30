import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from '@tiptap/extension-table';
import { MathBlock, MathInline } from './MathExtension';
import { MobileMarkdownPaste } from './MobileMarkdownPaste';

function createPasteEditor(options?: {
  content?: string;
  isProgrammaticUpdate?: () => boolean;
}) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const editor = new Editor({
    element,
    extensions: [
      StarterKit,
      Table,
      TableRow,
      TableHeader,
      TableCell,
      MathInline,
      MathBlock,
      MobileMarkdownPaste.configure({
        isProgrammaticUpdate: options?.isProgrammaticUpdate,
      }),
    ],
    content: options?.content ?? '<p></p>',
  });
  return { editor, element };
}

function dispatchPaste(
  editor: Editor,
  payload: { plain?: string; html?: string },
) {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
  const dataMap: Record<string, string> = {};
  if (payload.plain !== undefined) dataMap['text/plain'] = payload.plain;
  if (payload.html !== undefined) dataMap['text/html'] = payload.html;
  Object.defineProperty(event, 'clipboardData', {
    value: {
      files: [],
      getData: (type: string) => dataMap[type] ?? '',
    },
  });
  editor.view.dom.dispatchEvent(event);
  return event;
}

async function waitFor(assertion: () => void, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      assertion();
      return;
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 25));
    }
  }
  throw lastError;
}

const cleanupList: Array<() => void> = [];

afterEach(() => {
  while (cleanupList.length > 0) {
    cleanupList.pop()?.();
  }
});

describe('MobileMarkdownPaste extension', () => {
  it('converts mobile Gemini markdown wrapped in trivial HTML into rich TipTap nodes', async () => {
    const { editor, element } = createPasteEditor();
    cleanupList.push(() => {
      editor.destroy();
      element.remove();
    });

    const plain = [
      '###\u00A0Overview',
      '',
      '*\u00A0  **Location:** Thylakoid (\\(E=mc^2\\))',
      '*\u00A0  **Output:** ATP',
      '',
      '| Stage | Site |',
      '| :--- | :--- |',
      '| Light | Thylakoid |',
    ].join('\r\n');

    const trivialHtml =
      '<meta charset="utf-8">' +
      plain
        .split(/\r\n/)
        .map((line) => (line ? `<div>${line}</div>` : '<div><br></div>'))
        .join('');

    const event = dispatchPaste(editor, { plain, html: trivialHtml });
    expect(event.defaultPrevented).toBe(true);

    await waitFor(() => {
      const html = editor.getHTML();
      expect(html).toContain('<h3>Overview</h3>');
      expect(html).toContain('<strong>Location:</strong>');
      expect(html).toContain('<ul>');
      expect(html).toContain('<table');
      expect(html).toContain('data-type="math-inline"');
      expect(html).toContain('data-latex="E=mc^2"');
    });
  });

  it('preserves rich HTML formatting while converting KaTeX and data-math equations', () => {
    const { editor, element } = createPasteEditor();
    cleanupList.push(() => {
      editor.destroy();
      element.remove();
    });

    const richHtml = [
      '<h2>Newton Laws</h2>',
      '<ul><li>Force is <span data-math="F=ma" class="math-inline">F=ma</span></li></ul>',
      '<span class="katex-display"><span class="katex"><math><semantics><mi>E</mi><annotation encoding="application/x-tex">E=mc^2</annotation></semantics></math></span></span>',
    ].join('');

    const event = dispatchPaste(editor, {
      plain: 'Newton Laws\nForce is F=ma\nE=mc^2',
      html: richHtml,
    });
    expect(event.defaultPrevented).toBe(true);

    const html = editor.getHTML();
    expect(html).toContain('<h2>Newton Laws</h2>');
    expect(html).toContain('<ul>');
    expect(html).toContain('data-type="math-inline"');
    expect(html).toContain('data-latex="F=ma"');
    expect(html).toContain('data-type="math-block"');
    expect(html).toContain('data-latex="E=mc^2"');
  });

  it('keeps raw markdown verbatim when pasting inside a code block', async () => {
    const { editor, element } = createPasteEditor({
      content: '<pre><code></code></pre>',
    });
    cleanupList.push(() => {
      editor.destroy();
      element.remove();
    });

    editor.commands.setTextSelection(1);
    const md = '# Not a heading\n**not bold**';
    dispatchPaste(editor, { plain: md, html: '' });

    await new Promise((r) => setTimeout(r, 80));
    const html = editor.getHTML();
    expect(html).toContain('<pre><code>');
    expect(html).not.toContain('<h1>');
    expect(html).not.toContain('<strong>');
    expect(html).toContain('# Not a heading');
  });

  it('converts Android Gboard clipboard-chip bulk text inserts without a paste event', async () => {
    const { editor, element } = createPasteEditor();
    cleanupList.push(() => {
      editor.destroy();
      element.remove();
    });

    const geminiMd =
      '### Cell Theory\n\n*   **First:** All living things have cells.\n*   **Formula:** \\(A = \\pi r^2\\)';
    editor.view.dispatch(editor.state.tr.insertText(geminiMd, 1, 1));

    await waitFor(() => {
      const html = editor.getHTML();
      expect(html).toContain('<h3>Cell Theory</h3>');
      expect(html).toContain('<strong>First:</strong>');
      expect(html).toContain('data-type="math-inline"');
      expect(html).toContain('data-latex="A = \\pi r^2"');
    });
  });

  it('does not hijack single-character typing or programmatic updates', async () => {
    let isProgrammatic = false;
    const { editor, element } = createPasteEditor({
      isProgrammaticUpdate: () => isProgrammatic,
    });
    cleanupList.push(() => {
      editor.destroy();
      element.remove();
    });

    // Simulate typing `**hi**` one character at a time
    for (const ch of '**hi**') {
      const pos = editor.state.selection.from;
      editor.view.dispatch(editor.state.tr.insertText(ch, pos, pos));
    }

    await new Promise((r) => setTimeout(r, 100));
    expect(editor.getHTML()).toBe('<p>**hi**</p>');

    // Simulate programmatic setContent with raw markdown
    isProgrammatic = true;
    try {
      editor.commands.setContent('<p>### Programmatic **note**</p>', {
        emitUpdate: false,
      });
    } finally {
      isProgrammatic = false;
    }

    await new Promise((r) => setTimeout(r, 100));
    expect(editor.getHTML()).toBe('<p>### Programmatic **note**</p>');
  });
});
