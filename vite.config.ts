import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * What the finished page may load, so that the promise that nothing leaves the
 * computer does not rest on the code alone. The development server needs
 * scripts inside the page, so it goes without.
 */
const POLICY = [
  "default-src 'none'",
  // HarfBuzz and WOFF2 are compiled from WebAssembly in the page.
  "script-src 'self' 'wasm-unsafe-eval'",
  // The film encoder can start its worker from memory.
  "worker-src 'self' blob:",
  // Base UI puts a style element beside its lists.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "font-src 'self' blob: data:",
  // A film reads its sound from memory.
  "connect-src 'self' blob:",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const contentPolicy = (): Plugin => ({
  name: 'content-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY },
      injectTo: 'head-prepend',
    },
  ],
});

export default defineConfig({
  // GitHub Pages serves the project from /soundprint/. Dev and preview match it.
  base: '/soundprint/',
  plugins: [react(), contentPolicy()],
  // The 2.0 studio grows on a page of its own until it takes the place of the first.
  input: {
    main: resolve(import.meta.dirname, 'index.html'),
    studio: resolve(import.meta.dirname, 'studio.html'),
  },
  build: {
    rolldownOptions: {
      output: {
        // Libraries change rarely, so a new release leaves them in the browser's cache.
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](?:\.pnpm[\\/])?(?:react|react-dom|scheduler)[@\\/]/,
            },
            {
              name: 'controls',
              test: /node_modules[\\/].*(?:@base-ui|@floating-ui|@phosphor-icons)/,
            },
          ],
        },
      },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Several tests measure a minute of audio, and shared machines are slow.
    testTimeout: 30_000,
  },
});
