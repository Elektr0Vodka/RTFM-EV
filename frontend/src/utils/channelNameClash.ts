/**
 * Thrown by the channel file import when the server refuses the file: it
 * would add a second channel under a name the user already has with another
 * key. `names` are those channels, as the server reads the file.
 */
export class ChannelNameClashError extends Error {
  readonly names: string[];

  constructor(names: string[], message?: string) {
    super(message ?? 'name-clash');
    this.name = 'ChannelNameClashError';
    this.names = names;
  }
}

/**
 * Lines as the server splits them (Python's `str.splitlines`): on a lone
 * carriage return and the other Unicode line breaks too, not only on "\n".
 */
export function splitLinesLikeServer(text: string): string[] {
  // eslint-disable-next-line no-control-regex
  return text.split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/);
}
