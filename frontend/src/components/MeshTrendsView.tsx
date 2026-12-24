import { useState } from 'react';

import type { Contact } from '../types';
import { useT } from '../i18n';
import { PacketFeedStatsPanel } from './PacketFeedStatsPanel';
import { MeshTrendsHistoricalPanel } from './MeshTrendsHistoricalPanel';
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

/**
 * Mesh Health > Trends (once the Mesh Trends page): this session's live
 * traffic, or the stored history. Fills the page body and scrolls itself.
 */
export function MeshTrendsPanel({
  contacts,
  onOpenNode,
}: {
  contacts: Contact[];
  onOpenNode?: (publicKey: string, name: string | null) => void;
}) {
  const t = useT();
  const [tab, setTab] = useState<MeshTrendsTab>(loadStoredTab);

  const selectTab = (next: MeshTrendsTab) => {
    setTab(next);
    saveStoredTab(next);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 px-4 pt-3">
        <PageTabs
          value={tab}
          onValueChange={selectTab}
          aria-label={t('mesh_health_tab_trends')}
          items={[
            { value: 'live', label: t('mesh_trends_tab_live') },
            { value: 'historical', label: t('mesh_trends_tab_historical') },
          ]}
        />
      </div>
      <div className="min-h-0 flex-1">
        {tab === 'live' ? (
          <PacketFeedStatsPanel contacts={contacts} />
        ) : (
          <MeshTrendsHistoricalPanel
            className="h-full overflow-y-auto p-4"
            onOpenNode={onOpenNode}
          />
        )}
      </div>
    </div>
  );
}
