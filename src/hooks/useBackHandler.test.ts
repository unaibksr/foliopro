import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useBackHandler } from './useBackHandler';

describe('useBackHandler', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('pushes one entry per active layer and unwinds fullscreen before mobile editor on popstate', () => {
    const pushStateSpy = vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
    const events: string[] = [];
    let mobileEditorOpen = true;
    let fullscreen = false;

    const handleBack = () => {
      if (fullscreen) {
        events.push('exit-fullscreen');
        fullscreen = false;
      } else if (mobileEditorOpen) {
        events.push('exit-editor');
        mobileEditorOpen = false;
      }
    };

    const { rerender } = renderHook(
      ({ depth }: { depth: number }) => useBackHandler(depth, handleBack),
      { initialProps: { depth: 1 } },
    );

    expect(pushStateSpy).toHaveBeenCalledTimes(1);
    expect(pushStateSpy).toHaveBeenLastCalledWith({ folioLayer: 1 }, '');

    fullscreen = true;
    rerender({ depth: 2 });
    expect(pushStateSpy).toHaveBeenCalledTimes(2);
    expect(pushStateSpy).toHaveBeenLastCalledWith({ folioLayer: 2 }, '');

    // First Back exits fullscreen
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(events).toEqual(['exit-fullscreen']);
    rerender({ depth: 1 });

    // Second Back exits mobile editor
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(events).toEqual(['exit-fullscreen', 'exit-editor']);
    rerender({ depth: 0 });
  });

  it('calls history.go(-1) when closing fullscreen programmatically and ignores the resulting popstate', () => {
    vi.useFakeTimers();
    const pushStateSpy = vi.spyOn(window.history, 'pushState').mockImplementation(() => {});
    const goSpy = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const onBack = vi.fn();

    const { rerender } = renderHook(
      ({ depth }: { depth: number }) => useBackHandler(depth, onBack),
      { initialProps: { depth: 2 } },
    );

    expect(pushStateSpy).toHaveBeenCalledTimes(2);

    // Programmatically exit fullscreen (depth 2 -> 1)
    rerender({ depth: 1 });
    expect(goSpy).toHaveBeenCalledTimes(1);
    expect(goSpy).toHaveBeenCalledWith(-1);

    // The synthetic popstate caused by history.go(-1) must be ignored
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(onBack).not.toHaveBeenCalled();

    // A subsequent real user Back press should invoke onBack
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
