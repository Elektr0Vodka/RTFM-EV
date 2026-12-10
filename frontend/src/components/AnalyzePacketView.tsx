import { ScanSearch } from 'lucide-react';
import type { Channel } from '../types';
import { useT } from '../i18n';
import { RawPacketPasteInspector } from './RawPacketDetailModal';
import { PageBody, PageHeader, PageShell } from './ui/page';

// Standalone Tools view wrapping the paste-a-hex inspector that used to be a
// button in the raw packet feed.
export function AnalyzePacketView({ channels }: { channels: Channel[] }) {
  const t = useT();
  return (
    <PageShell>
      <PageHeader
        icon={ScanSearch}
        title={t('chat_analyze_packet_title')}
        subtitle={t('packet_analyze_description')}
        subtitleHiddenOnMobile
      />
      <PageBody padded={false} className="flex flex-col">
        <RawPacketPasteInspector channels={channels} />
      </PageBody>
    </PageShell>
  );
}
