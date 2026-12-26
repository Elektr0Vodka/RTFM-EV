import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ThemeSelector } from '../components/settings/ThemeSelector';
import { ThemeSettingsDialog } from '../components/shell/ThemeSettingsDialog';
import { I18nProvider } from '../i18n/I18nProvider';

describe('theme dialog accessibility section', () => {
  it('offers the colourblind mode and reading font in the quick theme dialog', () => {
    render(
      <I18nProvider>
        <ThemeSettingsDialog open onOpenChange={() => {}} />
      </I18nProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Accessibility' }));
    expect(screen.getByLabelText('Colorblind mode')).toBeInTheDocument();
    expect(screen.getByLabelText('Reading font')).toBeInTheDocument();
    // Compact: the dialog's section header is the only 'Accessibility' title.
    expect(screen.queryByRole('heading', { name: 'Accessibility' })).not.toBeInTheDocument();
    expect(screen.getAllByText('Accessibility')).toHaveLength(1);
  });
});

describe('theme grid', () => {
  // The quick dialog is narrow on a wide window, so the columns must follow the
  // room there is, not the window width, and a long name must be able to wrap.
  it('fits its columns to its own width and never forces a name onto one line', () => {
    render(
      <I18nProvider>
        <ThemeSelector />
      </I18nProvider>
    );
    const name = screen.getByText('OS Light/Dark Mode');
    const swatch = name.previousElementSibling as HTMLElement;
    const grid = name.closest('fieldset')!;
    expect(swatch.className).toContain('shrink-0');
    expect(name.className).toContain('min-w-0');
    expect(name.className).toContain('break-words');
    expect(name.className).not.toContain('whitespace-nowrap');
    expect(grid.className).toContain('repeat(auto-fill,');
    expect(grid.className).not.toContain('grid-cols-4');
  });
});
