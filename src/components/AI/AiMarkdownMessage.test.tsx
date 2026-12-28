import { describe, expect, it } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { AiMarkdownMessage } from './AiMarkdownMessage';

describe('AiMarkdownMessage', () => {
  it('renders Markdown headings, bold, lists, code, and KaTeX math as formatted HTML', async () => {
    const md = [
      '## Simple Meaning',
      '',
      'Energy is **always conserved** (`ΔU = Q - W`).',
      '',
      '- Point one',
      '- Point two with $E = mc^2$',
    ].join('\n');

    const { container } = render(<AiMarkdownMessage content={md} />);

    await waitFor(() => {
      expect(container.querySelector('.folio-ai-prose')).not.toBeNull();
    });

    const prose = container.querySelector('.folio-ai-prose')!;
    expect(prose.querySelector('h2')?.textContent).toBe('Simple Meaning');
    expect(prose.querySelector('strong')?.textContent).toBe('always conserved');
    expect(prose.querySelector('code')?.textContent).toBe('ΔU = Q - W');
    expect(prose.querySelectorAll('li').length).toBe(2);
    expect(prose.querySelector('.katex')).not.toBeNull();
  });
});
