import { Extension, type Editor } from '@tiptap/core';
import type { Fragment, Node as PmNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { ReplaceStep } from '@tiptap/pm/transform';
import {
  looksLikeMarkdownOrLatex,
  markdownToHtml,
  resolveMarkdownFromClipboard,
  transformPastedHtmlForEditor,
} from '../../../utils/markdown';

export const MOBILE_MARKDOWN_CONVERTED_META = 'mobileMarkdownConverted';

export interface MobileMarkdownPasteOptions {
  isProgrammaticUpdate?: () => boolean;
}

interface PendingBulkPaste {
  id: number;
  from: number;
  to: number;
  text: string;
}

const mobileMarkdownPasteKey = new PluginKey<PendingBulkPaste | null>(
  'mobileMarkdownPaste',
);

const PLAIN_NODE_TYPES = new Set(['paragraph', 'text', 'hardBreak']);
const SETTLE_DELAY_MS = 30;
const COMPOSING_RETRY_MS = 60;

function isPlainFragment(fragment: Fragment): boolean {
  let plain = true;
  fragment.forEach((node) => {
    if (!plain) return;
    if (!PLAIN_NODE_TYPES.has(node.type.name)) {
      plain = false;
      return;
    }
    if (node.content.size > 0 && !isPlainFragment(node.content)) {
      plain = false;
    }
  });
  return plain;
}

function isPosInCodeBlock(doc: PmNode, pos: number): boolean {
  const clamped = Math.max(0, Math.min(pos, doc.content.size));
  try {
    return Boolean(doc.resolve(clamped).parent.type.spec.code);
  } catch {
    return false;
  }
}

function convertAndInsert(
  editor: Editor,
  markdown: string,
  range: { from: number; to: number },
  docBefore: PmNode,
  options: { allowFallbackInsert: boolean },
): void {
  void markdownToHtml(markdown, { forEditor: true }).then((converted) => {
    if (!converted || editor.isDestroyed || !editor.isEditable) return;

    if (editor.state.doc.eq(docBefore)) {
      editor
        .chain()
        .focus()
        .command(({ tr }) => {
          tr.setMeta(MOBILE_MARKDOWN_CONVERTED_META, true);
          return true;
        })
        .insertContentAt(range, converted)
        .run();
      return;
    }

    if (options.allowFallbackInsert) {
      editor
        .chain()
        .focus()
        .command(({ tr }) => {
          tr.setMeta(MOBILE_MARKDOWN_CONVERTED_META, true);
          return true;
        })
        .insertContent(converted)
        .run();
    }
  });
}

function detectBulkPlainMarkdownPaste(
  tr: Transaction,
  oldState: EditorState,
  newState: EditorState,
  isProgrammaticUpdate?: () => boolean,
  nextId?: () => number,
): PendingBulkPaste | null {
  if (!tr.docChanged) return null;
  if (isProgrammaticUpdate?.()) return null;
  if (
    tr.getMeta('history$') ||
    tr.getMeta('addToHistory') === false ||
    tr.getMeta('preventUpdate') ||
    tr.getMeta('paste') ||
    tr.getMeta('uiEvent') === 'paste' ||
    tr.getMeta('uiEvent') === 'drop' ||
    tr.getMeta('uiEvent') === 'cut' ||
    tr.getMeta(MOBILE_MARKDOWN_CONVERTED_META)
  ) {
    return null;
  }

  let minFrom = Infinity;
  let maxTo = -1;
  let totalReplacedLen = 0;

  for (let i = 0; i < tr.steps.length; i++) {
    const step = tr.steps[i];
    if (!(step instanceof ReplaceStep)) return null;
    if (step.slice.content.size === 0) return null;
    if (!isPlainFragment(step.slice.content)) return null;
    if (isPosInCodeBlock(oldState.doc, step.from)) return null;

    const stepMap = step.getMap();
    const rawFrom = stepMap.map(step.from, -1);
    const rawTo = stepMap.map(step.to, 1);
    const restMapping = tr.mapping.slice(i + 1);
    const mappedFrom = Math.max(
      0,
      Math.min(restMapping.map(rawFrom, -1), newState.doc.content.size),
    );
    const mappedTo = Math.max(
      mappedFrom,
      Math.min(restMapping.map(rawTo, 1), newState.doc.content.size),
    );

    if (isPosInCodeBlock(newState.doc, mappedFrom)) return null;

    totalReplacedLen += oldState.doc.textBetween(step.from, step.to, '\n').length;
    minFrom = Math.min(minFrom, mappedFrom);
    maxTo = Math.max(maxTo, mappedTo);
  }

  if (minFrom === Infinity || maxTo <= minFrom) return null;

  const insertedText = newState.doc.textBetween(minFrom, maxTo, '\n');
  const netAdded = insertedText.length - totalReplacedLen;
  const isBulkInsert =
    netAdded >= 6 || (totalReplacedLen > 0 && insertedText.length >= 10);

  if (!isBulkInsert || !looksLikeMarkdownOrLatex(insertedText)) return null;

  return {
    id: nextId ? nextId() : Date.now(),
    from: minFrom,
    to: maxTo,
    text: insertedText,
  };
}

/**
 * Handles mobile Gemini / ChatGPT Markdown & LaTeX paste quirks across:
 * 1. Clipboard pastes where raw Markdown is wrapped in trivial `text/html`
 * 2. Rich HTML pastes containing KaTeX / `[data-math]` / MathML / raw LaTeX
 * 3. `beforeinput` `insertFromPaste` events
 * 4. Android Gboard / IME clipboard-chip commits that bypass `paste` events
 */
export const MobileMarkdownPaste = Extension.create<MobileMarkdownPasteOptions>({
  name: 'mobileMarkdownPaste',

  addOptions() {
    return {
      isProgrammaticUpdate: undefined,
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    const isProgrammaticUpdate = this.options.isProgrammaticUpdate;
    let seq = 0;
    let lastScheduledId = 0;
    let pendingTimer: number | null = null;

    const clearTimer = () => {
      if (pendingTimer !== null) {
        window.clearTimeout(pendingTimer);
        pendingTimer = null;
      }
    };

    const schedulePending = (
      pending: PendingBulkPaste,
      delayMs: number,
    ) => {
      clearTimer();
      pendingTimer = window.setTimeout(() => {
        pendingTimer = null;
        if (editor.isDestroyed || !editor.isEditable) return;
        const view = editor.view;
        if (view.composing) {
          schedulePending(pending, COMPOSING_RETRY_MS);
          return;
        }
        const docSize = editor.state.doc.content.size;
        if (pending.from < 0 || pending.to > docSize || pending.to <= pending.from) {
          return;
        }
        if (
          isPosInCodeBlock(editor.state.doc, pending.from) ||
          isPosInCodeBlock(editor.state.doc, pending.to)
        ) {
          return;
        }
        const currentText = editor.state.doc.textBetween(
          pending.from,
          pending.to,
          '\n',
        );
        if (
          currentText !== pending.text ||
          !looksLikeMarkdownOrLatex(currentText)
        ) {
          return;
        }

        convertAndInsert(
          editor,
          currentText,
          { from: pending.from, to: pending.to },
          editor.state.doc,
          { allowFallbackInsert: false },
        );
      }, delayMs);
    };

    return [
      new Plugin<PendingBulkPaste | null>({
        key: mobileMarkdownPasteKey,

        state: {
          init: () => null,
          apply(tr, prev, oldState, newState) {
            if (!tr.docChanged) return prev;
            if (!editor.isEditable) return null;
            return detectBulkPlainMarkdownPaste(
              tr,
              oldState,
              newState,
              isProgrammaticUpdate,
              () => ++seq,
            );
          },
        },

        props: {
          handlePaste(view, event, slice) {
            if (!view.editable) return false;
            if (view.state.selection.$from.parent.type.spec.code) return false;

            const plain =
              event.clipboardData?.getData('text/plain') ||
              event.clipboardData?.getData('Text') ||
              '';
            const html = event.clipboardData?.getData('text/html') || '';
            const sliceText =
              slice && slice.content.size > 0
                ? slice.content.textBetween(0, slice.content.size, '\n')
                : '';

            const candidate = resolveMarkdownFromClipboard(
              plain,
              html,
              sliceText,
            );
            if (!candidate) return false;

            event.preventDefault();
            clearTimer();
            const { from, to } = view.state.selection;
            convertAndInsert(
              editor,
              candidate,
              { from, to },
              view.state.doc,
              { allowFallbackInsert: true },
            );
            return true;
          },

          transformPastedHTML(html, view) {
            if (view.state.selection.$from.parent.type.spec.code) return html;
            return transformPastedHtmlForEditor(html);
          },

          handleDOMEvents: {
            beforeinput(view, rawEvent) {
              const event = rawEvent as InputEvent;
              if (!view.editable) return false;
              if (event.inputType !== 'insertFromPaste' || !event.cancelable) {
                return false;
              }
              if (view.state.selection.$from.parent.type.spec.code) return false;

              const plain =
                event.dataTransfer?.getData('text/plain') ||
                event.dataTransfer?.getData('Text') ||
                event.data ||
                '';
              const html = event.dataTransfer?.getData('text/html') || '';
              const candidate = resolveMarkdownFromClipboard(plain, html);
              if (!candidate) return false;

              event.preventDefault();
              clearTimer();
              const { from, to } = view.state.selection;
              convertAndInsert(
                editor,
                candidate,
                { from, to },
                view.state.doc,
                { allowFallbackInsert: true },
              );
              return true;
            },
          },
        },

        view() {
          return {
            update(view, prevState) {
              const pending = mobileMarkdownPasteKey.getState(view.state);
              if (!pending) {
                if (mobileMarkdownPasteKey.getState(prevState)) {
                  clearTimer();
                }
                return;
              }
              if (pending.id === lastScheduledId) return;
              lastScheduledId = pending.id;
              schedulePending(
                pending,
                view.composing ? COMPOSING_RETRY_MS : SETTLE_DELAY_MS,
              );
            },
            destroy() {
              clearTimer();
            },
          };
        },
      }),
    ];
  },
});
