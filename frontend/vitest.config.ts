import { defineConfig } from 'vitest/config';
import { searchForWorkspaceRoot } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { stuckFileGuard } from './vitest.stuckFile.ts';

// Same as vite.config.ts: allow a linked (shared) node_modules, whose real path
// lies outside this project, so `?worker&url` imports are not denied.
const FS_ALLOW = [
  searchForWorkspaceRoot(import.meta.dirname),
  fs.realpathSync(path.resolve(import.meta.dirname, 'node_modules')),
];

export default defineConfig({
  // testTimeout cannot stop a test that spins in synchronous code; this can.
  plugins: [react(), stuckFileGuard(3 * 60_000)],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    fs: {
      allow: FS_ALLOW,
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // Creating jsdom for every test file was about half of the suite's time.
    // vmThreads creates it once per worker and still runs each file in its own
    // VM context, so module state and mocks stay per file.
    pool: 'vmThreads',
    // maplibre-gl and deck.gl enlarge the module graph; under full parallelism
    // the one-time transform cost can push individual tests past the 5s default,
    // so give them more headroom to avoid load-induced timeout flakes.
    testTimeout: 20000,
  },
});
