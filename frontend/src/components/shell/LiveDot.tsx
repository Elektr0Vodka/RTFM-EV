import { useEffect, useState } from 'react';

import { useT } from '../../i18n';
import { getRawPacketStatsSession } from '../../stores/rawPacketStore';
import { buildRawPacketRateSummary } from '../../utils/rawPacketStats';
import { setVisibleInterval } from '../../utils/visibleInterval';
import { cn } from '@/lib/utils';

const REFRESH_MS = 2000;
const WINDOW = '5m' as const;

/**
 * The live dot of the Atlas phone bar: filled while the radio hears packets
 * (any in the last five minutes), an open ring otherwise. What the packet graph
 * says in the wider top bar; read on a timer for the same reason.
 */
export function LiveDot({ className }: { className?: string }) {
  const t = useT();
  const [, setTick] = useState(0);
  // Paused in a hidden tab: nothing to draw there.
  useEffect(() => setVisibleInterval(() => setTick((n) => n + 1), REFRESH_MS), []);

  const { packetCount, packetsPerMinute } = buildRawPacketRateSummary(
    getRawPacketStatsSession(),
    WINDOW
  );
  const live = packetCount > 0;
  return (
    <span
      role="img"
      aria-label={t('nav_live_packets_aria', { rate: Math.round(packetsPerMinute) })}
      title={t('nav_live_packets_title', { count: packetCount })}
      data-live={live}
      className={cn('atlas-live-dot h-2 w-2 shrink-0 rounded-full', className)}
    />
  );
}
