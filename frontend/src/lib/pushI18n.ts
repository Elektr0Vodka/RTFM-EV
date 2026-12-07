import type { Catalog, Locale } from '../i18n/i18n';

/**
 * Push texts in the UI language. A push for an alert (e.g. Node watch) carries
 * locale keys (`i18n.title`, `i18n.body`, `i18n.params`) next to an English
 * title and body. The service worker cannot read the page's localStorage, so
 * the page stores the `push_*` strings of its current language in Cache
 * Storage under PUSH_I18N_URL; `public/sw.js` reads them there. Without them
 * (no page opened since, no Cache Storage) the English text is shown.
 */
export const PUSH_I18N_CACHE = 'rtfm-push-i18n';
export const PUSH_I18N_URL = '/__rtfm_push_i18n__.json';

/** The plain-string `push_*` entries of a catalog, English filling the gaps. */
export function pushStrings(catalog: Catalog, fallback: Catalog): Record<string, string> {
  const out: Record<string, string> = {};
  for (const source of [fallback, catalog]) {
    for (const [key, entry] of Object.entries(source)) {
      if (key.startsWith('push_') && typeof entry === 'string') out[key] = entry;
    }
  }
  return out;
}

export async function storePushStrings(
  locale: Locale,
  catalog: Catalog,
  fallback: Catalog
): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(PUSH_I18N_CACHE);
    const body = JSON.stringify({ locale, strings: pushStrings(catalog, fallback) });
    await cache.put(
      PUSH_I18N_URL,
      new Response(body, { headers: { 'Content-Type': 'application/json' } })
    );
  } catch {
    // Cache Storage refused (private mode, insecure context): pushes stay English.
  }
}
