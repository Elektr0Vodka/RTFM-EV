import { useMemo, useState } from 'react';

import { useViewpoint } from '../../stores/viewpointStore';
import type { PacketSource } from '../../utils/lanPackets';

export interface PacketSourceChoice {
  source: PacketSource;
  /** The page's own select; without it the viewpoint decides. */
  onSource?: (source: PacketSource) => void;
  /** Only packets these observers reported; undefined for all of them. */
  observers?: string[];
  /** Another viewpoint than our own radio: nothing on the page may be taken along. */
  viewOnly: boolean;
}

/**
 * Whose packets the Packets page shows. With viewpoints on that is the viewpoint;
 * otherwise the page has a select, and always opens at our own radio.
 */
export function usePacketSource(): PacketSourceChoice {
  const [chosen, setChosen] = useState<PacketSource>('radio');
  const { available, isOwn, ownRadio, shown } = useViewpoint();
  return useMemo(() => {
    if (!available) return { source: chosen, onSource: setChosen, viewOnly: false };
    if (isOwn || shown.length === 0) return { source: 'radio', viewOnly: !isOwn };
    return {
      source: ownRadio ? 'both' : 'lan',
      observers: shown.map((observer) => observer.public_key),
      viewOnly: true,
    };
  }, [available, chosen, isOwn, ownRadio, shown]);
}
