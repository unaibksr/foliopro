import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';

export interface CaretPoint {
  node: Text;
  offset: number;
}

export interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface SelectionHandlePos {
  top: number;
  left: number;
  height: number;
}

export interface ReadingSelectionState {
  text: string;
  rects: HighlightRect[];
  pillPos: { top: number; left: number };
  pillVisible: boolean;
  startHandle: SelectionHandlePos;
  endHandle: SelectionHandlePos;
}

interface CaretPositionLike {
  offsetNode: Node;
  offset: number;
}

type CaretDocument = {
  caretPositionFromPoint?: (x: number, y: number) => CaretPositionLike | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

interface SelectionEndpoints {
  start: CaretPoint;
  end: CaretPoint;
}

interface WordRange {
  start: CaretPoint;
  end: CaretPoint;
}

export interface UseReadingSelectionOptions {
  containerRef: RefObject<HTMLElement | null>;
  enabled: boolean;
  resetKey?: string;
  fallbackResolver?: (clientX: number, clientY: number) => CaretPoint | null;
}

const WORD_CHAR_RE = /[\p{L}\p{M}\p{N}_]/u;
const LONG_PRESS_MS = 320;
const TOUCH_CANCEL_MOVE_PX = 10;
const MOUSE_DRAG_THRESHOLD_PX = 4;
const TOUCH_MOUSE_IGNORE_MS = 700;
const INTERACTIVE_SELECTOR =
  'a, button, input, textarea, select, .folio-wikilink, .folio-cloze:not([data-revealed="true"]), [data-reading-selection-ui="true"]';

function clampOffset(node: Text, offset: number): number {
  return Math.max(0, Math.min(node.data.length, offset));
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest(INTERACTIVE_SELECTOR));
}

function isSelectionUiTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('[data-reading-selection-ui="true"]'));
}

export function expandToWordRange(point: CaretPoint): WordRange | null {
  const text = point.node.data;
  if (!text) return null;

  let anchor = clampOffset(point.node, point.offset);
  let matched = -1;

  if (anchor < text.length && WORD_CHAR_RE.test(text[anchor])) {
    matched = anchor;
  } else if (anchor > 0 && WORD_CHAR_RE.test(text[anchor - 1])) {
    matched = anchor - 1;
  } else {
    for (let dist = 1; dist <= 3; dist += 1) {
      if (anchor + dist < text.length && WORD_CHAR_RE.test(text[anchor + dist])) {
        matched = anchor + dist;
        break;
      }
      if (anchor - dist >= 0 && WORD_CHAR_RE.test(text[anchor - dist])) {
        matched = anchor - dist;
        break;
      }
    }
  }

  if (matched === -1) return null;

  let start = matched;
  let end = matched + 1;
  while (start > 0 && WORD_CHAR_RE.test(text[start - 1])) {
    start -= 1;
  }
  while (end < text.length && WORD_CHAR_RE.test(text[end])) {
    end += 1;
  }

  return {
    start: { node: point.node, offset: start },
    end: { node: point.node, offset: end },
  };
}

export function compareCaretPoints(a: CaretPoint, b: CaretPoint): number {
  if (a.node === b.node) {
    return a.offset - b.offset;
  }
  const pos = a.node.compareDocumentPosition(b.node);
  if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
  if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
  return 0;
}

export function createOrderedRange(a: CaretPoint, b: CaretPoint): Range | null {
  if (!a.node.isConnected || !b.node.isConnected) return null;
  const ordered = compareCaretPoints(a, b) <= 0 ? [a, b] : [b, a];
  const range = document.createRange();
  range.setStart(ordered[0].node, clampOffset(ordered[0].node, ordered[0].offset));
  range.setEnd(ordered[1].node, clampOffset(ordered[1].node, ordered[1].offset));
  return range;
}

export function resolveTextPoint(
  node: Node | null,
  offset: number,
  container: HTMLElement,
): CaretPoint | null {
  if (!node || !container.contains(node)) return null;

  if (node.nodeType === Node.TEXT_NODE) {
    const textNode = node as Text;
    if (!textNode.data.length) return null;
    return { node: textNode, offset: clampOffset(textNode, offset) };
  }

  const child =
    node.childNodes[Math.min(Math.max(0, offset), Math.max(0, node.childNodes.length - 1))] ??
    node;

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  if (child.nodeType === Node.TEXT_NODE) {
    const textNode = child as Text;
    if (textNode.data.length > 0) {
      return { node: textNode, offset: 0 };
    }
    walker.currentNode = textNode;
  } else {
    walker.currentNode = child;
  }

  let current = walker.nextNode();
  while (current) {
    const textNode = current as Text;
    if (textNode.data.length > 0) {
      return { node: textNode, offset: 0 };
    }
    current = walker.nextNode();
  }

  walker.currentNode = child;
  current = walker.previousNode();
  while (current) {
    const textNode = current as Text;
    if (textNode.data.length > 0) {
      return { node: textNode, offset: textNode.data.length };
    }
    current = walker.previousNode();
  }

  return null;
}

export function caretPointFromCoords(
  container: HTMLElement,
  clientX: number,
  clientY: number,
  fallbackResolver?: (clientX: number, clientY: number) => CaretPoint | null,
): CaretPoint | null {
  const doc = document as CaretDocument;

  if (typeof doc.caretPositionFromPoint === 'function') {
    const pos = doc.caretPositionFromPoint(clientX, clientY);
    if (pos) {
      const resolved = resolveTextPoint(pos.offsetNode, pos.offset, container);
      if (resolved) return resolved;
    }
  }

  if (typeof doc.caretRangeFromPoint === 'function') {
    const range = doc.caretRangeFromPoint(clientX, clientY);
    if (range) {
      const resolved = resolveTextPoint(range.startContainer, range.startOffset, container);
      if (resolved) return resolved;
    }
  }

  if (fallbackResolver) {
    const fallback = fallbackResolver(clientX, clientY);
    if (fallback) {
      const resolved = resolveTextPoint(fallback.node, fallback.offset, container);
      if (resolved) return resolved;
    }
  }

  return null;
}

function rectHasSize(rect: DOMRect | HighlightRect): boolean {
  return rect.width > 0.5 && rect.height > 0.5;
}

function computeUnionRect(rawRects: DOMRect[]): DOMRect | null {
  if (rawRects.length === 0) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const rect of rawRects) {
    left = Math.min(left, rect.left);
    top = Math.min(top, rect.top);
    right = Math.max(right, rect.right);
    bottom = Math.max(bottom, rect.bottom);
  }
  return {
    left,
    top,
    right,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
    x: left,
    y: top,
    toJSON() {
      return this;
    },
  };
}

export function computeSelectionGeometry(
  range: Range,
  container: HTMLElement,
): ReadingSelectionState | null {
  const text = range.toString().trim();
  if (!text) return null;

  const containerRect = container.getBoundingClientRect();
  const clientRects = Array.from(range.getClientRects()).filter(rectHasSize);
  const rawBounding = range.getBoundingClientRect();
  const bounding = rectHasSize(rawBounding)
    ? rawBounding
    : computeUnionRect(clientRects);

  if (!bounding) return null;

  const rects: HighlightRect[] = (clientRects.length > 0 ? clientRects : [bounding]).map(
    (r) => ({
      top: r.top - containerRect.top,
      left: r.left - containerRect.left,
      width: r.width,
      height: r.height,
    }),
  );

  const firstRect = rects[0];
  const lastRect = rects[rects.length - 1];

  const startRange = range.cloneRange();
  startRange.collapse(true);
  const startEdgeRect = startRange.getBoundingClientRect();

  const endRange = range.cloneRange();
  endRange.collapse(false);
  const endEdgeRect = endRange.getBoundingClientRect();

  const startHandle: SelectionHandlePos =
    startEdgeRect.height > 0.5
      ? {
          top: startEdgeRect.top - containerRect.top,
          left: startEdgeRect.left - containerRect.left,
          height: startEdgeRect.height,
        }
      : {
          top: firstRect.top,
          left: firstRect.left,
          height: firstRect.height,
        };

  const endHandle: SelectionHandlePos =
    endEdgeRect.height > 0.5
      ? {
          top: endEdgeRect.top - containerRect.top,
          left: endEdgeRect.left - containerRect.left,
          height: endEdgeRect.height,
        }
      : {
          top: lastRect.top,
          left: lastRect.left + lastRect.width,
          height: lastRect.height,
        };

  const pillTop =
    bounding.top < 60
      ? Math.min(window.innerHeight - 52, bounding.bottom + 12)
      : bounding.top - 48;
  const pillLeft = Math.min(
    Math.max(12, window.innerWidth - 124),
    Math.max(12, bounding.left + bounding.width / 2 - 50),
  );
  const pillVisible = bounding.bottom > 0 && bounding.top < window.innerHeight;

  return {
    text,
    rects,
    pillPos: { top: pillTop, left: pillLeft },
    pillVisible,
    startHandle,
    endHandle,
  };
}

function clearNativeSelection() {
  try {
    window.getSelection()?.removeAllRanges();
  } catch {
    // ignore
  }
}

export function useReadingSelection({
  containerRef,
  enabled,
  resetKey,
  fallbackResolver,
}: UseReadingSelectionOptions) {
  const [selection, setSelection] = useState<ReadingSelectionState | null>(null);
  const endpointsRef = useRef<SelectionEndpoints | null>(null);
  const fallbackRef = useRef(fallbackResolver);
  fallbackRef.current = fallbackResolver;

  const hasSelectionRef = useRef(false);
  hasSelectionRef.current = Boolean(selection);

  const lastTouchTimeRef = useRef(0);
  const touchTimerRef = useRef<number | null>(null);
  const touchStartCoordsRef = useRef<{ x: number; y: number } | null>(null);
  const touchMovedRef = useRef(false);
  const touchSelectingRef = useRef(false);
  const anchorWordRef = useRef<WordRange | null>(null);
  const handleCleanupRef = useRef<(() => void) | null>(null);

  const cancelTouchTimer = useCallback(() => {
    if (touchTimerRef.current !== null) {
      window.clearTimeout(touchTimerRef.current);
      touchTimerRef.current = null;
    }
  }, []);

  const clearSelection = useCallback(() => {
    cancelTouchTimer();
    touchSelectingRef.current = false;
    anchorWordRef.current = null;
    endpointsRef.current = null;
    setSelection(null);
  }, [cancelTouchTimer]);

  const applyEndpoints = useCallback(
    (start: CaretPoint, end: CaretPoint): boolean => {
      const container = containerRef.current;
      if (!container) return false;
      const range = createOrderedRange(start, end);
      if (!range) return false;
      const geometry = computeSelectionGeometry(range, container);
      if (!geometry) return false;

      const ordered =
        compareCaretPoints(start, end) <= 0
          ? { start, end }
          : { start: end, end: start };
      endpointsRef.current = ordered;
      setSelection(geometry);
      return true;
    },
    [containerRef],
  );

  // Reset when toggled off or when resetKey changes
  useEffect(() => {
    clearSelection();
  }, [enabled, resetKey, clearSelection]);

  // Clean up any active handle-drag listeners on unmount
  useEffect(() => {
    return () => {
      cancelTouchTimer();
      handleCleanupRef.current?.();
      handleCleanupRef.current = null;
    };
  }, [cancelTouchTimer]);

  // Main container interaction listeners
  useEffect(() => {
    if (!enabled) return;
    const container = containerRef.current;
    if (!container) return;

    let mouseAnchor: CaretPoint | null = null;
    let mouseStartX = 0;
    let mouseStartY = 0;
    let mouseDragged = false;
    let mouseActive = false;

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onSelectStart = (e: Event) => {
      e.preventDefault();
    };

    const onTouchStart = (e: TouchEvent) => {
      lastTouchTimeRef.current = Date.now();
      cancelTouchTimer();
      touchSelectingRef.current = false;
      touchMovedRef.current = false;
      touchStartCoordsRef.current = null;
      anchorWordRef.current = null;

      if (e.touches.length !== 1) return;
      if (isInteractiveTarget(e.target)) return;

      const touch = e.touches[0];
      const startX = touch.clientX;
      const startY = touch.clientY;
      touchStartCoordsRef.current = { x: startX, y: startY };

      touchTimerRef.current = window.setTimeout(() => {
        touchTimerRef.current = null;
        if (touchMovedRef.current) return;
        const point = caretPointFromCoords(
          container,
          startX,
          startY,
          fallbackRef.current,
        );
        if (!point) return;
        const word = expandToWordRange(point);
        if (!word) return;

        clearNativeSelection();
        if (applyEndpoints(word.start, word.end)) {
          anchorWordRef.current = word;
          touchSelectingRef.current = true;
          try {
            navigator.vibrate?.(12);
          } catch {
            // ignore unsupported vibrate errors
          }
        }
      }, LONG_PRESS_MS);
    };

    const onTouchMove = (e: TouchEvent) => {
      lastTouchTimeRef.current = Date.now();
      const touch = e.touches[0];
      if (!touch) return;

      if (!touchSelectingRef.current) {
        const start = touchStartCoordsRef.current;
        if (start) {
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (Math.hypot(dx, dy) > TOUCH_CANCEL_MOVE_PX) {
            touchMovedRef.current = true;
            cancelTouchTimer();
          }
        }
        return;
      }

      e.preventDefault();
      const anchorWord = anchorWordRef.current;
      if (!anchorWord) return;
      const focus = caretPointFromCoords(
        container,
        touch.clientX,
        touch.clientY,
        fallbackRef.current,
      );
      if (!focus) return;

      if (compareCaretPoints(focus, anchorWord.start) < 0) {
        applyEndpoints(focus, anchorWord.end);
      } else if (compareCaretPoints(focus, anchorWord.end) > 0) {
        applyEndpoints(anchorWord.start, focus);
      } else {
        applyEndpoints(anchorWord.start, anchorWord.end);
      }
    };

    const onTouchEndOrCancel = () => {
      lastTouchTimeRef.current = Date.now();
      const hadTimer = touchTimerRef.current !== null;
      cancelTouchTimer();

      if (touchSelectingRef.current) {
        touchSelectingRef.current = false;
        anchorWordRef.current = null;
        return;
      }

      if (hadTimer && !touchMovedRef.current && hasSelectionRef.current) {
        clearSelection();
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (Date.now() - lastTouchTimeRef.current < TOUCH_MOUSE_IGNORE_MS) return;
      if (e.button !== 0 || isInteractiveTarget(e.target)) return;

      clearNativeSelection();
      mouseAnchor = caretPointFromCoords(
        container,
        e.clientX,
        e.clientY,
        fallbackRef.current,
      );
      mouseStartX = e.clientX;
      mouseStartY = e.clientY;
      mouseDragged = false;
      mouseActive = Boolean(mouseAnchor);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!mouseActive || !mouseAnchor) return;
      if (Date.now() - lastTouchTimeRef.current < TOUCH_MOUSE_IGNORE_MS) return;

      if (!mouseDragged) {
        if (Math.hypot(e.clientX - mouseStartX, e.clientY - mouseStartY) <= MOUSE_DRAG_THRESHOLD_PX) {
          return;
        }
        mouseDragged = true;
      }

      const focus = caretPointFromCoords(
        container,
        e.clientX,
        e.clientY,
        fallbackRef.current,
      );
      if (!focus) return;
      applyEndpoints(mouseAnchor, focus);
    };

    const onMouseUp = (e: MouseEvent) => {
      if (!mouseActive) return;
      mouseActive = false;
      mouseAnchor = null;

      if (Date.now() - lastTouchTimeRef.current < TOUCH_MOUSE_IGNORE_MS) return;
      if (!mouseDragged && e.detail === 1) {
        clearSelection();
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      if (Date.now() - lastTouchTimeRef.current < TOUCH_MOUSE_IGNORE_MS) return;
      if (isInteractiveTarget(e.target)) return;

      const point = caretPointFromCoords(
        container,
        e.clientX,
        e.clientY,
        fallbackRef.current,
      );
      if (!point) return;
      const word = expandToWordRange(point);
      if (!word) return;

      clearNativeSelection();
      applyEndpoints(word.start, word.end);
    };

    const onDocumentTouchStart = (e: TouchEvent) => {
      lastTouchTimeRef.current = Date.now();
      if (!hasSelectionRef.current) return;
      if (
        e.target instanceof Node &&
        (container.contains(e.target) || isSelectionUiTarget(e.target))
      ) {
        return;
      }
      clearSelection();
    };

    const onDocumentMouseDown = (e: MouseEvent) => {
      if (Date.now() - lastTouchTimeRef.current < TOUCH_MOUSE_IGNORE_MS) return;
      if (!hasSelectionRef.current) return;
      if (
        e.target instanceof Node &&
        (container.contains(e.target) || isSelectionUiTarget(e.target))
      ) {
        return;
      }
      clearSelection();
    };

    container.addEventListener('contextmenu', onContextMenu);
    container.addEventListener('selectstart', onSelectStart);
    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', onTouchEndOrCancel, { passive: true });
    container.addEventListener('touchcancel', onTouchEndOrCancel, { passive: true });
    container.addEventListener('mousedown', onMouseDown);
    container.addEventListener('dblclick', onDoubleClick);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    document.addEventListener('touchstart', onDocumentTouchStart, { passive: true });
    document.addEventListener('mousedown', onDocumentMouseDown);

    return () => {
      cancelTouchTimer();
      container.removeEventListener('contextmenu', onContextMenu);
      container.removeEventListener('selectstart', onSelectStart);
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEndOrCancel);
      container.removeEventListener('touchcancel', onTouchEndOrCancel);
      container.removeEventListener('mousedown', onMouseDown);
      container.removeEventListener('dblclick', onDoubleClick);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('touchstart', onDocumentTouchStart);
      document.removeEventListener('mousedown', onDocumentMouseDown);
    };
  }, [enabled, containerRef, cancelTouchTimer, applyEndpoints, clearSelection]);

  // Keep highlight rects, handles, and Ask AI pill aligned while scrolling or resizing
  const hasSelection = Boolean(selection);
  useEffect(() => {
    if (!enabled || !hasSelection) return;
    const container = containerRef.current;
    if (!container) return;

    const syncGeometry = () => {
      const endpoints = endpointsRef.current;
      if (!endpoints) return;
      const range = createOrderedRange(endpoints.start, endpoints.end);
      if (!range) {
        clearSelection();
        return;
      }
      const next = computeSelectionGeometry(range, container);
      if (!next) {
        clearSelection();
        return;
      }
      setSelection(next);
    };

    window.addEventListener('scroll', syncGeometry, { capture: true, passive: true });
    window.addEventListener('resize', syncGeometry, { passive: true });
    return () => {
      window.removeEventListener('scroll', syncGeometry, { capture: true });
      window.removeEventListener('resize', syncGeometry);
    };
  }, [enabled, hasSelection, containerRef, clearSelection]);

  const startHandleDrag = useCallback(
    (edge: 'start' | 'end', event: ReactPointerEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();

      const container = containerRef.current;
      const endpoints = endpointsRef.current;
      if (!container || !endpoints) return;

      const fixed = edge === 'start' ? endpoints.end : endpoints.start;
      const handleEl = event.currentTarget;
      const pointerId = event.pointerId;

      try {
        handleEl.setPointerCapture(pointerId);
      } catch {
        // ignore if pointer capture is unavailable
      }

      handleCleanupRef.current?.();

      const onPointerMove = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return;
        const targetY = e.pointerType === 'touch' ? e.clientY - 14 : e.clientY;
        const point = caretPointFromCoords(
          container,
          e.clientX,
          targetY,
          fallbackRef.current,
        );
        if (!point) return;

        const range = createOrderedRange(fixed, point);
        if (!range || !range.toString().trim()) return;
        applyEndpoints(fixed, point);
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerEnd);
        window.removeEventListener('pointercancel', onPointerEnd);
        if (handleCleanupRef.current === cleanup) {
          handleCleanupRef.current = null;
        }
      };

      const onPointerEnd = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return;
        cleanup();
      };

      handleCleanupRef.current = cleanup;
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerEnd);
      window.addEventListener('pointercancel', onPointerEnd);
    },
    [containerRef, applyEndpoints],
  );

  return { selection, clearSelection, startHandleDrag };
}
