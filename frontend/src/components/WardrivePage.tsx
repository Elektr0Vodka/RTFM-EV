import { useState } from 'react';
import { Car } from 'lucide-react';
import { useT } from '../i18n';
import { PageBody, PageHeader, PageShell } from './ui/page';
import { PageTabs } from './ui/tabs';
import { WardriveDriversPanel, type ViewAsChoice } from './WardriveDriversPanel';
import { WardriveMapPage } from './WardriveMapPage';
import { WardriveReportsPage } from './WardriveReportsPage';

export type WardriveTab = 'map' | 'reports' | 'drivers';

const parseTab = (tab: string): WardriveTab =>
  tab === 'reports' || tab === 'drivers' ? tab : 'map';

/**
 * Tools > Wardrive (shown only when MESHCORE_WARDRIVE is on): the owner's
 * coverage map, the drives and reports, and the drivers (management, audit
 * log, view as), as three tabs. The tab is the conversation id, so it is in
 * the address (#wardrive, #wardrive/reports, #wardrive/drivers). Only the
 * open tab is mounted; "view as" outlives a tab switch.
 */
export function WardrivePage({ tab, onTab }: { tab: string; onTab: (tab: WardriveTab) => void }) {
  const t = useT();
  const current = parseTab(tab);
  const [viewAs, setViewAs] = useState<ViewAsChoice | null>(null);
  return (
    <PageShell>
      <PageHeader
        icon={Car}
        title={t('nav_wardrive')}
        tabs={
          <PageTabs
            value={current}
            onValueChange={onTab}
            aria-label={t('nav_wardrive')}
            items={[
              { value: 'map', label: t('wardrive_tab_map') },
              { value: 'reports', label: t('wardrive_tab_reports') },
              { value: 'drivers', label: t('wardrive_tab_drivers') },
            ]}
          />
        }
      />
      <PageBody padded={false} scroll={false}>
        {current === 'map' && <WardriveMapPage viewAs={viewAs} onViewAs={setViewAs} />}
        {current === 'reports' && <WardriveReportsPage />}
        {current === 'drivers' && (
          <div className="h-full overflow-y-auto">
            <WardriveDriversPanel
              onViewAs={(v) => {
                setViewAs(v);
                onTab('map');
              }}
            />
          </div>
        )}
      </PageBody>
    </PageShell>
  );
}
