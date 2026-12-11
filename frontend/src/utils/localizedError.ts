import type { TFn } from '../i18n';

/**
 * An error raised below the UI (serial port, USB device, position source) that
 * carries a translation key. `message` stays English for logs; the screen shows
 * `errorText(err, t)`.
 */
export class LocalizedError extends Error {
  constructor(
    readonly key: string,
    message: string,
    readonly params?: Record<string, string | number>
  ) {
    super(message);
    this.name = 'LocalizedError';
  }
}

/** The text to show for a caught error: translated when it carries a key. */
export function errorText(err: unknown, t: TFn): string {
  if (err instanceof LocalizedError) return t(err.key, err.params);
  return err instanceof Error ? err.message : String(err);
}

/**
 * The text for an error that carries a server `code` (and `params`): the key
 * `keys[code]` translated. An unknown code, an older server without codes or
 * any other error falls back to `errorText`, i.e. the server's English text.
 */
export function codedErrorText(
  err: unknown,
  t: TFn,
  keys: Readonly<Record<string, string>>
): string {
  if (typeof err === 'object' && err !== null) {
    const { code, params } = err as { code?: unknown; params?: Record<string, string | number> };
    if (typeof code === 'string' && Object.prototype.hasOwnProperty.call(keys, code))
      return t(keys[code], params);
  }
  return errorText(err, t);
}
