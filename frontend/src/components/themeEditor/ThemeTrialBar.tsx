import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { useIsOwnSetting } from '../../hooks/useSharedSettings';
import { useT } from '../../i18n';
import type { MadeTheme } from '../../lib/themes/parseTheme';
import {
  endThemeTrial,
  keepThemeTrial,
  startThemeTrial,
  TRIAL_MS,
  useThemeTrial,
  type ThemeTrial,
} from '../../lib/themes/themeTrial';
import { Button } from '../ui/button';
import { FloatingPanel } from '../ui/floating-panel';
import { toast } from '../ui/sonner';

const SECONDS = TRIAL_MS / 1000;

/** Show an imported theme for a moment. Nobody said yes in time: offer it once more. */
export function useTryTheme(): (theme: MadeTheme) => void {
  const t = useT();
  return useCallback(
    (theme: MadeTheme) => {
      const start = () => startThemeTrial(theme, missed);
      const missed = () =>
        toast.info(t('theme_trial_missed', { name: theme.name }), {
          duration: 15_000,
          action: { label: t('theme_trial_again'), onClick: start },
        });
      start();
    },
    [t]
  );
}

/**
 * "Keep this theme?", with the seconds that are left. It has the fixed look of the
 * theme editor (`made-editor-panel`), so it can be read whatever the theme does.
 */
export function ThemeTrialBar() {
  const trial = useThemeTrial();
  return trial && <Bar trial={trial} />;
}

function Bar({ trial: { theme, endsAt } }: { trial: ThemeTrial }) {
  const t = useT();
  const id = useId();
  const own = useIsOwnSetting('theme');
  const back = useRef<HTMLButtonElement>(null);
  const [left, setLeft] = useState(SECONDS);

  useEffect(() => back.current?.focus(), [theme]);
  useEffect(
    () => () => {
      // The button that had the focus is gone: back to the list, unless the user went on.
      if (document.activeElement && document.activeElement !== document.body) return;
      document.querySelector<HTMLElement>('[data-made-themes]')?.focus({ preventScroll: true });
    },
    []
  );
  useEffect(() => {
    if (endsAt === null) return;
    const count = () => setLeft(Math.max(1, Math.ceil((endsAt - Date.now()) / 1000)));
    count();
    const ticks = setInterval(count, 250);
    return () => clearInterval(ticks);
  }, [endsAt]);

  const keep = async () => {
    try {
      const kept = await keepThemeTrial();
      if (!kept) return;
      const name = kept.saved.theme.name;
      if (kept.chosen) toast.success(t('theme_editor_saved', { name }));
      else toast.info(t('theme_trial_stored', { name }));
    } catch (error) {
      toast.error(t('theme_editor_save_failed'), {
        description: error instanceof Error ? error.message : t('error_unknown'),
      });
    }
  };

  return (
    <FloatingPanel
      title={t('theme_trial_title')}
      aria-describedby={id}
      className="made-editor-panel made-trial-bar"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          // Only this: what is open below stays open (see useDismiss).
          event.preventDefault();
          event.stopPropagation();
          endThemeTrial();
        }
        // The key that started the trial may still be down.
        if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
      }}
    >
      <p id={id} className="text-sm break-words">
        {endsAt === null
          ? t('theme_trial_storing', { name: theme.name })
          : t('theme_trial_seconds', { name: theme.name, count: left })}{' '}
        {!own && t('theme_trial_shared')}
      </p>
      <div className="flex justify-end gap-2 pt-3">
        <Button ref={back} variant="outline" size="sm" onClick={endThemeTrial}>
          {t('theme_trial_back')}
        </Button>
        <Button size="sm" disabled={endsAt === null} onClick={() => void keep()}>
          {t('theme_trial_keep')}
        </Button>
      </div>
    </FloatingPanel>
  );
}
