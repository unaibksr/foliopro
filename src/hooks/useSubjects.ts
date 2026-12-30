import { useCallback, useEffect, useState } from 'react';
import { SUBJECT_PRESETS } from '../utils/subjects';

const CUSTOM_SUBJECTS_KEY = 'foliopro.customSubjects.v1';

function readStoredCustomSubjects(): string[] {
  try {
    const raw = localStorage.getItem(CUSTOM_SUBJECTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function useSubjects() {
  const [customSubjects, setCustomSubjects] = useState<string[]>(() =>
    readStoredCustomSubjects(),
  );

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_SUBJECTS_KEY, JSON.stringify(customSubjects));
    } catch {
      // ignore storage quota / privacy errors
    }
  }, [customSubjects]);

  const addSubject = useCallback(
    (rawName: string): string | null => {
      const trimmed = rawName.trim();
      if (!trimmed) return null;
      const lower = trimmed.toLowerCase();

      const presetMatch = SUBJECT_PRESETS.find(
        (preset) => preset.name.toLowerCase() === lower,
      );
      if (presetMatch) return presetMatch.name;

      const existingMatch = customSubjects.find(
        (item) => item.toLowerCase() === lower,
      );
      if (existingMatch) return existingMatch;

      setCustomSubjects((prev) => {
        if (prev.some((item) => item.toLowerCase() === lower)) return prev;
        return [...prev, trimmed];
      });
      return trimmed;
    },
    [customSubjects],
  );

  const removeSubject = useCallback((name: string) => {
    const lower = name.trim().toLowerCase();
    setCustomSubjects((prev) =>
      prev.filter((item) => item.toLowerCase() !== lower),
    );
  }, []);

  const reloadSubjects = useCallback(() => {
    setCustomSubjects(readStoredCustomSubjects());
  }, []);

  return {
    customSubjects,
    addSubject,
    removeSubject,
    reloadSubjects,
  };
}
