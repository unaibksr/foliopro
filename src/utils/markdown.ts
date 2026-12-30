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
      ...defaultSchema.attributes,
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

const INLINE_MATH_RE = /(?<!\$)\$(?!\$)([^$\n]+?)(?<!\$)\$(?!\$)(?!\d)/g;
const BLOCK_MATH_RE = /\$\$([\s\S]+?)\$\$/g;
const CURRENCY_SPAN_RE = /^\d[\d,.]*\s+.*\s$/;

const ZERO_WIDTH_RE = /[\u200B\uFEFF\u2060\u00AD]/g;
const EXOTIC_SPACE_RE = /[\u00A0\u202F\u2007\u2009\u200A]/g;
const UNICODE_BULLET_LINE_RE = /^([ \t]*)[•◦▪▫‣⁃][ \t]+/gm;

function isLikelyInlineMath(expr: string): boolean {
  const trimmed = expr.trim();
  if (!trimmed) return false;
  if (CURRENCY_SPAN_RE.test(expr)) return false;
  return true;
}

function cleanTextWhitespace(text: string): string {
  return text.replace(ZERO_WIDTH_RE, '').replace(EXOTIC_SPACE_RE, ' ');
}

/**
 * Splits input into fenced code block segments and non-fenced segments using a
 * line-based state machine so prose transforms never mutate fenced code.
 */
function splitByFencedCode(
  input: string,
): Array<{ text: string; isCode: boolean }> {
  const lines = input.split('\n');
  const segments: Array<{ text: string; isCode: boolean }> = [];
  let buffer: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  const flush = (isCode: boolean) => {
    if (buffer.length > 0) {
      segments.push({ text: buffer.join('\n'), isCode });
      buffer = [];
    }
  };

  for (const line of lines) {
    if (!inFence) {
      const openMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line);
      if (openMatch) {
        flush(false);
        inFence = true;
        fenceChar = openMatch[1][0];
        fenceLen = openMatch[1].length;
        buffer.push(line);
        continue;
      }
      buffer.push(line);
    } else {
      buffer.push(line);
      const closeRe = new RegExp(
        `^[ \\t]{0,3}\\${fenceChar}{${fenceLen},}[ \\t]*$`,
      );
      if (closeRe.test(line)) {
        flush(true);
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
      }
    }
  }

  flush(inFence);
  return segments;
}

/**
 * Applies `fn` only to prose segments outside both fenced code blocks and
 * inline code spans (`...`).
 */
function transformProseOutsideCode(
  input: string,
  fn: (prose: string) => string,
): string {
  return splitByFencedCode(input)
    .map((segment) => {
      if (segment.isCode) return segment.text;
      return transformInlineProse(segment.text, fn);
    })
    .join('\n');
}

function transformInlineProse(
  text: string,
  fn: (prose: string) => string,
): string {
  const parts: string[] = [];
  let i = 0;
  let proseStart = 0;

  while (i < text.length) {
    if (text[i] === '`') {
      let tickLen = 1;
      while (i + tickLen < text.length && text[i + tickLen] === '`') {
        tickLen++;
      }
      const closeIdx = findClosingBackticks(text, i + tickLen, tickLen);
      if (closeIdx !== -1) {
        if (i > proseStart) {
          parts.push(fn(text.slice(proseStart, i)));
        }
        parts.push(text.slice(i, closeIdx + tickLen));
        i = closeIdx + tickLen;
        proseStart = i;
        continue;
      }
      i += tickLen;
      continue;
    }
    i++;
  }

  if (proseStart < text.length) {
    parts.push(fn(text.slice(proseStart)));
  }

  return parts.join('');
}

function findClosingBackticks(
  text: string,
  start: number,
  tickLen: number,
): number {
  let i = start;
  while (i < text.length) {
    // Inline code spans do not cross blank lines
    if (text[i] === '\n' && text[i + 1] === '\n') return -1;
    if (text[i] === '`') {
      let run = 1;
      while (i + run < text.length && text[i + run] === '`') {
        run++;
      }
      if (run === tickLen) return i;
      i += run;
      continue;
    }
    i++;
  }
  return -1;
}

/**
 * Normalizes mobile-copied Markdown & LaTeX text (CRLF, NBSP/exotic spaces,
 * zero-width characters excluding ZWNJ/ZWJ, Unicode bullet lines, and
 * `\(...\)` / `\[...\]` LaTeX delimiters) while preserving code blocks.
 */
export function normalizeMarkdownInput(raw: string): string {
  if (!raw) return '';
  const cleaned = cleanTextWhitespace(raw.replace(/\r\n?/g, '\n'));

  const withBullets = splitByFencedCode(cleaned)
    .map((segment) =>
      segment.isCode
        ? segment.text
        : segment.text.replace(UNICODE_BULLET_LINE_RE, '$1- '),
    )
    .join('\n');

  return transformProseOutsideCode(withBullets, (prose) =>
    prose
      .replace(/\\\[([\s\S]+?)\\\]/g, (match, expr: string) =>
        expr.trim() ? `\n\n$$\n${expr.trim()}\n$$\n\n` : match,
      )
      .replace(/\\\(([^\n]+?)\\\)/g, (match, expr: string) =>
        expr.trim() ? `$${expr.trim()}$` : match,
      ),
  );
}

/**
 * Converts Markdown + LaTeX (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`) to
 * sanitized HTML. Also converts math delimiters into TipTap math node HTML when
 * `forEditor` is true so pasted or AI-inserted equations stay editable in TipTap.
 */
export async function markdownToHtml(
  markdown: string,
  options: { forEditor?: boolean } = {},
): Promise<string> {
  const normalized = normalizeMarkdownInput(markdown);
  if (!normalized.trim()) return '';

  if (options.forEditor) {
    // Protect math tokens into editable TipTap math nodes before remark runs,
    // ignoring fenced code blocks and inline code spans.
    const mathTokens: Array<{ placeholder: string; html: string }> = [];
    const working = transformProseOutsideCode(normalized, (prose) => {
      const withBlocks = prose.replace(
        BLOCK_MATH_RE,
        (match, expr: string) => {
          if (!expr.trim()) return match;
          const idx = mathTokens.length;
          const placeholder = `FOLIOMATHBLOCK${idx}TOKEN`;
          const encoded = escapeAttr(expr.trim());
          mathTokens.push({
            placeholder,
            html: `<div data-type="math-block" data-latex="${encoded}"></div>`,
          });
          return `\n\n${placeholder}\n\n`;
        },
      );

      return withBlocks.replace(INLINE_MATH_RE, (match, expr: string) => {
        if (!isLikelyInlineMath(expr)) return match;
        const idx = mathTokens.length;
        const placeholder = `FOLIOMATHINLINE${idx}TOKEN`;
        const encoded = escapeAttr(expr.trim());
        mathTokens.push({
          placeholder,
          html: `<span data-type="math-inline" data-latex="${encoded}"></span>`,
        });
        return placeholder;
      });
    });

    const convert = await getMarkdownToHtml();
    let html = await convert(working);

    for (const token of mathTokens) {
      // Unwrap block tokens if remark wrapped them in <p>...</p>; use callback
      // replacers so `$` sequences inside LaTeX are never interpreted.
      html = html.replace(
        new RegExp(`<p>\\s*${token.placeholder}\\s*</p>`, 'g'),
        () => token.html,
      );
      html = html.replace(
        new RegExp(token.placeholder, 'g'),
        () => token.html,
      );
    }
    return html;
  }

  // Trim stray spaces inside inline `$ expr $` in prose so remark-math parses
  // Gemini outputs like `$ \text{H}_2\text{O} $`.
  const prepared = transformProseOutsideCode(normalized, (prose) =>
    prose.replace(INLINE_MATH_RE, (match, expr: string) =>
      isLikelyInlineMath(expr) ? `$${expr.trim()}$` : match,
    ),
  );
  const convert = await getMarkdownToHtml();
  return convert(prepared);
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
  const normalized = normalizeMarkdownInput(text);
  if (!normalized || normalized.trim().length < 3) return false;

  if (
    /^[ \t]{0,3}#{1,6}[ \t]+\S/m.test(normalized) ||
    /```[\s\S]*?```/.test(normalized) ||
    /^[ \t]{0,3}~~~[\s\S]*?^[ \t]{0,3}~~~[ \t]*$/m.test(normalized) ||
    /\$\$[\s\S]+?\$\$/.test(normalized) ||
    /^[ \t]*[-*+][ \t]+\[[ xX]\][ \t]+\S/m.test(normalized) ||
    /^[ \t]*>[ \t]+\S/m.test(normalized) ||
    /\*\*[^\s*](?:[^*\n]*?[^\s*])?\*\*/.test(normalized) ||
    /(?<!\w)__[^\s_](?:[^_\n]*?[^\s_])?__(?!\w)/.test(normalized) ||
    /^[ \t]*\|.+\|[ \t]*\n[ \t]*\|[-:\s|]+\|/m.test(normalized) ||
    /\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)/.test(normalized) ||
    /`[^`\n]+`/.test(normalized) ||
    /~~[^\s~](?:[^~\n]*?[^\s~])?~~/.test(normalized) ||
    /(?<![*\w])\*[^\s*](?:[^*\n]*?[^\s*])?\*(?![*\w])/.test(normalized) ||
    /\n[ \t]*[-*+][ \t]+\S/.test(normalized) ||
    /\n[ \t]*1\.[ \t]+\S/.test(normalized) ||
    /\S[\s\S]*\n[ \t]*(?:---|\*\*\*|___)[ \t]*(?:\n|$)/.test(normalized)
  ) {
    return true;
  }

  const bulletLines = normalized.match(/^[ \t]*[-*+][ \t]+\S/gm);
  if (bulletLines && bulletLines.length >= 2) return true;

  const orderedLines = normalized.match(/^[ \t]*\d+\.[ \t]+\S/gm);
  if (orderedLines && orderedLines.length >= 2) return true;

  INLINE_MATH_RE.lastIndex = 0;
  let mathMatch: RegExpExecArray | null;
  while ((mathMatch = INLINE_MATH_RE.exec(normalized)) !== null) {
    if (isLikelyInlineMath(mathMatch[1])) return true;
  }

  return false;
}

const RICH_ELEMENT_SELECTOR = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
  'blockquote',
  'pre',
  'code',
  'hr',
  'img',
  'figure',
  'figcaption',
  'strong',
  'em',
  'i',
  'u',
  's',
  'del',
  'strike',
  'mark',
  'sub',
  'sup',
  'math',
  '[data-type="math-inline"]',
  '[data-type="math-block"]',
  '[data-math]',
  '[data-latex]',
  '.katex',
  '[data-cloze]',
  '[data-wikilink-id]',
].join(',');

const STRUCTURAL_RICH_SELECTOR = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'table',
  'blockquote',
  'pre',
  'code',
  '.katex',
  '[data-math]',
  '[data-type="math-inline"]',
  '[data-type="math-block"]',
].join(',');

const BLOCK_HTML_TAGS = new Set([
  'P',
  'DIV',
  'LI',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'TR',
  'SECTION',
  'ARTICLE',
  'BLOCKQUOTE',
  'PRE',
]);

function normalizeUrlForCompare(url: string): string {
  return url.trim().replace(/\/+$/, '').toLowerCase();
}

function isBareAutoLink(anchor: Element): boolean {
  const href = anchor.getAttribute('href') || '';
  const text = (anchor.textContent || '').trim();
  if (!href || !text) return false;
  const normHref = normalizeUrlForCompare(href);
  const normText = normalizeUrlForCompare(text);
  if (normHref === normText) return true;
  if (normHref === `mailto:${normText}`) return true;
  if (normHref.replace(/^https?:\/\//, '') === normText) return true;
  return false;
}

function isNormalWeightBoldWrapper(el: Element): boolean {
  const style = el.getAttribute('style') || '';
  return /font-weight\s*:\s*(?:normal|400)\b/i.test(style);
}

/**
 * Checks whether clipboard HTML contains genuine rich formatting (as opposed
 * to mobile wrapper tags like `<meta>`, `<span>`, `<div>`, `<p>`, `<br>`,
 * normal-weight `<b>`, or bare auto-linked URLs).
 */
export function htmlHasRichFormatting(html: string): boolean {
  if (!html || !html.trim()) return false;
  if (html.includes('data-pm-slice')) return true;

  if (typeof DOMParser === 'undefined') {
    return /<(?:h[1-6]|ul|ol|li|table|blockquote|pre|code|hr|img|strong|em|i|u|s|del|strike|mark|sub|sup|math)\b/i.test(
      html,
    );
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (doc.body.querySelector(RICH_ELEMENT_SELECTOR)) return true;

  const boldEls = doc.body.querySelectorAll('b');
  for (const el of boldEls) {
    if (!isNormalWeightBoldWrapper(el)) return true;
  }

  const anchors = doc.body.querySelectorAll('a');
  for (const anchor of anchors) {
    if (!isBareAutoLink(anchor)) return true;
  }

  const styledEls = doc.body.querySelectorAll('[style]');
  for (const el of styledEls) {
    const style = el.getAttribute('style') || '';
    if (
      /font-weight\s*:\s*(?:bold|bolder|[6-9]00)\b/i.test(style) ||
      /font-style\s*:\s*italic\b/i.test(style) ||
      /text-decoration[^;]*\b(?:underline|line-through)\b/i.test(style)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Extracts normalized plain text from trivial wrapper HTML while preserving
 * line breaks and blank spacer paragraphs (`<p><br></p>`, `<div><br></div>`).
 */
export function extractPlainTextFromHtml(html: string): string {
  if (!html || !html.trim()) return '';
  if (typeof DOMParser === 'undefined') {
    return normalizeMarkdownInput(
      html
        .replace(/<(?:script|style|head)[\s\S]*?<\/(?:script|style|head)>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(?:p|div|li|h[1-6]|tr|section|article|blockquote|pre)>/gi, '\n')
        .replace(/<[^>]+>/g, ''),
    );
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const node of doc.querySelectorAll('script, style, meta, title, head')) {
    node.remove();
  }

  const parts: string[] = [];

  const isSpacerBlock = (el: Element): boolean => {
    const text = cleanTextWhitespace(el.textContent || '').trim();
    return text.length === 0;
  };

  const walk = (node: Node) => {
    if (node.nodeType === 3 /* TEXT_NODE */) {
      parts.push(node.nodeValue || '');
      return;
    }
    if (node.nodeType !== 1 /* ELEMENT_NODE */) return;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === 'BR') {
      parts.push('\n');
      return;
    }
    if (BLOCK_HTML_TAGS.has(tag)) {
      if (isSpacerBlock(el)) {
        if (parts.length > 0) parts.push('\n\n');
        return;
      }
      if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
        parts.push('\n');
      }
      for (const child of el.childNodes) {
        walk(child);
      }
      parts.push('\n');
      return;
    }
    for (const child of el.childNodes) {
      walk(child);
    }
  };

  walk(doc.body);
  const raw = parts.join('').replace(/\n{3,}/g, '\n\n').trim();
  return normalizeMarkdownInput(raw);
}

/**
 * Decides whether a clipboard paste should be parsed as Markdown/LaTeX and
 * returns the normalized Markdown string, or `null` to let ProseMirror handle
 * the paste natively as rich HTML or plain text.
 */
export function resolveMarkdownFromClipboard(
  plain: string,
  html: string,
  fallbackSliceText?: string,
): string | null {
  if (html && html.includes('data-pm-slice')) return null;

  const hasHtml = Boolean(html && html.trim());
  const isRich = hasHtml && htmlHasRichFormatting(html);
  const extractedHtml = hasHtml ? extractPlainTextFromHtml(html) : '';

  if (isRich) {
    // Allow mobile wrappers that only carry minor inline styles/links around
    // unmistakably raw Markdown block or bold syntax.
    const doc =
      typeof DOMParser !== 'undefined'
        ? new DOMParser().parseFromString(html, 'text/html')
        : null;
    const hasStructural = doc
      ? Boolean(doc.body.querySelector(STRUCTURAL_RICH_SELECTOR))
      : /<(?:h[1-6]|ul|ol|table|blockquote|pre|code)\b/i.test(html);
    if (hasStructural) return null;

    const unmistakableRawMd =
      /^#{1,6}\s+\S/m.test(extractedHtml) ||
      /\*\*[^\s*](?:[^*\n]*?[^\s*])?\*\*/.test(extractedHtml) ||
      /```[\s\S]*?```/.test(extractedHtml) ||
      /^\|.+\|\s*\n\|[-:\s|]+\|/m.test(extractedHtml);
    if (!unmistakableRawMd) return null;
  }

  const normPlain = normalizeMarkdownInput(plain);
  const normSlice = fallbackSliceText
    ? normalizeMarkdownInput(fallbackSliceText)
    : '';

  let candidate = normPlain;
  if (!candidate) {
    candidate = extractedHtml || normSlice;
  } else if (
    !candidate.includes('\n') &&
    extractedHtml.includes('\n') &&
    looksLikeMarkdownOrLatex(extractedHtml)
  ) {
    candidate = extractedHtml;
  }

  return looksLikeMarkdownOrLatex(candidate) ? candidate : null;
}

function extractTexFromElement(el: Element): string {
  const dataMath = el.getAttribute('data-math');
  if (dataMath && dataMath.trim()) return dataMath.trim();
  const annotation = el.querySelector(
    'annotation[encoding="application/x-tex"]',
  );
  return annotation?.textContent?.trim() || '';
}

function createMathElement(
  doc: Document,
  latex: string,
  displayMode: boolean,
): HTMLElement {
  const el = doc.createElement(displayMode ? 'div' : 'span');
  el.setAttribute('data-type', displayMode ? 'math-block' : 'math-inline');
  el.setAttribute('data-latex', latex);
  return el;
}

const COMBINED_MATH_RE =
  /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([^\n]+?)\\\)|(?<!\$)\$(?!\$)([^$\n]+?)(?<!\$)\$(?!\$)(?!\d)/g;
const STANDALONE_BLOCK_MATH_RE = /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])$/;

/**
 * Normalizes genuinely rich pasted HTML (e.g. desktop or mobile-web Gemini /
 * ChatGPT responses) so KaTeX, `[data-math]`, MathML annotations, and raw
 * LaTeX delimiters become editable TipTap math nodes instead of duplicate text.
 */
export function transformPastedHtmlForEditor(html: string): string {
  if (!html || !html.trim() || html.includes('data-pm-slice')) return html;
  if (typeof DOMParser === 'undefined') return html;

  const doc = new DOMParser().parseFromString(html, 'text/html');

  // 1. Block math first so nested `.katex` elements are not double-processed.
  const blockMathEls = Array.from(
    doc.body.querySelectorAll(
      '.katex-display, [data-math].math-block, div[data-math], math-block[data-math]',
    ),
  );
  for (const el of blockMathEls) {
    if (!el.isConnected) continue;
    const tex = extractTexFromElement(el);
    if (tex) {
      el.replaceWith(createMathElement(doc, tex, true));
    }
  }

  // 2. Inline math elements.
  const inlineMathEls = Array.from(
    doc.body.querySelectorAll(
      '.katex, [data-math].math-inline, span[data-math], math-inline[data-math]',
    ),
  );
  for (const el of inlineMathEls) {
    if (!el.isConnected) continue;
    const tex = extractTexFromElement(el);
    if (tex) {
      el.replaceWith(createMathElement(doc, tex, false));
    }
  }

  // 3. Standalone MathML with TeX annotation.
  const mathMlEls = Array.from(doc.body.querySelectorAll('math'));
  for (const el of mathMlEls) {
    if (!el.isConnected) continue;
    const annotation = el.querySelector(
      'annotation[encoding="application/x-tex"]',
    );
    const tex = annotation?.textContent?.trim() || '';
    if (tex) {
      const displayMode = el.getAttribute('display') === 'block';
      el.replaceWith(createMathElement(doc, tex, displayMode));
    }
  }

  // 4. Unwrap Google/Android `<b style="font-weight: normal">` wrappers.
  const boldEls = Array.from(doc.body.querySelectorAll('b'));
  for (const el of boldEls) {
    if (el.isConnected && isNormalWeightBoldWrapper(el)) {
      el.replaceWith(...Array.from(el.childNodes));
    }
  }

  // 5. Convert standalone `<p>$$...$$</p>` or `<p>\[...\]</p>` into mathBlock.
  const paragraphs = Array.from(doc.body.querySelectorAll('p'));
  for (const p of paragraphs) {
    if (!p.isConnected) continue;
    if (
      p.querySelector(
        'code, pre, [data-type="math-inline"], [data-type="math-block"]',
      )
    ) {
      continue;
    }
    const text = cleanTextWhitespace(p.textContent || '').trim();
    const match = STANDALONE_BLOCK_MATH_RE.exec(text);
    if (match) {
      const tex = (match[1] ?? match[2] ?? '').trim();
      if (tex) {
        p.replaceWith(createMathElement(doc, tex, true));
      }
    }
  }

  // 6. Clean exotic/zero-width chars and convert raw LaTeX delimiters in text
  // nodes outside code/pre/script/style/math elements.
  const showText = doc.defaultView?.NodeFilter?.SHOW_TEXT ?? 4;
  const walker = doc.createTreeWalker(doc.body, showText);
  const textNodes: Text[] = [];
  let current: Node | null;
  while ((current = walker.nextNode()) !== null) {
    const parent = current.parentElement;
    if (
      parent?.closest(
        'code, pre, script, style, [data-type="math-inline"], [data-type="math-block"]',
      )
    ) {
      continue;
    }
    textNodes.push(current as Text);
  }

  for (const textNode of textNodes) {
    const raw = textNode.nodeValue || '';
    const cleaned = cleanTextWhitespace(raw);
    COMBINED_MATH_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    let lastIndex = 0;
    let replaced = false;
    const frag = doc.createDocumentFragment();

    while ((match = COMBINED_MATH_RE.exec(cleaned)) !== null) {
      const blockTex = match[1] ?? match[2];
      const parenTex = match[3];
      const dollarTex = match[4];

      let tex = '';
      let displayMode = false;
      if (blockTex !== undefined) {
        if (!blockTex.trim()) continue;
        tex = blockTex.trim();
        displayMode = true;
      } else if (parenTex !== undefined) {
        if (!parenTex.trim()) continue;
        tex = parenTex.trim();
        displayMode = false;
      } else if (dollarTex !== undefined) {
        if (!isLikelyInlineMath(dollarTex)) continue;
        tex = dollarTex.trim();
        displayMode = false;
      } else {
        continue;
      }

      if (match.index > lastIndex) {
        frag.appendChild(
          doc.createTextNode(cleaned.slice(lastIndex, match.index)),
        );
      }
      frag.appendChild(createMathElement(doc, tex, displayMode));
      lastIndex = match.index + match[0].length;
      replaced = true;
    }

    if (replaced) {
      if (lastIndex < cleaned.length) {
        frag.appendChild(doc.createTextNode(cleaned.slice(lastIndex)));
      }
      textNode.replaceWith(frag);
    } else if (cleaned !== raw) {
      textNode.nodeValue = cleaned;
    }
  }

  return doc.body.innerHTML;
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
