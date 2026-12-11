// Channel Finder on CPU workers: the same search as the library's crack()
// (public key, wordlist, word pairs, name guess), split over a pool of Web
// Workers. Used when the GPU is set to Off or WebGPU is not available.
//
// The workers only find candidates whose channel hash and MAC match
// (lib/finderCpuScan.ts). Each candidate, and the public key, is then checked
// by a second GroupTextCracker with `forceCpu` and a one-word wordlist, so
// decryption and the timestamp, UTF-8 and sender filters are the library's own
// (dist/cracker.js:304-326). It reads packets only; nothing is sent.

import {
  GroupTextCracker,
  indexSpaceForLength,
  indexToRoomName,
  type CrackOptions,
  type CrackResult,
  type DecodedPacket,
  type ProgressCallback,
  type ProgressReport,
} from 'meshcore-hashtag-cracker';

import {
  countPairs,
  normalizeFinderWordlist,
  pairWords,
  type ScanRequestSlice,
  type ScanRequestWords,
  type ScanResponse,
  type ScanTarget,
  type SliceResult,
} from './finderCpuScan';

export type SliceKind = ScanRequestSlice['slice']['kind'];
export type FinderSlice = ScanRequestSlice['slice'];
export type FinderWorkerRequest = ScanRequestWords | ScanRequestSlice;
export type FinderWorkerResponse = ScanResponse;

/** What the pool needs from a Worker (tests pass a fake). */
export interface WorkerLike {
  postMessage(message: FinderWorkerRequest): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<FinderWorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

/** What the engine needs from the library for decoding and the final check. */
export interface FinderVerifier {
  decodePacket(packetHex: string): Promise<DecodedPacket | null>;
  setWordlist(words: string[]): void;
  crack(packetHex: string, options?: CrackOptions): Promise<CrackResult>;
  destroy(): void;
}

export function createFinderWorker(): WorkerLike {
  return new Worker(new URL('../workers/finderCpu.worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as WorkerLike;
}

/** Aim for slices of about this long, so Stop and progress stay quick. */
const TARGET_SLICE_MS = 100;
const MIN_SLICE = 256;
const MAX_SLICE = 1 << 20;
const INITIAL_SLICE: Record<SliceKind, number> = { words: 2048, pairs: 8192, range: 8192 };
const PROGRESS_MS = 200;

interface Pending {
  resolve: (result: SliceResult) => void;
  reject: (error: Error) => void;
}

export class FinderCpuEngine {
  readonly workerCount: number;
  private readonly workers: WorkerLike[];
  private readonly verifier: FinderVerifier;
  private readonly pending = new Map<number, Pending>();
  private readonly pendingByWorker: Set<number>[];
  private nextId = 1;
  private words: string[] = [];
  private short: string[] = [];
  private abortFlag = false;
  private destroyed = false;
  private verifyChain: Promise<unknown> = Promise.resolve();

  constructor(
    workerCount: number,
    deps: { createWorker?: () => WorkerLike; verifier?: FinderVerifier } = {}
  ) {
    this.workerCount = Math.max(1, Math.floor(workerCount));
    const create = deps.createWorker ?? createFinderWorker;
    this.verifier = deps.verifier ?? new GroupTextCracker();
    this.pendingByWorker = [];
    this.workers = [];
    for (let w = 0; w < this.workerCount; w++) {
      const worker = create();
      const ids = new Set<number>();
      this.pendingByWorker.push(ids);
      worker.onmessage = (event) => this.onResult(ids, event.data);
      worker.onerror = (event) => {
        event.preventDefault?.();
        this.failWorker(ids, new Error(event.message || 'Finder worker failed'));
      };
      this.workers.push(worker);
    }
  }

  /** Same normalisation as GroupTextCracker.setWordlist(); sent to every worker. */
  setWordlist(words: string[]): void {
    this.words = normalizeFinderWordlist(words);
    this.short = pairWords(this.words);
    for (const worker of this.workers) worker.postMessage({ type: 'words', words: this.words });
  }

  abort(): void {
    this.abortFlag = true;
  }

  destroy(): void {
    this.destroyed = true;
    this.abortFlag = true;
    for (const worker of this.workers) worker.terminate();
    for (const ids of this.pendingByWorker) this.failWorker(ids, new Error('Finder stopped'));
    this.verifier.destroy();
  }

  async crack(
    packetHex: string,
    options: CrackOptions = {},
    onProgress?: ProgressCallback
  ): Promise<CrackResult> {
    this.abortFlag = false;
    const hex = packetHex.toLowerCase();
    const decoded = await this.verifier.decodePacket(hex);
    if (!decoded) return { found: false, error: 'Invalid packet or not a GroupText packet' };
    const target: ScanTarget = {
      hashByte: parseInt(decoded.channelHash, 16),
      ciphertext: decoded.ciphertext,
      mac: decoded.cipherMac,
    };

    // The final check: the library with only the public key or one word to try.
    const checkOptions: CrackOptions = {
      ...options,
      forceCpu: true,
      useTwoWordCombinations: false,
      startFrom: undefined,
      startFromType: undefined,
      startingLength: 1,
      maxLength: 0,
    };
    const check = (name: string | null): Promise<CrackResult> => {
      const run = this.verifyChain.then(() => {
        this.verifier.setWordlist(name === null ? [] : [name]);
        return this.verifier.crack(hex, { ...checkOptions, useDictionary: name !== null });
      });
      this.verifyChain = run.catch(() => undefined);
      return run;
    };

    const publicResult = await check(null);
    if (publicResult.found) return publicResult;
    if (publicResult.error) return publicResult;

    const useDictionary = options.useDictionary ?? true;
    const usePairs = useDictionary && (options.useTwoWordCombinations ?? false);
    const firstLength = options.startingLength ?? 1;
    const lastLength = options.maxLength ?? 8;
    const words = useDictionary ? this.words : [];
    const short = usePairs ? this.short : [];

    let total = words.length + (short.length > 0 ? countPairs(short) : 0);
    for (let l = firstLength; l <= lastLength; l++) total += indexSpaceForLength(l);

    const startTime = performance.now();
    let checked = 0;
    let lastReport = 0;
    let found: CrackResult | null = null;
    const report = (phase: ProgressReport['phase'], currentLength: number, position: string) => {
      if (!onProgress) return;
      const now = performance.now();
      if (now - lastReport < PROGRESS_MS) return;
      lastReport = now;
      const elapsed = (now - startTime) / 1000;
      const rate = elapsed > 0 ? Math.round(checked / elapsed) : 0;
      onProgress({
        checked,
        total,
        percent: total > 0 ? Math.min(100, (checked / total) * 100) : 0,
        rateKeysPerSec: rate,
        etaSeconds: rate > 0 ? (total - checked) / rate : 0,
        elapsedSeconds: elapsed,
        currentLength,
        currentPosition: position,
        phase,
      });
    };

    const nameOf = (kind: SliceKind, index: number, length: number): string | null => {
      if (kind === 'words') return words[index] ?? null;
      if (kind === 'pairs') {
        const i = Math.floor(index / short.length);
        return short[i] + short[index - i * short.length];
      }
      return indexToRoomName(length, index);
    };

    const runPhase = async (kind: SliceKind, end: number, length: number) => {
      const phase: ProgressReport['phase'] =
        kind === 'words' ? 'wordlist' : kind === 'pairs' ? 'wordlist-pairs' : 'bruteforce';
      let next = 0;
      let size = INITIAL_SLICE[kind];
      const loop = async (w: number) => {
        // A worker's first slice includes its start-up: not used to size the next ones.
        let first = true;
        while (!found && !this.abortFlag && next < end) {
          const slice: FinderSlice = {
            kind,
            start: next,
            end: Math.min(end, next + size),
            length,
          };
          next = slice.end;
          const t0 = performance.now();
          const result = await this.runSlice(w, slice, target);
          const ms = performance.now() - t0;
          // Size from this slice's own length and time (several workers report at once).
          if (!first && ms > 0 && slice.end - slice.start >= size / 2) {
            const fit = ((slice.end - slice.start) * TARGET_SLICE_MS) / ms;
            size = Math.min(MAX_SLICE, Math.max(MIN_SLICE, Math.round(fit)));
          }
          first = false;
          checked += result.checked;
          for (const hit of result.hits) {
            if (found) break;
            const name = nameOf(kind, hit, length);
            if (!name) continue;
            const verdict = await check(name);
            if (verdict.found) found = verdict;
          }
          const position = nameOf(kind, Math.min(slice.end, end - 1), length) ?? '';
          report(
            phase,
            kind === 'words' ? position.length : kind === 'pairs' ? 0 : length,
            position
          );
        }
      };
      await Promise.all(this.workers.map((_, w) => loop(w)));
    };

    if (words.length > 0) await runPhase('words', words.length, 0);
    if (short.length > 0 && !found && !this.abortFlag) {
      await runPhase('pairs', short.length * short.length, 0);
    }
    for (let l = firstLength; l <= lastLength && !found && !this.abortFlag; l++) {
      await runPhase('range', indexSpaceForLength(l), l);
    }

    if (found) return found;
    if (this.abortFlag) return { found: false, aborted: true };
    return { found: false };
  }

  private runSlice(w: number, slice: FinderSlice, target: ScanTarget): Promise<SliceResult> {
    if (this.destroyed) return Promise.reject(new Error('Finder stopped'));
    const id = this.nextId++;
    return new Promise<SliceResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.pendingByWorker[w].add(id);
      this.workers[w].postMessage({ type: 'scan', id, slice, target });
    });
  }

  private onResult(ids: Set<number>, data: FinderWorkerResponse): void {
    const job = this.pending.get(data.id);
    if (!job) return;
    this.pending.delete(data.id);
    ids.delete(data.id);
    if (data.error) job.reject(new Error(data.error));
    else job.resolve({ hits: data.hits, checked: data.checked });
  }

  private failWorker(ids: Set<number>, error: Error): void {
    for (const id of ids) {
      this.pending.get(id)?.reject(error);
      this.pending.delete(id);
    }
    ids.clear();
  }
}
