import type { TFn } from '../i18n';

/**
 * Some buddies have a voice of their own: for a line key such as `buddy_dm`
 * the catalog may hold `buddy_dm__<voice>`. This gives a translator that takes
 * the voiced text when there is one and the plain text otherwise, so every
 * line builder works for every buddy without knowing about voices.
 */
export function voicedT(t: TFn, voice: string | null): TFn {
  if (!voice) return t;
  return (key, params) => {
    const own = `${key}__${voice}`;
    const text = t(own, params);
    // A missing key comes back as the key itself.
    return text === own ? t(key, params) : text;
  };
}

/** How many excuses a voice may have (`buddy_excuse_<n>__<voice>`). */
export const EXCUSE_COUNT = 6;

/** One of the voice's excuses for having wandered off, or null when it has none. */
export function excuseText(t: TFn, voice: string | null, random = Math.random): string | null {
  if (!voice) return null;
  const key = `buddy_excuse_${1 + Math.floor(random() * EXCUSE_COUNT)}__${voice}`;
  const text = t(key);
  return text === key ? null : text;
}
