import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

/**
 * The buddy workshop: a preview page for RTFM-EV's own buddies (src/buddy/own)
 * and the tool that takes their review screenshots. Separate from the app: no
 * backend, no app shell, and not part of the production build.
 *
 *   cd frontend
 *   npm run buddies
 *   open http://localhost:5198/
 *
 * See docs/features/making-a-buddy.md.
 */

const FRONTEND = path.resolve(__dirname, '../..');
const SHOTS_DIR = path.resolve(
  process.env.BUDDY_SHOTS_DIR || path.resolve(FRONTEND, '../docs/plans/buddies')
);

/** Dev only: the page posts a PNG and it is written to the screenshot folder (gitignored by default). */
function saveShots(): Plugin {
  return {
    name: 'ev-save-shots',
    configureServer(server) {
      server.middlewares.use('/__shot', (req, res) => {
        const name = (req.url ?? '').split('?')[0].replace(/^\//, '');
        if (req.method !== 'POST' || !/^[a-z0-9-]+\.png$/.test(name)) {
          res.statusCode = 400;
          res.end('bad request');
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          fs.mkdirSync(SHOTS_DIR, { recursive: true });
          fs.writeFileSync(path.join(SHOTS_DIR, name), Buffer.concat(chunks));
          res.end('ok');
        });
      });
    },
  };
}

export default defineConfig({
  root: path.resolve(__dirname),
  plugins: [saveShots()],
  resolve: { alias: { '@': path.resolve(FRONTEND, 'src') } },
  server: {
    port: 5198,
    strictPort: true,
    fs: { allow: [FRONTEND, fs.realpathSync(path.resolve(FRONTEND, 'node_modules'))] },
    watch: { usePolling: true, interval: 500 },
  },
});
