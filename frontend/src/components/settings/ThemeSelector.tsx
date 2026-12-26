import { useEffect, useState } from 'react';
import { THEMES, THEME_CHANGE_EVENT, getSavedTheme, applyTheme } from '../../utils/theme';
import { useT } from '../../i18n';
import { ThisDeviceOnly } from './ThisDeviceOnly';

/** 3x2 grid of colored dots previewing a theme's palette. */
export function ThemeSwatch({ colors }: { colors: readonly string[] }) {
  return (
    <div className="grid shrink-0 grid-cols-3 gap-[3px]" aria-hidden="true">
      {colors.map((c, i) => (
        <div
          key={i}
          className="w-3 h-3 rounded-full ring-1 ring-border/40"
          style={{ backgroundColor: c }}
        />
      ))}
    </div>
  );
}

export function ThemeSelector() {
  const t = useT();
  const [current, setCurrent] = useState(getSavedTheme);

  // Also changes elsewhere: another browser, or following the shared theme again.
  useEffect(() => {
    const sync = () => setCurrent(getSavedTheme());
    window.addEventListener(THEME_CHANGE_EVENT, sync);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, sync);
  }, []);

  const handleChange = (themeId: string) => {
    setCurrent(themeId);
    applyTheme(themeId);
  };

  return (
    <>
      <div className="flex justify-end">
        <ThisDeviceOnly setting="theme" />
      </div>
      {/* From md up: at most four columns, fewer when there is no room for them.
          The room is that of the grid, not the window: the quick theme dialog is
          narrow on any screen. */}
      <fieldset className="flex flex-wrap gap-2 md:grid md:grid-cols-[repeat(auto-fill,minmax(max(9.5rem,calc((100%_-_1.5rem)/4)),1fr))]">
        <legend className="sr-only">{t('settings_theme_legend')}</legend>
        {THEMES.map((theme) => (
          <label
            key={theme.id}
            className={
              'flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer border transition-colors focus-within:ring-2 focus-within:ring-ring md:w-full ' +
              (current === theme.id
                ? 'border-primary bg-primary/5'
                : 'border-transparent hover:bg-accent/50')
            }
          >
            <input
              type="radio"
              name="theme"
              value={theme.id}
              checked={current === theme.id}
              onChange={() => handleChange(theme.id)}
              className="sr-only"
            />
            <ThemeSwatch colors={theme.swatches} />
            <span className="min-w-0 text-xs break-words">{theme.name}</span>
          </label>
        ))}
      </fieldset>
    </>
  );
}
