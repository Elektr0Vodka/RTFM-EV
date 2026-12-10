// The language catalogs of the main app. English is the fallback for every
// missing key, so it is part of the main bundle; Dutch and German are separate
// chunks, loaded when a user picks them (or had picked them before). Each is
// about 600 KB of JSON, so bundling all three cost every visitor both.
import en from './locales/en.json';
import type { Catalog, Locale } from './i18n';

/** The chunk loaders; exported so tests can make one fail. */
export const catalogLoaders: Record<Exclude<Locale, 'en'>, () => Promise<{ default: unknown }>> = {
  nl: () => import('./locales/nl.json'),
  de: () => import('./locales/de.json'),
};

const loaded: Partial<Record<Locale, Catalog>> = { en: en as Catalog };
const pending: Partial<Record<Locale, Promise<Catalog>>> = {};

/** The catalog when it is already loaded (English always is), else undefined. */
export function getLoadedCatalog(locale: Locale): Catalog | undefined {
  return loaded[locale];
}

/**
 * Load a catalog once. A failed load (offline, or a tab open across a rebuild
 * asking for a chunk that is gone) is not remembered, so a later call tries again.
 */
export function loadCatalog(locale: Locale): Promise<Catalog> {
  const ready = loaded[locale];
  if (ready) return Promise.resolve(ready);
  const inFlight = pending[locale];
  if (inFlight) return inFlight;
  const promise = catalogLoaders[locale as Exclude<Locale, 'en'>]()
    .then((m) => {
      const catalog = m.default as Catalog;
      loaded[locale] = catalog;
      return catalog;
    })
    .finally(() => {
      delete pending[locale];
    });
  pending[locale] = promise;
  return promise;
}

/** Tests only: forget the loaded non-English catalogs. */
export function resetLoadedCatalogsForTests(): void {
  for (const key of Object.keys(loaded) as Locale[]) {
    if (key !== 'en') delete loaded[key];
  }
}
