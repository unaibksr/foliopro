import type { AiChatMessage, StudyCard } from '../types/note';
import {
  getSupabaseAnonKey,
  getSupabaseUrl,
  isSupabaseConfigured,
} from './supabaseClient';

const SESSION_GEMINI_KEY = 'foliopro-session-gemini-key';
const SESSION_GROQ_KEY = 'foliopro-session-groq-key';
const EDGE_COOLDOWN_MS = 5 * 60 * 1000;
const FREE_PROVIDER_COOLDOWN_MS = 2 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 28_000;
const FREE_PROVIDER_TIMEOUT_MS = 14_000;

let edgeCooldownUntil = 0;
const providerCooldowns = new Map<string, number>();

export function getSessionGeminiKey(): string {
  try {
    return sessionStorage.getItem(SESSION_GEMINI_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setSessionGeminiKey(key: string): void {
  try {
    if (key) sessionStorage.setItem(SESSION_GEMINI_KEY, key);
    else sessionStorage.removeItem(SESSION_GEMINI_KEY);
  } catch {
    // ignore
  }
}

export function getSessionGroqKey(): string {
  try {
    return sessionStorage.getItem(SESSION_GROQ_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setSessionGroqKey(key: string): void {
  try {
    if (key) sessionStorage.setItem(SESSION_GROQ_KEY, key);
    else sessionStorage.removeItem(SESSION_GROQ_KEY);
  } catch {
    // ignore
  }
}

export function resetEdgeCooldownForTests(): void {
  edgeCooldownUntil = 0;
  providerCooldowns.clear();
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
    '- Explain concepts in simple everyday English (CEFR A1-B2) unless the student writes in Urdu or Arabic, in which case reply clearly in that same language.',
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
    const full = await response.text();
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
}

export interface StreamStudyReplyResult {
  text: string;
  provider:
    | 'gemini-session'
    | 'supabase-edge'
    | 'groq-session'
    | 'free-openai'
    | 'free-openai-fast'
    | 'free-mistral'
    | 'free-llama'
    | 'free-pollinations-text'
    | 'free-pollinations-get'
    | 'offline-study-engine';
}

interface FreeEndpointSpec {
  id: StreamStudyReplyResult['provider'];
  run: (
    messages: Array<{ role: string; content: string }>,
    prompt: string,
    context: StudyContext,
    signal: AbortSignal,
  ) => Promise<string>;
}

const FREE_AI_CASCADE: FreeEndpointSpec[] = [
  {
    id: 'free-openai',
    async run(messages, _prompt, _ctx, signal) {
      const res = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'openai', messages, stream: false }),
        signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return json.choices?.[0]?.message?.content?.trim() || '';
    },
  },
  {
    id: 'free-openai-fast',
    async run(messages, _prompt, _ctx, signal) {
      const res = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'openai-fast', messages, stream: false }),
        signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return json.choices?.[0]?.message?.content?.trim() || '';
    },
  },
  {
    id: 'free-mistral',
    async run(messages, _prompt, _ctx, signal) {
      const res = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'mistral', messages, stream: false }),
        signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return json.choices?.[0]?.message?.content?.trim() || '';
    },
  },
  {
    id: 'free-llama',
    async run(messages, _prompt, _ctx, signal) {
      const res = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'llama', messages, stream: false }),
        signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return json.choices?.[0]?.message?.content?.trim() || '';
    },
  },
  {
    id: 'free-pollinations-text',
    async run(messages, _prompt, _ctx, signal) {
      const res = await fetch('https://text.pollinations.ai/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages, model: 'openai', private: true }),
        signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.text()).trim();
    },
  },
  {
    id: 'free-pollinations-get',
    async run(_messages, prompt, ctx, signal) {
      const compactPrompt = [
        `Study topic: ${ctx.noteTitle || 'Notes'}.`,
        ctx.selection ? `Passage: ${ctx.selection.slice(0, 350)}` : `Notes: ${ctx.notePlainText.slice(0, 650)}`,
        `Question: ${prompt}`,
        'Reply concisely in Markdown.',
      ].join(' ');
      const url = `https://text.pollinations.ai/${encodeURIComponent(compactPrompt.slice(0, 1200))}?model=openai`;
      const res = await fetch(url, { method: 'GET', signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.text()).trim();
    },
  },
];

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

  // 3. Summary / Explain / General Study Breakdown
  const bullets =
    sentences.length > 0
      ? sentences.slice(0, 5).map((s) => `- ${s}`)
      : ['- Add a few sentences or formulas to this note for richer study breakdowns.'];

  return [
    `### Study Guide — ${title}`,
    '',
    ctx.selection
      ? `**Focused Passage:**\n> ${ctx.selection}\n`
      : null,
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

/**
 * Multi-tier resilient AI Study Assistant fallback chain:
 * 1. User session-scoped Gemini key (streamGenerateContent?alt=sse)
 * 2. Supabase Edge Function (/functions/v1/ai-helper) with 5-min cooldown
 * 3. User session-scoped Groq key (Llama 3.3 70B) if configured
 * 4. Multi-model free AI cascade (Pollinations OpenAI -> OpenAI-Fast -> Mistral -> Llama -> Plain POST -> CORS-simple GET) with per-provider cooldowns
 * 5. Built-in Offline Study Engine guarantee (never leaves the student stuck)
 */
export async function streamStudyReply(
  opts: StreamStudyReplyOptions,
): Promise<StreamStudyReplyResult> {
  const systemPrompt = buildStudySystemPrompt(opts.context);
  const recentHistory = opts.history.slice(-10).map((m) => ({
    role: m.role,
    content: m.content,
  }));

  // Tier 1: User's session-scoped Gemini key
  const sessionKey = getSessionGeminiKey();
  if (sessionKey) {
    const { controller, cleanup } = createTimeoutController(opts.signal);
    try {
      const contents = [
        ...recentHistory.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        { role: 'user', parts: [{ text: opts.prompt }] },
      ];
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse&key=${encodeURIComponent(sessionKey)}`;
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

      if (res.ok) {
        const text = await consumeSseStream(res, opts.onChunk, controller.signal);
        if (text.trim()) {
          return { text, provider: 'gemini-session' };
        }
      }
    } catch (err) {
      if (opts.signal?.aborted) throw err;
    } finally {
      cleanup();
    }
  }

  // Tier 2: Supabase Edge Function (/functions/v1/ai-helper) with 5-min cooldown
  if (isSupabaseConfigured() && Date.now() >= edgeCooldownUntil) {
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
        const text = await consumeSseStream(res, opts.onChunk, controller.signal);
        if (text.trim()) {
          return { text, provider: 'supabase-edge' };
        }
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

  const chatMessages = [
    { role: 'system', content: systemPrompt },
    ...recentHistory,
    { role: 'user', content: opts.prompt },
  ];

  // Tier 3: Optional session-scoped Groq key (ultra-fast Llama 3.3 70B fallback)
  const sessionGroq = getSessionGroqKey();
  if (sessionGroq) {
    const { controller, cleanup } = createTimeoutController(
      opts.signal,
      FREE_PROVIDER_TIMEOUT_MS,
    );
    try {
      const res = await fetch(
        'https://api.groq.com/openai/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionGroq}`,
          },
          body: JSON.stringify({
            model: 'llama-3.3-70b-versatile',
            messages: chatMessages,
            temperature: 0.45,
          }),
          signal: controller.signal,
        },
      );
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const fullText = json.choices?.[0]?.message?.content?.trim() || '';
        if (fullText) {
          await emitProgressiveChunks(fullText, opts.onChunk, opts.signal);
          return { text: fullText, provider: 'groq-session' };
        }
      }
    } catch (err) {
      if (opts.signal?.aborted) throw err;
    } finally {
      cleanup();
    }
  }

  // Tier 4: Multi-provider free AI cascade with per-provider health cooldowns
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  if (isOnline) {
    for (const endpoint of FREE_AI_CASCADE) {
      if (opts.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const cooldownUntil = providerCooldowns.get(endpoint.id) ?? 0;
      if (Date.now() < cooldownUntil) continue;

      const { controller, cleanup } = createTimeoutController(
        opts.signal,
        FREE_PROVIDER_TIMEOUT_MS,
      );
      try {
        const fullText = await endpoint.run(
          chatMessages,
          opts.prompt,
          opts.context,
          controller.signal,
        );
        if (fullText && fullText.length > 0) {
          await emitProgressiveChunks(fullText, opts.onChunk, opts.signal);
          return { text: fullText, provider: endpoint.id };
        }
        providerCooldowns.set(endpoint.id, Date.now() + FREE_PROVIDER_COOLDOWN_MS);
      } catch (err) {
        if (opts.signal?.aborted) throw err;
        providerCooldowns.set(endpoint.id, Date.now() + FREE_PROVIDER_COOLDOWN_MS);
      } finally {
        cleanup();
      }
    }
  }

  // Tier 5: Guaranteed On-Device Offline Study Engine fallback
  if (opts.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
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
): Array<Omit<StudyCard, 'id' | 'leitnerBox' | 'nextReviewAt' | 'createdAt' | 'updatedAt'>> {
  const cards: Array<
    Omit<StudyCard, 'id' | 'leitnerBox' | 'nextReviewAt' | 'createdAt' | 'updatedAt'>
  > = [];

  // 1. Detect MCQs
  const mcqBlocks = markdown.split(/\n(?=\s*(?:\*\*)?\d+[.)]\s+)/);
  for (const block of mcqBlocks) {
    const qMatch = /^\s*(?:\*\*)?\d+[.)]\s+(.+?)(?:\*\*)?\s*\n/.exec(block);
    if (!qMatch) continue;
    const optMatches = Array.from(
      block.matchAll(/^\s*[-*]?\s*(?:\*\*)?([A-D])[).:]\s*(.+?)(?:\*\*)?\s*$/gim),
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
