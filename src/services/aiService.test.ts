import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractStudyCardsFromAiReply,
  parseSseDataLine,
  resetEdgeCooldownForTests,
  setSessionGeminiKey,
  streamStudyReply,
} from './aiService';

describe('aiService streaming, multi-provider fallback & deck extraction', () => {
  afterEach(() => {
    setSessionGeminiKey('');
    resetEdgeCooldownForTests();
    vi.restoreAllMocks();
  });

  it('parses Gemini SSE and OpenAI SSE data lines accurately', () => {
    const geminiLine =
      'data: {"candidates":[{"content":{"parts":[{"text":"Hello world"}]}}]}';
    expect(parseSseDataLine(geminiLine)).toBe('Hello world');

    const openaiLine =
      'data: {"choices":[{"delta":{"content":"Chunk 2"}}]}';
    expect(parseSseDataLine(openaiLine)).toBe('Chunk 2');

    expect(parseSseDataLine('data: [DONE]')).toBe('');
  });

  it('fails over across free AI endpoints when the primary free model fails', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      // First free endpoint (free-openai) returns 503
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }))
      // Second free endpoint (free-openai-fast) succeeds
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              { message: { content: 'Energy is conserved in a closed system.' } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const chunks: string[] = [];
    const res = await streamStudyReply({
      prompt: 'Explain simply',
      history: [],
      context: {
        noteTitle: 'Thermodynamics',
        notePlainText: 'Delta U = Q - W',
      },
      onChunk: (c) => chunks.push(c),
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.provider).toBe('free-openai-fast');
    expect(chunks.join('')).toContain('Energy is conserved');
  });

  it('falls back to Offline Study Engine when all external free AI providers are down', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network offline'));

    const chunks: string[] = [];
    const res = await streamStudyReply({
      prompt: 'Generate 5 study flashcards',
      history: [],
      context: {
        noteTitle: 'Thermodynamics',
        notePlainText:
          'Isochoric process: Volume stays constant so W = 0. Adiabatic process: No heat exchange so Q = 0.',
      },
      onChunk: (c) => chunks.push(c),
    });

    expect(res.provider).toBe('offline-study-engine');
    expect(res.text).toContain('Q:');
    expect(res.text).toContain('A:');
    expect(chunks.join('')).toContain('Thermodynamics');
    // Offline flashcards remain saveable to Study Deck
    const cards = extractStudyCardsFromAiReply(res.text, 'note_1', 'Physics');
    expect(cards.length).toBeGreaterThan(0);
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
