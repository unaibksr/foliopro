import MiniSearch from 'minisearch';
import type { NoteMeta } from '../types/note';
import { normalizeScriptForSearch } from '../utils/urduNormalize';

export interface SearchDocument {
  id: string;
  title: string;
  subject: string;
  tagsText: string;
  snippet: string;
  plainText: string;
}

export interface SearchHit {
  id: string;
  score: number;
  terms: string[];
  excerpt: string;
}

/**
 * Splits text into script-aware tokens (keeps Arabic/Urdu/Latin/digits).
 */
function tokenizeScriptAware(text: string): string[] {
  if (!text) return [];
  return text
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .map((t) => t.trim())
    .filter(Boolean);
}

export class FolioSearchService {
  private miniSearch: MiniSearch<SearchDocument>;
  private docs = new Map<string, SearchDocument>();

  constructor() {
    this.miniSearch = new MiniSearch<SearchDocument>({
      fields: ['title', 'subject', 'tagsText', 'plainText'],
      storeFields: ['title', 'snippet', 'subject'],
      tokenize: tokenizeScriptAware,
      processTerm: (term) => {
        const normalized = normalizeScriptForSearch(term);
        return normalized.length > 0 ? normalized : null;
      },
      searchOptions: {
        boost: { title: 3, subject: 2, tagsText: 2, plainText: 1 },
        fuzzy: (term) => (term.length > 3 ? 0.2 : false),
        prefix: true,
        combineWith: 'AND',
      },
    });
  }

  public clear(): void {
    this.miniSearch.removeAll();
    this.docs.clear();
  }

  public rebuild(
    metas: NoteMeta[],
    bodyMap: Map<string, string>,
  ): void {
    this.clear();
    const docs: SearchDocument[] = [];
    for (const meta of metas) {
      if (meta.deleted) continue;
      const doc: SearchDocument = {
        id: meta.id,
        title: meta.title || 'Untitled',
        subject: meta.subject ?? '',
        tagsText: meta.tags.join(' '),
        snippet: meta.snippet,
        plainText: bodyMap.get(meta.id) ?? meta.snippet,
      };
      this.docs.set(doc.id, doc);
      docs.push(doc);
    }
    if (docs.length > 0) {
      this.miniSearch.addAll(docs);
    }
  }

  public upsert(meta: NoteMeta, plainText?: string): void {
    if (this.docs.has(meta.id)) {
      this.miniSearch.discard(meta.id);
      this.docs.delete(meta.id);
    }
    if (meta.deleted) return;

    const doc: SearchDocument = {
      id: meta.id,
      title: meta.title || 'Untitled',
      subject: meta.subject ?? '',
      tagsText: meta.tags.join(' '),
      snippet: meta.snippet,
      plainText: plainText ?? meta.snippet,
    };
    this.docs.set(doc.id, doc);
    this.miniSearch.add(doc);
  }

  public remove(id: string): void {
    if (this.docs.has(id)) {
      this.miniSearch.discard(id);
      this.docs.delete(id);
    }
  }

  public search(query: string, limit = 25): SearchHit[] {
    const trimmed = query.trim();
    if (!trimmed) return [];

    // Try strict AND first, fall back to OR for multi-word loose matches
    let results = this.miniSearch.search(trimmed);
    if (results.length === 0 && trimmed.includes(' ')) {
      results = this.miniSearch.search(trimmed, { combineWith: 'OR' });
    }

    return results.slice(0, limit).map((res) => {
      const doc = this.docs.get(res.id);
      return {
        id: res.id,
        score: res.score,
        terms: res.terms,
        excerpt: buildMatchExcerpt(doc?.plainText || doc?.snippet || '', res.terms),
      };
    });
  }
}

export function buildMatchExcerpt(
  text: string,
  terms: string[],
  radius = 60,
): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (terms.length === 0) return clean.slice(0, 140);

  const normalizedFull = normalizeScriptForSearch(clean);
  const firstTerm = normalizeScriptForSearch(terms[0] ?? '');
  const idx = firstTerm ? normalizedFull.indexOf(firstTerm) : -1;

  if (idx < 0) {
    return clean.length > 140 ? `${clean.slice(0, 139)}…` : clean;
  }

  const start = Math.max(0, idx - radius);
  const end = Math.min(clean.length, idx + firstTerm.length + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

export const searchService = new FolioSearchService();
