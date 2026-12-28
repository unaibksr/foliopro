import { containsRtlScript } from './urduNormalize';

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function stopSpeaking(): void {
  if (!isSpeechSupported()) return;
  window.speechSynthesis.cancel();
}

export function speakText(
  text: string,
  options: {
    onEnd?: () => void;
    onError?: () => void;
    rate?: number;
  } = {},
): boolean {
  if (!isSpeechSupported() || !text.trim()) return false;
  window.speechSynthesis.cancel();

  const cleanText = text
    .replace(/```[\s\S]*?```/g, ' code block ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' math equation ')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/[#*_`~]/g, '')
    .trim();

  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.lang = containsRtlScript(cleanText) ? 'ur-PK' : 'en-US';
  utterance.rate = options.rate ?? 1;
  utterance.onend = () => options.onEnd?.();
  utterance.onerror = () => options.onError?.();

  window.speechSynthesis.speak(utterance);
  return true;
}
