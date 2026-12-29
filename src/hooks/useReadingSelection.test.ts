import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  createOrderedRange,
  expandToWordRange,
  useReadingSelection,
} from './useReadingSelection';

function createRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON() {
      return this;
    },
  };
}

function dispatchTouchEvent(
  target: EventTarget,
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  x: number,
  y: number,
) {
  const evt = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(evt, 'touches', {
    value: type === 'touchend' || type === 'touchcancel' ? [] : [{ clientX: x, clientY: y }],
    configurable: true,
  });
  Object.defineProperty(evt, 'changedTouches', {
    value: [{ clientX: x, clientY: y }],
    configurable: true,
  });
  target.dispatchEvent(evt);
  return evt;
}

describe('useReadingSelection helpers and hook', () => {
  let container: HTMLDivElement;
  let paragraph: HTMLParagraphElement;
  let textNode: Text;

  beforeEach(() => {
    container = document.createElement('div');
    paragraph = document.createElement('p');
    textNode = document.createTextNode('Hello quantum world');
    paragraph.appendChild(textNode);
    container.appendChild(paragraph);
    document.body.appendChild(container);

    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue(
      createRect(10, 100, 320, 400),
    );

    const mockRect = createRect(40, 140, 64, 20);
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(mockRect);
    vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue(
      Object.assign([mockRect], {
        item: (i: number) => (i === 0 ? mockRect : null),
      }) as unknown as DOMRectList,
    );

    Object.defineProperty(document, 'caretPositionFromPoint', {
      value: undefined,
      configurable: true,
    });
    Object.defineProperty(document, 'caretRangeFromPoint', {
      value: vi.fn(() => {
        const range = document.createRange();
        range.setStart(textNode, 8);
        range.setEnd(textNode, 8);
        return range;
      }),
      configurable: true,
    });
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
    Object.defineProperty(document, 'caretRangeFromPoint', {
      value: undefined,
      configurable: true,
    });
    Object.defineProperty(document, 'caretPositionFromPoint', {
      value: undefined,
      configurable: true,
    });
  });

  it('expands caret points to full English and Urdu/Arabic RTL words', () => {
    const enNode = document.createTextNode('Read biology chapters');
    const enWord = expandToWordRange({ node: enNode, offset: 7 });
    expect(enWord).not.toBeNull();
    expect(enNode.data.slice(enWord!.start.offset, enWord!.end.offset)).toBe('biology');

    const rtlText = 'سائنس اور ریاضی';
    const rtlNode = document.createTextNode(rtlText);
    const rtlWord = expandToWordRange({ node: rtlNode, offset: 2 });
    expect(rtlWord).not.toBeNull();
    expect(rtlText.slice(rtlWord!.start.offset, rtlWord!.end.offset)).toBe('سائنس');
  });

  it('creates ordered ranges for forward and backward endpoints across text nodes', () => {
    const first = document.createTextNode('Alpha ');
    const second = document.createTextNode('Beta');
    const wrap = document.createElement('div');
    wrap.append(first, second);
    document.body.appendChild(wrap);

    const forward = createOrderedRange(
      { node: first, offset: 0 },
      { node: second, offset: 4 },
    );
    expect(forward?.toString()).toBe('Alpha Beta');

    const backward = createOrderedRange(
      { node: second, offset: 4 },
      { node: first, offset: 0 },
    );
    expect(backward?.toString()).toBe('Alpha Beta');

    wrap.remove();
  });

  it('suppresses contextmenu and selectstart only when enabled', () => {
    const ref = { current: container };
    const enabledHook = renderHook(() =>
      useReadingSelection({ containerRef: ref, enabled: true }),
    );

    const ctxEnabled = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    paragraph.dispatchEvent(ctxEnabled);
    expect(ctxEnabled.defaultPrevented).toBe(true);

    const selEnabled = new Event('selectstart', { bubbles: true, cancelable: true });
    paragraph.dispatchEvent(selEnabled);
    expect(selEnabled.defaultPrevented).toBe(true);

    enabledHook.unmount();

    const disabledHook = renderHook(() =>
      useReadingSelection({ containerRef: ref, enabled: false }),
    );
    const ctxDisabled = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    paragraph.dispatchEvent(ctxDisabled);
    expect(ctxDisabled.defaultPrevented).toBe(false);

    disabledHook.unmount();
  });

  it('selects the word after 320ms touch hold and exposes Ask AI pill position', () => {
    vi.useFakeTimers();
    const ref = { current: container };
    const { result } = renderHook(() =>
      useReadingSelection({ containerRef: ref, enabled: true }),
    );

    act(() => {
      dispatchTouchEvent(paragraph, 'touchstart', 50, 145);
      vi.advanceTimersByTime(320);
    });

    expect(result.current.selection).not.toBeNull();
    expect(result.current.selection?.text).toBe('quantum');
    expect(result.current.selection?.pillVisible).toBe(true);
    expect(result.current.selection?.pillPos.top).toBe(92);
    expect(result.current.selection?.rects.length).toBe(1);
  });

  it('cancels touch selection when moving more than 10px before 320ms to preserve scrolling', () => {
    vi.useFakeTimers();
    const ref = { current: container };
    const { result } = renderHook(() =>
      useReadingSelection({ containerRef: ref, enabled: true }),
    );

    act(() => {
      dispatchTouchEvent(paragraph, 'touchstart', 50, 145);
      dispatchTouchEvent(paragraph, 'touchmove', 50, 165);
      vi.advanceTimersByTime(400);
    });

    expect(result.current.selection).toBeNull();
  });

  it('selects word on double-click and clears selection on outside click', () => {
    const ref = { current: container };
    const { result } = renderHook(() =>
      useReadingSelection({ containerRef: ref, enabled: true }),
    );

    act(() => {
      paragraph.dispatchEvent(
        new MouseEvent('dblclick', {
          bubbles: true,
          cancelable: true,
          clientX: 55,
          clientY: 145,
        }),
      );
    });

    expect(result.current.selection?.text).toBe('quantum');

    act(() => {
      document.body.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
      );
    });

    expect(result.current.selection).toBeNull();
  });
});
