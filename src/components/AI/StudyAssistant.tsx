import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  FilePlus2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  addStudyCards,
  clearAiChat,
  getAiChat,
  saveAiChat,
} from '../../db/indexedDb';
import type { AiChatMessage } from '../../types/note';
import {
  extractStudyCardsFromAiReply,
  generateOfflineStudyFallback,
  getAiProviderLabel,
  getSessionGroqKey,
  streamStudyReply,
  transcribeAudioBlob,
  type StudyContext,
} from '../../services/aiService';
import { isSupabaseConfigured } from '../../services/supabaseClient';
import { markdownToHtml } from '../../utils/markdown';
import { isSpeechSupported, speakText, stopSpeaking } from '../../utils/speech';
import { createId } from '../../utils/text';
import { AiMarkdownMessage } from './AiMarkdownMessage';

interface SpeechRecognitionResultLike {
  readonly 0?: { readonly transcript?: string };
}

interface SpeechRecognitionEventLike {
  readonly results?: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const QUICK_CHIPS = [
  { label: 'Synonyms & Antonyms', prompt: 'Give simple meaning, easy word meanings, synonyms, antonyms, and an example for this.' },
  { label: 'Explain simply', prompt: 'Explain this concept in very simple everyday English.' },
  { label: 'Summarize note', prompt: 'Summarize the key points of this note clearly in bullet points.' },
  { label: 'Simple examples', prompt: 'Give 3 clear, real-world study examples for this topic.' },
  { label: 'Quiz me (5 MCQs)', prompt: 'Create a 5-question multiple choice quiz (A-D with Answer and short explanation) based on this note.' },
  { label: 'Study flashcards', prompt: 'Generate 5 concise Q: / A: study flashcards covering the most important concepts in this note.' },
];

interface StudyAssistantProps {
  open: boolean;
  noteId: string;
  context: StudyContext;
  initialSelection?: string;
  readOnly?: boolean;
  autoPrompt?: { id: number; text: string } | null;
  onAutoPromptConsumed?: () => void;
  onClose: () => void;
  onInsertIntoNote: (html: string) => Promise<void>;
  onDeckUpdated: () => void;
}

export function StudyAssistant({
  open,
  noteId,
  context,
  initialSelection,
  readOnly = false,
  autoPrompt,
  onAutoPromptConsumed,
  onClose,
  onInsertIntoNote,
  onDeckUpdated,
}: StudyAssistantProps) {
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [loadedNoteId, setLoadedNoteId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedDeckIds, setSavedDeckIds] = useState<Set<string>>(new Set());
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [selectionChip, setSelectionChip] = useState(initialSelection || '');
  const [statusText, setStatusText] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastAutoPromptIdRef = useRef<number | null>(null);

  useEffect(() => {
    setSelectionChip(initialSelection || '');
  }, [initialSelection]);

  // Load persisted note chat (up to 40 messages)
  useEffect(() => {
    if (!noteId) return;
    let active = true;
    setLoadedNoteId(null);
    void getAiChat(noteId).then((loaded) => {
      if (active) {
        setMessages(loaded);
        setLoadedNoteId(noteId);
      }
    });
    return () => {
      active = false;
    };
  }, [noteId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages, streaming]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore stop errors on unmount
      }
      stopSpeaking();
    };
  }, []);

  const sendPrompt = useCallback(
    async (
      rawPrompt: string,
      baseHistory?: AiChatMessage[],
      forceRetry = false,
    ) => {
      const prompt = rawPrompt.trim();
      if (!prompt || streaming) return;
      setError(null);
      setStatusText('Connecting to AI…');

      const historyBefore = baseHistory ?? messages;
      const effectiveContext: StudyContext = {
        ...context,
        selection: selectionChip || context.selection,
      };
      const userMsg: AiChatMessage = {
        id: createId('msg'),
        role: 'user',
        content: prompt,
        createdAt: Date.now(),
        selection: selectionChip || undefined,
      };
      const assistantId = createId('msg');
      const assistantStub: AiChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        createdAt: Date.now() + 1,
      };

      const nextList = [...historyBefore, userMsg, assistantStub];
      setMessages(nextList);
      setInput('');
      setStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;

      let assembled = '';
      let receivedChunk = false;
      try {
        const result = await streamStudyReply({
          prompt,
          history: historyBefore,
          context: effectiveContext,
          signal: controller.signal,
          forceRetry,
          onStatus: (status) => {
            if (!receivedChunk) setStatusText(status);
          },
          onChunk: (delta) => {
            if (!receivedChunk) {
              receivedChunk = true;
              setStatusText('');
            }
            assembled += delta;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: assembled } : m,
              ),
            );
          },
        });

        const finalMessages = nextList.map((m) =>
          m.id === assistantId
            ? { ...m, content: result.text || assembled, provider: result.provider }
            : m,
        );
        setMessages(finalMessages);
        await saveAiChat(noteId, finalMessages);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          const partial = nextList.map((m) =>
            m.id === assistantId
              ? { ...m, content: assembled || '(Stopped)' }
              : m,
          );
          setMessages(partial);
          await saveAiChat(noteId, partial);
        } else {
          const offlineText = generateOfflineStudyFallback(
            prompt,
            effectiveContext,
          );
          const fallbackMessages = nextList.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: offlineText,
                  provider: 'offline-study-engine',
                }
              : m,
          );
          setMessages(fallbackMessages);
          await saveAiChat(noteId, fallbackMessages);
        }
      } finally {
        setStatusText('');
        setStreaming(false);
        abortRef.current = null;
      }
    },
    [streaming, messages, selectionChip, context, noteId],
  );

  // Auto-send voice query once this note's chat history is loaded
  useEffect(() => {
    if (!open || !autoPrompt || !autoPrompt.text.trim()) return;
    if (loadedNoteId !== noteId || streaming) return;
    if (lastAutoPromptIdRef.current === autoPrompt.id) return;
    lastAutoPromptIdRef.current = autoPrompt.id;
    onAutoPromptConsumed?.();
    void sendPrompt(autoPrompt.text, messages);
  }, [
    open,
    autoPrompt,
    loadedNoteId,
    noteId,
    streaming,
    messages,
    sendPrompt,
    onAutoPromptConsumed,
  ]);

  const handleRegenerate = () => {
    const lastUserIdx = [...messages]
      .reverse()
      .findIndex((m) => m.role === 'user');
    if (lastUserIdx === -1) return;
    const actualIdx = messages.length - 1 - lastUserIdx;
    const lastUser = messages[actualIdx];
    const trimmedHistory = messages.slice(0, actualIdx);
    void sendPrompt(lastUser.content, trimmedHistory, true);
  };

  const handleClear = async () => {
    abortRef.current?.abort();
    stopSpeaking();
    setStatusText('');
    setMessages([]);
    setError(null);
    await clearAiChat(noteId);
  };

  const handleToggleVoice = async () => {
    if (recording && speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore stop errors
      }
      speechRecRef.current = null;
      setRecording(false);
      return;
    }
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }

    // Use free built-in browser SpeechRecognition when no Whisper proxy or Groq key is configured
    const hasCloudTranscribe =
      isSupabaseConfigured() || Boolean(getSessionGroqKey());
    if (!hasCloudTranscribe) {
      const RecognitionCtor = getSpeechRecognitionCtor();
      if (RecognitionCtor) {
        try {
          const recognition = new RecognitionCtor();
          recognition.lang =
            (typeof document !== 'undefined' && document.documentElement.lang) ||
            (typeof navigator !== 'undefined' && navigator.language) ||
            'en-US';
          recognition.continuous = false;
          recognition.interimResults = false;
          recognition.onresult = (event) => {
            const transcript = event.results?.[0]?.[0]?.transcript?.trim();
            if (transcript) {
              setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
            }
          };
          recognition.onerror = (event) => {
            setError(
              event.error === 'not-allowed'
                ? 'Microphone permission denied.'
                : 'Speech recognition could not capture audio.',
            );
            speechRecRef.current = null;
            setRecording(false);
          };
          recognition.onend = () => {
            speechRecRef.current = null;
            setRecording(false);
          };
          speechRecRef.current = recognition;
          setError(null);
          setRecording(true);
          recognition.start();
          return;
        } catch {
          speechRecRef.current = null;
          setRecording(false);
          setError('Could not start browser speech recognition.');
          return;
        }
      }
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Microphone capture is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        setTranscribing(true);
        setError(null);
        try {
          const text = await transcribeAudioBlob(blob);
          if (text) setInput((prev) => (prev ? `${prev} ${text}` : text));
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Transcription failed.');
        } finally {
          setTranscribing(false);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Microphone permission denied.');
    }
  };

  const handleInsertReply = async (md: string) => {
    const html = await markdownToHtml(md, { forEditor: true });
    if (html) await onInsertIntoNote(html);
  };

  const handleSaveDeck = async (msg: AiChatMessage) => {
    const parsed = extractStudyCardsFromAiReply(
      msg.content,
      noteId,
      context.subject,
    );
    if (parsed.length === 0) return;
    await addStudyCards(parsed);
    setSavedDeckIds((prev) => new Set(prev).add(msg.id));
    onDeckUpdated();
  };

  const detectedCardsByMsgId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof extractStudyCardsFromAiReply>>();
    if (streaming) return map;
    for (const msg of messages) {
      if (msg.role !== 'assistant' || !msg.content) continue;
      const cards = extractStudyCardsFromAiReply(
        msg.content,
        noteId,
        context.subject,
      );
      if (cards.length > 0) map.set(msg.id, cards);
    }
    return map;
  }, [messages, streaming, noteId, context.subject]);

  if (!open) return null;

  return (
    <aside
      aria-label="AI Study Assistant"
      className={`glass-popover no-print flex flex-col overflow-hidden md:static md:h-full md:w-[375px] lg:w-[415px] md:shrink-0 md:rounded-2xl fixed inset-x-0 bottom-0 z-40 rounded-t-3xl transition-[height] duration-200 ${
        mobileExpanded ? 'h-[90dvh]' : 'h-[52dvh]'
      }`}
    >
      {/* iOS-style Grabber Handle (Mobile) */}
      <div className="flex justify-center pt-2 pb-0.5 md:hidden">
        <span className="h-1 w-9 rounded-full bg-[var(--border-strong)]" />
      </div>

      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-strong)]">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-heading)]">
              AI Study Assistant
            </h3>
            <p className="text-[10px] text-[var(--text-muted)]">
              Grounded in “{context.noteTitle || 'Untitled'}”
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMobileExpanded((v) => !v)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] md:hidden cursor-pointer"
            title={mobileExpanded ? 'Half-height sheet' : 'Expand fullscreen'}
            aria-label="Toggle bottom sheet height"
          >
            {mobileExpanded ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClear()}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-rose-500 cursor-pointer"
              title="Clear chat"
              aria-label="Clear chat"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            title="Close AI Assistant"
            aria-label="Close AI Assistant"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Selected passage context chip */}
      {selectionChip && (
        <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--accent-soft)]/60 px-3.5 py-2 text-[11px]">
          <div className="min-w-0 flex-1">
            <span className="font-semibold text-[var(--accent-strong)]">
              Selected passage:
            </span>{' '}
            <span className="line-clamp-2 text-[var(--text-primary)]">
              “{selectionChip}”
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSelectionChip('')}
            className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-heading)] cursor-pointer"
            aria-label="Clear selection"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Quick Study Chips */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-[var(--border-subtle)] px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {QUICK_CHIPS.map((chip) => (
          <button
            key={chip.label}
            type="button"
            disabled={streaming}
            onClick={() => void sendPrompt(chip.prompt)}
            className="glass-pill shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:text-[var(--accent-strong)] cursor-pointer disabled:opacity-45"
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Chat Log */}
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5">
        {messages.length === 0 ? (
          <div className="py-8 text-center">
            <p className="font-editorial text-sm font-semibold text-[var(--text-heading)]">
              Read side-by-side with your AI tutor
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Ask in English, Urdu, or Arabic. Generate flashcards or 5-MCQ quizzes and save them directly to your Study Deck.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const detectedCards = detectedCardsByMsgId.get(msg.id) ?? [];
            const isSaved = savedDeckIds.has(msg.id);

            return (
              <div
                key={msg.id}
                className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  msg.role === 'user'
                    ? 'ml-6 border border-[var(--accent)]/25 bg-[var(--accent-soft)] text-[var(--text-heading)] backdrop-blur-md'
                    : 'mr-1 glass-surface rounded-2xl border border-[var(--border-subtle)] text-[var(--text-primary)]'
                }`}
              >
                {msg.role === 'assistant' ? (
                  <AiMarkdownMessage
                    content={msg.content}
                    streaming={
                      streaming &&
                      msg.id === messages[messages.length - 1]?.id
                    }
                    statusText={
                      streaming &&
                      msg.id === messages[messages.length - 1]?.id
                        ? statusText
                        : undefined
                    }
                  />
                ) : (
                  <div dir="auto" className="whitespace-pre-wrap break-words">
                    {msg.content}
                  </div>
                )}

                {msg.role === 'assistant' && msg.content && !streaming && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-[var(--border-subtle)] pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(msg.content);
                        setCopiedId(msg.id);
                        setTimeout(() => setCopiedId(null), 1500);
                      }}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
                    >
                      {copiedId === msg.id ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      Copy
                    </button>

                    {isSpeechSupported() && (
                      <button
                        type="button"
                        onClick={() => {
                          if (speakingId === msg.id) {
                            stopSpeaking();
                            setSpeakingId(null);
                          } else {
                            setSpeakingId(msg.id);
                            speakText(msg.content, {
                              onEnd: () => setSpeakingId(null),
                              onError: () => setSpeakingId(null),
                            });
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-heading)] cursor-pointer"
                      >
                        {speakingId === msg.id ? (
                          <VolumeX className="h-3 w-3 text-[var(--accent)]" />
                        ) : (
                          <Volume2 className="h-3 w-3" />
                        )}
                        {speakingId === msg.id ? 'Stop' : 'Read'}
                      </button>
                    )}

                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => void handleInsertReply(msg.content)}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-strong)] cursor-pointer"
                      >
                        <FilePlus2 className="h-3 w-3" />
                        Insert
                      </button>
                    )}

                    {detectedCards.length > 0 && (
                      <button
                        type="button"
                        disabled={isSaved}
                        onClick={() => void handleSaveDeck(msg)}
                        className="inline-flex items-center gap-1 rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--accent-strong)] hover:bg-[var(--accent)] hover:text-white cursor-pointer disabled:opacity-60"
                      >
                        <BookmarkPlus className="h-3 w-3" />
                        {isSaved
                          ? 'Saved to Deck'
                          : `Save to Deck (${detectedCards.length})`}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleRegenerate}
                      className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      title="Regenerate response"
                    >
                      <RefreshCw className="h-3 w-3" />
                    </button>
                    {msg.provider && (
                      <span className="text-[9.5px] text-[var(--text-muted)]/80">
                        {getAiProviderLabel(msg.provider)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}
      </div>

      {/* Prompt Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendPrompt(input);
        }}
        className="flex items-center gap-1.5 border-t border-[var(--border-subtle)] bg-[var(--glass-bg-soft)] p-2.5 pb-safe backdrop-blur-xl"
      >
        <button
          type="button"
          onClick={() => void handleToggleVoice()}
          disabled={transcribing || streaming}
          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer ${
            recording
              ? 'bg-rose-500 text-white animate-pulse'
              : 'glass-pill text-[var(--text-muted)] hover:text-[var(--text-heading)]'
          }`}
          title={
            recording
              ? 'Stop recording'
              : transcribing
                ? 'Transcribing…'
                : 'Voice input (Whisper / Browser Speech)'
          }
          aria-label="Voice input"
        >
          {recording ? (
            <MicOff className="h-4 w-4" />
          ) : (
            <Mic className="h-4 w-4" />
          )}
        </button>

        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            transcribing
              ? 'Transcribing audio…'
              : 'Ask about this note or highlighted text…'
          }
          className="glass-pill flex-1 rounded-full px-3.5 py-1.5 text-xs text-[var(--text-heading)] outline-none focus:border-[var(--accent)]"
        />

        {streaming ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-500 text-white hover:bg-rose-600 cursor-pointer"
            title="Stop streaming"
            aria-label="Stop streaming"
          >
            <Square className="h-3.5 w-3.5" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            className="glass-btn-accent inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full disabled:opacity-40 cursor-pointer"
            title="Send"
            aria-label="Send message"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        )}
      </form>
    </aside>
  );
}
