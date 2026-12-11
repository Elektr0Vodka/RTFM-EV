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
