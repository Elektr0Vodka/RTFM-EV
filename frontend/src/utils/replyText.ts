import { quoteSourceText } from './chatMarkup';

/**
 * Reply prefill in the exact-quote form MeshCore Open (MCO Advanced) sends and
 * reads, which chat also draws as a quote block:
 *
 *   @[Name] >first 10 characters...
 *   <your reply>
 *
 * The fragment is cut from the replied text with its own leading mentions and
 * quote line removed and whitespace collapsed. Characters are counted as code
 * points, so the cut never splits a UTF-8 character (an emoji stays whole).
 * Trailing spaces and ". + , -" come off the cut, and "..." marks it when the
 * text went on. With quoting off, or nothing left to quote, it is "@[Name] ".
 */
export const QUOTE_FRAGMENT_CHARS = 10;
const ELLIPSIS = '...';
const FRAGMENT_TRAILING = /[\s.+,-]+$/;

/** The quote fragment for a reply to `text`, or null when nothing is left to quote. */
export function buildQuoteFragment(text: string, maxChars = QUOTE_FRAGMENT_CHARS): string | null {
  const chars = Array.from(quoteSourceText(text));
  const fragment = chars.slice(0, maxChars).join('').replace(FRAGMENT_TRAILING, '');
  if (!fragment) return null;
  return chars.length > maxChars ? `${fragment}${ELLIPSIS}` : fragment;
}

export function buildReplyText(mentionName: string, originalBody: string, quote = true): string {
  const fragment = quote ? buildQuoteFragment(originalBody) : null;
  return fragment ? `@[${mentionName}] >${fragment}\n` : `@[${mentionName}] `;
}
