import type { ReactNode } from 'react';
import { Logs, ScanSearch } from 'lucide-react';
import type { Channel } from '../types';
import { useT } from '../i18n';
import { RawPacketPasteInspector } from './RawPacketDetailModal';
import { PageBody, PageHeader, PageShell } from './ui/page';

// The paste-a-hex inspector that used to be a button in the raw packet feed;
// the Analyze tab of the Packets page (`tabs` is that page's tab strip).
export function AnalyzePacketView({ channels, tabs }: { channels: Channel[]; tabs?: ReactNode }) {
  const t = useT();
  return (
    <PageShell>
      <PageHeader
        icon={tabs ? Logs : ScanSearch}
        title={t(tabs ? 'nav_packets' : 'nav_analyze_packet')}
        subtitle={t('packet_analyze_description')}
        subtitleHiddenOnMobile
        tabs={tabs}
      />
      <PageBody padded={false} className="flex flex-col">
        <RawPacketPasteInspector channels={channels} />
      </PageBody>
    </PageShell>
  );
}
