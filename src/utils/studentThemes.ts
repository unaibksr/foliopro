export type StudentThemeKey = 'red' | 'purple' | 'orange';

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
    metaLight: '#fef2f2',
    metaDark: '#140608',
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
    metaLight: '#f5f3ff',
    metaDark: '#0e0818',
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
    metaLight: '#fff7ed',
    metaDark: '#160b04',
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
};

export function isStudentThemeKey(value: unknown): value is StudentThemeKey {
  return value === 'red' || value === 'purple' || value === 'orange';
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

  if (/\bred\b/i.test(name)) return 'red';
  if (/\bpurple\b/i.test(name)) return 'purple';
  if (/\borange\b/i.test(name)) return 'orange';
  return null;
}

export function getStudentTheme(
  student?: { name: string; theme?: StudentThemeKey } | null,
): StudentThemePalette | null {
  if (!student) return null;
  const key = inferStudentTheme(student);
  return key ? STUDENT_THEMES[key] : null;
}
