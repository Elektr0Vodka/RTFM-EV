import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import { I18nProvider, useT, useLocale } from '../i18n';
import { catalogLoaders, loadCatalog, resetLoadedCatalogsForTests } from '../i18n/catalogs';

const toastError = vi.hoisted(() => vi.fn());
vi.mock('../components/ui/sonner', () => ({ toast: { error: toastError } }));

function Probe() {
  const t = useT();
  const { locale, setLocale } = useLocale();
  return (
    <div>
      <span data-testid="loc">{locale}</span>
      <span data-testid="txt">{t('settings_language')}</span>
      <button onClick={() => setLocale('nl')}>nl</button>
      <button onClick={() => setLocale('de')}>de</button>
    </div>
  );
}

describe('I18nProvider', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to English and switches + persists', () => {
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>
    );
    expect(screen.getByTestId('loc').textContent).toBe('en');
    expect(screen.getByTestId('txt').textContent).toBe('Language');
    act(() => screen.getByText('nl').click());
    expect(screen.getByTestId('loc').textContent).toBe('nl');
    expect(screen.getByTestId('txt').textContent).toBe('Taal');
    expect(localStorage.getItem('locale')).toBe('nl');
    expect(document.documentElement.lang).toBe('nl');
  });
});

// Dutch and German are separate chunks in the app; these tests start without them.
describe('I18nProvider with catalogs loaded on demand', () => {
  beforeEach(() => {
    localStorage.clear();
    resetLoadedCatalogsForTests();
    toastError.mockReset();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    // Leave the suite as setup.ts left it.
    await Promise.all([loadCatalog('nl'), loadCatalog('de')]);
  });

  it('holds the first render until the saved language is in, never showing English', async () => {
    localStorage.setItem('locale', 'nl');
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>
    );
    // Nothing yet: not the English text.
    expect(screen.queryByTestId('txt')).toBeNull();
    expect(await screen.findByText('Taal')).toBeInTheDocument();
    expect(screen.getByTestId('loc').textContent).toBe('nl');
  });

  it('starts in English when the saved language fails to load, and keeps the saved choice', async () => {
    localStorage.setItem('locale', 'de');
    vi.spyOn(catalogLoaders, 'de').mockRejectedValue(new Error('chunk gone'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>
    );
    expect(await screen.findByText('Language')).toBeInTheDocument();
    expect(screen.getByTestId('loc').textContent).toBe('en');
    expect(localStorage.getItem('locale')).toBe('de');
  });

  it('switches at runtime once the chunk is loaded', async () => {
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>
    );
    act(() => screen.getByText('de').click());
    expect(await screen.findByText('Sprache')).toBeInTheDocument();
    // Storage and <html lang> follow in an effect, which can land a tick later.
    await waitFor(() => expect(document.documentElement.lang).toBe('de'));
    expect(localStorage.getItem('locale')).toBe('de');
  });

  it('keeps the current language and says so when a switch fails, then retries', async () => {
    const loader = vi.spyOn(catalogLoaders, 'nl').mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>
    );
    act(() => screen.getByText('nl').click());
    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('loc').textContent).toBe('en');
    expect(screen.getByTestId('txt').textContent).toBe('Language');
    expect(localStorage.getItem('locale')).toBeNull();

    // A second pick loads it (the failure was not cached).
    act(() => screen.getByText('nl').click());
    expect(await screen.findByText('Taal')).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
