import { useCallback, useEffect, useRef, useState } from 'react';
import { getSessionGroqKey, transcribeAudioBlob } from '../services/aiService';
import { isSupabaseConfigured } from '../services/supabaseClient';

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

interface UseVoiceCaptureOptions {
  onTranscript: (text: string) => void;
  onError?: (message: string) => void;
}

/**
 * Reusable speech-to-text hook.
 * Uses Groq Whisper via Supabase `/functions/v1/transcribe` (or optional
 * session Groq key) when available, falling back to browser SpeechRecognition.
 */
export function useVoiceCapture({
  onTranscript,
  onError,
}: UseVoiceCaptureOptions) {
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const onTranscriptRef = useRef(onTranscript);
  const onErrorRef = useRef(onError);
  onTranscriptRef.current = onTranscript;
  onErrorRef.current = onError;

  useEffect(() => {
    return () => {
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore stop errors on unmount
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore stop errors on unmount
        }
      }
    };
  }, []);

  const toggleRecording = useCallback(async () => {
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
              onTranscriptRef.current(transcript);
            }
          };
          recognition.onerror = (event) => {
            onErrorRef.current?.(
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
          setRecording(true);
          recognition.start();
          return;
        } catch {
          speechRecRef.current = null;
          setRecording(false);
          onErrorRef.current?.('Could not start browser speech recognition.');
          return;
        }
      }
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      onErrorRef.current?.('Microphone capture is not supported in this browser.');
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
        try {
          const text = await transcribeAudioBlob(blob);
          if (text) onTranscriptRef.current(text);
        } catch (err) {
          onErrorRef.current?.(
            err instanceof Error ? err.message : 'Transcription failed.',
          );
        } finally {
          setTranscribing(false);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      onErrorRef.current?.('Microphone permission denied.');
    }
  }, [recording]);

  return { recording, transcribing, toggleRecording };
}
