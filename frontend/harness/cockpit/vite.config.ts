import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

/**
 * The cockpit preview: the Cockpit scene (src/cockpit) on a page of its own,
 * fed with made-up packets, nodes and messages. No backend, no app shell, not
 * part of the production build. It is where the scene is looked at while it is
 * built and where its review pictures are taken.
 *
 *   cd frontend
 *   npm run cockpit
 *   open http://localhost:5197/
 *
 * See docs/features/cockpit.md.
 */

const FRONTEND = path.resolve(__dirname, '../..');
const SHOTS_DIR = path.resolve(
  process.env.COCKPIT_SHOTS_DIR || path.resolve(FRONTEND, '../docs/plans/cockpit')
);

/** Dev only: the page posts a picture or a recording and it is written to the folder (gitignored by default). */
function saveShots(): Plugin {
  return {
    name: 'cockpit-save-shots',
    configureServer(server) {
      server.middlewares.use('/__save', (req, res) => {
        const name = (req.url ?? '').split('?')[0].replace(/^\//, '');
        if (req.method !== 'POST' || !/^[a-z0-9-]+\.(png|webm)$/.test(name)) {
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
  css: { postcss: FRONTEND },
  resolve: { alias: { '@': path.resolve(FRONTEND, 'src') } },
  server: {
    port: Number(process.env.COCKPIT_PORT) || 5197,
    strictPort: true,
    host: '127.0.0.1',
    fs: { allow: [FRONTEND, fs.realpathSync(path.resolve(FRONTEND, 'node_modules'))] },
    watch: { usePolling: true, interval: 500 },
  },
});
