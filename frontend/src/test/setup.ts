import '@testing-library/jest-dom';
import { configure } from '@testing-library/react';
import { loadCatalog } from '../i18n/catalogs';

// Waits (waitFor, findBy*) get 5 s, not Testing Library's 1 s. A wait on an
// asynchronous render (a lazy component, a fetched list) settles within a few
// hundred ms on an idle machine, but inside the full parallel suite, or with
// the machine busy elsewhere, the same waits were measured past 1 s and failed
// tests that pass on their own. No test relies on a wait timing out, so the
// only cost is that a wait that really fails takes 5 s to say so.
configure({ asyncUtilTimeout: 5000 });

// The app loads Dutch and German on demand (src/i18n/catalogs.ts). Tests render
// I18nProvider with a saved language, or switch it, and read the text at once,
// as the app does once a catalog is in; load both up front so that holds.
// i18nProvider.test.tsx covers the on-demand path itself.
await Promise.all([loadCatalog('nl'), loadCatalog('de')]);

class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver = ResizeObserver;

// Several components call matchMedia at import time for responsive detection.
// Use a configurable descriptor so individual tests can override the stub.
if (typeof globalThis.matchMedia === 'undefined') {
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}
