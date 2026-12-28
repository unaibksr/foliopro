import { loadKatex } from './katexLoader';

/**
 * Lazy-loaded Markdown + LaTeX <-> HTML conversion pipeline.
 * Dynamically imports unified, remark-*, rehype-*, and turndown only when needed.
 */

let markdownToHtmlFn: ((md: string) => Promise<string>) | null = null;
let htmlToMarkdownFn: ((html: string) => string) | null = null;

async function getMarkdownToHtml() {
  if (markdownToHtmlFn) return markdownToHtmlFn;

  const [
    { unified },
    { default: remarkParse },
    { default: remarkGfm },
    { default: remarkMath },
    { default: remarkRehype },
    { default: rehypeKatex },
    { default: rehypeSanitize, defaultSchema },
    { default: rehypeStringify },
  ] = await Promise.all([
    import('unified'),
    import('remark-parse'),
    import('remark-gfm'),
    import('remark-math'),
    import('remark-rehype'),
    import('rehype-katex'),
    import('rehype-sanitize'),
    import('rehype-stringify'),
  ]);

  // Allow KaTeX math classes/attributes & task list inputs while keeping XSS stripped
  const safeSchema = {
    ...defaultSchema,
    tagNames: [
      ...(defaultSchema.tagNames ?? []),
      'math',
      'semantics',
      'mrow',
      'mi',
      'mo',
      'mn',
      'msup',
      'msub',
      'msubsup',
      'mfrac',
      'msqrt',
      'mroot',
      'mtext',
      'mspace',
      'mtable',
      'mtr',
      'mtd',
      'annotation',
      'span',
      'div',
      'input',
      'mark',
    ],
    attributes: {
      ...(defaultSchema.attributes ?? {}),
      '*': [
        ...((defaultSchema.attributes?.['*'] as string[]) ?? []),
        'className',
        'style',
        'dir',
        'ariaHidden',
      ],
      span: [
        ...((defaultSchema.attributes?.span as string[]) ?? []),
        'className',
        'style',
        'ariaHidden',
        'dataMath',
        'dataLatex',
        'dataCloze',
      ],
      div: [
        ...((defaultSchema.attributes?.div as string[]) ?? []),
        'className',
        'style',
        'dataMath',
        'dataLatex',
      ],
      code: [
        ...((defaultSchema.attributes?.code as string[]) ?? []),
        'className',
      ],
      input: ['type', 'checked', 'disabled'],
      annotation: ['encoding'],
    },
  };

  markdownToHtmlFn = async (md: string) => {
    if (!md.trim()) return '';
    if (md.includes('$')) {
      await loadKatex();
    }
    const file = await unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkMath)
      .use(remarkRehype, { allowDangerousHtml: false })
      .use(rehypeKatex)
      .use(rehypeSanitize, safeSchema)
      .use(rehypeStringify)
      .process(md);
    return String(file);
  };

  return markdownToHtmlFn;
}

/**
 * Converts Markdown + LaTeX (`$...$`, `$$...$$`) to sanitized HTML.
 * Also supports converting `$...$`/`$$...$$` into TipTap math node HTML when
 * `forEditor` is true so pasted or AI-inserted equations stay editable in TipTap.
 */
export async function markdownToHtml(
  markdown: string,
  options: { forEditor?: boolean } = {},
): Promise<string> {
  if (!markdown.trim()) return '';

  if (options.forEditor) {
    // Protect math tokens into editable TipTap math nodes before remark runs
    const mathTokens: Array<{ placeholder: string; html: string }> = [];
    let working = markdown.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => {
      const idx = mathTokens.length;
      const placeholder = `FOLIOMATHBLOCK${idx}TOKEN`;
      const encoded = escapeAttr(expr.trim());
      mathTokens.push({
        placeholder,
        html: `<div data-type="math-block" data-latex="${encoded}"></div>`,
      });
      return `\n\n${placeholder}\n\n`;
    });

    working = working.replace(/(?<!\$)\$(?!\$)([^$\n]+?)(?<!\$)\$(?!\$)/g, (_m, expr: string) => {
      const idx = mathTokens.length;
      const placeholder = `FOLIOMATHINLINE${idx}TOKEN`;
      const encoded = escapeAttr(expr.trim());
      mathTokens.push({
        placeholder,
        html: `<span data-type="math-inline" data-latex="${encoded}"></span>`,
      });
      return placeholder;
    });

    const convert = await getMarkdownToHtml();
    let html = await convert(working);

    for (const token of mathTokens) {
      // Unwrap block tokens if remark wrapped them in <p>...</p>
      html = html.replace(
        new RegExp(`<p>\\s*${token.placeholder}\\s*</p>`, 'g'),
        token.html,
      );
      html = html.replace(new RegExp(token.placeholder, 'g'), token.html);
    }
    return html;
  }

  const convert = await getMarkdownToHtml();
  return convert(markdown);
}

export async function htmlToMarkdown(html: string): Promise<string> {
  if (!html.trim()) return '';
  if (!htmlToMarkdownFn) {
    const { default: TurndownService } = await import('turndown');
    const td = new TurndownService({
      headingStyle: 'atx',
      codeBlockStyle: 'fenced',
      bulletListMarker: '-',
      emDelimiter: '*',
      blankReplacement: (_content, node) => {
        const el = node as HTMLElement;
        if (el.nodeType === 1 && el.getAttribute) {
          const type = el.getAttribute('data-type');
          const latex = el.getAttribute('data-latex') ?? '';
          if (type === 'math-block') return `\n\n$$\n${latex}\n$$\n\n`;
          if (type === 'math-inline') return `$${latex}$`;
          if (el.hasAttribute('data-wikilink-id')) {
            const label = el.getAttribute('data-wikilink-label') || '';
            return `[[${label}]]`;
          }
        }
        return (node as { isBlock?: boolean }).isBlock ? '\n\n' : '';
      },
    });

    td.addRule('mathBlock', {
      filter: (node) =>
        node.nodeName === 'DIV' &&
        (node as HTMLElement).getAttribute('data-type') === 'math-block',
      replacement: (_content, node) => {
        const latex = (node as HTMLElement).getAttribute('data-latex') ?? '';
        return `\n\n$$\n${latex}\n$$\n\n`;
      },
    });

    td.addRule('mathInline', {
      filter: (node) =>
        node.nodeName === 'SPAN' &&
        (node as HTMLElement).getAttribute('data-type') === 'math-inline',
      replacement: (_content, node) => {
        const latex = (node as HTMLElement).getAttribute('data-latex') ?? '';
        return `$${latex}$`;
      },
    });

    td.addRule('clozeSpan', {
      filter: (node) =>
        node.nodeName === 'SPAN' &&
        (node as HTMLElement).hasAttribute('data-cloze'),
      replacement: (content) => `{{${content}}}`,
    });

    td.addRule('wikiLink', {
      filter: (node) =>
        node.nodeName === 'SPAN' &&
        (node as HTMLElement).hasAttribute('data-wikilink-id'),
      replacement: (_content, node) => {
        const label =
          (node as HTMLElement).getAttribute('data-wikilink-label') ||
          node.textContent ||
          '';
        return `[[${label}]]`;
      },
    });

    td.addRule('taskListItem', {
      filter: (node) =>
        node.nodeName === 'LI' &&
        (node as HTMLElement).hasAttribute('data-checked'),
      replacement: (content, node) => {
        const checked =
          (node as HTMLElement).getAttribute('data-checked') === 'true';
        return `- [${checked ? 'x' : ' '}] ${content.trim()}\n`;
      },
    });

    htmlToMarkdownFn = (input: string) => td.turndown(input);
  }
  return htmlToMarkdownFn(html);
}

/**
 * Heuristic to detect if pasted plain text looks like Markdown or LaTeX.
 */
export function looksLikeMarkdownOrLatex(text: string): boolean {
  if (!text || text.length < 3) return false;
  return (
    /^#{1,6}\s+.+/m.test(text) ||
    /```[\s\S]*?```/.test(text) ||
    /\$\$[\s\S]+?\$\$/.test(text) ||
    /(?<!\$)\$(?!\$)[^$\n]+?(?<!\$)\$(?!\$)/.test(text) ||
    /^\s*[-*+]\s+\[[ xX]\]\s+/m.test(text) ||
    /^\s*>\s+.+/m.test(text) ||
    /\*\*[^*]+\*\*/.test(text) ||
    /^\|.+\|\s*\n\|[-:\s|]+\|/m.test(text)
  );
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
