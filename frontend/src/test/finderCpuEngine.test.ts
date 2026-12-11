import { createCipheriv, createHmac } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GroupTextCracker,
  deriveKeyFromRoomName,
  getChannelHash,
  indexSpaceForLength,
} from 'meshcore-hashtag-cracker';
// The library's own CPU brute force, not in its export map: imported by path to compare.
import { CpuBruteForce } from '../../node_modules/meshcore-hashtag-cracker/dist/cpu-bruteforce.js';

import { FinderCpuEngine, type WorkerLike } from '../lib/finderCpuEngine';
import {
  countPairs,
  handleScanRequest,
  normalizeFinderWordlist,
  pairWords,
  scanPairs,
  scanRange,
  scanWords,
  type ScanRequestSlice,
  type ScanRequestWords,
  type ScanState,
  type ScanTarget,
} from '../lib/finderCpuScan';

/**
 * A GROUP_TEXT packet for hashtag channel `#name`, built the way MeshCore does:
 * AES-128-ECB over timestamp(4 LE) + flags(1) + "sender: text", zero padded,
 * MAC = first 2 bytes of HMAC-SHA256 with the key padded to 32 bytes.
 */
function groupTextPacket(name: string, text: string, timestamp = Math.floor(Date.now() / 1000)) {
  const key = deriveKeyFromRoomName('#' + name);
  const body = Buffer.concat([
    Buffer.from([
      timestamp & 0xff,
      (timestamp >> 8) & 0xff,
      (timestamp >> 16) & 0xff,
      timestamp >>> 24,
    ]),
    Buffer.from([0]),
    Buffer.from(text, 'utf8'),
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
function inProcessWorkers(made: WorkerLike[] = []) {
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

const engines: FinderCpuEngine[] = [];
function engine(workers: number, words: string[]) {
  const e = new FinderCpuEngine(workers, { createWorker: inProcessWorkers() });
  e.setWordlist(words);
  engines.push(e);
  return e;
}

afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
});

describe('finderCpuScan against the library', () => {
  it('keeps the wordlist as the library does', () => {
    expect(normalizeFinderWordlist([' Mesh ', 'a--b', '-x', 'ok-1', '', 'é'])).toEqual([
      'mesh',
      'ok-1',
    ]);
  });

  it('finds the same name indexes as the library CpuBruteForce', () => {
    const { target } = groupTextPacket('q7', 'alice: hi');
    const space = indexSpaceForLength(2);
    const ours = scanRange(2, 0, space, target);
    const theirs = new CpuBruteForce().runBatch(
      target.hashByte,
      2,
      0,
      space,
      target.ciphertext,
      target.mac
    );
    expect(ours.hits).toEqual(theirs);
    expect(ours.hits.length).toBeGreaterThan(0);
    expect(ours.checked).toBe(space);
  });

  it('finds a wordlist word and a word pair', () => {
    const words = ['alpha', 'mesh', 'net', 'zulu'];
    const word = groupTextPacket('mesh', 'bob: test');
    expect(scanWords(words, 0, words.length, word.target).hits).toContain(1);

    const pair = groupTextPacket('meshnet', 'bob: test');
    const short = pairWords(words);
    const res = scanPairs(short, 0, short.length * short.length, pair.target);
    expect(res.hits).toContain(1 * short.length + 2);
    expect(res.checked).toBe(countPairs(short));
  });
});

describe('FinderCpuEngine', () => {
  it('finds a wordlist channel with the same key and message as the library', async () => {
    const packet = groupTextPacket('meshtest', 'carol: hello there');
    const library = new GroupTextCracker();
    library.setWordlist(['foo', 'meshtest']);
    const expected = await library.crack(packet.hex, { forceCpu: true, maxLength: 0 });
    library.destroy();
    expect(expected.found).toBe(true);

    const result = await engine(3, ['foo', 'meshtest']).crack(packet.hex, { maxLength: 0 });
    expect(result).toMatchObject({
      found: true,
      roomName: expected.roomName,
      key: expected.key,
      decryptedMessage: expected.decryptedMessage,
    });
    expect(result.key).toBe(packet.key);
  });

  it('finds a name guess and a word pair', async () => {
    const guess = groupTextPacket('k9', 'dave: ping');
    const byGuess = await engine(2, []).crack(guess.hex, {
      useDictionary: false,
      startingLength: 1,
      maxLength: 2,
    });
    expect(byGuess).toMatchObject({ found: true, roomName: 'k9', key: guess.key });

    const pair = groupTextPacket('redfox', 'erin: yo');
    const byPair = await engine(4, ['blue', 'fox', 'red']).crack(pair.hex, {
      useTwoWordCombinations: true,
      maxLength: 0,
    });
    expect(byPair).toMatchObject({ found: true, roomName: 'redfox', key: pair.key });
  });

  it('applies the library filters: an old message is not accepted', async () => {
    const old = groupTextPacket('meshtest', 'carol: hi', 1_000_000);
    const result = await engine(2, ['meshtest']).crack(old.hex, { maxLength: 0 });
    expect(result.found).toBe(false);
  });

  it('reports progress, and stops on abort', async () => {
    const packet = groupTextPacket('zzzzzz', 'x: y');
    const e = engine(2, []);
    const phases: string[] = [];
    const run = e.crack(
      packet.hex,
      { useDictionary: false, startingLength: 3, maxLength: 4 },
      (p) => phases.push(p.phase)
    );
    setTimeout(() => e.abort(), 300);
    const result = await run;
    expect(result).toMatchObject({ found: false, aborted: true });
    expect(phases).toContain('bruteforce');
  });

  it('rejects a packet that is not group text', async () => {
    const result = await engine(1, []).crack('00', {});
    expect(result.found).toBe(false);
    expect(result.error).toBeTruthy();
  });
});
