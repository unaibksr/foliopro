import type { AiChatMessage, StudyCard } from '../types/note';
import {
  getSupabaseAnonKey,
  getSupabaseUrl,
  isSupabaseConfigured,
} from './supabaseClient';

const SESSION_GEMINI_KEY = 'foliopro-session-gemini-key';
const SESSION_GROQ_KEY = 'foliopro-session-groq-key';
const SESSION_OPENROUTER_KEY = 'foliopro-session-openrouter-key';

const EDGE_COOLDOWN_MS = 90_000;
const FREE_PROVIDER_BASE_COOLDOWN_MS = 30_000;
const MAX_FREE_PROVIDER_COOLDOWN_MS = 120_000;
const REQUEST_TIMEOUT_MS = 24_000;
const FREE_PROVIDER_TIMEOUT_MS = 9_000;
const FREE_CASCADE_TOTAL_BUDGET_MS = 28_000;

const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
] as const;

const GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-20b',
] as const;

const OPENROUTER_MODELS = [
  'openrouter/free',
  'google/gemma-4-26b-a4b-it:free',
] as const;

const MODEL_LEVEL_HTTP_STATUSES = new Set([400, 404, 422, 429]);

const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'but',
  'if',
  'of',
  'in',
  'on',
  'at',
  'to',
  'for',
  'from',
  'by',
  'with',
  'about',
  'into',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'do',
  'does',
  'did',
  'have',
  'has',
  'had',
  'this',
  'that',
  'these',
  'those',
  'it',
  'its',
  'my',
  'your',
  'me',
  'can',
  'could',
  'would',
  'should',
  'will',
  'what',
  'why',
  'how',
  'when',
  'where',
  'who',
  'which',
  'please',
  'give',
  'tell',
  'explain',
  'simply',
  'simple',
  'very',
  'note',
  'notes',
  'based',
]);

export type AiProviderId =
  | 'gemini-session'
  | 'supabase-edge'
  | 'groq-session'
  | 'openrouter-session'
  | 'free-kilo-auto'
  | 'free-kilo-openrouter'
  | 'free-ovh-llama'
  | 'free-ovh-mistral'
  | 'free-ovh-gpt-oss'
  | 'free-llm7-default'
  | 'free-llm7-fast'
  | 'free-pollinations-openai'
  | 'free-pollinations-fast'
  | 'free-pollinations-text'
  | 'free-pollinations-get'
  | 'browser-builtin-ai'
  | 'offline-study-engine';

let edgeCooldownUntil = 0;
const endpointCooldowns = new Map<string, number>();
const groupCooldowns = new Map<string, number>();
const failureCounts = new Map<string, number>();
let lastWorkingProviderId: AiProviderId | null = null;

function readSessionKey(storageKey: string): string {
  try {
    return sessionStorage.getItem(storageKey) ?? '';
  } catch {
    return '';
  }
}

function writeSessionKey(storageKey: string, key: string): void {
  try {
    if (key) sessionStorage.setItem(storageKey, key);
    else sessionStorage.removeItem(storageKey);
  } catch {
    // ignore storage quota or privacy-mode errors
  }
}

export function getSessionGeminiKey(): string {
  return readSessionKey(SESSION_GEMINI_KEY);
}

export function setSessionGeminiKey(key: string): void {
  writeSessionKey(SESSION_GEMINI_KEY, key);
}

export function getSessionGroqKey(): string {
  return readSessionKey(SESSION_GROQ_KEY);
}

export function setSessionGroqKey(key: string): void {
  writeSessionKey(SESSION_GROQ_KEY, key);
}

export function getSessionOpenRouterKey(): string {
  return readSessionKey(SESSION_OPENROUTER_KEY);
}

export function setSessionOpenRouterKey(key: string): void {
  writeSessionKey(SESSION_OPENROUTER_KEY, key);
}

export function clearAiProviderCooldowns(): void {
  edgeCooldownUntil = 0;
  endpointCooldowns.clear();
  groupCooldowns.clear();
  failureCounts.clear();
}

export function resetEdgeCooldownForTests(): void {
  clearAiProviderCooldowns();
  lastWorkingProviderId = null;
}

if (
  typeof window !== 'undefined' &&
  typeof window.addEventListener === 'function'
) {
  window.addEventListener('online', () => {
    clearAiProviderCooldowns();
  });
}

export function getAiProviderLabel(provider?: string): string {
  if (!provider) return 'Free AI';
  if (provider === 'gemini-session') return 'Gemini';
  if (provider === 'supabase-edge') return 'Cloud AI';
  if (provider === 'groq-session') return 'Groq';
  if (provider === 'openrouter-session') return 'OpenRouter';
  if (provider.startsWith('free-kilo')) return 'Kilo Free AI';
  if (provider.startsWith('free-ovh')) return 'OVH Free AI';
  if (provider.startsWith('free-llm7')) return 'LLM7 Free AI';
  if (provider.startsWith('free-pollinations')) return 'Pollinations AI';
  if (provider === 'browser-builtin-ai') return 'Browser AI';
  if (provider === 'offline-study-engine') return 'Offline Tutor';
  return 'Free AI';
}

function applyCooldown(map: Map<string, number>, key: string): void {
  const nextCount = (failureCounts.get(key) ?? 0) + 1;
  failureCounts.set(key, nextCount);
  const cooldownMs = Math.min(
    FREE_PROVIDER_BASE_COOLDOWN_MS * 2 ** (nextCount - 1),
    MAX_FREE_PROVIDER_COOLDOWN_MS,
  );
  map.set(key, Date.now() + cooldownMs);
}

class HttpStatusError extends Error {
  readonly status: number;

  constructor(status: number, message?: string) {
    super(message ?? `HTTP ${status}`);
    this.name = 'HttpStatusError';
    this.status = status;
  }
}

export interface StudyContext {
  noteTitle: string;
  folderName?: string | null;
  subject?: string | null;
  notePlainText: string;
  selection?: string;
}

export function buildStudySystemPrompt(ctx: StudyContext): string {
  const truncatedNote = ctx.notePlainText.slice(0, 6000);
  return [
    'You are FolioPro Study Assistant — a calm, clear tutor for students.',
    'Rules:',
    '- ALWAYS answer in simple, easy-to-understand English using everyday CEFR A1-B2 vocabulary — including for voice questions and notes in any language (only use Urdu/Arabic script if the student explicitly asks for a translation or word meaning in that language).',
    '- Use short, clear sentences and common words. Avoid hard academic words or jargon; if a technical term appears in the note, explain it immediately in plain everyday English.',
    '- Stay grounded in the student note context and highlighted passage below.',
    '- Use LaTeX ($...$ or $$...$$) ONLY for mathematical formulas/equations; NEVER wrap plain numbers, dates, prices, or bullet labels in $...$.',
    '- When asked for word or sentence meanings (or Synonyms & Antonyms), structure your reply into:',
    '  1. Simple Meaning',
    '  2. Easy Word Meanings',
    '  3. Synonyms',
    '  4. Antonyms',
    '  5. Simple Example',
    '- When asked for Study Flashcards, format each card clearly as:',
    '  Q: <question>',
    '  A: <concise answer>',
    '- When asked for a Quiz (5 MCQs), format each question cleanly as:',
    '  1. <question>',
    '  A) <option>',
    '  B) <option>',
    '  C) <option>',
    '  D) <option>',
    '  Answer: <A/B/C/D> — <short explanation>',
    '',
    `Note Title: ${ctx.noteTitle || 'Untitled'}`,
    ctx.folderName ? `Folder: ${ctx.folderName}` : null,
    ctx.subject ? `Subject: ${ctx.subject}` : null,
    ctx.selection ? `Highlighted Passage:\n"""\n${ctx.selection}\n"""` : null,
    truncatedNote ? `Note Content:\n"""\n${truncatedNote}\n"""` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Strips model reasoning tags and rejects silent HTTP-200 HTML error pages,
 * JSON error envelopes, Pollinations deprecation banners, and gateway errors.
 */
export function sanitizeAndValidateAiResponse(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const cleaned = trimmed.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!cleaned) return '';
  if (/^\s*<think\b/i.test(cleaned)) return '';

  // Reject HTML / Cloudflare challenge pages returned with HTTP 200
  if (
    /^\s*(?:<!doctype\s+html|<html\b|<head\b|<body\b)/i.test(cleaned) ||
    /<title>\s*(?:403|404|500|502|503|504|just a moment|attention required)/i.test(
      cleaned,
    ) ||
    /cf-error-details|attention required!\s*\|\s*cloudflare/i.test(cleaned)
  ) {
    return '';
  }

  // Reject raw JSON error envelopes returned as plain text
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    try {
      const parsed: unknown = JSON.parse(cleaned);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        const hasError = obj.error !== undefined && obj.error !== null;
        const hasChoices = Array.isArray(obj.choices);
        const hasCandidates = Array.isArray(obj.candidates);
        if (hasError && !hasChoices && !hasCandidates) {
          return '';
        }
      }
    } catch {
      // Not JSON — keep checking as text
    }
  }

  // Reject Pollinations deprecation notices & short gateway error banners
  if (
    /pollinations\s+legacy\s+text\s+api\s+is\s+being\s+deprecated/i.test(
      cleaned,
    ) ||
    /migrate\s+to\s+(?:our\s+new\s+service|https?:\/\/enter\.pollinations\.ai)/i.test(
      cleaned,
    )
  ) {
    return '';
  }

  if (
    cleaned.length < 320 &&
    /^(?:(?:http\s*)?\d{3}\s*[:-]?\s*)?(?:upstream error|bad gateway|service unavailable|too many requests|rate limit exceeded|forbidden|unauthorized|quota exceeded|api key required|invalid api key|queue full|model not found|internal server error)\b/i.test(
      cleaned,
    )
  ) {
    return '';
  }

  return cleaned;
}

function extractOpenAiText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const record = payload as {
    choices?: Array<{
      text?: unknown;
      message?: { content?: unknown };
    }>;
  };
  const firstChoice = record.choices?.[0];
  if (!firstChoice) return '';

  const content = firstChoice.message?.content;
  if (typeof content === 'string') {
    return sanitizeAndValidateAiResponse(content);
  }
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (part && typeof part === 'object') {
          const textVal = (part as { text?: unknown }).text;
          return typeof textVal === 'string' ? textVal : '';
        }
        return '';
      })
      .join('');
    return sanitizeAndValidateAiResponse(joined);
  }
  if (typeof firstChoice.text === 'string') {
    return sanitizeAndValidateAiResponse(firstChoice.text);
  }
  return '';
}

function extractGeminiText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const record = payload as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: unknown }> };
    }>;
  };
  const parts = record.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('');
}

/**
 * Parses a single SSE `data: ...` line from Gemini / OpenAI / Edge Function streams.
 */
export function parseSseDataLine(line: string): string {
  const trimmed = line.trim();
  if (!trimmed.startsWith('data:')) return '';
  const payload = trimmed.slice(5).trim();
  if (!payload || payload === '[DONE]') return '';
  try {
    const parsed = JSON.parse(payload) as {
      text?: string;
      delta?: string;
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
      choices?: Array<{ delta?: { content?: string } }>;
    };
    if (typeof parsed.text === 'string') return parsed.text;
    if (typeof parsed.delta === 'string') return parsed.delta;
    const geminiText = parsed.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? '')
      .join('');
    if (geminiText) return geminiText;
    const openAiText = parsed.choices?.[0]?.delta?.content;
    if (openAiText) return openAiText;
  } catch {
    // Plain text SSE chunk
    return payload;
  }
  return '';
}

async function consumeSseStream(
  response: Response,
  onChunk: (delta: string) => void,
  signal: AbortSignal,
): Promise<string> {
  if (!response.body) {
    const full = sanitizeAndValidateAiResponse(await response.text());
    if (full) onChunk(full);
    return full;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';

  try {
    while (true) {
      if (signal.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const chunk = parseSseDataLine(line);
        if (chunk) {
          accumulated += chunk;
          onChunk(chunk);
        }
      }
    }
    if (buffer.trim()) {
      const chunk = parseSseDataLine(buffer);
      if (chunk) {
        accumulated += chunk;
        onChunk(chunk);
      }
    }
  } finally {
    reader.releaseLock();
  }

  return accumulated;
}

async function consumeResponseText(
  response: Response,
  onChunk: (delta: string) => void,
  signal: AbortSignal,
): Promise<string> {
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (contentType.includes('application/json')) {
    const payload: unknown = await response.json();
    let candidate = '';
    if (payload && typeof payload === 'object') {
      const obj = payload as Record<string, unknown>;
      if (typeof obj.text === 'string') {
        candidate = sanitizeAndValidateAiResponse(obj.text);
      } else if (typeof obj.delta === 'string') {
        candidate = sanitizeAndValidateAiResponse(obj.delta);
      }
    }
    if (!candidate) {
      candidate = extractOpenAiText(payload);
    }
    if (!candidate) {
      candidate = sanitizeAndValidateAiResponse(extractGeminiText(payload));
    }
    if (candidate) {
      await emitProgressiveChunks(candidate, onChunk, signal);
    }
    return candidate;
  }

  return consumeSseStream(response, onChunk, signal);
}

function createTimeoutController(
  externalSignal?: AbortSignal,
  timeoutMs = REQUEST_TIMEOUT_MS,
): {
  controller: AbortController;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort);
  return {
    controller,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

async function emitProgressiveChunks(
  fullText: string,
  onChunk: (delta: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const words = fullText.split(/(\s+)/);
  for (let i = 0; i < words.length; i += 4) {
    if (signal?.aborted) break;
    onChunk(words.slice(i, i + 4).join(''));
    if (i + 4 < words.length) {
      await new Promise((r) => setTimeout(r, 10));
    }
  }
}

export interface StreamStudyReplyOptions {
  prompt: string;
  history: AiChatMessage[];
  context: StudyContext;
  signal?: AbortSignal;
  onChunk: (delta: string) => void;
  onStatus?: (status: string) => void;
  forceRetry?: boolean;
}

export interface StreamStudyReplyResult {
  text: string;
  provider: AiProviderId;
}

interface FreeEndpointSpec {
  id: AiProviderId;
  group: string;
  label: string;
  wave: 1 | 2;
  run: (
    messages: Array<{ role: string; content: string }>,
    prompt: string,
    context: StudyContext,
    signal: AbortSignal,
  ) => Promise<string>;
}

async function postOpenAiCompatible(
  url: string,
  body: Record<string, unknown>,
  signal: AbortSignal,
  extraHeaders?: Record<string, string>,
): Promise<string> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new HttpStatusError(res.status);
  const json: unknown = await res.json();
  return extractOpenAiText(json);
}

const FREE_AI_CASCADE: FreeEndpointSpec[] = [
  // Wave 1: one primary model per independent keyless provider
  {
    id: 'free-kilo-auto',
    group: 'kilo',
    label: 'Kilo Free AI',
    wave: 1,
    run: (messages, _prompt, _ctx, signal) =>
      postOpenAiCompatible(
        'https://api.kilo.ai/api/gateway/chat/completions',
        { model: 'kilo-auto/free', messages, stream: false },
        signal,
      ),
  },
  {
    id: 'free-ovh-llama',
    group: 'ovh',
    label: 'OVH Free AI',
    wave: 1,
    run: (messages, _prompt, _ctx, signal) =>
      postOpenAiCompatible(
        'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions',
        {
          model: 'Meta-Llama-3_3-70B-Instruct',
          messages,
          temperature: 0.45,
          max_tokens: 1500,
          stream: false,
        },
        signal,
      ),
  },
  {
    id: 'free-llm7-default',
    group: 'llm7',
    label: 'LLM7 Free AI',
    wave: 1,
    run: (messages, _prompt, _ctx, signal) =>
      postOpenAiCompatible(
        'https://api.llm7.io/v1/chat/completions',
        { model: 'default', messages, stream: false },
        signal,
        { Authorization: 'Bearer unused' },
      ),
  },
  {
    id: 'free-pollinations-openai',
    group: 'pollinations',
    label: 'Pollinations AI',
    wave: 1,
    run: (messages, _prompt, _ctx, signal) =>
      postOpenAiCompatible(
        'https://text.pollinations.ai/openai',
        { model: 'openai', messages, stream: false },
        signal,
      ),
  },

  // Wave 2: alternate models & CORS-simple GET fallback
  {
    id: 'free-kilo-openrouter',
    group: 'kilo',
    label: 'Kilo Free AI',
    wave: 2,
    run: (messages, _prompt, _ctx, signal) =>
      postOpenAiCompatible(
        'https://api.kilo.ai/api/gateway/chat/completions',
        { model: 'openrouter/free', messages, stream: false },
        signal,
      ),
  },
  {
    id: 'free-ovh-mistral',
    group: 'ovh',
    label: 'OVH Free AI',
    wave: 2,
    run: (messages, _prompt, _ctx, signal) =>
      postOpenAiCompatible(
        'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions',
        {
          model: 'Mistral-Small-3.2-24B-Instruct',
          messages,
          temperature: 0.45,
          max_tokens: 1500,
          stream: false,
        },
        signal,
      ),
  },
  {
    id: 'free-ovh-gpt-oss',
    group: 'ovh',
    label: 'OVH Free AI',
    wave: 2,
    run: (messages, _prompt, _ctx, signal) =>
      postOpenAiCompatible(
        'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions',
        {
          model: 'gpt-oss-20b',
          messages,
          temperature: 0.45,
          max_tokens: 1500,
          stream: false,
        },
        signal,
      ),
  },
  {
    id: 'free-llm7-fast',
    group: 'llm7',
    label: 'LLM7 Free AI',
    wave: 2,
    run: (messages, _prompt, _ctx, signal) =>
      postOpenAiCompatible(
        'https://api.llm7.io/v1/chat/completions',
        { model: 'fast', messages, stream: false },
        signal,
        { Authorization: 'Bearer unused' },
      ),
  },
  {
    id: 'free-pollinations-fast',
    group: 'pollinations',
    label: 'Pollinations AI',
    wave: 2,
    run: (messages, _prompt, _ctx, signal) =>
      postOpenAiCompatible(
        'https://text.pollinations.ai/openai',
        { model: 'openai-fast', messages, stream: false },
        signal,
      ),
  },
  {
    id: 'free-pollinations-text',
    group: 'pollinations',
    label: 'Pollinations AI',
    wave: 2,
    async run(messages, _prompt, _ctx, signal) {
      const res = await fetch('https://text.pollinations.ai/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages, model: 'openai', private: true }),
        signal,
      });
      if (!res.ok) throw new HttpStatusError(res.status);
      return sanitizeAndValidateAiResponse(await res.text());
    },
  },
  {
    id: 'free-pollinations-get',
    group: 'pollinations-get',
    label: 'Pollinations AI',
    wave: 2,
    async run(_messages, prompt, ctx, signal) {
      const compactPrompt = [
        `Study topic: ${ctx.noteTitle || 'Notes'}.`,
        ctx.selection
          ? `Passage: ${ctx.selection.slice(0, 350)}`
          : `Notes: ${ctx.notePlainText.slice(0, 650)}`,
        `Question: ${prompt}`,
        'Reply concisely in Markdown.',
      ].join(' ');
      const url = `https://text.pollinations.ai/${encodeURIComponent(compactPrompt.slice(0, 1200))}?model=openai`;
      // Intentionally send zero custom headers so this stays a CORS-simple GET request.
      const res = await fetch(url, { method: 'GET', signal });
      if (!res.ok) throw new HttpStatusError(res.status);
      return sanitizeAndValidateAiResponse(await res.text());
    },
  },
];

interface BuiltInAiSession {
  prompt?: (
    input: string,
    options?: { signal?: AbortSignal },
  ) => Promise<string>;
  promptStreaming?: (
    input: string,
    options?: { signal?: AbortSignal },
  ) => AsyncIterable<string>;
  destroy?: () => void;
}

interface ModernLanguageModelGlobal {
  availability?: () => Promise<string>;
  create?: (options?: {
    initialPrompts?: Array<{ role: string; content: string }>;
    signal?: AbortSignal;
  }) => Promise<BuiltInAiSession>;
}

interface LegacyAiGlobal {
  languageModel?: {
    capabilities?: () => Promise<{ available?: string }>;
    create?: (options?: {
      systemPrompt?: string;
      signal?: AbortSignal;
    }) => Promise<BuiltInAiSession>;
  };
}

async function consumeBuiltInSession(
  session: BuiltInAiSession,
  prompt: string,
  signal: AbortSignal,
): Promise<string> {
  if (typeof session.promptStreaming === 'function') {
    const stream = session.promptStreaming(prompt, { signal });
    let accumulated = '';
    for await (const chunk of stream) {
      if (signal.aborted) break;
      if (typeof chunk !== 'string' || !chunk) continue;
      // Older Chromium builds yielded cumulative strings while newer builds yield deltas
      const delta =
        accumulated && chunk.startsWith(accumulated)
          ? chunk.slice(accumulated.length)
          : chunk;
      accumulated += delta;
    }
    return sanitizeAndValidateAiResponse(accumulated);
  }
  if (typeof session.prompt === 'function') {
    const result = await session.prompt(prompt, { signal });
    return sanitizeAndValidateAiResponse(result);
  }
  return '';
}

async function tryBrowserBuiltInAi(
  systemPrompt: string,
  recentHistory: Array<{ role: string; content: string }>,
  prompt: string,
  onChunk: (delta: string) => void,
  signal?: AbortSignal,
): Promise<StreamStudyReplyResult | null> {
  const scope = globalThis as {
    LanguageModel?: ModernLanguageModelGlobal;
    ai?: LegacyAiGlobal;
  };
  const modern = scope.LanguageModel;
  const legacy = scope.ai?.languageModel;

  const { controller, cleanup } = createTimeoutController(
    signal,
    FREE_PROVIDER_TIMEOUT_MS,
  );
  let session: BuiltInAiSession | null = null;
  try {
    if (
      modern &&
      typeof modern.availability === 'function' &&
      typeof modern.create === 'function'
    ) {
      const availability = await modern.availability();
      if (availability === 'available') {
        session = await modern.create({
          initialPrompts: [
            { role: 'system', content: systemPrompt },
            ...recentHistory.slice(-4),
          ],
          signal: controller.signal,
        });
        const text = await consumeBuiltInSession(
          session,
          prompt,
          controller.signal,
        );
        if (text) {
          await emitProgressiveChunks(text, onChunk, signal);
          return { text, provider: 'browser-builtin-ai' };
        }
      }
    } else if (
      legacy &&
      typeof legacy.capabilities === 'function' &&
      typeof legacy.create === 'function'
    ) {
      const caps = await legacy.capabilities();
      if (caps?.available === 'readily') {
        session = await legacy.create({
          systemPrompt,
          signal: controller.signal,
        });
        const text = await consumeBuiltInSession(
          session,
          prompt,
          controller.signal,
        );
        if (text) {
          await emitProgressiveChunks(text, onChunk, signal);
          return { text, provider: 'browser-builtin-ai' };
        }
      }
    }
  } catch (err) {
    if (signal?.aborted) throw err;
  } finally {
    try {
      session?.destroy?.();
    } catch {
      // ignore destroy errors
    }
    cleanup();
  }

  return null;
}

function selectRelevantSentences(
  sentences: string[],
  prompt: string,
  limit = 5,
): string[] {
  if (sentences.length <= limit) return sentences;

  const keywords = Array.from(
    new Set(
      prompt
        .toLowerCase()
        .replace(/[^a-z0-9\u0600-\u06ff\s]/gi, ' ')
        .split(/\s+/)
        .filter((word) => word.length >= 3 && !STOPWORDS.has(word)),
    ),
  );

  if (keywords.length === 0) return sentences.slice(0, limit);

  const scored = sentences.map((sentence, index) => {
    const lowerSentence = sentence.toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      if (lowerSentence.includes(kw)) score += 1;
    }
    return { sentence, index, score };
  });

  if (!scored.some((item) => item.score > 0)) {
    return sentences.slice(0, limit);
  }

  return scored
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.sentence);
}

/**
 * Built-in on-device fallback study engine so the AI Tutor ALWAYS returns
 * structured Markdown study help even when offline or all external free APIs fail.
 */
export function generateOfflineStudyFallback(
  prompt: string,
  ctx: StudyContext,
): string {
  const lower = prompt.toLowerCase();
  const title = ctx.noteTitle.trim() || 'your study note';
  const source = (ctx.selection?.trim() || ctx.notePlainText || '').trim();
  const sentences = source
    .split(/(?<=[.!?۔])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 12);

  // 1. Flashcards fallback (compatible with Save to Deck)
  if (lower.includes('flashcard')) {
    const cards: string[] = [];
    for (const s of sentences.slice(0, 5)) {
      const colonIdx = s.indexOf(':');
      if (colonIdx > 2 && colonIdx < 45) {
        const term = s.slice(0, colonIdx).trim();
        const def = s.slice(colonIdx + 1).trim();
        cards.push(`Q: What is **${term}**?\nA: ${def}`);
      } else {
        cards.push(
          `Q: Explain this key idea from *${title}*: "${s.slice(0, 65)}${s.length > 65 ? '…' : ''}"\nA: ${s}`,
        );
      }
    }
    if (cards.length === 0) {
      cards.push(
        `Q: What is the main concept of **${title}**?\nA: Add key definitions to your note to generate targeted flashcards.`,
      );
    }
    return [
      `### Study Flashcards — ${title}`,
      '',
      ...cards.flatMap((c) => [c, '']),
      '> *Generated by FolioPro Offline Study Engine while cloud AI providers were temporarily unreachable.*',
    ].join('\n');
  }

  // 2. Quiz / MCQ fallback (compatible with Save to Deck)
  if (lower.includes('quiz') || lower.includes('mcq')) {
    const firstFact =
      sentences[0] || `Review the core principles covered in ${title}.`;
    const secondFact =
      sentences[1] || `Connect equations and definitions to real-world examples.`;
    return [
      `### Quick Practice Quiz — ${title}`,
      '',
      `1. Which statement best matches your notes on **${title}**?`,
      `A) ${firstFact}`,
      'B) None of the concepts apply to closed systems',
      'C) The definition has no practical relationship to the topic',
      'D) Both variables always remain zero in every case',
      `Answer: A — Directly grounded in your note "${title}".`,
      '',
      `2. Which takeaway should you remember during revision?`,
      'A) Skip active recall and only reread headings',
      `B) ${secondFact}`,
      'C) Ignore units and equations while studying',
      'D) Memorize without checking examples',
      'Answer: B — This key point is highlighted in your note.',
      '',
      '> *Generated by FolioPro Offline Study Engine while cloud AI providers were temporarily unreachable.*',
    ].join('\n');
  }

  // 3. Synonyms / Antonyms / Word & Sentence Meaning fallback
  if (
    lower.includes('synonym') ||
    lower.includes('antonym') ||
    lower.includes('meaning')
  ) {
    const focusText = (ctx.selection?.trim() || sentences[0] || title).slice(
      0,
      260,
    );
    const keyTerms = Array.from(
      new Set(
        focusText
          .replace(/[^a-zA-Z0-9\u0600-\u06ff\s-]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 4 && !STOPWORDS.has(w.toLowerCase())),
      ),
    ).slice(0, 6);

    const termLines =
      keyTerms.length > 0
        ? keyTerms.map((term) => {
            const matchingSentence = sentences.find((s) =>
              s.toLowerCase().includes(term.toLowerCase()),
            );
            return matchingSentence
              ? `- **${term}**: used in "${matchingSentence.slice(0, 140)}${matchingSentence.length > 140 ? '…' : ''}"`
              : `- **${term}**`;
          })
        : [
            '- Highlight a specific word or sentence in your note to inspect its key terms offline.',
          ];

    return [
      `### Meaning & Key Terms — ${title}`,
      '',
      '**1. Simple Meaning**',
      `In **${title}**, the focused passage expresses: "${focusText}"`,
      '',
      '**2. Key Terms in Context**',
      ...termLines,
      '',
      '**3. Study Tip**',
      '- Write each bold term in your own everyday words, then tap **Regenerate** once online to fetch full AI synonyms and antonyms.',
      '',
      '> *Cloud AI providers were temporarily busy or offline, so FolioPro’s built-in Offline Study Engine prepared this breakdown from your note.*',
    ].join('\n');
  }

  // 4. Summary / Explain / Examples / General Study Breakdown
  const relevant = selectRelevantSentences(sentences, prompt, 5);
  const bullets =
    relevant.length > 0
      ? relevant.map((s) => `- ${s}`)
      : [
          '- Add a few sentences or formulas to this note for richer study breakdowns.',
        ];

  return [
    `### Study Guide — ${title}`,
    '',
    ctx.selection ? `**Focused Passage:**\n> ${ctx.selection}\n` : null,
    '**Key Points From Your Note:**',
    ...bullets,
    '',
    '**Quick Self-Check Tips:**',
    '- Turn on **Study Lock** and tap blurred Cloze blanks to test active recall.',
    '- Try explaining the main idea aloud in one simple sentence without looking.',
    '',
    '> *Cloud AI providers were temporarily busy or offline, so FolioPro’s built-in Offline Study Engine answered using your note.*',
  ]
    .filter((line) => line !== null)
    .join('\n');
}

function getOrderedFreeCandidates(): FreeEndpointSpec[] {
  const ordered = [...FREE_AI_CASCADE];
  if (lastWorkingProviderId) {
    const idx = ordered.findIndex((e) => e.id === lastWorkingProviderId);
    if (idx > 0) {
      const [preferred] = ordered.splice(idx, 1);
      ordered.unshift(preferred);
    }
  }

  const now = Date.now();
  const eligible = ordered.filter((endpoint) => {
    const epCooldown = endpointCooldowns.get(endpoint.id) ?? 0;
    const grpCooldown = groupCooldowns.get(endpoint.group) ?? 0;
    return now >= epCooldown && now >= grpCooldown;
  });

  // Stale-cooldown recovery: never stay trapped in offline mode if every provider cooled down earlier
  if (eligible.length === 0) {
    return FREE_AI_CASCADE.filter((endpoint) => endpoint.wave === 1);
  }
  return eligible;
}

/**
 * Multi-tier resilient AI Study Assistant fallback chain:
 * 1. User session-scoped Gemini key (multi-model SSE fallback)
 * 2. Supabase Edge Function (/functions/v1/ai-helper) with multi-provider server failover
 * 3. User session-scoped Groq / OpenRouter keys (multi-model fallback)
 * 4. Independent keyless free AI cascade (Kilo -> OVHcloud -> LLM7 -> Pollinations + Wave 2 models/GET)
 * 5. Browser built-in on-device AI (Chrome/Edge Prompt API when already available)
 * 6. Built-in Offline Study Engine guarantee (never leaves the student stuck)
 */
export async function streamStudyReply(
  opts: StreamStudyReplyOptions,
): Promise<StreamStudyReplyResult> {
  if (opts.forceRetry) {
    clearAiProviderCooldowns();
  }

  const systemPrompt = buildStudySystemPrompt(opts.context);
  const recentHistory = opts.history.slice(-10).map((m) => ({
    role: m.role,
    content: m.content,
  }));
  const chatMessages = [
    { role: 'system', content: systemPrompt },
    ...recentHistory,
    { role: 'user', content: opts.prompt },
  ];

  try {
    // Tier 1: User's session-scoped Gemini key (multi-model fallback)
    const sessionKey = getSessionGeminiKey();
    if (sessionKey) {
      opts.onStatus?.('Connecting to Gemini…');
      const contents = [
        ...recentHistory.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        { role: 'user', parts: [{ text: opts.prompt }] },
      ];
      for (const model of GEMINI_MODELS) {
        if (opts.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const { controller, cleanup } = createTimeoutController(opts.signal);
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(sessionKey)}`;
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              system_instruction: { parts: [{ text: systemPrompt }] },
              contents,
              generationConfig: { temperature: 0.45 },
            }),
            signal: controller.signal,
          });

          if (res.status === 401 || res.status === 403) {
            break;
          }
          if (res.ok) {
            const text = await consumeResponseText(
              res,
              opts.onChunk,
              controller.signal,
            );
            if (sanitizeAndValidateAiResponse(text)) {
              return { text, provider: 'gemini-session' };
            }
          }
        } catch (err) {
          if (opts.signal?.aborted) throw err;
        } finally {
          cleanup();
        }
      }
    }

    // Tier 2: Supabase Edge Function (/functions/v1/ai-helper)
    if (isSupabaseConfigured() && Date.now() >= edgeCooldownUntil) {
      opts.onStatus?.('Connecting to Cloud AI…');
      const { controller, cleanup } = createTimeoutController(opts.signal);
      try {
        const endpoint = `${getSupabaseUrl().replace(/\/$/, '')}/functions/v1/ai-helper`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: getSupabaseAnonKey(),
            Authorization: `Bearer ${getSupabaseAnonKey()}`,
          },
          body: JSON.stringify({
            systemPrompt,
            prompt: opts.prompt,
            history: recentHistory,
          }),
          signal: controller.signal,
        });

        if (res.ok) {
          const text = await consumeResponseText(
            res,
            opts.onChunk,
            controller.signal,
          );
          if (sanitizeAndValidateAiResponse(text)) {
            return { text, provider: 'supabase-edge' };
          }
          edgeCooldownUntil = Date.now() + EDGE_COOLDOWN_MS;
        } else {
          edgeCooldownUntil = Date.now() + EDGE_COOLDOWN_MS;
        }
      } catch (err) {
        if (opts.signal?.aborted) throw err;
        edgeCooldownUntil = Date.now() + EDGE_COOLDOWN_MS;
      } finally {
        cleanup();
      }
    }

    // Tier 3A: Optional session-scoped Groq key (multi-model fallback)
    const sessionGroq = getSessionGroqKey();
    if (sessionGroq) {
      opts.onStatus?.('Connecting to Groq…');
      for (const model of GROQ_MODELS) {
        if (opts.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const { controller, cleanup } = createTimeoutController(
          opts.signal,
          FREE_PROVIDER_TIMEOUT_MS,
        );
        try {
          const fullText = await postOpenAiCompatible(
            'https://api.groq.com/openai/v1/chat/completions',
            {
              model,
              messages: chatMessages,
              temperature: 0.45,
            },
            controller.signal,
            { Authorization: `Bearer ${sessionGroq}` },
          );
          if (fullText) {
            await emitProgressiveChunks(fullText, opts.onChunk, opts.signal);
            return { text: fullText, provider: 'groq-session' };
          }
        } catch (err) {
          if (opts.signal?.aborted) throw err;
          if (
            err instanceof HttpStatusError &&
            (err.status === 401 || err.status === 403)
          ) {
            break;
          }
        } finally {
          cleanup();
        }
      }
    }

    // Tier 3B: Optional session-scoped OpenRouter key (multi-model fallback)
    const sessionOpenRouter = getSessionOpenRouterKey();
    if (sessionOpenRouter) {
      opts.onStatus?.('Connecting to OpenRouter…');
      const referer =
        typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : 'https://foliopro.app';
      for (const model of OPENROUTER_MODELS) {
        if (opts.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        const { controller, cleanup } = createTimeoutController(
          opts.signal,
          FREE_PROVIDER_TIMEOUT_MS,
        );
        try {
          const fullText = await postOpenAiCompatible(
            'https://openrouter.ai/api/v1/chat/completions',
            {
              model,
              messages: chatMessages,
              temperature: 0.45,
            },
            controller.signal,
            {
              Authorization: `Bearer ${sessionOpenRouter}`,
              'HTTP-Referer': referer,
              'X-Title': 'FolioPro Study Assistant',
            },
          );
          if (fullText) {
            await emitProgressiveChunks(fullText, opts.onChunk, opts.signal);
            return { text: fullText, provider: 'openrouter-session' };
          }
        } catch (err) {
          if (opts.signal?.aborted) throw err;
          if (
            err instanceof HttpStatusError &&
            (err.status === 401 || err.status === 403)
          ) {
            break;
          }
        } finally {
          cleanup();
        }
      }
    }

    // Tier 4: Multi-provider keyless free AI cascade with per-endpoint/host cooldowns
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
    if (isOnline) {
      const candidates = getOrderedFreeCandidates();
      const failedGroupsThisRun = new Set<string>();
      const cascadeStartedAt = Date.now();
      let attemptIndex = 0;

      for (const endpoint of candidates) {
        if (opts.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        if (failedGroupsThisRun.has(endpoint.group)) continue;

        const remainingMs =
          FREE_CASCADE_TOTAL_BUDGET_MS - (Date.now() - cascadeStartedAt);
        if (remainingMs < 2_000) break;

        opts.onStatus?.(
          attemptIndex === 0
            ? `Connecting to ${endpoint.label}…`
            : `Switching to ${endpoint.label}…`,
        );
        attemptIndex += 1;

        const { controller, cleanup } = createTimeoutController(
          opts.signal,
          Math.min(FREE_PROVIDER_TIMEOUT_MS, remainingMs),
        );
        try {
          const fullText = await endpoint.run(
            chatMessages,
            opts.prompt,
            opts.context,
            controller.signal,
          );
          if (fullText && fullText.length > 0) {
            failureCounts.delete(endpoint.id);
            failureCounts.delete(endpoint.group);
            endpointCooldowns.delete(endpoint.id);
            groupCooldowns.delete(endpoint.group);
            lastWorkingProviderId = endpoint.id;
            await emitProgressiveChunks(fullText, opts.onChunk, opts.signal);
            return { text: fullText, provider: endpoint.id };
          }
          // Empty or rejected (HTML/deprecation/error) response: cool down this model/endpoint
          applyCooldown(endpointCooldowns, endpoint.id);
        } catch (err) {
          if (opts.signal?.aborted) throw err;
          if (
            err instanceof HttpStatusError &&
            MODEL_LEVEL_HTTP_STATUSES.has(err.status)
          ) {
            applyCooldown(endpointCooldowns, endpoint.id);
          } else {
            failedGroupsThisRun.add(endpoint.group);
            applyCooldown(groupCooldowns, endpoint.group);
          }
        } finally {
          cleanup();
        }
      }
    }

    // Tier 5: Browser Built-in On-Device AI (only when already downloaded/available)
    if (opts.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    opts.onStatus?.('Checking built-in Browser AI…');
    const builtInResult = await tryBrowserBuiltInAi(
      systemPrompt,
      recentHistory,
      opts.prompt,
      opts.onChunk,
      opts.signal,
    );
    if (builtInResult) {
      return builtInResult;
    }
  } catch (err) {
    if (opts.signal?.aborted) {
      throw err;
    }
    // Unexpected errors fall through cleanly to the guaranteed Offline Study Engine
  }

  // Tier 6: Guaranteed On-Device Offline Study Engine fallback
  if (opts.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  opts.onStatus?.('Preparing offline study guide…');
  const offlineReply = generateOfflineStudyFallback(opts.prompt, opts.context);
  await emitProgressiveChunks(offlineReply, opts.onChunk, opts.signal);
  return { text: offlineReply, provider: 'offline-study-engine' };
}

/**
 * Voice-to-text transcription using Groq Whisper (`whisper-large-v3-turbo`)
 * via Supabase Edge Function (`/functions/v1/transcribe`) OR optional user sessionStorage key.
 * NEVER reads any bundled VITE_GROQ_API_KEY.
 */
export async function transcribeAudioBlob(blob: Blob): Promise<string> {
  const formData = new FormData();
  formData.append('file', blob, 'voice-note.webm');
  formData.append('model', 'whisper-large-v3-turbo');

  // 1. Prefer secure Supabase Edge Function proxy
  if (isSupabaseConfigured()) {
    const endpoint = `${getSupabaseUrl().replace(/\/$/, '')}/functions/v1/transcribe`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        apikey: getSupabaseAnonKey(),
        Authorization: `Bearer ${getSupabaseAnonKey()}`,
      },
      body: formData,
    });
    if (res.ok) {
      const data = (await res.json()) as { text?: string };
      return (data.text ?? '').trim();
    }
  }

  // 2. Fallback to optional user-supplied sessionStorage Groq key
  const sessionGroq = getSessionGroqKey();
  if (sessionGroq) {
    const res = await fetch(
      'https://api.groq.com/openai/v1/audio/transcriptions',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sessionGroq}`,
        },
        body: formData,
      },
    );
    if (!res.ok) {
      throw new Error(`Transcription failed (${res.status}).`);
    }
    const data = (await res.json()) as { text?: string };
    return (data.text ?? '').trim();
  }

  throw new Error(
    'Voice transcription requires either the Supabase /transcribe Edge Function or a session Groq API key in Vault Settings.',
  );
}

/**
 * Parses AI-generated flashcards (`Q:`/`A:` or `Front:`/`Back:`) and MCQs (`A)`–`D)` + `Answer:`)
 * so students can save them straight into their Spaced-Repetition Study Deck.
 */
export function extractStudyCardsFromAiReply(
  markdown: string,
  noteId: string,
  subject?: string | null,
): Array<
  Omit<StudyCard, 'id' | 'leitnerBox' | 'nextReviewAt' | 'createdAt' | 'updatedAt'>
> {
  const cards: Array<
    Omit<StudyCard, 'id' | 'leitnerBox' | 'nextReviewAt' | 'createdAt' | 'updatedAt'>
  > = [];

  // 1. Detect MCQs
  const mcqBlocks = markdown.split(/\n(?=\s*(?:\*\*)?\d+[.)]\s+)/);
  for (const block of mcqBlocks) {
    const qMatch = /^\s*(?:\*\*)?\d+[.)]\s+(.+?)(?:\*\*)?\s*\n/.exec(block);
    if (!qMatch) continue;
    const optMatches = Array.from(
      block.matchAll(
        /^\s*[-*]?\s*(?:\*\*)?([A-D])[).:]\s*(.+?)(?:\*\*)?\s*$/gim,
      ),
    );
    if (optMatches.length < 2) continue;

    const options = optMatches.map((m) => m[2].trim());
    const ansMatch =
      /(?:Correct\s+)?Answer\s*:\s*(?:\*\*)?([A-D])(?:\*\*)?(?:\s*[—–-]\s*(.+))?/i.exec(
        block,
      );
    const letter = ansMatch?.[1]?.toUpperCase() ?? 'A';
    const correctIndex = Math.max(
      0,
      Math.min(options.length - 1, letter.charCodeAt(0) - 65),
    );
    const explanation = ansMatch?.[2]?.trim();

    cards.push({
      noteId,
      subject: subject ?? null,
      type: 'mcq',
      front: qMatch[1].replace(/\*\*/g, '').trim(),
      back: `${letter}) ${options[correctIndex]}`,
      options,
      correctIndex,
      explanation,
    });
  }

  if (cards.length > 0) return cards;

  // 2. Detect Q/A or Front/Back flashcards
  const qaRegex =
    /(?:^|\n)\s*(?:[-*]\s*)?(?:\*\*)?(?:Q(?:uestion)?|Front)\s*\d*:\s*(?:\*\*)?(.+?)\n\s*(?:[-*]\s*)?(?:\*\*)?(?:A(?:nswer)?|Back)\s*\d*:\s*(?:\*\*)?(.+?)(?=\n\s*(?:[-*]\s*)?(?:\*\*)?(?:Q(?:uestion)?|Front)\s*\d*:|\n\n|$)/gis;
  let match: RegExpExecArray | null;
  while ((match = qaRegex.exec(markdown)) !== null) {
    const front = match[1].replace(/\*\*/g, '').trim();
    const back = match[2].replace(/\*\*/g, '').trim();
    if (front && back) {
      cards.push({
        noteId,
        subject: subject ?? null,
        type: 'flashcard',
        front,
        back,
      });
    }
  }

  return cards;
}
