import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'],
      manifest: {
        name: 'FolioPro — Minimalist Study Notes',
        short_name: 'FolioPro',
        description:
          'Offline-first minimalist rich-text and active-recall study notes PWA with Markdown/LaTeX, Urdu/Arabic RTL typography, spaced repetition, and AI study assistant.',
        theme_color: '#0a2d4a',
        background_color: '#0a2d4a',
        display: 'fullscreen',
        display_override: ['fullscreen', 'window-controls-overlay', 'standalone'],
        orientation: 'any',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        share_target: {
          action: '/share-target',
          method: 'GET',
          enctype: 'application/x-www-form-urlencoded',
          params: {
            title: 'title',
            text: 'text',
            url: 'url',
          },
        },
      },
      workbox: {
        // Precache core shell only; lazy KaTeX/Google fonts cache on first use
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        globIgnores: ['**/KaTeX_*.ttf', '**/KaTeX_*.woff'],
        navigateFallback: '/index.html',
        runtimeCaching: [
          {
            urlPattern: /\.(?:woff2)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'local-webfonts',
              expiration: {
                maxEntries: 40,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-stylesheets',
              expiration: {
                maxEntries: 16,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-webfonts',
              expiration: {
                maxEntries: 64,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('prosemirror')) return 'prosemirror';
          if (id.includes('@tiptap')) return 'tiptap';
          if (id.includes('lowlight') || id.includes('highlight.js')) return 'code-highlight';
          if (
            id.includes('unified') ||
            id.includes('remark') ||
            id.includes('rehype') ||
            id.includes('turndown') ||
            id.includes('mdast') ||
            id.includes('hast') ||
            id.includes('micromark')
          ) {
            return 'markdown';
          }
          if (id.includes('/katex/') || id.includes('\\katex\\')) return 'katex';
          if (id.includes('@supabase')) return 'supabase';
          if (id.includes('fflate')) return 'zip-backup';
          if (id.includes('/idb/') || id.includes('\\idb\\')) return 'sync-storage';
          if (id.includes('minisearch')) return 'search';
          if (id.includes('lucide-react')) return 'icons';
          return undefined;
        },
      },
    },
  },
});
