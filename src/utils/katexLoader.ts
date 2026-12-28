type KatexModule = typeof import('katex');

let katexPromise: Promise<KatexModule> | null = null;
let katexCssLoaded = false;

export async function loadKatex(): Promise<KatexModule> {
  if (!katexCssLoaded) {
    katexCssLoaded = true;
    void import('katex/dist/katex.min.css');
  }
  if (!katexPromise) {
    katexPromise = import('katex');
  }
  return katexPromise;
}

export async function renderLatexToHtml(
  latex: string,
  displayMode: boolean,
): Promise<string> {
  const katex = await loadKatex();
  try {
    return katex.default.renderToString(latex, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
    });
  } catch {
    return `<span class="text-rose-500 font-mono text-xs">${escapeHtml(latex)}</span>`;
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
