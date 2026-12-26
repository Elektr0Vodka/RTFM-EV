// The editor is a file of its own. A tab that was open across an update asks for one
// that is gone; that must not take the app down.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { ThemeEditorHost } from '../components/themeEditor/ThemeEditorHost';
import { toast } from '../components/ui/sonner';
import { I18nProvider } from '../i18n/I18nProvider';
import { THEME_SCHEMA, type MadeTheme } from '../lib/themes/parseTheme';
import { getThemeDraft, openThemeEditor, resetThemeDraftForTests } from '../lib/themes/themeDraft';
import { appReload } from '../utils/appReload';
import { previewTheme } from '../utils/theme';

const editor = vi.hoisted(() => ({ gone: true }));
vi.mock('../components/themeEditor/ThemeEditor', () => ({
  get ThemeEditor() {
    if (editor.gone) throw new TypeError('Failed to fetch dynamically imported module');
    return () => <p>the editor</p>;
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  resetThemeDraftForTests();
  previewTheme(null);
  localStorage.clear();
});

it('leaves the app standing when the editor cannot be loaded, and can try again', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const failed = vi.spyOn(toast, 'error');
  const reload = vi.spyOn(appReload, 'now').mockImplementation(() => {});
  render(
    <I18nProvider>
      <ThemeEditorHost />
      <button>the app</button>
    </I18nProvider>
  );
  const start: MadeTheme = {
    format: THEME_SCHEMA.format,
    version: 1,
    name: 'Night',
    variants: { dark: { base: 'ios', colors: {} } },
  };
  const theme = { ...start, name: 'Changed' };
  act(() => openThemeEditor({ theme, start, tone: 'dark' }));
  expect(document.documentElement.dataset.theme).toBe('ios');

  await waitFor(() => expect(failed).toHaveBeenCalledTimes(1));
  expect(failed.mock.calls[0][0]).toBe('The theme editor could not be loaded');
  expect(screen.getByRole('button', { name: 'the app' })).toBeInTheDocument();
  // The page is as before, and the work waits.
  expect(document.documentElement.dataset.theme).toBeUndefined();
  expect(getThemeDraft()).toMatchObject({ open: false, draft: { theme } });
  const { action } = failed.mock.calls[0][1] as unknown as { action: { onClick: () => void } };
  action.onClick();
  expect(reload).toHaveBeenCalled();

  editor.gone = false;
  act(() => openThemeEditor());
  expect(await screen.findByText('the editor')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'the app' }));
  expect(failed).toHaveBeenCalledTimes(1);
});
