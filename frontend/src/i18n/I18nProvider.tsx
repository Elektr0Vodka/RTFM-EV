import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  DEFAULT_LOCALE,
  STORAGE_KEY,
  resolveLocale,
  translate,
  type Catalog,
  type Locale,
} from './i18n';
import { getLoadedCatalog, loadCatalog } from './catalogs';
import { I18nContext, type TFn } from './context';
import { storePushStrings } from '../lib/pushI18n';
import { toast } from '../components/ui/sonner';

export { useT, useLocale, type TFn } from './context';

/**
 * How long the first render waits for a saved Dutch or German catalog. The
 * page asks for it in parallel with the main bundle (a modulepreload written
 * into index.html at build time), so it is normally there before React starts.
 * Past this the app starts in English and switches when the catalog arrives,
 * rather than staying blank on a slow or stalled connection.
 */
const BOOT_WAIT_MS = 3000;

function readSaved(): Locale {
  try {
    return resolveLocale(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_LOCALE;
  }
}

function catalogsFor(locale: Locale): Record<Locale, Catalog> {
  return {
    [DEFAULT_LOCALE]: getLoadedCatalog(DEFAULT_LOCALE),
    [locale]: getLoadedCatalog(locale),
  } as Record<Locale, Catalog>;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  // A saved language whose catalog is not loaded yet holds the first render
  // (up to BOOT_WAIT_MS), so a Dutch or German user never sees English first.
  const [boot] = useState(() => {
    const saved = readSaved();
    return { saved, ready: getLoadedCatalog(saved) !== undefined };
  });
  const [locale, setLocaleState] = useState<Locale>(boot.ready ? boot.saved : DEFAULT_LOCALE);
  const [holdRender, setHoldRender] = useState(!boot.ready);
  // The language asked for last; a catalog that arrives after another choice is not applied.
  const requested = useRef<Locale>(boot.saved);
  const shown = useRef<Locale>(locale);

  useEffect(() => {
    shown.current = locale;
    document.documentElement.lang = locale;
    // Alert pushes (Node watch) are shown by the service worker in this language.
    const catalog = getLoadedCatalog(locale);
    const fallback = getLoadedCatalog(DEFAULT_LOCALE);
    if (catalog && fallback) void storePushStrings(locale, catalog, fallback);
  }, [locale]);

  useEffect(() => {
    if (boot.ready) return;
    let cancelled = false;
    const timer = window.setTimeout(() => setHoldRender(false), BOOT_WAIT_MS);
    loadCatalog(boot.saved)
      .then(
        () => {
          if (!cancelled && requested.current === boot.saved) setLocaleState(boot.saved);
        },
        (err: unknown) => {
          // Stays English for this load; the saved choice is kept, so the next load tries again.
          console.warn(`Could not load the "${boot.saved}" language; showing English.`, err);
        }
      )
      .finally(() => {
        if (cancelled) return;
        window.clearTimeout(timer);
        setHoldRender(false);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [boot]);

  const setLocale = useCallback((l: Locale) => {
    requested.current = l;
    const apply = () => {
      setLocaleState(l);
      try {
        localStorage.setItem(STORAGE_KEY, l);
      } catch {
        // localStorage may be unavailable
      }
    };
    if (getLoadedCatalog(l)) {
      apply();
      return;
    }
    loadCatalog(l).then(
      () => {
        if (requested.current === l) apply();
      },
      (err: unknown) => {
        if (requested.current !== l) return;
        // Keep the language that is shown (and saved); picking it again retries.
        requested.current = shown.current;
        console.warn(`Could not load the "${l}" language.`, err);
        toast.error(translate(catalogsFor(shown.current), shown.current, 'page_error_body'));
      }
    );
  }, []);

  const catalogs = useMemo(() => catalogsFor(locale), [locale]);
  const t = useCallback<TFn>(
    (key, params) => translate(catalogs, locale, key, params),
    [catalogs, locale]
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  if (holdRender) return null;
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
