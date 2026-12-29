// Self-made group messages and in-thread workers for the Channel Finder tests.
import { createCipheriv, createHmac } from 'node:crypto';
import { deriveKeyFromRoomName, getChannelHash } from 'meshcore-hashtag-cracker';

import type { WorkerLike } from '../../lib/finderCpuEngine';
import {
  handleScanRequest,
  type ScanRequestSlice,
  type ScanRequestWords,
  type ScanState,
  type ScanTarget,
} from '../../lib/finderCpuScan';

/**
 * A GROUP_TEXT packet for hashtag channel `#name`, built the way MeshCore does:
 * AES-128-ECB over timestamp(4 LE) + flags(1) + "sender: text", zero padded,
 * MAC = first 2 bytes of HMAC-SHA256 with the key padded to 32 bytes.
 */
export function groupTextPacket(
  name: string,
  text: string | Buffer,
  timestamp = Math.floor(Date.now() / 1000)
) {
  const key = deriveKeyFromRoomName('#' + name);
  const body = Buffer.concat([
    Buffer.from([
      timestamp & 0xff,
      (timestamp >> 8) & 0xff,
      (timestamp >> 16) & 0xff,
      timestamp >>> 24,
    ]),
    Buffer.from([0]),
    typeof text === 'string' ? Buffer.from(text, 'utf8') : text,
  ]);
  const padded = Buffer.alloc(Math.ceil(body.length / 16) * 16);
  body.copy(padded);
  const cipher = createCipheriv('aes-128-ecb', Buffer.from(key, 'hex'), null);
  cipher.setAutoPadding(false);
  const ciphertext = Buffer.concat([cipher.update(padded), cipher.final()]).toString('hex');
  const mac = createHmac('sha256', Buffer.from(key.padEnd(64, '0'), 'hex'))
    .update(Buffer.from(ciphertext, 'hex'))
    .digest('hex')
    .slice(0, 4);
  const hash = getChannelHash(key);
  return {
    key,
    hex: '15' + '00' + hash + mac + ciphertext,
    target: { hashByte: parseInt(hash, 16), ciphertext, mac } satisfies ScanTarget,
  };
}

/** Workers that run the real worker handler in this thread, one tick later. */
export function inProcessWorkers(made: WorkerLike[] = []) {
  return () => {
    const state: ScanState = { words: [], short: [] };
    const worker: WorkerLike = {
      onmessage: null,
      onerror: null,
      terminate() {},
      postMessage(msg: ScanRequestWords | ScanRequestSlice) {
        const reply = handleScanRequest(state, msg);
        if (reply) setTimeout(() => worker.onmessage?.({ data: reply } as MessageEvent), 0);
      },
    };
    made.push(worker);
    return worker;
  };
}
