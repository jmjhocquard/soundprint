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
  // HarfBuzz is compiled from WebAssembly in the page. WOFF2 is unpacked in a worker (fonts/woff2.ts).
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
    setupFiles: ['tests/support/woff2.ts'],
    // Several tests measure a minute of audio, and shared machines are slow.
    testTimeout: 30_000,
  },
});
