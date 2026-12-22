/**
 * SMAZ-compressed sends (`s:<base64>`, the MeshCore Open form).
 *
 * The server compresses and decides; this is the same encoder and the same
 * rules (`app/smaz.py`, `app/message_codec.compress_outgoing`), so the byte
 * counter shows what goes on air. `tests/fixtures/smaz_send_vectors.json`
 * checks both sides.
 *
 * Ported from meshcore-open `lib/helpers/smaz.dart`
 * (https://github.com/zjs81/meshcore-open, MIT License, Copyright (c) 2025 zjs81).
 */
import {
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_SENSOR,
  type Contact,
  type Conversation,
} from '../types';
import { isMeshcomodCommandContact } from './meshcomodContact';
import { isReactionPayload } from './meshcoreOpenPayloads';

// prettier-ignore
export const SMAZ_CODEBOOK: readonly string[] = [
  ' ', 'the', 'e', 't', 'a', 'of', 'o', 'and', 'i', 'n', 's', 'e ', 'r', ' th', ' t', 'in', 'he',
  'th', 'h', 'he ', 'to', '\r\n', 'l', 's ', 'd', ' a', 'an', 'er', 'c', ' o', 'd ', 'on', ' of',
  're', 'of ', 't ', ', ', 'is', 'u', 'at', '   ', 'n ', 'or', 'which', 'f', 'm', 'as', 'it',
  'that', '\n', 'was', 'en', '  ', ' w', 'es', ' an', ' i', '\r', 'f ', 'g', 'p', 'nd', ' s',
  'nd ', 'ed ', 'w', 'ed', 'http://', 'for', 'te', 'ing', 'y ', 'The', ' c', 'ti', 'r ', 'his',
  'st', ' in', 'ar', 'nt', ',', ' to', 'y', 'ng', ' h', 'with', 'le', 'al', 'to ', 'b', 'ou',
  'be', 'were', ' b', 'se', 'o ', 'ent', 'ha', 'ng ', 'their', '"', 'hi', 'from', ' f', 'in ',
  'de', 'ion', 'me', 'v', '.', 've', 'all', 're ', 'ri', 'ro', 'is ', 'co', 'f t', 'are', 'ea',
  '. ', 'her', ' m', 'er ', ' p', 'es ', 'by', 'they', 'di', 'ra', 'ic', 'not', 's, ', 'd t',
  'at ', 'ce', 'la', 'h ', 'ne', 'as ', 'tio', 'on ', 'n t', 'io', 'we', ' a ', 'om', ', a',
  's o', 'ur', 'li', 'll', 'ch', 'had', 'this', 'e t', 'g ', 'e\r\n', ' wh', 'ere', ' co', 'e o',
  'a ', 'us', ' d', 'ss', '\n\r\n', '\r\n\r', '="', ' be', ' e', 's a', 'ma', 'one', 't t', 'or ',
  'but', 'el', 'so', 'l ', 'e s', 's,', 'no', 'ter', ' wa', 'iv', 'ho', 'e a', ' r', 'hat', 's t',
  'ns', 'ch ', 'wh', 'tr', 'ut', '/', 'have', 'ly ', 'ta', ' ha', ' on', 'tha', '-', ' l', 'ati',
  'en ', 'pe', ' re', 'there', 'ass', 'si', ' fo', 'wa', 'ec', 'our', 'who', 'its', 'z', 'fo',
  'rs', '>', 'ot', 'un', '<', 'im', 'th ', 'nc', 'ate', '><', 'ver', 'ad', ' we', 'ly', 'ee',
  ' n', 'id', ' cl', 'ac', 'il', '</', 'rt', ' wi', 'div', 'e, ', ' it', 'whi', ' ma', 'ge', 'x',
  'e c', 'men', '.com',
];

const CODE_BY_ENTRY = new Map<string, number>();
SMAZ_CODEBOOK.forEach((entry, code) => {
  if (!CODE_BY_ENTRY.has(entry)) CODE_BY_ENTRY.set(entry, code);
});
const MAX_ENTRY_LENGTH = Math.max(...SMAZ_CODEBOOK.map((entry) => entry.length));

const VERBATIM_SINGLE = 254;
const VERBATIM_RUN = 255;
const MAX_VERBATIM_RUN = 256;
/** No longer text fits one packet, compressed or not (`smaz.MAX_PLAIN_BYTES`). */
const MAX_PLAIN_BYTES = 1024;

const textEncoder = new TextEncoder();

/** Greedy longest-match encoding of a string of byte values (0-255 per char). */
function compress(bytes: string): string {
  let out = '';
  let verbatim = '';
  const flush = () => {
    if (verbatim.length === 1) out += String.fromCharCode(VERBATIM_SINGLE) + verbatim;
    else if (verbatim) out += String.fromCharCode(VERBATIM_RUN, verbatim.length - 1) + verbatim;
    verbatim = '';
  };
  let index = 0;
  while (index < bytes.length) {
    let length = Math.min(MAX_ENTRY_LENGTH, bytes.length - index);
    let code: number | undefined;
    for (; length > 0; length--) {
      code = CODE_BY_ENTRY.get(bytes.slice(index, index + length));
      if (code !== undefined) break;
    }
    if (code !== undefined) {
      flush();
      out += String.fromCharCode(code);
      index += length;
      continue;
    }
    verbatim += bytes[index];
    index += 1;
    if (verbatim.length === MAX_VERBATIM_RUN) flush();
  }
  flush();
  return out;
}

/** `s:<base64>` when that takes fewer UTF-8 bytes than `text`, else `text`. */
export function smazEncodeIfSmaller(text: string): string {
  const raw = textEncoder.encode(text);
  if (raw.length === 0 || text.startsWith('s:') || raw.length > MAX_PLAIN_BYTES) return text;
  const wire = `s:${btoa(compress(String.fromCharCode(...raw)))}`;
  return wire.length < raw.length ? wire : text;
}

// Bodies another program parses go on air as written; same list as
// `_WIRE_FORMAT_PREFIXES` in app/message_codec.py.
const WIRE_FORMAT_PREFIXES = [
  's:',
  'g:',
  'm:',
  'r:',
  'V1|',
  'S:',
  'S2:',
  'MECP/',
  '!SOS',
  'meshcore://',
  'im3:',
  'im4:',
  'mct:',
  'mcmp2:',
  'mcmp3:',
  'UVAX1|',
  '#TEL:',
  '#T:',
  '#WAY:',
  '#WRC:',
  '#CAP:',
];
const REPLY_LEAD = /^@\[[^\]]+\]\s+/;

function hasWireFormat(body: string): boolean {
  const trimmed = body.trim();
  const rest = trimmed.replace(REPLY_LEAD, '');
  return (
    WIRE_FORMAT_PREFIXES.some((p) => trimmed.startsWith(p) || rest.startsWith(p)) ||
    isReactionPayload(trimmed)
  );
}

/** Why a message goes out plain although compression is on. */
export type SmazPlainReason = 'not_smaller' | 'own_format' | 'radio_name';

export interface SmazOutgoing {
  /** The body as it goes on air. */
  wire: string;
  /** Null when `wire` is compressed. */
  plainReason: SmazPlainReason | null;
}

/**
 * What the server sends for `body` with compression on. `channelSenderName`:
 * our radio name for a channel message; receivers cannot split off a name with
 * `:`, `[` or `]` (or 50 characters and up), so they would not find the `s:`.
 */
export function smazOutgoing(body: string, channelSenderName?: string): SmazOutgoing {
  if (hasWireFormat(body)) return { wire: body, plainReason: 'own_format' };
  if (channelSenderName !== undefined) {
    const length = [...channelSenderName].length;
    if (length === 0 || length >= 50 || /[:[\]]/.test(channelSenderName)) {
      return { wire: body, plainReason: 'radio_name' };
    }
  }
  const wire = smazEncodeIfSmaller(body);
  return { wire, plainReason: wire === body ? 'not_smaller' : null };
}

/**
 * Whether a chat can send compressed text: channels, chat contacts and room
 * posts. A repeater, a sensor and meshcomod's command contact read commands.
 */
export function canSendSmaz(
  conversation: Conversation,
  contact: Contact | null | undefined
): boolean {
  if (conversation.type === 'channel') return true;
  return (
    conversation.type === 'contact' &&
    !!contact &&
    contact.type !== CONTACT_TYPE_REPEATER &&
    contact.type !== CONTACT_TYPE_SENSOR &&
    !isMeshcomodCommandContact(contact.public_key)
  );
}
