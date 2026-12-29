import { useCallback, useEffect, useState } from 'react';
import type {
  AppearancePreferences,
  EditorFontFamily,
  ThemeMode,
} from '../types/note';
import { ensureRtlFontsLoaded } from '../utils/urduNormalize';

const THEME_KEY = 'foliopro-theme';
const FONT_SCALE_KEY = 'foliopro-font-scale';
const PREFS_KEY = 'foliopro-appearance-prefs';

function readInitialPreferences(): AppearancePreferences {
  let theme: ThemeMode = 'light';
  let fontScale = 16;
  let fontFamily: EditorFontFamily = 'serif';
  let studyHighlightTheme = false;
  let colonHighlights = true;
  let quoteHighlights = true;

  try {
    const savedTheme = localStorage.getItem(THEME_KEY);
    if (savedTheme === 'dark' || savedTheme === 'light') {
      theme = savedTheme;
    } else if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ) {
      theme = 'dark';
    }

    const savedScale = parseFloat(localStorage.getItem(FONT_SCALE_KEY) ?? '');
    if (!Number.isNaN(savedScale) && savedScale >= 12 && savedScale <= 24) {
      fontScale = savedScale;
    }

    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppearancePreferences>;
      if (parsed.fontFamily) fontFamily = parsed.fontFamily;
      if (typeof parsed.studyHighlightTheme === 'boolean') {
        studyHighlightTheme = parsed.studyHighlightTheme;
      }
      if (typeof parsed.colonHighlights === 'boolean') {
        colonHighlights = parsed.colonHighlights;
      }
      if (typeof parsed.quoteHighlights === 'boolean') {
        quoteHighlights = parsed.quoteHighlights;
      }
    }
  } catch {
    // defaults
  }

  return {
    theme,
    fontScale,
    fontFamily,
    studyHighlightTheme,
    colonHighlights,
    quoteHighlights,
  };
}

export function useAppearance() {
  const [prefs, setPrefs] = useState<AppearancePreferences>(readInitialPreferences);

  useEffect(() => {
    const root = document.documentElement;
    if (prefs.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', prefs.theme === 'dark' ? '#000000' : '#FAF8F4');
    }

    root.style.fontSize = `${prefs.fontScale}px`;

    if (prefs.fontFamily === 'urdu') {
      ensureRtlFontsLoaded();
    }

    try {
      localStorage.setItem(THEME_KEY, prefs.theme);
      localStorage.setItem(FONT_SCALE_KEY, String(prefs.fontScale));
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          fontFamily: prefs.fontFamily,
          studyHighlightTheme: prefs.studyHighlightTheme,
          colonHighlights: prefs.colonHighlights,
          quoteHighlights: prefs.quoteHighlights,
        }),
      );
    } catch {
      // ignore
    }
  }, [prefs]);

  const toggleTheme = useCallback(() => {
    setPrefs((p) => ({ ...p, theme: p.theme === 'dark' ? 'light' : 'dark' }));
  }, []);

  const setTheme = useCallback((theme: ThemeMode) => {
    setPrefs((p) => ({ ...p, theme }));
  }, []);

  const setFontFamily = useCallback((fontFamily: EditorFontFamily) => {
    if (fontFamily === 'urdu') ensureRtlFontsLoaded();
    setPrefs((p) => ({ ...p, fontFamily }));
  }, []);

  const adjustFontScale = useCallback((delta: number | 'reset') => {
    setPrefs((p) => ({
      ...p,
      fontScale:
        delta === 'reset'
          ? 16
          : Math.min(24, Math.max(12, p.fontScale + delta)),
    }));
  }, []);

  const toggleStudyHighlight = useCallback(() => {
    setPrefs((p) => ({ ...p, studyHighlightTheme: !p.studyHighlightTheme }));
  }, []);

  const toggleColonHighlights = useCallback(() => {
    setPrefs((p) => ({ ...p, colonHighlights: !p.colonHighlights }));
  }, []);

  const toggleQuoteHighlights = useCallback(() => {
    setPrefs((p) => ({ ...p, quoteHighlights: !p.quoteHighlights }));
  }, []);

  return {
    appearance: prefs,
    toggleTheme,
    setTheme,
    setFontFamily,
    adjustFontScale,
    toggleStudyHighlight,
    toggleColonHighlights,
    toggleQuoteHighlights,
  };
}
