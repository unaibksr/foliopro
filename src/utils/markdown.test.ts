import { describe, expect, it } from 'vitest';
import {
  htmlToMarkdown,
  looksLikeMarkdownOrLatex,
  markdownToHtml,
} from './markdown';

describe('Lazy Markdown & LaTeX pipeline', () => {
  it('detects Markdown and LaTeX heuristics accurately', () => {
    expect(looksLikeMarkdownOrLatex('# Heading\n\nBody')).toBe(true);
    expect(looksLikeMarkdownOrLatex('Einstein showed $E=mc^2$.')).toBe(true);
    expect(looksLikeMarkdownOrLatex('Just a plain sentence.')).toBe(false);
  });

  it('sanitizes XSS while preserving GFM and KaTeX math', async () => {
    const md = `# Physics\n\nEnergy is $E=mc^2$.\n\n<script>alert('xss')</script>`;
    const html = await markdownToHtml(md);
    expect(html).toContain('<h1>Physics</h1>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('katex');
  });

  it('converts math to editable TipTap math nodes when forEditor is true', async () => {
    const md = `Inline $a^2 + b^2 = c^2$ and block:\n\n$$\\int_0^1 x\\,dx$$`;
    const html = await markdownToHtml(md, { forEditor: true });
    expect(html).toContain('data-type="math-inline"');
    expect(html).toContain('data-type="math-block"');

    const roundtrip = await htmlToMarkdown(html);
    expect(roundtrip).toContain('$a^2 + b^2 = c^2$');
    expect(roundtrip).toContain('\\int_0^1');
  });
});
