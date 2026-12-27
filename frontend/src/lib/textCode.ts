// A text that people can paste into a chat or a mail: a prefix that says what it is,
// then the text packed small (deflate-raw) and written in letters that survive there
// (base64url). Dashboards and themes are shared this way.
//
// A code comes from a stranger: how much it may unpack to is counted while it is
// unpacked, so a small code cannot fill the memory.

/**
 * A code is unpacked in pieces of this part of the limit, because a browser may give all
 * that comes out of one piece before it can be stopped. Deflate makes at most 1032 times
 * as much of it: some 8 times the limit. Many more pieces take seconds for a large code.
 */
const PIECES_PER_LIMIT = 128;

export class TextCodeError extends Error {
  constructor(readonly reason: 'too-large' | 'damaged') {
    super(reason === 'too-large' ? 'Too large for a text code' : 'Not a text code');
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) throw new TextCodeError('damaged');
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** Run `bytes` through `stream`; throws as soon as the output passes `maxBytes`. */
async function pipeBytes(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
  maxBytes = Infinity,
  piece = bytes.length
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  // Each piece is taken when the output of the one before was read.
  // Corrupt input rejects these too; the read below reports it once.
  for (let at = 0; at < bytes.length; at += piece) {
    writer.write(bytes.slice(at, at + piece) as Uint8Array<ArrayBuffer>).catch(() => undefined);
  }
  writer.close().catch(() => undefined);
  const reader = (stream.readable as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      reader.cancel().catch(() => undefined);
      throw new TextCodeError('too-large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

export async function packText(prefix: string, text: string): Promise<string> {
  const packed = await pipeBytes(
    new TextEncoder().encode(text),
    new CompressionStream('deflate-raw')
  );
  return prefix + toBase64Url(packed);
}

/** The text of a code, of at most `maxBytes`. Throws a TextCodeError. */
export async function unpackText(prefix: string, code: string, maxBytes: number): Promise<string> {
  // Base64 is a third longer than what it holds, and mail adds line breaks.
  if (code.length > maxBytes * 2) throw new TextCodeError('too-large');
  const whole = code.replace(/\s+/g, '');
  if (!whole.startsWith(prefix)) throw new TextCodeError('damaged');
  try {
    const packed = fromBase64Url(whole.slice(prefix.length));
    const bytes = await pipeBytes(
      packed,
      new DecompressionStream('deflate-raw'),
      maxBytes,
      Math.ceil(maxBytes / PIECES_PER_LIMIT)
    );
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (error) {
    throw error instanceof TextCodeError ? error : new TextCodeError('damaged');
  }
}
