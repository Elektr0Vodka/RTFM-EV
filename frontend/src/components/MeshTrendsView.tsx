import { useState } from 'react';

import type { Contact } from '../types';
import { TrendingUp } from 'lucide-react';
import { useT } from '../i18n';
import { PacketFeedStatsPanel } from './PacketFeedStatsPanel';
import { MeshTrendsHistoricalPanel } from './MeshTrendsHistoricalPanel';
import { PageBody, PageHeader, PageShell } from './ui/page';
import { PageTabs } from './ui/tabs';

type MeshTrendsTab = 'live' | 'historical';

const TAB_STORAGE_KEY = 'rtfm-mesh-trends-tab';

function loadStoredTab(): MeshTrendsTab {
  try {
    return localStorage.getItem(TAB_STORAGE_KEY) === 'live' ? 'live' : 'historical';
  } catch {
    return 'historical';
  }
}

function saveStoredTab(tab: MeshTrendsTab): void {
  try {
    localStorage.setItem(TAB_STORAGE_KEY, tab);
  } catch {
    // Ignore storage write failures (private mode, disabled storage).
  }
}

export function MeshTrendsView({ contacts }: { contacts: Contact[] }) {
  const t = useT();
  const [tab, setTab] = useState<MeshTrendsTab>(loadStoredTab);

  const selectTab = (next: MeshTrendsTab) => {
    setTab(next);
    saveStoredTab(next);
  };

  return (
    <PageShell>
      <PageHeader
        icon={TrendingUp}
        title={t('nav_mesh_trends')}
        tabs={
          <PageTabs
            value={tab}
            onValueChange={selectTab}
            aria-label={t('nav_mesh_trends')}
            items={[
              { value: 'live', label: t('mesh_trends_tab_live') },
              { value: 'historical', label: t('mesh_trends_tab_historical') },
            ]}
          />
        }
      />

      <PageBody padded={false} scroll={false}>
        {tab === 'live' ? (
          <PacketFeedStatsPanel contacts={contacts} />
        ) : (
          <MeshTrendsHistoricalPanel className="h-full overflow-y-auto p-4" />
        )}
      </PageBody>
    </PageShell>
  );
}
