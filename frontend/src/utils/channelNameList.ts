/**
 * Split a typed or pasted list of channel names: one per line, or separated by
 * commas or semicolons. A space separates too when `spaces` is on; otherwise
 * it is part of the name ("Den Haag").
 */
export function splitChannelNames(text: string, { spaces = false } = {}): string[] {
  return text
    .split(spaces ? /[\s,;]+/ : /[\r\n,;]+/)
    .map((name) => name.trim())
    .filter(Boolean);
}
