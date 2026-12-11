// The Channel Finder's CPU search, one slice at a time. Runs inside the
// finder workers (workers/finderCpu.worker.ts) and in tests.
//
// No crypto of its own: every key, channel hash and MAC check comes from
// meshcore-hashtag-cracker's exported core functions, the same ones the
// library's own CPU path uses (dist/cpu-bruteforce.js:13-40, dist/cracker.js:355-376
// and 477-520). A slice returns the candidates whose channel hash and MAC both
// match; the full check (decrypt, timestamp, UTF-8, sender) is left to the
// library on the main thread (lib/finderCpuEngine.ts).

import {
  deriveKeyFromRoomName,
  getChannelHash,
  indexToRoomName,
  verifyMac,
} from 'meshcore-hashtag-cracker';

export interface ScanTarget {
  /** Channel hash byte of the packet, 0-255. */
  hashByte: number;
  ciphertext: string;
  mac: string;
}

/** Longest single word and joined pair the library tries (dist/cracker.js:220-221). */
export const MAX_PAIR_WORD_LENGTH = 15;
export const MAX_PAIR_LENGTH = 30;

// Room name rules, as the library filters its wordlist (dist/cracker.js:13-26).
const VALID_CHARS = /^[a-z0-9-]+$/;
const NO_DASH_AT_ENDS = /^[a-z0-9].*[a-z0-9]$|^[a-z0-9]$/;
const NO_CONSECUTIVE_DASHES = /--/;

export function isValidRoomName(name: string): boolean {
  if (!name) return false;
  if (!VALID_CHARS.test(name)) return false;
  if (name.length > 1 && !NO_DASH_AT_ENDS.test(name)) return false;
  return !NO_CONSECUTIVE_DASHES.test(name);
}

/** The wordlist as `GroupTextCracker.setWordlist()` keeps it (dist/cracker.js:67-71). */
export function normalizeFinderWordlist(words: readonly string[]): string[] {
  return words.map((w) => w.trim().toLowerCase()).filter(isValidRoomName);
}

/** The words used for pairs (dist/cracker.js:231). */
export function pairWords(words: readonly string[]): string[] {
  return words.filter((w) => w.length <= MAX_PAIR_WORD_LENGTH);
}

/** Pairs the library's CPU path counts: both orders, joined length at most 30. */
export function countPairs(short: readonly string[]): number {
  const atMost = new Array<number>(MAX_PAIR_LENGTH + 1).fill(0);
  for (const w of short) atMost[w.length] += 1;
  for (let len = 1; len <= MAX_PAIR_LENGTH; len++) atMost[len] += atMost[len - 1];
  let total = 0;
  for (const w of short)
    total += atMost[Math.min(MAX_PAIR_LENGTH - w.length, MAX_PAIR_WORD_LENGTH)];
  return total;
}

function matchesTarget(name: string, target: ScanTarget): boolean {
  const key = deriveKeyFromRoomName('#' + name);
  if (parseInt(getChannelHash(key), 16) !== target.hashByte) return false;
  return verifyMac(target.ciphertext, target.mac, key);
}

export interface SliceResult {
  /** Matching word indexes, pair indexes (i * n + j) or name indexes. */
  hits: number[];
  /** Candidates checked, counted as the library's CPU path counts them. */
  checked: number;
}

/** Words[start..end). */
export function scanWords(
  words: readonly string[],
  start: number,
  end: number,
  target: ScanTarget
): SliceResult {
  const hits: number[] = [];
  const stop = Math.min(end, words.length);
  for (let i = start; i < stop; i++) {
    if (matchesTarget(words[i], target)) hits.push(i);
  }
  return { hits, checked: Math.max(0, stop - start) };
}

/** Pair indexes [start..end) over `short`, index = i * short.length + j. */
export function scanPairs(
  short: readonly string[],
  start: number,
  end: number,
  target: ScanTarget
): SliceResult {
  const n = short.length;
  const hits: number[] = [];
  let checked = 0;
  const stop = Math.min(end, n * n);
  for (let idx = start; idx < stop; idx++) {
    const i = Math.floor(idx / n);
    const j = idx - i * n;
    const a = short[i];
    const b = short[j];
    if (a.length + b.length > MAX_PAIR_LENGTH) continue;
    const joined = a + b;
    if (!isValidRoomName(joined)) continue;
    checked++;
    if (matchesTarget(joined, target)) hits.push(idx);
  }
  return { hits, checked };
}

/** Names of `length` at index [offset..offset+count), as the library's CpuBruteForce. */
export function scanRange(
  length: number,
  offset: number,
  count: number,
  target: ScanTarget
): SliceResult {
  const hits: number[] = [];
  for (let i = 0; i < count; i++) {
    const idx = offset + i;
    const name = indexToRoomName(length, idx);
    if (!name) continue;
    if (matchesTarget(name, target)) hits.push(idx);
  }
  return { hits, checked: count };
}

/** A worker's state: the wordlist and its pair words. */
export interface ScanState {
  words: string[];
  short: string[];
}

export interface ScanRequestWords {
  type: 'words';
  words: string[];
}

export interface ScanRequestSlice {
  type: 'scan';
  id: number;
  slice: { kind: 'words' | 'pairs' | 'range'; start: number; end: number; length: number };
  target: ScanTarget;
}

export interface ScanResponse {
  type: 'result';
  id: number;
  hits: number[];
  checked: number;
  error?: string;
}

/** One message to a finder worker; returns the reply, or null for a wordlist update. */
export function handleScanRequest(
  state: ScanState,
  msg: ScanRequestWords | ScanRequestSlice
): ScanResponse | null {
  if (msg.type === 'words') {
    state.words = msg.words;
    state.short = pairWords(msg.words);
    return null;
  }
  const { slice, target } = msg;
  try {
    const result =
      slice.kind === 'words'
        ? scanWords(state.words, slice.start, slice.end, target)
        : slice.kind === 'pairs'
          ? scanPairs(state.short, slice.start, slice.end, target)
          : scanRange(slice.length, slice.start, slice.end - slice.start, target);
    return { type: 'result', id: msg.id, hits: result.hits, checked: result.checked };
  } catch (err) {
    return {
      type: 'result',
      id: msg.id,
      hits: [],
      checked: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
