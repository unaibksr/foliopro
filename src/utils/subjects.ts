export interface SubjectPreset {
  name: string;
  color: string;
  bgClass: string;
}

export const SUBJECT_PRESETS: SubjectPreset[] = [
  { name: 'Mathematics', color: '#2563EB', bgClass: 'bg-blue-500/12 text-blue-600 dark:text-blue-400' },
  { name: 'Physics', color: '#7C3AED', bgClass: 'bg-violet-500/12 text-violet-600 dark:text-violet-400' },
  { name: 'Chemistry', color: '#059669', bgClass: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400' },
  { name: 'Biology', color: '#16A34A', bgClass: 'bg-green-500/12 text-green-600 dark:text-green-400' },
  { name: 'Computer Science', color: '#0891B2', bgClass: 'bg-cyan-500/12 text-cyan-600 dark:text-cyan-400' },
  { name: 'English', color: '#D97706', bgClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-400' },
  { name: 'Urdu', color: '#E11D48', bgClass: 'bg-rose-500/12 text-rose-600 dark:text-rose-400' },
  { name: 'Islamic Studies', color: '#0D9488', bgClass: 'bg-teal-500/12 text-teal-600 dark:text-teal-400' },
  { name: 'History', color: '#B45309', bgClass: 'bg-orange-500/12 text-orange-700 dark:text-orange-400' },
  { name: 'Economics', color: '#4F46E5', bgClass: 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400' },
];

export const FOLDER_COLORS = [
  '#B46E1E',
  '#2563EB',
  '#059669',
  '#E11D48',
  '#7C3AED',
  '#0891B2',
  '#D97706',
  '#4F46E5',
];

export function getSubjectColor(subject?: string | null): string {
  if (!subject) return '#746F66';
  const preset = SUBJECT_PRESETS.find(
    (s) => s.name.toLowerCase() === subject.trim().toLowerCase(),
  );
  if (preset) return preset.color;
  // Deterministic color from name hash
  let hash = 0;
  for (let i = 0; i < subject.length; i++) {
    hash = (hash * 31 + subject.charCodeAt(i)) | 0;
  }
  return FOLDER_COLORS[Math.abs(hash) % FOLDER_COLORS.length];
}
