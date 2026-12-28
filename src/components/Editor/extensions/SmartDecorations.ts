import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import {
  ensureRtlFontsLoaded,
  shouldBlockBeRtl,
} from '../../../utils/urduNormalize';

export interface SmartDecorationsConfig {
  colonHighlights: boolean;
  quoteHighlights: boolean;
}

export const SMART_DECORATIONS_KEY = new PluginKey<{
  decorations: DecorationSet;
  config: SmartDecorationsConfig;
}>('folio-smart-decorations');

const COLON_LABEL_REGEX = /^([A-Za-z][A-Za-z0-9\s/-]{0,28}:)(?=\s|$)/;
const EXCLUDED_PROTOCOLS = /^(https?|mailto|ftp|tel|data|folio-media):/i;
const INLINE_QUOTE_REGEX = /(["“])([^"”\n]{2,140})(["”])/g;

/**
 * Computes decorations for a single top-level block (skipping codeBlock).
 */
export function computeBlockDecorations(
  block: PMNode,
  blockPos: number,
  config: SmartDecorationsConfig,
): Decoration[] {
  if (block.type.name === 'codeBlock') return [];

  const decos: Decoration[] = [];
  const blockText = block.textBetween(0, block.content.size, '\n', ' ');

  // 1. RTL detection (respecting manual dirOverride on the block)
  const override = block.attrs?.dirOverride as string | undefined;
  if (override === 'rtl') {
    ensureRtlFontsLoaded();
  } else if (override !== 'ltr' && shouldBlockBeRtl(blockText)) {
    ensureRtlFontsLoaded();
    decos.push(
      Decoration.node(blockPos, blockPos + block.nodeSize, {
        dir: 'rtl',
        class: 'folio-rtl',
      }),
    );
  }

  // 2. Inline decorations inside text nodes (colon pills, colon-ending headers, inline quotes)
  if (config.colonHighlights || config.quoteHighlights) {
    block.descendants((node, relPos, parent) => {
      if (node.type.name === 'codeBlock') return false;
      if (!node.isText || !node.text) return true;

      // Skip inline code marks
      if (node.marks.some((m) => m.type.name === 'code')) return true;

      const text = node.text;
      const absStart = blockPos + 1 + relPos;

      if (config.colonHighlights && parent?.type.name === 'paragraph') {
        // Leading colon-label pill (e.g. "Note:", "Q:", "Tip:") at start of paragraph
        if (relPos === 0 && !EXCLUDED_PROTOCOLS.test(text.trimStart())) {
          const match = COLON_LABEL_REGEX.exec(text);
          if (match) {
            const labelLen = match[1].length;
            decos.push(
              Decoration.inline(absStart, absStart + labelLen, {
                class: 'folio-colon-label',
              }),
            );
          } else if (
            text.trim().endsWith(':') &&
            text.trim().length <= 100 &&
            !EXCLUDED_PROTOCOLS.test(text.trim())
          ) {
            // Colon-ending sentence/lead-in line
            decos.push(
              Decoration.inline(absStart, absStart + text.length, {
                class: 'folio-colon-heading',
              }),
            );
          }
        }
      }

      if (config.quoteHighlights) {
        INLINE_QUOTE_REGEX.lastIndex = 0;
        let qMatch: RegExpExecArray | null;
        while ((qMatch = INLINE_QUOTE_REGEX.exec(text)) !== null) {
          const start = absStart + qMatch.index;
          const end = start + qMatch[0].length;
          decos.push(
            Decoration.inline(start, end, {
              class: 'folio-inline-quote',
            }),
          );
        }
      }

      return true;
    });
  }

  return decos;
}

function buildAllDecorations(
  doc: PMNode,
  config: SmartDecorationsConfig,
): DecorationSet {
  const all: Decoration[] = [];
  doc.forEach((child, offset) => {
    all.push(...computeBlockDecorations(child, offset, config));
  });
  return DecorationSet.create(doc, all);
}

export const SmartDecorations = Extension.create<SmartDecorationsConfig>({
  name: 'smartDecorations',

  addOptions() {
    return {
      colonHighlights: true,
      quoteHighlights: true,
    };
  },

  addProseMirrorPlugins() {
    const initialConfig: SmartDecorationsConfig = {
      colonHighlights: this.options.colonHighlights,
      quoteHighlights: this.options.quoteHighlights,
    };

    return [
      new Plugin({
        key: SMART_DECORATIONS_KEY,
        state: {
          init: (_cfg, state) => ({
            config: initialConfig,
            decorations: buildAllDecorations(state.doc, initialConfig),
          }),
          apply: (tr, prev, _oldState, newState) => {
            const metaConfig = tr.getMeta(SMART_DECORATIONS_KEY) as
              | Partial<SmartDecorationsConfig>
              | undefined;
            const nextConfig: SmartDecorationsConfig = metaConfig
              ? { ...prev.config, ...metaConfig }
              : prev.config;

            // Config toggled -> full rebuild
            if (metaConfig) {
              return {
                config: nextConfig,
                decorations: buildAllDecorations(newState.doc, nextConfig),
              };
            }

            if (!tr.docChanged) {
              return prev;
            }

            // Full pass fallback if > 16 steps
            if (tr.steps.length > 16) {
              return {
                config: nextConfig,
                decorations: buildAllDecorations(newState.doc, nextConfig),
              };
            }

            // Collect touched ranges mapped to the new document
            const touchedRanges: Array<{ from: number; to: number }> = [];
            tr.mapping.maps.forEach((stepMap, idx) => {
              const tailMapping = tr.mapping.slice(idx + 1);
              stepMap.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
                const from = tailMapping.map(newStart, -1);
                const to = tailMapping.map(newEnd, 1);
                touchedRanges.push({ from, to });
              });
            });

            // Identify top-level blocks overlapping any touched range
            const totalBlocks = newState.doc.childCount;
            const touchedBlocks: Array<{ node: PMNode; pos: number }> = [];
            newState.doc.forEach((child, offset) => {
              const blockFrom = offset;
              const blockTo = offset + child.nodeSize;
              const overlaps = touchedRanges.some(
                (r) => r.from <= blockTo && r.to >= blockFrom,
              );
              if (overlaps) {
                touchedBlocks.push({ node: child, pos: offset });
              }
            });

            // Full pass fallback if > 65% of top-level blocks changed
            if (
              totalBlocks === 0 ||
              touchedBlocks.length / totalBlocks > 0.65
            ) {
              return {
                config: nextConfig,
                decorations: buildAllDecorations(newState.doc, nextConfig),
              };
            }

            // Incremental update: map existing decorations, strip touched blocks, re-add
            let decoSet = prev.decorations.map(tr.mapping, newState.doc);
            const toRemove: Decoration[] = [];
            const toAdd: Decoration[] = [];

            for (const { node, pos } of touchedBlocks) {
              const existing = decoSet.find(pos, pos + node.nodeSize);
              toRemove.push(...existing);
              toAdd.push(...computeBlockDecorations(node, pos, nextConfig));
            }

            if (toRemove.length > 0) {
              decoSet = decoSet.remove(toRemove);
            }
            if (toAdd.length > 0) {
              decoSet = decoSet.add(newState.doc, toAdd);
            }

            return {
              config: nextConfig,
              decorations: decoSet,
            };
          },
        },
        props: {
          decorations(state) {
            return SMART_DECORATIONS_KEY.getState(state)?.decorations ?? null;
          },
        },
      }),
    ];
  },
});
