// Build plugin: writes a gzip (.gz) and a brotli (.br) copy next to every
// script, stylesheet and data file of the build, once, at build time. The
// backend (app/frontend_static.py) serves those to browsers that accept them,
// instead of gzipping a multi-megabyte bundle on every request, which cost
// about a second of CPU per cold load on a desktop and more on a Pi.
// Node's own zlib does both formats; no extra package.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import type { Plugin } from 'vite';

const gzip = promisify(zlib.gzip);
const brotli = promisify(zlib.brotliCompress);

/** Text formats worth compressing. HTML is left out: the backend rewrites index.html per request. */
export const PRECOMPRESS_PATTERN = /\.(?:js|mjs|css|json|svg|wasm|txt)$/;
/** Below this the copies save next to nothing (the backend's gzip still handles such files). */
export const PRECOMPRESS_MIN_BYTES = 1024;

/**
 * Brotli quality. Every visitor downloads the entry chunk and its CSS, so
 * those get the slowest, smallest setting (about 9% smaller than 9 on the
 * entry chunk); the rest gets 9, about ten times faster, which keeps a build
 * from source on a Pi from taking many minutes longer.
 */
export const BROTLI_QUALITY_INITIAL = zlib.constants.BROTLI_MAX_QUALITY;
export const BROTLI_QUALITY_DEFAULT = 9;

/**
 * Compress `files` (paths relative to `dir`); those in `initial` with the
 * highest brotli quality. A copy is only written when it is smaller than the
 * file. Returns how many copies were written.
 */
export async function precompressFiles(
  dir: string,
  files: string[],
  initial: ReadonlySet<string> = new Set()
): Promise<number> {
  let written = 0;
  await Promise.all(
    files
      .filter((file) => PRECOMPRESS_PATTERN.test(file))
      .map(async (file) => {
        const full = path.join(dir, file);
        const data = await readFile(full);
        if (data.length < PRECOMPRESS_MIN_BYTES) return;
        // The async calls run on libuv's thread pool, so files compress in parallel.
        const [gz, br] = await Promise.all([
          gzip(data, { level: zlib.constants.Z_BEST_COMPRESSION }),
          brotli(data, {
            params: {
              [zlib.constants.BROTLI_PARAM_QUALITY]: initial.has(file)
                ? BROTLI_QUALITY_INITIAL
                : BROTLI_QUALITY_DEFAULT,
              [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length,
            },
          }),
        ]);
        if (gz.length < data.length) {
          await writeFile(`${full}.gz`, gz);
          written += 1;
        }
        if (br.length < data.length) {
          await writeFile(`${full}.br`, br);
          written += 1;
        }
      })
  );
  return written;
}

export function precompress(): Plugin {
  return {
    name: 'precompress',
    apply: 'build',
    async writeBundle(options, bundle) {
      if (!options.dir) return;
      const initial = new Set<string>();
      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk' || !item.isEntry) continue;
        initial.add(item.fileName);
        for (const css of item.viteMetadata?.importedCss ?? []) initial.add(css);
      }
      const started = Date.now();
      const written = await precompressFiles(options.dir, Object.keys(bundle), initial);
      this.info(`wrote ${written} .gz/.br files in ${Date.now() - started} ms`);
    },
  };
}
