// @vitest-environment node
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { PRECOMPRESS_MIN_BYTES, precompressFiles } from '../bundling/precompress';

let dir = '';
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function setup(files: Record<string, string>) {
  dir = mkdtempSync(path.join(os.tmpdir(), 'precompress-'));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
}

describe('precompressFiles', () => {
  it('writes gzip and brotli copies that decode to the file', async () => {
    const js = 'console.log("hello");\n'.repeat(200);
    const json = JSON.stringify({ words: Array.from({ length: 300 }, (_, i) => `word${i}`) });
    setup({
      'assets/index-abc.js': js,
      'assets/index-abc.css': 'a{color:red}'.repeat(200),
      'emojibase-data/nl/data.json': json,
    });

    const written = await precompressFiles(
      dir,
      ['assets/index-abc.js', 'assets/index-abc.css', 'emojibase-data/nl/data.json'],
      new Set(['assets/index-abc.js'])
    );

    expect(written).toBe(6);
    const read = (name: string) => readFileSync(path.join(dir, name));
    expect(zlib.gunzipSync(read('assets/index-abc.js.gz')).toString()).toBe(js);
    expect(zlib.brotliDecompressSync(read('assets/index-abc.js.br')).toString()).toBe(js);
    expect(zlib.brotliDecompressSync(read('emojibase-data/nl/data.json.br')).toString()).toBe(json);
    expect(read('assets/index-abc.js.br').length).toBeLessThan(read('assets/index-abc.js').length);
  });

  it('skips small files, HTML, images and fonts', async () => {
    setup({
      'assets/tiny.js': 'x'.repeat(PRECOMPRESS_MIN_BYTES - 1),
      'index.html': '<html></html>'.repeat(500),
      'assets/logo.png': 'p'.repeat(5000),
      'fonts/a.woff2': 'f'.repeat(5000),
    });

    const written = await precompressFiles(dir, [
      'assets/tiny.js',
      'index.html',
      'assets/logo.png',
      'fonts/a.woff2',
    ]);

    expect(written).toBe(0);
    for (const name of ['assets/tiny.js', 'index.html', 'assets/logo.png', 'fonts/a.woff2']) {
      expect(existsSync(path.join(dir, `${name}.gz`))).toBe(false);
      expect(existsSync(path.join(dir, `${name}.br`))).toBe(false);
    }
  });

  it('writes no copy that would be larger than the file', async () => {
    // Random bytes do not compress.
    const noise = Array.from({ length: 4096 }, () =>
      String.fromCharCode(33 + Math.floor(Math.random() * 90))
    ).join('');
    setup({ 'assets/noise.js': noise });
    const before = readFileSync(path.join(dir, 'assets/noise.js')).length;

    await precompressFiles(dir, ['assets/noise.js']);

    for (const ext of ['.gz', '.br']) {
      const copy = path.join(dir, `assets/noise.js${ext}`);
      if (existsSync(copy)) expect(readFileSync(copy).length).toBeLessThan(before);
    }
  });
});
