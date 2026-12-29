import { useEffect, useRef } from 'react';

/**
 * Integrates mobile overlays/editor views with the browser History API
 * so the hardware/gesture Back button closes the top-most layer instead of exiting the PWA.
 */
export function useBackHandler(activeLayers: boolean | number, onBack: () => void) {
  const depth =
    typeof activeLayers === 'boolean'
      ? activeLayers
        ? 1
        : 0
      : Math.max(0, activeLayers);

  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const pushedCountRef = useRef(0);
  const ignorePopCountRef = useRef(0);
  const ignoreTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const handlePopState = () => {
      if (ignorePopCountRef.current > 0) {
        ignorePopCountRef.current -= 1;
        if (ignorePopCountRef.current === 0 && ignoreTimerRef.current !== null) {
          window.clearTimeout(ignoreTimerRef.current);
          ignoreTimerRef.current = null;
        }
        return;
      }

      if (pushedCountRef.current > 0) {
        pushedCountRef.current -= 1;
        onBackRef.current();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (ignoreTimerRef.current !== null) {
        window.clearTimeout(ignoreTimerRef.current);
        ignoreTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const current = pushedCountRef.current;
    if (depth > current) {
      const toPush = depth - current;
      for (let i = 1; i <= toPush; i += 1) {
        window.history.pushState({ folioLayer: current + i }, '');
      }
      pushedCountRef.current = depth;
      return;
    }

    if (depth < current) {
      const delta = current - depth;
      pushedCountRef.current = depth;
      ignorePopCountRef.current += 1;
      if (ignoreTimerRef.current !== null) {
        window.clearTimeout(ignoreTimerRef.current);
      }
      ignoreTimerRef.current = window.setTimeout(() => {
        ignorePopCountRef.current = 0;
        ignoreTimerRef.current = null;
      }, 250);
      window.history.go(-delta);
    }
  }, [depth]);
}
