import { lazy, Suspense, useEffect } from 'react';

import { PageErrorBoundary } from '../components/PageErrorBoundary';
import { useT } from '../i18n';
import type { CrackerPanelProps } from '../components/CrackerPanel';
import { openMainAppAt } from './popoutMode';
import { Button } from '../components/ui/button';

const CrackerPanel = lazy(() =>
  import('../components/CrackerPanel').then((m) => ({ default: m.CrackerPanel }))
);

/**
 * The Channel Finder alone in its own window (`?popout=finder`). It keeps
 * searching while the main tab navigates, reloads or closes. The finder in the
 * main tab sees this window and does not start a second search.
 */
export function FinderPopoutShell({
  crackerProps,
}: {
  crackerProps: Omit<CrackerPanelProps, 'visible' | 'onRunningChange' | 'inPopout'>;
}) {
  const t = useT();
  useEffect(() => {
    document.title = t('cracker_popout_window_title');
  }, [t]);
  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
        <h1 className="text-sm font-semibold">{t('cracker_popout_window_title')}</h1>
        <Button
          variant="outline"
          size="xs"
          type="button"
          onClick={() => openMainAppAt('')}
          className="px-3 text-sm rounded border-border bg-muted font-normal"
        >
          {t('cracker_popout_main_app')}
        </Button>
      </header>
      <div className="min-h-0 flex-1">
        <PageErrorBoundary resetKey="cracker-popout">
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-muted-foreground">
                {t('common_loading_channel_finder')}
              </div>
            }
          >
            <CrackerPanel {...crackerProps} visible inPopout />
          </Suspense>
        </PageErrorBoundary>
      </div>
    </div>
  );
}
