export type StudentThemeKey =
  | 'red'
  | 'purple'
  | 'orange'
  | 'blue'
  | 'green'
  | 'pink'
  | 'teal'
  | 'yellow';

export interface StudentThemePalette {
  key: StudentThemeKey;
  label: string;
  accent: string;
  metaLight: string;
  metaDark: string;
  avatarClass: string;
  cardClass: string;
  pillClass: string;
  pillActiveClass: string;
  dotClass: string;
  badgeClass: string;
}

export interface DefaultStudentSpec {
  id: string;
  name: string;
  aliases: string[];
  theme: StudentThemeKey;
}

export const STUDENT_THEME_KEYS: StudentThemeKey[] = [
  'red',
  'purple',
  'orange',
  'blue',
  'green',
  'pink',
  'teal',
  'yellow',
];

export const DEFAULT_STUDENTS: DefaultStudentSpec[] = [
  {
    id: 'stu_8_red',
    name: '8 Red',
    aliases: ['8 red', 'eight red', '8-red', '8red'],
    theme: 'red',
  },
  {
    id: 'stu_6_purple',
    name: '6 Purple',
    aliases: ['6 purple', 'six purple', '6-purple', '6purple'],
    theme: 'purple',
  },
  {
    id: 'stu_4_orange',
    name: '4 Orange',
    aliases: ['4 orange', 'four orange', '4-orange', '4orange'],
    theme: 'orange',
  },
];

export const STUDENT_THEMES: Record<StudentThemeKey, StudentThemePalette> = {
  red: {
    key: 'red',
    label: 'Red',
    accent: '#dc2626',
    metaLight: '#fce3e3',
    metaDark: '#230b0d',
    avatarClass: 'bg-red-500/20 text-red-700 dark:bg-red-500/25 dark:text-red-300',
    cardClass:
      'border-red-500/30 bg-red-500/[0.08] hover:border-red-500/60 hover:bg-red-500/[0.15] dark:border-red-400/30 dark:bg-red-500/[0.12] dark:hover:border-red-400/60 dark:hover:bg-red-500/[0.20]',
    pillClass:
      'border border-red-500/30 bg-red-500/10 text-red-700 hover:border-red-500/60 dark:border-red-400/30 dark:bg-red-500/15 dark:text-red-300',
    pillActiveClass: 'bg-red-600 text-white shadow-xs dark:bg-red-500 dark:text-white',
    dotClass: 'bg-red-500',
    badgeClass: 'bg-red-500/15 text-red-700 dark:bg-red-500/20 dark:text-red-300',
  },
  purple: {
    key: 'purple',
    label: 'Purple',
    accent: '#7c3aed',
    metaLight: '#ede3fe',
    metaDark: '#190d2d',
    avatarClass:
      'bg-purple-500/20 text-purple-700 dark:bg-purple-500/25 dark:text-purple-300',
    cardClass:
      'border-purple-500/30 bg-purple-500/[0.08] hover:border-purple-500/60 hover:bg-purple-500/[0.15] dark:border-purple-400/30 dark:bg-purple-500/[0.12] dark:hover:border-purple-400/60 dark:hover:bg-purple-500/[0.20]',
    pillClass:
      'border border-purple-500/30 bg-purple-500/10 text-purple-700 hover:border-purple-500/60 dark:border-purple-400/30 dark:bg-purple-500/15 dark:text-purple-300',
    pillActiveClass:
      'bg-purple-600 text-white shadow-xs dark:bg-purple-500 dark:text-white',
    dotClass: 'bg-purple-500',
    badgeClass:
      'bg-purple-500/15 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300',
  },
  orange: {
    key: 'orange',
    label: 'Orange',
    accent: '#ea580c',
    metaLight: '#fde7d4',
    metaDark: '#261207',
    avatarClass:
      'bg-orange-500/20 text-orange-700 dark:bg-orange-500/25 dark:text-orange-300',
    cardClass:
      'border-orange-500/30 bg-orange-500/[0.08] hover:border-orange-500/60 hover:bg-orange-500/[0.15] dark:border-orange-400/30 dark:bg-orange-500/[0.12] dark:hover:border-orange-400/60 dark:hover:bg-orange-500/[0.20]',
    pillClass:
      'border border-orange-500/30 bg-orange-500/10 text-orange-700 hover:border-orange-500/60 dark:border-orange-400/30 dark:bg-orange-500/15 dark:text-orange-300',
    pillActiveClass:
      'bg-orange-600 text-white shadow-xs dark:bg-orange-500 dark:text-white',
    dotClass: 'bg-orange-500',
    badgeClass:
      'bg-orange-500/15 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300',
  },
  blue: {
    key: 'blue',
    label: 'Blue',
    accent: '#2563eb',
    metaLight: '#e0ecfe',
    metaDark: '#0b162a',
    avatarClass: 'bg-blue-500/20 text-blue-700 dark:bg-blue-500/25 dark:text-blue-300',
    cardClass:
      'border-blue-500/30 bg-blue-500/[0.08] hover:border-blue-500/60 hover:bg-blue-500/[0.15] dark:border-blue-400/30 dark:bg-blue-500/[0.12] dark:hover:border-blue-400/60 dark:hover:bg-blue-500/[0.20]',
    pillClass:
      'border border-blue-500/30 bg-blue-500/10 text-blue-700 hover:border-blue-500/60 dark:border-blue-400/30 dark:bg-blue-500/15 dark:text-blue-300',
    pillActiveClass: 'bg-blue-600 text-white shadow-xs dark:bg-blue-500 dark:text-white',
    dotClass: 'bg-blue-500',
    badgeClass: 'bg-blue-500/15 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300',
  },
  green: {
    key: 'green',
    label: 'Green',
    accent: '#16a34a',
    metaLight: '#dcfce7',
    metaDark: '#091f12',
    avatarClass:
      'bg-green-500/20 text-green-700 dark:bg-green-500/25 dark:text-green-300',
    cardClass:
      'border-green-500/30 bg-green-500/[0.08] hover:border-green-500/60 hover:bg-green-500/[0.15] dark:border-green-400/30 dark:bg-green-500/[0.12] dark:hover:border-green-400/60 dark:hover:bg-green-500/[0.20]',
    pillClass:
      'border border-green-500/30 bg-green-500/10 text-green-700 hover:border-green-500/60 dark:border-green-400/30 dark:bg-green-500/15 dark:text-green-300',
    pillActiveClass:
      'bg-green-600 text-white shadow-xs dark:bg-green-500 dark:text-white',
    dotClass: 'bg-green-500',
    badgeClass:
      'bg-green-500/15 text-green-700 dark:bg-green-500/20 dark:text-green-300',
  },
  pink: {
    key: 'pink',
    label: 'Pink',
    accent: '#db2777',
    metaLight: '#fce2ef',
    metaDark: '#240b18',
    avatarClass: 'bg-pink-500/20 text-pink-700 dark:bg-pink-500/25 dark:text-pink-300',
    cardClass:
      'border-pink-500/30 bg-pink-500/[0.08] hover:border-pink-500/60 hover:bg-pink-500/[0.15] dark:border-pink-400/30 dark:bg-pink-500/[0.12] dark:hover:border-pink-400/60 dark:hover:bg-pink-500/[0.20]',
    pillClass:
      'border border-pink-500/30 bg-pink-500/10 text-pink-700 hover:border-pink-500/60 dark:border-pink-400/30 dark:bg-pink-500/15 dark:text-pink-300',
    pillActiveClass: 'bg-pink-600 text-white shadow-xs dark:bg-pink-500 dark:text-white',
    dotClass: 'bg-pink-500',
    badgeClass: 'bg-pink-500/15 text-pink-700 dark:bg-pink-500/20 dark:text-pink-300',
  },
  teal: {
    key: 'teal',
    label: 'Teal',
    accent: '#0d9488',
    metaLight: '#daf7f4',
    metaDark: '#081f1d',
    avatarClass: 'bg-teal-500/20 text-teal-700 dark:bg-teal-500/25 dark:text-teal-300',
    cardClass:
      'border-teal-500/30 bg-teal-500/[0.08] hover:border-teal-500/60 hover:bg-teal-500/[0.15] dark:border-teal-400/30 dark:bg-teal-500/[0.12] dark:hover:border-teal-400/60 dark:hover:bg-teal-500/[0.20]',
    pillClass:
      'border border-teal-500/30 bg-teal-500/10 text-teal-700 hover:border-teal-500/60 dark:border-teal-400/30 dark:bg-teal-500/15 dark:text-teal-300',
    pillActiveClass: 'bg-teal-600 text-white shadow-xs dark:bg-teal-500 dark:text-white',
    dotClass: 'bg-teal-500',
    badgeClass: 'bg-teal-500/15 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300',
  },
  yellow: {
    key: 'yellow',
    label: 'Yellow',
    accent: '#ca8a04',
    metaLight: '#fef3c7',
    metaDark: '#241a06',
    avatarClass:
      'bg-amber-500/20 text-amber-700 dark:bg-amber-500/25 dark:text-amber-300',
    cardClass:
      'border-amber-500/30 bg-amber-500/[0.08] hover:border-amber-500/60 hover:bg-amber-500/[0.15] dark:border-amber-400/30 dark:bg-amber-500/[0.12] dark:hover:border-amber-400/60 dark:hover:bg-amber-500/[0.20]',
    pillClass:
      'border border-amber-500/30 bg-amber-500/10 text-amber-700 hover:border-amber-500/60 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300',
    pillActiveClass:
      'bg-amber-600 text-white shadow-xs dark:bg-amber-500 dark:text-white',
    dotClass: 'bg-amber-500',
    badgeClass:
      'bg-amber-500/15 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
  },
};

export function isStudentThemeKey(value: unknown): value is StudentThemeKey {
  return (
    typeof value === 'string' &&
    STUDENT_THEME_KEYS.includes(value as StudentThemeKey)
  );
}

export function normalizeStudentName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function matchDefaultStudentSpec(student: {
  id?: string;
  name: string;
}): DefaultStudentSpec | null {
  const normalized = normalizeStudentName(student.name);
  for (const spec of DEFAULT_STUDENTS) {
    if (student.id && spec.id === student.id) return spec;
    if (spec.aliases.includes(normalized)) return spec;
  }
  return null;
}

export function inferStudentTheme(
  input: string | { name: string; theme?: StudentThemeKey },
): StudentThemeKey | null {
  if (typeof input !== 'string' && isStudentThemeKey(input.theme)) {
    return input.theme;
  }
  const name = typeof input === 'string' ? input : input.name;
  const spec = matchDefaultStudentSpec({ name });
  if (spec) return spec.theme;

  if (/\b(red|crimson|scarlet|maroon)\b/i.test(name)) return 'red';
  if (/\b(purple|violet|lavender|lilac)\b/i.test(name)) return 'purple';
  if (/\b(orange|peach|coral)\b/i.test(name)) return 'orange';
  if (/\b(blue|navy|sky|azure|cyan)\b/i.test(name)) return 'blue';
  if (/\b(green|emerald|mint|lime|olive)\b/i.test(name)) return 'green';
  if (/\b(pink|rose|magenta|fuchsia)\b/i.test(name)) return 'pink';
  if (/\b(teal|turquoise|aqua)\b/i.test(name)) return 'teal';
  if (/\b(yellow|gold|amber)\b/i.test(name)) return 'yellow';
  return null;
}

export function hashStudentThemeKey(name: string): StudentThemeKey {
  const normalized = normalizeStudentName(name);
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) | 0;
  }
  return STUDENT_THEME_KEYS[Math.abs(hash) % STUDENT_THEME_KEYS.length];
}

export function getStudentTheme(
  student?: { name: string; theme?: StudentThemeKey } | null,
): StudentThemePalette | null {
  if (!student) return null;
  const key = inferStudentTheme(student) ?? hashStudentThemeKey(student.name);
  return STUDENT_THEMES[key];
}
