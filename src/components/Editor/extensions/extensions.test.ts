import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { ClozeExtension } from './ClozeExtension';
import { BlockDirectionExtension } from './BlockDirectionExtension';
import {
  SMART_DECORATIONS_KEY,
  SmartDecorations,
} from './SmartDecorations';

function createTestEditor(content: string) {
  const element = document.createElement('div');
  document.body.appendChild(element);
  return new Editor({
    element,
    extensions: [
      StarterKit,
      ClozeExtension,
      BlockDirectionExtension,
      SmartDecorations.configure({
        colonHighlights: true,
        quoteHighlights: true,
      }),
    ],
    content,
  });
}

describe('ClozeExtension & SmartDecorations', () => {
  it('applies and toggles cloze marks cleanly', () => {
    const editor = createTestEditor('<p>Mitochondria is the powerhouse of the cell.</p>');
    editor.commands.setTextSelection({ from: 1, to: 13 });
    editor.commands.toggleCloze();
    expect(editor.getHTML()).toContain('data-cloze="true"');
    expect(editor.getHTML()).toContain('folio-cloze');

    editor.commands.toggleCloze();
    expect(editor.getHTML()).not.toContain('data-cloze="true"');
    editor.destroy();
  });

  it('decorates RTL Urdu paragraphs, colon labels, and inline quotes while skipping https: and codeBlocks', () => {
    const editor = createTestEditor(
      [
        '<p>یہ اردو کا ایک اہم نوٹ ہے۔</p>',
        '<p>Note: Remember "energy is conserved" always.</p>',
        '<p>https://example.com should not get a colon pill.</p>',
        '<pre><code>Note: "code should be skipped"</code></pre>',
      ].join(''),
    );

    const pluginState = SMART_DECORATIONS_KEY.getState(editor.state);
    expect(pluginState).toBeDefined();
    const allDecos = pluginState!.decorations.find();

    const classes = allDecos.map(
      (d) => (d as unknown as { type?: { attrs?: Record<string, string> } }).type?.attrs?.class,
    );

    expect(classes).toContain('folio-rtl');
    expect(classes).toContain('folio-colon-label');
    expect(classes).toContain('folio-inline-quote');

    // Only one colon pill (for "Note:", NOT "https:" and NOT inside codeBlock)
    expect(classes.filter((c) => c === 'folio-colon-label').length).toBe(1);
    // Only one quote highlight (NOT inside codeBlock)
    expect(classes.filter((c) => c === 'folio-inline-quote').length).toBe(1);

    editor.destroy();
  });

  it('respects manual LTR override on an RTL block', () => {
    const editor = createTestEditor(
      '<p data-dir-override="ltr">یہ اردو ہے لیکن LTR میں۔</p>',
    );
    const pluginState = SMART_DECORATIONS_KEY.getState(editor.state);
    const rtlDecos = pluginState!.decorations
      .find()
      .filter(
        (d) =>
          (d as unknown as { type?: { attrs?: Record<string, string> } }).type
            ?.attrs?.class === 'folio-rtl',
      );
    expect(rtlDecos.length).toBe(0);
    editor.destroy();
  });
});
