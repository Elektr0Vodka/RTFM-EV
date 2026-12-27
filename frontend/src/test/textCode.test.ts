import { deflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { packText, TextCodeError, unpackText } from '../lib/textCode';

const PREFIX = 'RTFMTEST1:';
const LIMIT = 32 * 1024;
const reason = (code: string, limit = LIMIT) =>
  unpackText(PREFIX, code, limit).then(
    () => 'read',
    (error: TextCodeError) => error.reason
  );

afterEach(() => vi.unstubAllGlobals());

describe('a text code', () => {
  it('gives the text back, also when mail broke it into lines', async () => {
    const text = JSON.stringify({ name: 'héllo 📡', list: [1, 2, 3] });
    const code = await packText(PREFIX, text);
    expect(code).toMatch(/^RTFMTEST1:[A-Za-z0-9_-]+$/);
    expect(await unpackText(PREFIX, code, LIMIT)).toBe(text);
    const broken = `  ${code.replace(/(.{20})/g, '$1\r\n ')}\n`;
    expect(await unpackText(PREFIX, broken, LIMIT)).toBe(text);
  });

  it('is refused when it is damaged, wherever it was cut', async () => {
    const code = await packText(PREFIX, JSON.stringify({ name: 'North Sea', list: [1, 2, 3] }));
    for (let length = 0; length < code.length; length += 1) {
      expect(await reason(code.slice(0, length)), `cut at ${length}`).toBe('damaged');
    }
    expect(await reason(`${code}, thanks!`)).toBe('damaged');
    expect(await reason(code.replace(PREFIX, 'RTFMOTHER1:'))).toBe('damaged');
    // Not UTF-8.
    const packed = deflateRawSync(Buffer.from([0xff, 0xfe, 0xfd])).toString('base64url');
    expect(await reason(PREFIX + packed)).toBe('damaged');
  });

  it('is refused for its size: what it unpacks to, and the code itself', async () => {
    expect(await reason(await packText(PREFIX, 'a'.repeat(LIMIT)))).toBe('read');
    expect(await reason(await packText(PREFIX, 'a'.repeat(LIMIT + 1)))).toBe('too-large');
    const inflate = vi.fn();
    vi.stubGlobal('DecompressionStream', inflate);
    expect(await reason(PREFIX + 'A'.repeat(LIMIT * 2))).toBe('too-large');
    expect(inflate).not.toHaveBeenCalled();
  });

  it('stops while it unpacks, where a browser unpacks all it is given at once', async () => {
    let unpacked = 0;
    // Chrome gives everything that comes out of one piece before it can be stopped.
    class Greedy extends TransformStream<Uint8Array, Uint8Array> {
      constructor() {
        super({
          transform(piece, controller) {
            unpacked += piece.length * 1000;
            controller.enqueue(new Uint8Array(piece.length * 1000));
          },
        });
      }
    }
    vi.stubGlobal('DecompressionStream', Greedy);
    // 30 KB of code, for 30 MB.
    expect(await reason(PREFIX + 'A'.repeat(40_000))).toBe('too-large');
    expect(unpacked).toBeLessThan(1024 * 1024);
  });
});
