import Image from '@tiptap/extension-image';
import { resolveMediaUrl } from '../../../services/imageService';

export interface ResizableImageOptions {
  isFullscreen?: () => boolean;
}

const WIDTH_PRESETS = ['25%', '50%', '75%', '100%', 'Reset'] as const;

export const ResizableImage = Image.extend<ResizableImageOptions>({
  name: 'image',

  addOptions() {
    return {
      ...this.parent?.(),
      inline: false,
      allowBase64: true,
      HTMLAttributes: {},
      isFullscreen: () => false,
    };
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-width') || el.style.width || null,
        renderHTML: (attrs) =>
          attrs.width
            ? {
                'data-width': attrs.width,
                style: `width: ${attrs.width}; max-width: 100%; height: auto;`,
              }
            : {},
      },
    };
  },

  addNodeView() {
    const isFullscreen = this.options.isFullscreen ?? (() => false);

    return ({ node, editor, getPos }) => {
      const wrapper = document.createElement('figure');
      wrapper.className =
        'relative my-4 inline-block max-w-full select-none group rounded-lg';
      wrapper.contentEditable = 'false';
      wrapper.style.width = (node.attrs.width as string) || 'auto';

      const img = document.createElement('img');
      img.className =
        'block max-w-full h-auto rounded-lg border border-[var(--border-subtle)] transition-shadow';
      img.alt = String(node.attrs.alt ?? '');
      img.draggable = false;
      if (node.attrs.width) {
        img.style.width = '100%';
      }

      const loadSrc = async (rawSrc: string) => {
        const resolved = await resolveMediaUrl(rawSrc);
        img.src = resolved;
      };
      void loadSrc(String(node.attrs.src ?? ''));

      wrapper.appendChild(img);

      // Live W x H badge (visible while dragging)
      const badge = document.createElement('div');
      badge.className =
        'hidden absolute bottom-2 left-2 z-20 rounded bg-black/80 px-2 py-0.5 text-[11px] font-mono text-white pointer-events-none';
      wrapper.appendChild(badge);

      // Preset width toolbar
      const toolbar = document.createElement('div');
      toolbar.className =
        'hidden absolute -top-9 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-1 shadow-lg no-print';

      const commitWidth = (nextWidth: string | null) => {
        const pos = getPos();
        if (typeof pos !== 'number' || !editor.isEditable) return;
        wrapper.style.width = nextWidth || 'auto';
        img.style.width = nextWidth ? '100%' : '';
        editor.view.dispatch(
          editor.view.state.tr.setNodeMarkup(pos, undefined, {
            ...node.attrs,
            width: nextWidth,
          }),
        );
      };

      for (const preset of WIDTH_PRESETS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = preset;
        btn.className =
          'rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          commitWidth(preset === 'Reset' ? null : preset);
        });
        toolbar.appendChild(btn);
      }
      wrapper.appendChild(toolbar);

      // 4 Corner drag handles (enlarged touch hitboxes on mobile)
      const corners = [
        { pos: 'nw', cls: '-top-2 -left-2 cursor-nwse-resize', sign: -1 },
        { pos: 'ne', cls: '-top-2 -right-2 cursor-nesw-resize', sign: 1 },
        { pos: 'sw', cls: '-bottom-2 -left-2 cursor-nesw-resize', sign: -1 },
        { pos: 'se', cls: '-bottom-2 -right-2 cursor-nwse-resize', sign: 1 },
      ] as const;

      const handleEls: HTMLDivElement[] = [];

      for (const corner of corners) {
        const handle = document.createElement('div');
        handle.className = `hidden absolute ${corner.cls} z-20 flex h-6 w-6 sm:h-4 sm:w-4 items-center justify-center touch-none no-print`;
        const dot = document.createElement('span');
        dot.className =
          'block h-3 w-3 sm:h-2.5 sm:w-2.5 rounded-full border-2 border-white bg-[var(--accent)] shadow';
        handle.appendChild(dot);

        handle.addEventListener('pointerdown', (e: PointerEvent) => {
          if (!editor.isEditable || isFullscreen()) return;
          e.preventDefault();
          e.stopPropagation();
          handle.setPointerCapture(e.pointerId);

          const startX = e.clientX;
          const startWidth = img.getBoundingClientRect().width;
          const parentWidth =
            wrapper.parentElement?.getBoundingClientRect().width || 800;

          badge.classList.remove('hidden');

          const onMove = (ev: PointerEvent) => {
            const deltaX = (ev.clientX - startX) * corner.sign;
            const nextPx = Math.max(
              80,
              Math.min(parentWidth, Math.round(startWidth + deltaX)),
            );
            wrapper.style.width = `${nextPx}px`;
            img.style.width = '100%';
            const rect = img.getBoundingClientRect();
            badge.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)}`;
          };

          const onUp = () => {
            handle.removeEventListener('pointermove', onMove);
            handle.removeEventListener('pointerup', onUp);
            handle.removeEventListener('pointercancel', onUp);
            badge.classList.add('hidden');
            const finalPx = Math.round(img.getBoundingClientRect().width);
            commitWidth(`${finalPx}px`);
          };

          handle.addEventListener('pointermove', onMove);
          handle.addEventListener('pointerup', onUp);
          handle.addEventListener('pointercancel', onUp);
        });

        handleEls.push(handle);
        wrapper.appendChild(handle);
      }

      const setSelectedUi = (selected: boolean) => {
        const showControls = selected && editor.isEditable && !isFullscreen();
        toolbar.classList.toggle('hidden', !showControls);
        for (const h of handleEls) {
          h.classList.toggle('hidden', !showControls);
        }
        img.classList.toggle('ring-2', showControls);
        img.classList.toggle('ring-[var(--accent)]', showControls);
      };

      return {
        dom: wrapper,
        selectNode() {
          setSelectedUi(true);
        },
        deselectNode() {
          setSelectedUi(false);
        },
        update(updatedNode) {
          if (updatedNode.type.name !== 'image') return false;
          if (updatedNode.attrs.src !== node.attrs.src) {
            void loadSrc(String(updatedNode.attrs.src ?? ''));
          }
          wrapper.style.width = (updatedNode.attrs.width as string) || 'auto';
          img.style.width = updatedNode.attrs.width ? '100%' : '';
          img.alt = String(updatedNode.attrs.alt ?? '');
          return true;
        },
      };
    };
  },
});
