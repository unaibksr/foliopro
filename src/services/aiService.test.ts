import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractStudyCardsFromAiReply,
  generateOfflineStudyFallback,
  getAiProviderLabel,
  parseSseDataLine,
  resetEdgeCooldownForTests,
  sanitizeAndValidateAiResponse,
  setSessionGeminiKey,
  setSessionGroqKey,
  setSessionOpenRouterKey,
  streamStudyReply,
} from './aiService';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function openAiOk(content: string): Response {
  return jsonResponse({
    choices: [{ message: { content } }],
  });
}

function sseResponse(lines: string[]): Response {
  return new Response(lines.join('\n\n') + '\n\n', {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('aiService streaming, multi-provider fallback & deck extraction', () => {
  afterEach(() => {
    setSessionGeminiKey('');
    setSessionGroqKey('');
    setSessionOpenRouterKey('');
    resetEdgeCooldownForTests();
    delete (globalThis as { LanguageModel?: unknown }).LanguageModel;
    delete (globalThis as { ai?: unknown }).ai;
    vi.restoreAllMocks();
  });

  it('parses Gemini SSE and OpenAI SSE data lines accurately', () => {
    const geminiLine =
      'data: {"candidates":[{"content":{"parts":[{"text":"Hello world"}]}}]}';
    expect(parseSseDataLine(geminiLine)).toBe('Hello world');

    const openaiLine = 'data: {"choices":[{"delta":{"content":"Chunk 2"}}]}';
    expect(parseSseDataLine(openaiLine)).toBe('Chunk 2');

    expect(parseSseDataLine('data: [DONE]')).toBe('');
  });

  it('sanitizes reasoning tags and rejects garbage HTTP-200 error payloads', () => {
    expect(
      sanitizeAndValidateAiResponse(
        '<think>internal reasoning</think>\nClean answer here.',
      ),
    ).toBe('Clean answer here.');
    expect(sanitizeAndValidateAiResponse('<think>unclosed thought')).toBe('');
    expect(
      sanitizeAndValidateAiResponse(
        '<!DOCTYPE html><html><title>502 Bad Gateway</title></html>',
      ),
    ).toBe('');
    expect(
      sanitizeAndValidateAiResponse('{"error":{"message":"quota exceeded"}}'),
    ).toBe('');
    expect(
      sanitizeAndValidateAiResponse(
        'The Pollinations legacy text API is being deprecated. Please migrate to https://enter.pollinations.ai',
      ),
    ).toBe('');
    expect(sanitizeAndValidateAiResponse('503 Service Unavailable')).toBe('');
    expect(
      sanitizeAndValidateAiResponse(
        'Error analysis is the study of measurement uncertainty in physics experiments.',
      ),
    ).toBe(
      'Error analysis is the study of measurement uncertainty in physics experiments.',
    );
  });

  it('returns clear user-facing labels for all AI providers', () => {
    expect(getAiProviderLabel('gemini-session')).toBe('Gemini');
    expect(getAiProviderLabel('supabase-edge')).toBe('Cloud AI');
    expect(getAiProviderLabel('groq-session')).toBe('Groq');
    expect(getAiProviderLabel('openrouter-session')).toBe('OpenRouter');
    expect(getAiProviderLabel('free-kilo-auto')).toBe('Kilo Free AI');
    expect(getAiProviderLabel('free-ovh-llama')).toBe('OVH Free AI');
    expect(getAiProviderLabel('free-llm7-default')).toBe('LLM7 Free AI');
    expect(getAiProviderLabel('free-pollinations-openai')).toBe(
      'Pollinations AI',
    );
    expect(getAiProviderLabel('browser-builtin-ai')).toBe('Browser AI');
    expect(getAiProviderLabel('offline-study-engine')).toBe('Offline Tutor');
  });

  it('fails over across independent free AI providers on host-level failure', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      // Primary provider (free-kilo-auto) returns 503 -> skips secondary Kilo model
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }))
      // Next independent provider (free-ovh-llama) succeeds on call #2
      .mockResolvedValueOnce(
        openAiOk('Energy is conserved in a closed system.'),
      );

    const chunks: string[] = [];
    const statuses: string[] = [];
    const res = await streamStudyReply({
      prompt: 'Explain simply',
      history: [],
      context: {
        noteTitle: 'Thermodynamics',
        notePlainText: 'Delta U = Q - W',
      },
      onChunk: (c) => chunks.push(c),
      onStatus: (s) => statuses.push(s),
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('api.kilo.ai');
    expect(String(fetchMock.mock.calls[1][0])).toContain(
      'oai.endpoints.kepler.ai.cloud.ovh.net',
    );
    expect(res.provider).toBe('free-ovh-llama');
    expect(chunks.join('')).toContain('Energy is conserved');
    expect(statuses.length).toBeGreaterThanOrEqual(2);
  });

  it('retries alternate model on same host after model-level 429 while skipping 503 hosts', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const body = init?.body ? String(init.body) : '';
        if (url.includes('api.kilo.ai')) {
          return new Response('Down', { status: 503 });
        }
        if (url.includes('oai.endpoints.kepler.ai.cloud.ovh.net')) {
          if (body.includes('Meta-Llama-3_3-70B-Instruct')) {
            return new Response('Rate limited', { status: 429 });
          }
          if (body.includes('Mistral-Small-3.2-24B-Instruct')) {
            return openAiOk('Mistral answered cleanly after 429 failover.');
          }
        }
        return new Response('Down', { status: 503 });
      });

    const res = await streamStudyReply({
      prompt: 'Explain heat engines',
      history: [],
      context: { noteTitle: 'Physics', notePlainText: 'Heat moves hot to cold.' },
      onChunk: () => {},
    });

    expect(res.provider).toBe('free-ovh-mistral');
    expect(res.text).toContain('Mistral answered cleanly');
    // Kilo secondary model should NOT have been called after 503
    const kiloCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes('api.kilo.ai'),
    );
    expect(kiloCalls.length).toBe(1);
  });

  it('rejects silent HTTP 200 deprecation notices and HTML pages and fails over', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        openAiOk(
          'The Pollinations legacy text API is being deprecated. Please migrate to https://enter.pollinations.ai',
        ),
      )
      .mockResolvedValueOnce(
        openAiOk('<!DOCTYPE html><html><title>Just a moment...</title></html>'),
      )
      .mockResolvedValueOnce(
        openAiOk('Work equals force multiplied by displacement.'),
      );

    const res = await streamStudyReply({
      prompt: 'Define work',
      history: [],
      context: { noteTitle: 'Mechanics', notePlainText: 'W = F * d' },
      onChunk: () => {},
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(res.provider).toBe('free-llm7-default');
    expect(res.text).toContain('Work equals force');
  });

  it('prefers the last working free provider on subsequent messages', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      // First request: Kilo fails -> OVH succeeds
      .mockResolvedValueOnce(new Response('Down', { status: 503 }))
      .mockResolvedValueOnce(openAiOk('First reply from OVH.'))
      // Second request: should go straight to OVH first
      .mockResolvedValueOnce(openAiOk('Second reply straight from OVH.'));

    const first = await streamStudyReply({
      prompt: 'First question',
      history: [],
      context: { noteTitle: 'Bio', notePlainText: 'Cells divide.' },
      onChunk: () => {},
    });
    expect(first.provider).toBe('free-ovh-llama');

    fetchMock.mockClear();
    const second = await streamStudyReply({
      prompt: 'Follow-up question',
      history: [],
      context: { noteTitle: 'Bio', notePlainText: 'Cells divide.' },
      onChunk: () => {},
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      'oai.endpoints.kepler.ai.cloud.ovh.net',
    );
    expect(second.provider).toBe('free-ovh-llama');
  });

  it('recovers from stale cooldowns, online event, and forceRetry', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Temporary network drop'));

    // First call cools down providers and drops to offline engine
    const offline = await streamStudyReply({
      prompt: 'Explain osmosis',
      history: [],
      context: {
        noteTitle: 'Biology',
        notePlainText: 'Osmosis is water moving across a membrane.',
      },
      onChunk: () => {},
    });
    expect(offline.provider).toBe('offline-study-engine');

    // Subsequent call while online still probes Wave 1 instead of staying trapped offline
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(openAiOk('Recovered Kilo reply.'));
    const recovered = await streamStudyReply({
      prompt: 'Explain osmosis',
      history: [],
      context: { noteTitle: 'Biology', notePlainText: 'Osmosis moves water.' },
      onChunk: () => {},
    });
    expect(recovered.provider).toBe('free-kilo-auto');

    // Cool down Kilo via 503 (OVH succeeds), then verify online event clears Kilo's cooldown
    resetEdgeCooldownForTests();
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(new Response('Down', { status: 503 }));
    fetchMock.mockResolvedValueOnce(openAiOk('OVH fallback.'));
    const q1 = await streamStudyReply({
      prompt: 'Q1',
      history: [],
      context: { noteTitle: 'Chem', notePlainText: 'pH scale.' },
      onChunk: () => {},
    });
    expect(q1.provider).toBe('free-ovh-llama');

    window.dispatchEvent(new Event('online'));
    fetchMock.mockReset();
    // OVH (sticky) returns 503; Kilo must be re-probed immediately because 'online' cleared cooldowns
    fetchMock.mockResolvedValueOnce(new Response('Down', { status: 503 }));
    fetchMock.mockResolvedValueOnce(openAiOk('Kilo re-probed after online.'));
    const afterOnline = await streamStudyReply({
      prompt: 'Q2',
      history: [],
      context: { noteTitle: 'Chem', notePlainText: 'pH scale.' },
      onChunk: () => {},
    });
    expect(afterOnline.provider).toBe('free-kilo-auto');
    expect(afterOnline.text).toBe('Kilo re-probed after online.');

    // forceRetry clears cooldowns so a cooled-down provider is re-probed immediately
    resetEdgeCooldownForTests();
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(new Response('Down', { status: 503 }));
    fetchMock.mockResolvedValueOnce(openAiOk('OVH again.'));
    await streamStudyReply({
      prompt: 'Q3',
      history: [],
      context: { noteTitle: 'Chem', notePlainText: 'pH scale.' },
      onChunk: () => {},
    });
    fetchMock.mockReset();
    // OVH (sticky) returns 503; Kilo must be re-probed because forceRetry cleared cooldowns
    fetchMock.mockResolvedValueOnce(new Response('Down', { status: 503 }));
    fetchMock.mockResolvedValueOnce(openAiOk('Force-retried Kilo works.'));
    const afterForce = await streamStudyReply({
      prompt: 'Q4',
      history: [],
      context: { noteTitle: 'Chem', notePlainText: 'pH scale.' },
      forceRetry: true,
      onChunk: () => {},
    });
    expect(afterForce.provider).toBe('free-kilo-auto');
    expect(afterForce.text).toBe('Force-retried Kilo works.');
  });

  it('falls back across multiple models for Gemini, Groq, and OpenRouter session keys', async () => {
    // Gemini: 2.5-flash returns 429 -> 2.5-flash-lite succeeds
    setSessionGeminiKey('AIza-test-key');
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Quota', { status: 429 }))
      .mockResolvedValueOnce(
        sseResponse([
          'data: {"candidates":[{"content":{"parts":[{"text":"Gemini lite reply"}]}}]}',
          'data: [DONE]',
        ]),
      );

    const geminiRes = await streamStudyReply({
      prompt: 'Hi',
      history: [],
      context: { noteTitle: 'Math', notePlainText: '2 + 2 = 4' },
      onChunk: () => {},
    });
    expect(geminiRes.provider).toBe('gemini-session');
    expect(geminiRes.text).toBe('Gemini lite reply');
    expect(String(fetchMock.mock.calls[0][0])).toContain('gemini-2.5-flash');
    expect(String(fetchMock.mock.calls[1][0])).toContain(
      'gemini-2.5-flash-lite',
    );
    setSessionGeminiKey('');

    // Groq: llama-3.3-70b-versatile returns 429 -> llama-3.1-8b-instant succeeds
    setSessionGroqKey('gsk-test-key');
    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(new Response('Rate limit', { status: 429 }))
      .mockResolvedValueOnce(openAiOk('Groq fast model reply'));

    const groqRes = await streamStudyReply({
      prompt: 'Hi',
      history: [],
      context: { noteTitle: 'Math', notePlainText: 'a^2 + b^2 = c^2' },
      onChunk: () => {},
    });
    expect(groqRes.provider).toBe('groq-session');
    expect(groqRes.text).toBe('Groq fast model reply');
    setSessionGroqKey('');

    // OpenRouter: openrouter/free router succeeds
    setSessionOpenRouterKey('sk-or-test-key');
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(openAiOk('OpenRouter free router reply'));

    const orRes = await streamStudyReply({
      prompt: 'Hi',
      history: [],
      context: { noteTitle: 'Math', notePlainText: 'Derivatives.' },
      onChunk: () => {},
    });
    expect(orRes.provider).toBe('openrouter-session');
    expect(orRes.text).toBe('OpenRouter free router reply');
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      'openrouter.ai/api/v1/chat/completions',
    );
    expect(String(fetchMock.mock.calls[0][1]?.body)).toContain(
      'openrouter/free',
    );
  });

  it('uses browser built-in LanguageModel AI when cloud providers fail and model is available', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline'));
    const destroyMock = vi.fn();
    (globalThis as { LanguageModel?: unknown }).LanguageModel = {
      availability: vi.fn().mockResolvedValue('available'),
      create: vi.fn().mockResolvedValue({
        promptStreaming: async function* () {
          yield 'On-device ';
          yield 'On-device Gemini Nano answer.';
        },
        destroy: destroyMock,
      }),
    };

    const chunks: string[] = [];
    const res = await streamStudyReply({
      prompt: 'Explain inertia',
      history: [],
      context: {
        noteTitle: 'Newton Laws',
        notePlainText: 'An object stays at rest unless acted on.',
      },
      onChunk: (c) => chunks.push(c),
    });

    expect(res.provider).toBe('browser-builtin-ai');
    expect(res.text).toBe('On-device Gemini Nano answer.');
    expect(chunks.join('')).toBe('On-device Gemini Nano answer.');
    expect(destroyMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to Offline Study Engine for flashcards, quiz, synonyms, and relevant summaries', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network offline'));

    const chunks: string[] = [];
    const flashcards = await streamStudyReply({
      prompt: 'Generate 5 study flashcards',
      history: [],
      context: {
        noteTitle: 'Thermodynamics',
        notePlainText:
          'Isochoric process: Volume stays constant so W = 0. Adiabatic process: No heat exchange so Q = 0.',
      },
      onChunk: (c) => chunks.push(c),
    });

    expect(flashcards.provider).toBe('offline-study-engine');
    expect(flashcards.text).toContain('Q:');
    expect(flashcards.text).toContain('A:');
    expect(chunks.join('')).toContain('Thermodynamics');
    const cards = extractStudyCardsFromAiReply(
      flashcards.text,
      'note_1',
      'Physics',
    );
    expect(cards.length).toBeGreaterThan(0);

    const quiz = generateOfflineStudyFallback('Quiz me (5 MCQs)', {
      noteTitle: 'Thermodynamics',
      notePlainText:
        'Isochoric process has constant volume. Adiabatic process has zero heat transfer.',
    });
    expect(extractStudyCardsFromAiReply(quiz, 'note_1', 'Physics').length).toBe(
      2,
    );

    const meanings = generateOfflineStudyFallback(
      'Give simple meaning, synonyms, and antonyms',
      {
        noteTitle: 'Vocabulary',
        notePlainText: 'Photosynthesis converts sunlight into chemical energy.',
        selection: 'Photosynthesis converts sunlight into chemical energy.',
      },
    );
    expect(meanings).toContain('1. Simple Meaning');
    expect(meanings).toContain('2. Key Terms in Context');
    expect(meanings).toContain('Photosynthesis');

    const targeted = generateOfflineStudyFallback(
      'Explain entropy specifically',
      {
        noteTitle: 'Thermodynamics',
        notePlainText: [
          'Sentence one discusses pressure inside a balloon.',
          'Sentence two covers temperature in Celsius.',
          'Sentence three talks about volume changes.',
          'Sentence four explains ideal gases.',
          'Sentence five notes collisions against walls.',
          'Sentence six defines entropy as the measure of disorder in a system.',
        ].join('\n'),
      },
    );
    expect(targeted).toContain('entropy');
  });

  it('extracts both flashcards and 5-MCQ quizzes for Save to Deck', () => {
    const flashcardsMd = [
      'Q: What is the First Law of Thermodynamics?',
      'A: Energy cannot be created or destroyed, only transformed.',
      '',
      'Q: What is an adiabatic process?',
      'A: A process with zero heat exchange (Q = 0).',
    ].join('\n');

    const cards = extractStudyCardsFromAiReply(flashcardsMd, 'note_1', 'Physics');
    expect(cards.length).toBe(2);
    expect(cards[0].type).toBe('flashcard');
    expect(cards[0].front).toContain('First Law');

    const mcqMd = [
      '1. Which process has constant volume?',
      'A) Isobaric',
      'B) Isochoric',
      'C) Isothermal',
      'D) Adiabatic',
      'Answer: B — Isochoric means constant volume so W = 0.',
    ].join('\n');

    const mcqs = extractStudyCardsFromAiReply(mcqMd, 'note_1', 'Physics');
    expect(mcqs.length).toBe(1);
    expect(mcqs[0].type).toBe('mcq');
    expect(mcqs[0].correctIndex).toBe(1);
    expect(mcqs[0].options?.length).toBe(4);
  });
});
