/**
 * Chat markup: inline text formatting other MeshCore clients send inside plain
 * text messages (MeshCore Open's markup). RTFM-EV renders it; it never changes
 * what is sent.
 *
 *   **bold**   __italic__   _underline_   ~~strike~~   ```mono```
 *   [r]red[/r]  colour keys: lb bk gr r g b y o p w
 *
 * Written for RTFM-EV from the rules of the format, not ported:
 * - A span opens only when its closer exists later in the text. An opener
 *   without a closer, or a closer that does not match the innermost open span,
 *   stays as literal text; an unclosed span is put back as literal text.
 * - `**`, `__`, `_` and `~~` need text right inside the markers (no space, not
 *   the marker character itself), so `a ** b`, `~~~~` and `____` stay as typed.
 * - `_` and `__` never open or close inside a word (letters of any script,
 *   digits, `_`), nor inside a dotted name or before `(`: `snake_case`,
 *   `obj.__init__()` and `__init__.py` stay as typed.
 * - Nothing is parsed inside mono. Spans may cross line breaks.
 * - Protected ranges (URLs, mentions, coordinates found by the entity
 *   tokenizer) are never split: markers inside them are not markers.
 */

import {
  tokenizeMessageTextWithRanges,
  type ChatToken,
  type TokenizeOptions,
} from './chatEntities';

export const MARKUP_COLOUR_KEYS = ['lb', 'bk', 'gr', 'r', 'g', 'b', 'y', 'o', 'p', 'w'] as const;
export type MarkupColour = (typeof MARKUP_COLOUR_KEYS)[number];

export type MarkupSpanStyle = 'bold' | 'italic' | 'underline' | 'strike' | 'colour';

export type MarkupNode =
  | { type: 'text'; value: string }
  /** A protected range of the source, by its index in the ranges passed in. */
  | { type: 'atom'; index: number }
  | { type: 'mono'; value: string }
  | { type: 'span'; style: MarkupSpanStyle; colour?: MarkupColour; children: MarkupNode[] };

/** Half-open [start, end) source ranges, sorted and not overlapping. */
export type ProtectedRange = readonly [number, number];

type DelimStyle = Exclude<MarkupSpanStyle, 'colour'>;

// Longest first, so `__` is tried before `_`.
const DELIMITERS: ReadonlyArray<readonly [string, DelimStyle]> = [
  ['**', 'bold'],
  ['~~', 'strike'],
  ['__', 'italic'],
  ['_', 'underline'],
];

const MONO = '```';
// Longest key first so a shorter key can never shadow a longer one.
const COLOUR_OPEN = /^\[(lb|bk|gr|r|g|b|y|o|p|w)\]/;
const COLOUR_CLOSE = /^\[\/(lb|bk|gr|r|g|b|y|o|p|w)\]/;

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const SPACE = /\s/;

interface Frame {
  style: MarkupSpanStyle;
  colour?: MarkupColour;
  opener: string;
  closer: string;
  children: MarkupNode[];
}

function isWord(ch: string | undefined): boolean {
  return ch !== undefined && WORD_CHAR.test(ch);
}

function isSpace(ch: string | undefined): boolean {
  return ch === undefined || SPACE.test(ch);
}

export function parseChatMarkup(
  text: string,
  ranges: ReadonlyArray<ProtectedRange> = []
): MarkupNode[] {
  const n = text.length;
  const masked = new Uint8Array(n);
  const rangeAt = new Map<number, number>();
  ranges.forEach(([start, end], index) => {
    rangeAt.set(start, index);
    for (let p = start; p < end && p < n; p++) masked[p] = 1;
  });

  const free = (pos: number, len: number): boolean => {
    for (let p = pos; p < pos + len; p++) {
      if (p >= n || masked[p]) return false;
    }
    return true;
  };

  const underscore = (marker: string) => marker[0] === '_';

  // May `marker` at `pos` open a span? Text must follow it right away.
  const canOpen = (pos: number, marker: string): boolean => {
    const ch = marker[0];
    const prev = text[pos - 1];
    const next = text[pos + marker.length];
    if (isSpace(next) || next === ch || prev === ch) return false;
    if (underscore(marker)) {
      if (isWord(prev)) return false;
      if (prev === '.' && isWord(text[pos - 2])) return false;
    }
    return true;
  };

  // May `marker` at `pos` close a span? Text must come right before it.
  const canClose = (pos: number, marker: string): boolean => {
    const ch = marker[0];
    const prev = text[pos - 1];
    const next = text[pos + marker.length];
    if (isSpace(prev) || prev === ch || next === ch) return false;
    if (underscore(marker)) {
      if (isWord(next) || next === '(') return false;
      if (next === '.' && isWord(text[pos + marker.length + 1])) return false;
    }
    return true;
  };

  const closerLater = (from: number, marker: string): boolean => {
    for (let p = text.indexOf(marker, from); p !== -1; p = text.indexOf(marker, p + 1)) {
      if (free(p, marker.length) && canClose(p, marker)) return true;
    }
    return false;
  };

  const tagLater = (from: number, tag: string): boolean => {
    for (let p = text.indexOf(tag, from); p !== -1; p = text.indexOf(tag, p + 1)) {
      if (free(p, tag.length)) return true;
    }
    return false;
  };

  const root: MarkupNode[] = [];
  const stack: Frame[] = [];
  let buf = '';
  const current = () => (stack.length > 0 ? stack[stack.length - 1].children : root);
  const flush = () => {
    if (buf) current().push({ type: 'text', value: buf });
    buf = '';
  };
  const open = (frame: Omit<Frame, 'children'>) => {
    flush();
    stack.push({ ...frame, children: [] });
  };
  const close = () => {
    flush();
    const frame = stack.pop()!;
    if (frame.children.length > 0) {
      current().push({
        type: 'span',
        style: frame.style,
        ...(frame.colour ? { colour: frame.colour } : {}),
        children: frame.children,
      });
    }
  };

  let i = 0;
  scan: while (i < n) {
    const rangeIndex = rangeAt.get(i);
    if (rangeIndex !== undefined) {
      flush();
      current().push({ type: 'atom', index: rangeIndex });
      i = Math.max(ranges[rangeIndex][1], i + 1);
      continue;
    }

    if (text.startsWith(MONO, i) && free(i, 3)) {
      for (let p = text.indexOf(MONO, i + 3); p !== -1; p = text.indexOf(MONO, p + 1)) {
        if (p > i + 3 && free(p, 3)) {
          flush();
          const value = text
            .slice(i + 3, p)
            .replace(/^\r?\n/, '')
            .replace(/\r?\n$/, '');
          current().push({ type: 'mono', value });
          i = p + 3;
          continue scan;
        }
      }
    }

    const top = stack[stack.length - 1];
    for (const [marker, style] of DELIMITERS) {
      if (!text.startsWith(marker, i) || !free(i, marker.length)) continue;
      if (top && top.closer === marker && canClose(i, marker)) {
        close();
        i += marker.length;
        continue scan;
      }
      if (canOpen(i, marker) && closerLater(i + marker.length + 1, marker)) {
        open({ style, opener: marker, closer: marker });
        i += marker.length;
        continue scan;
      }
    }

    if (text[i] === '[') {
      const rest = text.slice(i, i + 5);
      const closeTag = COLOUR_CLOSE.exec(rest);
      if (closeTag && top && top.closer === closeTag[0] && free(i, closeTag[0].length)) {
        close();
        i += closeTag[0].length;
        continue;
      }
      const openTag = COLOUR_OPEN.exec(rest);
      if (openTag && free(i, openTag[0].length)) {
        const closer = `[/${openTag[1]}]`;
        if (tagLater(i + openTag[0].length, closer)) {
          open({
            style: 'colour',
            colour: openTag[1] as MarkupColour,
            opener: openTag[0],
            closer,
          });
          i += openTag[0].length;
          continue;
        }
      }
    }

    buf += text[i];
    i += 1;
  }
  flush();

  // A span whose closer never came (it sat inside mono or a protected range,
  // or matched an outer span): put its opener back as literal text.
  while (stack.length > 0) {
    const frame = stack.pop()!;
    current().push({ type: 'text', value: frame.opener }, ...frame.children);
  }
  return mergeText(root);
}

function mergeText(nodes: MarkupNode[]): MarkupNode[] {
  const out: MarkupNode[] = [];
  for (const node of nodes) {
    const last = out[out.length - 1];
    if (node.type === 'text' && last?.type === 'text') {
      out[out.length - 1] = { type: 'text', value: last.value + node.value };
    } else if (node.type === 'span') {
      out.push({ ...node, children: mergeText(node.children) });
    } else {
      out.push(node);
    }
  }
  return out;
}

/** True when the parse found any formatting (a span or a mono block). */
export function hasMarkup(nodes: ReadonlyArray<MarkupNode>): boolean {
  return nodes.some((node) => node.type === 'span' || node.type === 'mono');
}

/**
 * The text with markup markers removed, for places that show plain text
 * (search, previews, notifications). Protected ranges are copied unchanged.
 */
export function stripChatMarkup(text: string, ranges: ReadonlyArray<ProtectedRange> = []): string {
  const parts: string[] = [];
  const walk = (nodes: ReadonlyArray<MarkupNode>) => {
    for (const node of nodes) {
      if (node.type === 'text' || node.type === 'mono') parts.push(node.value);
      else if (node.type === 'atom') parts.push(text.slice(...ranges[node.index]));
      else walk(node.children);
    }
  };
  walk(parseChatMarkup(text, ranges));
  return parts.join('');
}

/**
 * Entity tokens of a message (tokenized line by line, as the chat renders
 * them) and their ranges in the whole text, for parseChatMarkup.
 */
export function messageEntities(
  text: string,
  opts: TokenizeOptions
): { tokens: ChatToken[]; ranges: ProtectedRange[] } {
  const tokens: ChatToken[] = [];
  const ranges: ProtectedRange[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    for (const { token, start, end } of tokenizeMessageTextWithRanges(line, opts)) {
      if (token.kind === 'text') continue;
      tokens.push(token);
      ranges.push([offset + start, offset + end]);
    }
    offset += line.length + 1;
  }
  return { tokens, ranges };
}

const PLAIN_TEXT_ENTITIES: TokenizeOptions = {
  parsePubkeys: false,
  parseCoordinates: false,
  linkifyUrls: true,
};

/**
 * A message as plain text for search results, previews and notifications:
 * markup markers removed (URLs and mentions untouched), and a quote reply
 * reduced to its reply text.
 */
export function plainMessageText(text: string): string {
  const quote = parseQuoteReply(text);
  const body = quote ? quote.body : text;
  return stripChatMarkup(body, messageEntities(body, PLAIN_TEXT_ENTITIES).ranges);
}

// --- Exact-quote replies: "@[Name] >fragment\n<reply text>" ---

const QUOTE_REPLY = /^@\[([^\]\n]+)\] ?>([^\n]*)\n([\s\S]*)$/;

export interface QuoteReply {
  /** Name of the person quoted (from the @[Name] mention). */
  name: string;
  /** The quoted start of their message, as sent (may end in "..."). */
  fragment: string;
  /** The reply text below the quote line. */
  body: string;
}

/** Split a quote reply into its parts, or null when the text is not one. */
export function parseQuoteReply(text: string): QuoteReply | null {
  const match = QUOTE_REPLY.exec(text);
  if (!match) return null;
  const fragment = match[2].trim();
  const body = match[3];
  if (!fragment || !body.trim()) return null;
  return { name: match[1], fragment, body };
}

/** The fragment without its trailing ellipsis, whitespace collapsed. */
export function normalizeQuoteText(text: string): string {
  return text
    .replace(/(\.\.\.|…)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface QuoteCandidate {
  id: number;
  /** Who sent it, as the quote's @[Name] would name them. */
  sender: string | null;
  /** The message body (no "Sender: " prefix). */
  text: string;
  /** Ordering time (received_at), seconds. */
  time: number;
}

/**
 * Find the message a quote reply quotes: the newest message from `name`, sent
 * before the reply, whose text starts with the fragment. Markup markers are
 * ignored on both sides, and a quoted message that is itself a quote reply is
 * compared by its own reply text. Returns null when nothing matches.
 */
export function findQuotedMessage<T extends QuoteCandidate>(
  quote: QuoteReply,
  reply: { id: number; time: number },
  candidates: ReadonlyArray<T>
): T | null {
  const want = normalizeQuoteText(stripChatMarkup(quote.fragment)).toLowerCase();
  if (!want) return null;
  let best: T | null = null;
  for (const candidate of candidates) {
    if (candidate.id === reply.id || candidate.sender !== quote.name) continue;
    if (candidate.time > reply.time) continue;
    const own = parseQuoteReply(candidate.text);
    const plain = normalizeQuoteText(stripChatMarkup(own ? own.body : candidate.text));
    if (!plain.toLowerCase().startsWith(want)) continue;
    if (
      !best ||
      candidate.time > best.time ||
      (candidate.time === best.time && candidate.id > best.id)
    ) {
      best = candidate;
    }
  }
  return best;
}
