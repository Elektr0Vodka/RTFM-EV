import { Eye, Route } from 'lucide-react';

import type { Contact } from '../types';
import { useT } from '../i18n';
import { NodeWatchSettings } from './nodeWatch/NodeWatchSettings';
import { Button } from './ui/button';
import { PageBody, PageHeader, PageShell } from './ui/page';

/**
 * Monitor > Watches: the home of Node watch (watched nodes, their rules, recent
 * alerts, push), with a way to Route watch, which stays a Mesh Health tab
 * because its push alerts open #mesh-health. Passive: nothing here transmits.
 */
export function WatchesView({
  contacts,
  onOpenContactInfo,
  onOpenRouteWatch,
}: {
  contacts: Contact[];
  onOpenContactInfo: (publicKey: string, name: string) => void;
  onOpenRouteWatch: () => void;
}) {
  const t = useT();
  return (
    <PageShell>
      <PageHeader
        icon={Eye}
        title={t('nav_watches')}
        subtitle={t('watches_subtitle')}
        subtitleHiddenOnMobile
      />
      <PageBody>
        <div data-slot="watches-page" className="max-w-3xl space-y-6">
          <NodeWatchSettings contacts={contacts} onOpenContactInfo={onOpenContactInfo} />
          <section className="space-y-2" data-testid="watches-route-watch">
            <div className="text-tiny font-medium uppercase tracking-wider text-muted-foreground">
              {t('mesh_health_tab_route_watch')}
            </div>
            <p className="text-compact text-muted-foreground">{t('watches_route_intro')}</p>
            <Button type="button" variant="outline" size="sm" onClick={onOpenRouteWatch}>
              <Route className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              {t('watches_route_open')}
            </Button>
          </section>
        </div>
      </PageBody>
    </PageShell>
  );
}
