import { lazy, Suspense, useEffect, useRef } from 'react';
import { Logs } from 'lucide-react';

import type { AnalyzerSite, AppSettingsUpdate, Channel, Contact } from '../types';
import { useT } from '../i18n';
import { packetsTab, type PacketsTab } from '../navigation/pageTabs';
import { usePacketSource } from './lanPackets/usePacketSource';
import { OwnRadioOnly } from './viewpoint/OwnRadioOnly';
import { RawPacketFeedView } from './RawPacketFeedView';
import { PageBody, PageHeader, PageShell } from './ui/page';
import { PaneSkeleton } from './ui/skeleton';
import { PageTabs } from './ui/tabs';

// The feed loads with the app; History and Analyze load on first open.
const PacketHistoryView = lazy(() =>
  import('./PacketHistoryView').then((m) => ({ default: m.PacketHistoryView }))
);
const AnalyzePacketView = lazy(() =>
  import('./AnalyzePacketView').then((m) => ({ default: m.AnalyzePacketView }))
);

interface PacketsPageProps {
  /** The conversation id: `feed`, `history` or `analyze` (anything else is the feed). */
  tab: string;
  onTab: (tab: PacketsTab) => void;
  channels: Channel[];
  contacts: Contact[];
  analyzerSites?: AnalyzerSite[];
  packetFeedSort?: 'oldest' | 'newest';
  packetHistorySort?: 'oldest' | 'newest';
  packetGroupByContent?: boolean;
  onSaveAppSettings?: (update: AppSettingsUpdate) => Promise<void> | void;
}

/**
 * Packets: the live feed, the stored history and the packet analyzer as tabs.
 * The tab is the conversation id, so it is in the address (#packets,
 * #packets/history, #packets/analyze). Only the open tab is mounted, as when
 * these were three pages; the live packets stay in `rawPacketStore`, so the
 * feed shows the same packets after a tab switch.
 */
export function PacketsPage({
  tab,
  onTab,
  channels,
  contacts,
  analyzerSites,
  packetFeedSort,
  packetHistorySort,
  packetGroupByContent,
  onSaveAppSettings,
}: PacketsPageProps) {
  const t = useT();
  const current = packetsTab(tab);
  const packetSource = usePacketSource();
  // Each tab's view brings its own header, so the strip is a new element after
  // a switch: move focus to the new active tab when it was on the strip, so
  // arrow keys keep working.
  const refocus = useRef(false);
  const selectTab = (next: PacketsTab) => {
    refocus.current = document.activeElement?.closest('[data-slot="page-tabs"]') != null;
    onTab(next);
  };
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    document
      .querySelector<HTMLElement>('[data-testid="packets-tabs"] [data-state="active"]')
      ?.focus();
  }, [current]);
  const tabs = (
    <PageTabs
      value={current}
      onValueChange={selectTab}
      aria-label={t('nav_packets')}
      data-testid="packets-tabs"
      items={[
        { value: 'feed', label: t('packets_tab_feed') },
        { value: 'history', label: t('packets_tab_history') },
        { value: 'analyze', label: t('packets_tab_analyze') },
      ]}
    />
  );

  if (current === 'history') {
    return (
      <Suspense fallback={<PaneSkeleton label={t('common_loading_packet_history')} />}>
        <PacketHistoryView
          tabs={tabs}
          {...packetSource}
          contacts={contacts}
          channels={channels}
          packetHistorySort={packetHistorySort}
          packetGroupByContent={packetGroupByContent}
          onSaveAppSettings={onSaveAppSettings}
        />
      </Suspense>
    );
  }
  if (current === 'analyze' && packetSource.viewOnly) {
    // It copies a packet and looks it up on outside sites.
    return (
      <PageShell>
        <PageHeader icon={Logs} title={t('nav_packets')} tabs={tabs} />
        <PageBody className="flex flex-col">
          <OwnRadioOnly>{null}</OwnRadioOnly>
        </PageBody>
      </PageShell>
    );
  }
  if (current === 'analyze') {
    return (
      <Suspense fallback={<PaneSkeleton label={t('common_loading_analyze_packet')} />}>
        <AnalyzePacketView tabs={tabs} channels={channels} />
      </Suspense>
    );
  }
  return (
    <RawPacketFeedView
      tabs={tabs}
      {...packetSource}
      channels={channels}
      contacts={contacts}
      analyzerSites={analyzerSites}
      packetFeedSort={packetFeedSort}
      packetGroupByContent={packetGroupByContent}
      onSaveAppSettings={onSaveAppSettings}
    />
  );
}
