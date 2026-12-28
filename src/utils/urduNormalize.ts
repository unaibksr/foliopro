/**
 * Urdu / Arabic / Persian script detection, normalization for search,
 * and on-demand Nastaliq / Naskh font loading.
 */

// Arabic, Arabic Supplement, Arabic Extended, Presentation Forms A & B
export const RTL_CHAR_REGEX =
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

// Diacritics / Harakat / Tashkeel + Tatweel (kashida)
const ARABIC_DIACRITICS_REGEX =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u0640]/g;

/**
 * Normalizes Urdu & Arabic orthography so searches match regardless of
 * keyboard layout (Arabic vs Urdu Kaf/Yeh/Heh, Alef variants, or harakat).
 */
export function normalizeScriptForSearch(input: string): string {
  if (!input) return '';
  return input
    .normalize('NFKC')
    .replace(ARABIC_DIACRITICS_REGEX, '')
    // Fold Alef variants
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
    // Fold Urdu Kaf (ک U+06A9) and Arabic Kaf (ك U+0643) -> ک
    .replace(/\u0643/g, '\u06A9')
    // Fold Arabic Yeh (ي U+064A), Alef Maksura (ى U+0649), Urdu Bari Yeh (ے U+06D2) -> ی (U+06CC)
    .replace(/[\u064A\u0649\u06D2\u06D3]/g, '\u06CC')
    // Fold Arabic Heh (ه U+0647), Urdu Goal Heh (ہ U+06C1), Doachashmee Heh (ھ U+06BE), Teh Marbuta (ة U+0629) -> ہ
    .replace(/[\u0647\u06BE\u0629\u06C2\u06C3]/g, '\u06C1')
    // Fold Urdu Noon Ghunna (ں U+06BA) -> ن (U+0646)
    .replace(/\u06BA/g, '\u0646')
    // Fold Waw with Hamza (ؤ) -> و
    .replace(/\u0624/g, '\u0648')
    .toLowerCase()
    .trim();
}

export function containsRtlScript(text: string): boolean {
  return RTL_CHAR_REGEX.test(text);
}

/**
 * Determines whether a block of text is predominantly RTL based on the first
 * strong directional character or RTL character ratio.
 */
export function shouldBlockBeRtl(text: string): boolean {
  if (!text) return false;
  if (!RTL_CHAR_REGEX.test(text)) return false;
  let rtlCount = 0;
  let latinCount = 0;
  for (const ch of text) {
    if (RTL_CHAR_REGEX.test(ch)) {
      rtlCount++;
    } else if (/[A-Za-z]/.test(ch)) {
      latinCount++;
    }
  }
  return rtlCount > 0 && rtlCount >= latinCount * 0.4;
}

const NASTALIQ_LINK_ID = 'foliopro-rtl-fonts';
const NASTALIQ_STYLESHEET_URL =
  'https://fonts.googleapis.com/css2?family=Noto+Naskh+Arabic:wght@400;600;700&family=Noto+Nastaliq+Urdu:wght@400;600;700&display=swap';

let rtlFontsInjected = false;

/**
 * Lazy-loads Noto Nastaliq Urdu & Noto Naskh Arabic fonts on first RTL detection
 * or when the user selects Urdu Nastaliq font mode.
 */
export function ensureRtlFontsLoaded(): void {
  if (
    rtlFontsInjected ||
    typeof document === 'undefined' ||
    import.meta.env.MODE === 'test'
  ) {
    return;
  }
  if (document.getElementById(NASTALIQ_LINK_ID)) {
    rtlFontsInjected = true;
    return;
  }
  const link = document.createElement('link');
  link.id = NASTALIQ_LINK_ID;
  link.rel = 'stylesheet';
  link.href = NASTALIQ_STYLESHEET_URL;
  document.head.appendChild(link);
  rtlFontsInjected = true;
}
