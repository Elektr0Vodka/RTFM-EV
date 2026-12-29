// The Channel Finder's names with capitals, spaces and symbols.
//
// A hashtag channel's key is the first 16 bytes of SHA-256 over the name
// exactly as typed, "#" included, so "#Test" and "#test" are two channels.
// meshcore-hashtag-cracker lowercases every word and drops what is outside
// a-z0-9- (dist/cracker.js:13-26, 67-71), on the GPU and on the CPU. The names
// it does not try are tried here, before the packet goes to either engine.
//
// A key does not depend on the packet, so the keys are derived once, when the
// lists are loaded, and kept per channel hash byte. A packet then only costs a
// MAC check for the few names that share its hash byte.

import { ChannelCrypto } from '@michaelhart/meshcore-decoder';
import {
  deriveKeyFromRoomName,
  getChannelHash,
  isTimestampValid,
  isValidUtf8,
  verifyMac,
  type CrackOptions,
  type CrackResult,
  type DecodedPacket,
  type ProgressCallback,
} from 'meshcore-hashtag-cracker';

import { isValidRoomName } from './finderCpuScan';

/** The radio's channel name field: 32 UTF-8 bytes, the "#" included. */
const MAX_NAME_BYTES = 32;
const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const NOT_PRINTABLE = /[\p{C}\p{Zl}\p{Zp}]/u;
const encoder = new TextEncoder();

/** A candidate name exactly as written, without its "#"; null when it is no channel name. */
export function nameAsWritten(raw: string): string | null {
  const name = raw.trim().replace(/^#/, '').trim();
  if (!HAS_LETTER_OR_DIGIT.test(name) || NOT_PRINTABLE.test(name)) return null;
  if (name.length >= MAX_NAME_BYTES || encoder.encode('#' + name).length > MAX_NAME_BYTES) {
    return null;
  }
  return name;
}

const SEPARATORS = ['-', ' ', '_', ''];

function capital(part: string): string {
  const [first = '', ...rest] = part;
  return first.toUpperCase() + rest.join('');
}

/**
 * The likely spellings of one known name, not every combination: lowercase,
 * Capitalized, UPPER, and for a name of several parts Title Case, a short
 * first part in capitals ("NL-Public") and a lowercase first part
 * ("zuid-Holland"), each with a hyphen, a space, an underscore or nothing
 * between the parts. At most 24 names.
 */
export function spellingsOf(name: string): string[] {
  const parts = name
    .toLowerCase()
    .split(/[-_ ]+/)
    .filter(Boolean);
  if (parts.length === 0) return [];
  const [first, ...rest] = parts;
  const titled = rest.map(capital);
  const spelled = [parts, [capital(first), ...rest], parts.map((part) => part.toUpperCase())];
  if (rest.length > 0) {
    spelled.push([capital(first), ...titled], [first, ...titled]);
    if (first.length <= 3) spelled.push([first.toUpperCase(), ...titled]);
  }
  const out = new Set<string>();
  for (const separator of rest.length > 0 ? SEPARATORS : ['']) {
    for (const version of spelled) {
      const spelling = nameAsWritten(version.join(separator));
      if (spelling) out.add(spelling);
    }
  }
  return [...out];
}

export interface NameSource {
  names: readonly string[];
  /** Also try the likely spellings of these names. For small lists of known names only. */
  spell: boolean;
}

interface ExactName {
  name: string;
  key: string;
  /** From spellingsOf(), not from a list as written. */
  guessed: boolean;
}

/** Derive keys for at most this long before the page gets a turn. */
const BUILD_SLICE_MS = 12;

export class ExactNames {
  private readonly byHash = new Map<number, ExactName[]>();
  private written = 0;
  private guessed = 0;

  /**
   * Derive the keys of every name the lowercase search does not try.
   * `searched` holds the words that search gets. Gives an empty set when
   * `cancelled` says a newer build has started.
   */
  static async build(
    sources: readonly NameSource[],
    searched: ReadonlySet<string>,
    cancelled: () => boolean = () => false
  ): Promise<ExactNames> {
    const names = new ExactNames();
    const seen = new Set<string>();
    let turnStarted = performance.now();
    const add = (name: string, guessed: boolean) => {
      if (seen.has(name)) return;
      seen.add(name);
      if (searched.has(name) && isValidRoomName(name)) return;
      names.add(name, guessed);
    };
    // Every name as written first: a spelling that is also in a list counts as written.
    for (const guessed of [false, true]) {
      for (const source of sources) {
        if (guessed && !source.spell) continue;
        for (const raw of source.names) {
          if (performance.now() - turnStarted > BUILD_SLICE_MS) {
            await new Promise((resolve) => setTimeout(resolve, 0));
            turnStarted = performance.now();
          }
          if (cancelled()) return new ExactNames();
          const name = nameAsWritten(raw);
          if (!name) continue;
          if (!guessed) add(name, false);
          else for (const spelling of spellingsOf(name)) add(spelling, true);
        }
      }
    }
    return names;
  }

  private add(name: string, guessed: boolean): void {
    const key = deriveKeyFromRoomName('#' + name);
    const hash = parseInt(getChannelHash(key), 16);
    const sameHash = this.byHash.get(hash);
    if (sameHash) sameHash.push({ name, key, guessed });
    else this.byHash.set(hash, [{ name, key, guessed }]);
    if (guessed) this.guessed += 1;
    else this.written += 1;
  }

  /** How many extra names are tried, with or without the likely spellings. */
  count(spellings: boolean): number {
    return this.written + (spellings ? this.guessed : 0);
  }

  /**
   * The name whose key opens this packet, or null. The channel hash and the
   * MAC are only 24 bits together, so a match must also pass the checks the
   * library applies to its own candidates (dist/cracker.js:304-326): it
   * decrypts, the time is within the window, the text is UTF-8 and it has a
   * sender.
   */
  find(packet: DecodedPacket, options: CrackOptions, spellings: boolean): CrackResult | null {
    for (const { name, key, guessed } of this.byHash.get(parseInt(packet.channelHash, 16)) ?? []) {
      if (guessed && !spellings) continue;
      if (!verifyMac(packet.ciphertext, packet.cipherMac, key)) continue;
      const { success, data } = ChannelCrypto.decryptGroupTextMessage(
        packet.ciphertext,
        packet.cipherMac,
        key
      );
      if (!success || !data) continue;
      if (
        (options.useTimestampFilter ?? true) &&
        !isTimestampValid(data.timestamp, options.validSeconds)
      ) {
        continue;
      }
      if ((options.useUtf8Filter ?? true) && !isValidUtf8(data.message)) continue;
      if ((options.useSenderFilter ?? true) && !data.sender) continue;
      return {
        found: true,
        roomName: name,
        key,
        decryptedMessage: data.sender ? `${data.sender}: ${data.message}` : data.message,
      };
    }
    return null;
  }
}

interface Engine {
  crack(hex: string, options: CrackOptions, onProgress?: ProgressCallback): Promise<CrackResult>;
}

interface Decoder {
  decodePacket(hex: string): Promise<DecodedPacket | null>;
}

/**
 * Search one packet: the names as written (and with `spellings` their likely
 * spellings) first, then the engine as before, whichever it is. The extra
 * names belong to the wordlists, so they are left out when those are off.
 */
export async function crackWithNames(
  engine: Engine,
  names: ExactNames,
  decoder: Decoder,
  hex: string,
  options: CrackOptions,
  spellings: boolean,
  onProgress?: ProgressCallback
): Promise<CrackResult> {
  if ((options.useDictionary ?? true) && names.count(spellings) > 0) {
    const packet = await decoder.decodePacket(hex);
    const found = packet && names.find(packet, options, spellings);
    if (found) return found;
  }
  return engine.crack(hex, options, onProgress);
}
