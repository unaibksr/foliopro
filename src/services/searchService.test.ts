import { describe, expect, it } from 'vitest';
import { FolioSearchService } from './searchService';
import type { NoteMeta } from '../types/note';
import { normalizeScriptForSearch } from '../utils/urduNormalize';

function makeMeta(overrides: Partial<NoteMeta>): NoteMeta {
  return {
    id: overrides.id ?? 'n1',
    title: overrides.title ?? 'Untitled',
    snippet: overrides.snippet ?? '',
    folderId: null,
    subject: overrides.subject ?? null,
    pinned: false,
    tags: overrides.tags ?? [],
    links: [],
    wordCount: 10,
    readingTime: 1,
    updatedAt: Date.now(),
    synced: true,
    deleted: false,
  };
}

describe('MiniSearch with Urdu/Arabic script normalization', () => {
  it('folds Arabic/Urdu Kaf, Yeh, Heh and strips tashkeel diacritics', () => {
    // Arabic keyboard "كِتَاب" vs Urdu keyboard "کتاب"
    expect(normalizeScriptForSearch('كِتَاب')).toBe(
      normalizeScriptForSearch('کتاب'),
    );
    // Arabic Yeh/Heh "مدينہ" vs "مدينة" vs "مدینہ"
    expect(normalizeScriptForSearch('مدينة')).toBe(
      normalizeScriptForSearch('مدینہ'),
    );
  });

  it('finds Urdu notes using Arabic keyboard characters or without harakat', () => {
    const svc = new FolioSearchService();
    const metas = [
      makeMeta({
        id: 'urdu-1',
        title: 'اردو ادب کی تاریخ',
        subject: 'Urdu',
        snippet: 'غالب کی شاعری اور کتابوں کا مطالعہ',
      }),
      makeMeta({
        id: 'en-1',
        title: 'Quantum Mechanics',
        subject: 'Physics',
        snippet: 'Schrodinger wave equation and eigenstates',
      }),
    ];
    const bodies = new Map<string, string>([
      ['urdu-1', 'غالب کی شاعری اور کتابوں کا مطالعہ بہت اہم ہے۔'],
      ['en-1', 'Schrodinger wave equation and eigenstates in quantum physics.'],
    ]);

    svc.rebuild(metas, bodies);

    // Search with Arabic Kaf + diacritics for Urdu word "کتاب"
    const urduHits = svc.search('كِتَاب');
    expect(urduHits.length).toBe(1);
    expect(urduHits[0].id).toBe('urdu-1');

    // Search with slight typo (fuzzy) in English
    const enHits = svc.search('Quantm');
    expect(enHits.length).toBe(1);
    expect(enHits[0].id).toBe('en-1');
  });
});
