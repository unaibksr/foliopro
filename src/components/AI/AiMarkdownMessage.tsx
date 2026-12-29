import { useEffect, useRef, useState } from 'react';
import { markdownToHtml } from '../../utils/markdown';
import {
  ensureRtlFontsLoaded,
  shouldBlockBeRtl,
} from '../../utils/urduNormalize';

interface AiMarkdownMessageProps {
  content: string;
  streaming?: boolean;
  statusText?: string;
}

export function AiMarkdownMessage({
  content,
  streaming = false,
  statusText,
}: AiMarkdownMessageProps) {
  const [html, setHtml] = useState<string>('');
  const timerRef = useRef<number | null>(null);
  const latestRef = useRef(content);
  latestRef.current = content;

  const isRtl = shouldBlockBeRtl(content);

  useEffect(() => {
    if (isRtl) ensureRtlFontsLoaded();
  }, [isRtl]);

  useEffect(() => {
    if (!content.trim()) {
      setHtml('');
      return;
    }

    let cancelled = false;
    const renderNow = () => {
      const snapshot = latestRef.current;
      void markdownToHtml(snapshot).then((rendered) => {
        if (!cancelled) setHtml(rendered);
      });
    };

    if (streaming) {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(renderNow, 90);
    } else {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      renderNow();
    }

    return () => {
      cancelled = true;
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [content, streaming]);

  if (!content.trim()) {
    return (
      <span className="italic text-[var(--text-muted)]">
        {streaming ? statusText || 'Thinking…' : ''}
      </span>
    );
  }

  // Show plain text briefly until the lazy Markdown pipeline finishes its first render
  if (!html) {
    return (
      <div
        dir={isRtl ? 'rtl' : 'auto'}
        className={`whitespace-pre-wrap break-words ${isRtl ? 'folio-rtl' : ''}`}
      >
        {content}
      </div>
    );
  }

  return (
    <div
      dir={isRtl ? 'rtl' : 'auto'}
      className={`folio-ai-prose break-words ${isRtl ? 'folio-rtl' : ''}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
