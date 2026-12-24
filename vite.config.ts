import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // GitHub Pages serves the project from /soundprint/. Dev and preview match it.
  base: '/soundprint/',
  plugins: [react()],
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
