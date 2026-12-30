import { describe, expect, it } from 'vitest';
import {
  extractPlainTextFromHtml,
  htmlHasRichFormatting,
  htmlToMarkdown,
  looksLikeMarkdownOrLatex,
  markdownToHtml,
  normalizeMarkdownInput,
  resolveMarkdownFromClipboard,
  transformPastedHtmlForEditor,
} from './markdown';

describe('Lazy Markdown & LaTeX pipeline', () => {
  it('detects Markdown and LaTeX heuristics accurately', () => {
    expect(looksLikeMarkdownOrLatex('# Heading\n\nBody')).toBe(true);
    expect(looksLikeMarkdownOrLatex('Einstein showed $E=mc^2$.')).toBe(true);
    expect(looksLikeMarkdownOrLatex('*   First item\n*   Second item')).toBe(true);
    expect(looksLikeMarkdownOrLatex('1. Step one\n2. Step two')).toBe(true);
    expect(looksLikeMarkdownOrLatex('• Bullet one\n• Bullet two')).toBe(true);
    expect(looksLikeMarkdownOrLatex('This is **bold** text.')).toBe(true);
    expect(looksLikeMarkdownOrLatex('This is *italic* text.')).toBe(true);
    expect(looksLikeMarkdownOrLatex('Use `const x = 1` here.')).toBe(true);
    expect(looksLikeMarkdownOrLatex('See [Docs](https://example.com/docs).')).toBe(true);
    expect(looksLikeMarkdownOrLatex('Old ~~word~~ text.')).toBe(true);
    expect(looksLikeMarkdownOrLatex('Formula: \\(a^2 + b^2 = c^2\\)')).toBe(true);
    expect(looksLikeMarkdownOrLatex('Display:\n\\[\nF = ma\n\\]')).toBe(true);
    expect(looksLikeMarkdownOrLatex('Intro\n---\nOutro')).toBe(true);

    // Negatives: plain text, currency, arithmetic, snake_case
    expect(looksLikeMarkdownOrLatex('Just a plain sentence.')).toBe(false);
    expect(looksLikeMarkdownOrLatex('It costs $5 and $10.')).toBe(false);
    expect(looksLikeMarkdownOrLatex('2 * 3 * 4 = 24')).toBe(false);
    expect(looksLikeMarkdownOrLatex('foo_bar_baz')).toBe(false);
    expect(looksLikeMarkdownOrLatex('Visit https://example.com today')).toBe(false);
  });

  it('normalizes mobile NBSP, zero-width chars, CRLF, Unicode bullets, and LaTeX while preserving Urdu ZWNJ', () => {
    const raw =
      '###\u00A0Photosynthesis\r\n\u200B\r\n•\u00A0می\u200Cرود\r\n•\u202F**Energy:** \\(E = mc^2\\)\r\n\r\n\\[\r\n\\int_0^1 x\\,dx\r\n\\]';
    const normalized = normalizeMarkdownInput(raw);
    expect(normalized).toContain('### Photosynthesis');
    expect(normalized).not.toContain('\r');
    expect(normalized).not.toContain('\u200B');
    expect(normalized).not.toContain('\u00A0');
    expect(normalized).not.toContain('\u202F');
    expect(normalized).toContain('می\u200Cرود');
    expect(normalized).toContain('- **Energy:** $E = mc^2$');
    expect(normalized).toContain('$$\n\\int_0^1 x\\,dx\n$$');
  });

  it('sanitizes XSS while preserving GFM and KaTeX math (including Gemini spaced math and \\(...\\)/\\[...\\])', async () => {
    const md = `# Physics\n\nWater is $ \\text{H}_2\\text{O} $ and \\(E=mc^2\\).\n\n\\[\nF = ma\n\\]\n\n<script>alert('xss')</script>`;
    const html = await markdownToHtml(md);
    expect(html).toContain('<h1>Physics</h1>');
    expect(html).not.toContain('<script>');
    expect(html.match(/class="katex"/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('converts math to editable TipTap math nodes when forEditor is true and preserves code spans and $ sequences', async () => {
    const md = [
      'Inline $a^2 + b^2 = c^2$ and \\(x + y\\) and block:',
      '',
      '$$\\text{price } \\$& = \\$5$$',
      '',
      'Inline code `$HOME $PATH` and `\\[x\\]` stay literal.',
      '',
      '```bash',
      'echo $HOME and $PATH',
      '\\[not math\\]',
      '```',
    ].join('\n');

    const html = await markdownToHtml(md, { forEditor: true });
    expect(html).toContain('data-type="math-inline" data-latex="a^2 + b^2 = c^2"');
    expect(html).toContain('data-type="math-inline" data-latex="x + y"');
    expect(html).toContain('data-type="math-block" data-latex="\\text{price } \\$&amp; = \\$5"');
    expect(html).toContain('<code>$HOME $PATH</code>');
    expect(html).toContain('<code>\\[x\\]</code>');
    expect(html).toContain('echo $HOME and $PATH');
    expect(html).toContain('\\[not math\\]');

    const roundtrip = await htmlToMarkdown(html);
    expect(roundtrip).toContain('$a^2 + b^2 = c^2$');
    expect(roundtrip).toContain('$x + y$');
  });

  it('renders mobile Gemini NBSP heading, 3-space bullets, CRLF table, and Unicode bullets cleanly', async () => {
    const md = [
      '###\u00A0Overview',
      '',
      '*\u00A0  **Location:** Thylakoid',
      '*\u00A0  **Inputs:** Water and light',
      '',
      '•\u00A0Extra bullet',
      '',
      '| Stage | Location |',
      '| :--- | :--- |',
      '| Light | Thylakoid |',
    ].join('\r\n');

    const html = await markdownToHtml(md, { forEditor: true });
    expect(html).toContain('<h3>Overview</h3>');
    expect(html).toContain('<strong>Location:</strong>');
    expect(html).toContain('<li>Extra bullet</li>');
    expect(html).toContain('<table>');
    expect(html).toContain('Thylakoid');
  });

  it('distinguishes trivial mobile HTML wrappers from genuinely rich HTML', () => {
    expect(
      htmlHasRichFormatting(
        '<meta charset="utf-8"><span style="font-size:14px">## Title\n**bold**</span>',
      ),
    ).toBe(false);
    expect(
      htmlHasRichFormatting(
        '<b style="font-weight:normal"><div>### Title</div><div><br></div><div>* item</div></b>',
      ),
    ).toBe(false);
    expect(
      htmlHasRichFormatting(
        '<div>See <a href="https://example.com">https://example.com</a></div>',
      ),
    ).toBe(false);

    expect(htmlHasRichFormatting('<h2>Title</h2><p>Body</p>')).toBe(true);
    expect(htmlHasRichFormatting('<ul><li>Item</li></ul>')).toBe(true);
    expect(htmlHasRichFormatting('<p><strong>Bold</strong></p>')).toBe(true);
    expect(
      htmlHasRichFormatting('<span style="font-weight: 700">Bold</span>'),
    ).toBe(true);
    expect(
      htmlHasRichFormatting('<a href="https://example.com">Docs</a>'),
    ).toBe(true);
    expect(
      htmlHasRichFormatting('<div data-pm-slice="1 1 []">## Raw</div>'),
    ).toBe(true);
  });

  it('extracts plain text from trivial wrapper HTML while preserving blank lines', () => {
    const html =
      '<meta charset="utf-8"><div>###\u00A0Title</div><div><br></div><div>*\u00A0Item 1</div><div>*\u00A0Item 2</div>';
    expect(extractPlainTextFromHtml(html)).toBe(
      '### Title\n\n* Item 1\n* Item 2',
    );
  });

  it('resolves Markdown from mobile clipboard payloads and leaves rich HTML / internal slices alone', () => {
    const mobileHtml =
      '<meta charset="utf-8"><div>###\u00A0Overview</div><div><br></div><div>*\u00A0**Step 1:** Study</div>';
    const resolved = resolveMarkdownFromClipboard(
      '###\u00A0Overview\n\n*\u00A0**Step 1:** Study',
      mobileHtml,
    );
    expect(resolved).toBe('### Overview\n\n* **Step 1:** Study');

    // Recovers line breaks when plain text flattened newlines
    const recovered = resolveMarkdownFromClipboard(
      '### Overview * **Step 1:** Study',
      mobileHtml,
    );
    expect(recovered).toBe('### Overview\n\n* **Step 1:** Study');

    // Empty plain text falls back to HTML extraction
    expect(resolveMarkdownFromClipboard('', mobileHtml)).toBe(
      '### Overview\n\n* **Step 1:** Study',
    );

    // Minor inline link wrapper around raw Markdown still resolves to Markdown
    const wrappedWithLink =
      '<div>## Guide</div><div>Check **this** out at <a href="https://example.com">Example</a></div>';
    expect(
      resolveMarkdownFromClipboard(
        '## Guide\nCheck **this** out at Example',
        wrappedWithLink,
      ),
    ).toContain('## Guide');

    // Desktop rich HTML passes through natively
    expect(
      resolveMarkdownFromClipboard(
        'Title\nItem 1\nItem 2',
        '<h2>Title</h2><ul><li>Item 1</li><li>Item 2</li></ul>',
      ),
    ).toBeNull();

    // Internal ProseMirror copy never re-parses as Markdown
    expect(
      resolveMarkdownFromClipboard(
        '## Raw heading',
        '<div data-pm-slice="1 1 []"><p>## Raw heading</p></div>',
      ),
    ).toBeNull();

    // Plain non-Markdown text passes through natively
    expect(
      resolveMarkdownFromClipboard('Just a normal note.', '<div>Just a normal note.</div>'),
    ).toBeNull();
  });

  it('normalizes KaTeX, data-math, MathML, normal-weight <b>, and raw LaTeX inside rich pasted HTML', () => {
    const richHtml = [
      '<h2>Equations</h2>',
      '<p><b style="font-weight:normal">Inline Gemini: </b><span data-math="E=mc^2" class="math-inline">ignored</span></p>',
      '<div data-math="F=ma" class="math-block">ignored block</div>',
      '<span class="katex-display"><span class="katex"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">\\int_0^1 x\\,dx</annotation></semantics></math></span></span>',
      '<p>Inline KaTeX: <span class="katex"><math><semantics><mi>y</mi><annotation encoding="application/x-tex">a+b</annotation></semantics></math></span></p>',
      '<p>Standalone MathML: <math display="block"><semantics><mi>z</mi><annotation encoding="application/x-tex">c^2</annotation></semantics></math></p>',
      '<p>Raw delimiters: \\(p=mv\\) and $k=1$.</p>',
      '<p>\\[\\sum_{i=1}^n i\\]</p>',
      '<pre><code>Keep $HOME and \\(x\\) raw</code></pre>',
    ].join('');

    const transformed = transformPastedHtmlForEditor(richHtml);
    expect(transformed).toContain('<h2>Equations</h2>');
    expect(transformed).not.toContain('<b style="font-weight:normal">');
    expect(transformed).toContain('data-type="math-inline" data-latex="E=mc^2"');
    expect(transformed).toContain('data-type="math-block" data-latex="F=ma"');
    expect(transformed).toContain(
      'data-type="math-block" data-latex="\\int_0^1 x\\,dx"',
    );
    expect(transformed).toContain('data-type="math-inline" data-latex="a+b"');
    expect(transformed).toContain('data-type="math-block" data-latex="c^2"');
    expect(transformed).toContain('data-type="math-inline" data-latex="p=mv"');
    expect(transformed).toContain('data-type="math-inline" data-latex="k=1"');
    expect(transformed).toContain(
      'data-type="math-block" data-latex="\\sum_{i=1}^n i"',
    );
    expect(transformed).toContain('<code>Keep $HOME and \\(x\\) raw</code>');
    // Nested .katex inside .katex-display must not produce duplicate math nodes
    expect(transformed.match(/data-latex="\\int_0\^1 x\\,dx"/g)?.length).toBe(1);
  });
});
