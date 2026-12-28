import { useEffect, useRef } from 'react';

/**
 * Integrates mobile overlays/editor views with the browser History API
 * so the hardware/gesture Back button closes the top-most layer instead of exiting the PWA.
 */
export function useBackHandler(active: boolean, onBack: () => void) {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const pushedRef = useRef(false);

  useEffect(() => {
    if (!active) {
      pushedRef.current = false;
      return;
    }

    if (!pushedRef.current) {
      window.history.pushState({ folioLayer: true }, '');
      pushedRef.current = true;
    }

    const handlePopState = () => {
      pushedRef.current = false;
      onBackRef.current();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [active]);
}
