import { useSyncExternalStore } from 'react';

import { TXT_TYPE_CLI_COMMAND, TXT_TYPE_GROUP_DATA, type Message } from '../types';
import { parseSenderFromText } from './messageParser';

/**
 * Split-message grouping (upstream jkingsman/Remote-Terminal-for-MeshCore#361).
 *
 * Some senders cut a text that is too long for one packet into numbered parts.
 * This groups those parts back into one row for display. Stored messages are
 * never changed: the grouping is computed from the loaded, already filtered
 * list on every render.
 *
 * Recognised part markers, each with the software that sends it:
 * - "[1/3] text"  prefix: mesh-client (Colorado-Mesh), chatComposerLimits.ts
 *   splitChatMessage, and its own room merge (meshcoreRoomChunkMerge.ts);
 * - "(1/3) text"  prefix: meshmonitor, splitUtf8Message.ts partMarker;
 * - "text (1/3)"  suffix: meshcore-bot, command_manager.py part_suffix;
 * - "text 1/3"    suffix (opt-in, off by default): the form in the upstream
 *   issue. Plain text uses it for other things ("alert 1/3" in battery
 *   alerts), so it is only recognised when the user turns it on.
 *
 * A marker only counts at the start or end of the text, and only a series of
 * at least two parts is grouped, so a lone "1/2" (a date, a fraction, a
 * score) is never touched.
 */

/** Parts of one series must all arrive within this span (seconds). */
export const SPLIT_GROUP_WINDOW_SECONDS = 10 * 60;

export type SplitMarkerFormat = 'prefix-bracket' | 'prefix-paren' | 'suffix-paren' | 'suffix-bare';

export interface SplitMarker {
  index: number;
  total: number;
  /** The text without the marker, trimmed. */
  body: string;
  format: SplitMarkerFormat;
}

// Part numbers: 1-99, no leading zero. The body must hold something.
const N = '([1-9]\\d?)';
const PREFIX_BRACKET_RE = new RegExp(`^\\[${N}/${N}\\]\\s+(\\S[\\s\\S]*)$`);
const PREFIX_PAREN_RE = new RegExp(`^\\(${N}/${N}\\)\\s+(\\S[\\s\\S]*)$`);
const SUFFIX_PAREN_RE = new RegExp(`^([\\s\\S]*\\S)\\s+\\(${N}/${N}\\)$`);
const SUFFIX_BARE_RE = new RegExp(`^([\\s\\S]*\\S)\\s+${N}/${N}$`);

function valid(index: number, total: number): boolean {
  return total >= 2 && index >= 1 && index <= total;
}

/** The part marker in `content` (the text after any "Name: " prefix), or null. */
export function parseSplitMarker(
  content: string,
  opts: { bareSuffix?: boolean } = {}
): SplitMarker | null {
  const text = content.trim();
  let m = PREFIX_BRACKET_RE.exec(text);
  if (m) {
    const [index, total] = [Number(m[1]), Number(m[2])];
    return valid(index, total)
      ? { index, total, body: m[3].trim(), format: 'prefix-bracket' }
      : null;
  }
  m = PREFIX_PAREN_RE.exec(text);
  if (m) {
    const [index, total] = [Number(m[1]), Number(m[2])];
    return valid(index, total) ? { index, total, body: m[3].trim(), format: 'prefix-paren' } : null;
  }
  m = SUFFIX_PAREN_RE.exec(text);
  if (m) {
    const [index, total] = [Number(m[2]), Number(m[3])];
    return valid(index, total) ? { index, total, body: m[1].trim(), format: 'suffix-paren' } : null;
  }
  if (opts.bareSuffix) {
    m = SUFFIX_BARE_RE.exec(text);
    if (m) {
      const [index, total] = [Number(m[2]), Number(m[3])];
      return valid(index, total)
        ? { index, total, body: m[1].trim(), format: 'suffix-bare' }
        : null;
    }
  }
  return null;
}

export interface SplitPart {
  index: number;
  message: Message;
  body: string;
  /** A later copy of a part already in the group (same number, same text). */
  duplicate: boolean;
}

export interface SplitGroup {
  /** The row that stands for the group: the lowest-numbered part received. */
  lead: Message;
  total: number;
  format: SplitMarkerFormat;
  /** Every message in the group, by part number then arrival; duplicates included. */
  parts: SplitPart[];
  /** Part numbers not received (in the loaded, filtered list). */
  missing: number[];
  /** Number of distinct parts received. */
  received: number;
  /** The parts' text joined in order, markers removed, "…" where a part is missing. */
  text: string;
}

export interface SplitGrouping {
  /** The list to show: every message except the non-lead members of a group. */
  rows: Message[];
  /** Groups by lead message id. */
  groups: Map<number, SplitGroup>;
  /** Group lead id for every member id (the lead maps to itself). */
  leadOf: Map<number, number>;
}

/** Shown in the joined text where a part did not arrive. */
export const MISSING_PART_MARK = '…';

function senderIdentity(msg: Message, parsedSender: string | null): string | null {
  if (msg.type === 'CHAN') {
    const name = msg.sender_name || parsedSender;
    return msg.sender_key ? `key:${msg.sender_key}` : name ? `name:${name}` : null;
  }
  // A DM's sender is the contact; a room server also names the room member.
  const member = msg.sender_key || msg.sender_name || '';
  return `dm:${msg.conversation_key}:${member}`;
}

/** The message text a marker is looked for in, or null when it cannot carry one. */
export function splitContentOf(msg: Message): { sender: string | null; content: string } | null {
  if (msg.outgoing) return null;
  if (msg.txt_type === TXT_TYPE_GROUP_DATA || msg.txt_type === TXT_TYPE_CLI_COMMAND) return null;
  if (msg.mcoimg) return null;
  return msg.type === 'CHAN' ? parseSenderFromText(msg.text) : { sender: null, content: msg.text };
}

interface Building {
  key: string;
  total: number;
  format: SplitMarkerFormat;
  firstAt: number;
  byIndex: Map<number, SplitPart>;
  members: SplitPart[];
}

/**
 * Group split parts in `messages` (sorted oldest first). Returns `messages`
 * itself as `rows` when nothing is grouped, so memoised consumers keep their
 * identity.
 */
export function groupSplitMessages(
  messages: Message[],
  opts: { enabled: boolean; bareSuffix?: boolean; windowSeconds?: number }
): SplitGrouping {
  const empty: SplitGrouping = { rows: messages, groups: new Map(), leadOf: new Map() };
  if (!opts.enabled || messages.length < 2) return empty;
  const windowSeconds = opts.windowSeconds ?? SPLIT_GROUP_WINDOW_SECONDS;

  const open = new Map<string, Building[]>();
  const all: Building[] = [];
  for (const msg of messages) {
    const parsed = splitContentOf(msg);
    if (!parsed) continue;
    const marker = parseSplitMarker(parsed.content, { bareSuffix: opts.bareSuffix });
    if (!marker) continue;
    const who = senderIdentity(msg, parsed.sender);
    if (!who) continue;
    const key = `${msg.type}|${msg.conversation_key}|${who}|${marker.format}|${marker.total}`;
    const part: SplitPart = {
      index: marker.index,
      message: msg,
      body: marker.body,
      duplicate: false,
    };
    const candidates = open.get(key) ?? [];
    // Only the newest series of this sender and shape can take the part: an
    // older one is either out of the window or was followed by a new series.
    const newest = candidates[candidates.length - 1];
    if (newest && msg.received_at - newest.firstAt <= windowSeconds) {
      const existing = newest.byIndex.get(marker.index);
      if (!existing) {
        newest.byIndex.set(marker.index, part);
        newest.members.push(part);
        continue;
      }
      if (existing.body === marker.body) {
        part.duplicate = true;
        newest.members.push(part);
        continue;
      }
      // Same part number, other text: a new series has started.
    }
    const building: Building = {
      key,
      total: marker.total,
      format: marker.format,
      firstAt: msg.received_at,
      byIndex: new Map([[marker.index, part]]),
      members: [part],
    };
    candidates.push(building);
    open.set(key, candidates);
    all.push(building);
  }

  const groups = new Map<number, SplitGroup>();
  const leadOf = new Map<number, number>();
  for (const b of all) {
    // A lone part is no series: it stays an ordinary message.
    if (b.byIndex.size < 2) continue;
    const parts = [...b.members].sort(
      (a, c) =>
        a.index - c.index ||
        a.message.received_at - c.message.received_at ||
        a.message.id - c.message.id
    );
    const lead = parts[0].message;
    const missing: number[] = [];
    const pieces: string[] = [];
    for (let i = 1; i <= b.total; i++) {
      const p = b.byIndex.get(i);
      if (p) pieces.push(p.body);
      else {
        missing.push(i);
        pieces.push(MISSING_PART_MARK);
      }
    }
    groups.set(lead.id, {
      lead,
      total: b.total,
      format: b.format,
      parts,
      missing,
      received: b.byIndex.size,
      text: pieces.join(' '),
    });
    for (const p of parts) leadOf.set(p.message.id, lead.id);
  }
  if (groups.size === 0) return empty;

  const rows = messages.filter((m) => {
    const lead = leadOf.get(m.id);
    return lead === undefined || lead === m.id;
  });
  return { rows, groups, leadOf };
}

// Browser-local preferences, stored per browser in localStorage:
// - grouping itself, on by default (only "off" is saved);
// - the bare "text 1/3" suffix, off by default (only "on" is saved).
export const SPLIT_GROUPING_KEY = 'remoteterm-split-grouping';
export const SPLIT_GROUPING_BARE_KEY = 'remoteterm-split-grouping-bare';
export const SPLIT_GROUPING_CHANGE_EVENT = 'remoteterm-split-grouping-change';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // localStorage may be unavailable
  }
  window.dispatchEvent(new Event(SPLIT_GROUPING_CHANGE_EVENT));
}

export function getSavedSplitGrouping(): boolean {
  return read(SPLIT_GROUPING_KEY) !== 'false';
}

export function setSavedSplitGrouping(enabled: boolean): void {
  write(SPLIT_GROUPING_KEY, enabled ? null : 'false');
}

export function getSavedSplitGroupingBare(): boolean {
  return read(SPLIT_GROUPING_BARE_KEY) === 'true';
}

export function setSavedSplitGroupingBare(enabled: boolean): void {
  write(SPLIT_GROUPING_BARE_KEY, enabled ? 'true' : null);
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === SPLIT_GROUPING_KEY || event.key === SPLIT_GROUPING_BARE_KEY) onChange();
  };
  window.addEventListener(SPLIT_GROUPING_CHANGE_EVENT, onChange);
  // The chat popup is a separate window: follow changes saved there too.
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SPLIT_GROUPING_CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** Whether split parts are grouped, re-read when the setting changes. */
export function useSplitGrouping(): boolean {
  return useSyncExternalStore(subscribe, getSavedSplitGrouping, () => true);
}

/** Whether the bare "text 1/3" suffix counts as a part marker. */
export function useSplitGroupingBare(): boolean {
  return useSyncExternalStore(subscribe, getSavedSplitGroupingBare, () => false);
}
