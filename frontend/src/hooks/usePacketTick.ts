import { useEffect, useRef } from 'react';
import { getSoundscapeState } from '../soundscape/controller';
import { getRawPackets, subscribeRawPackets } from '../stores/rawPacketStore';
import { isFeedAudioActive } from '../utils/signalAudioActivity';
import { selectPacketsToPlay } from '../utils/signalAudioFeed';

/** At most four ticks per second. */
export const PACKET_TICK_GAP_MS = 250;

interface UsePacketTickArgs {
  enabled: boolean;
  play: () => void;
  now?: () => number;
}

/**
 * The "packet tick" sound: one per packet heard, rate limited. Silent while the
 * live feed sound or the soundscape plays, which already sound every packet.
 */
export function usePacketTick({ enabled, play, now = () => Date.now() }: UsePacketTickArgs): void {
  const latest = useRef({ play, now });
  latest.current = { play, now };

  useEffect(() => {
    if (!enabled) return;
    let lastKey = selectPacketsToPlay(getRawPackets(), null).nextKey;
    let lastTick = -Infinity;
    return subscribeRawPackets(() => {
      const selection = selectPacketsToPlay(getRawPackets(), lastKey);
      lastKey = selection.nextKey;
      if (selection.toPlay.length === 0) return;
      if (isFeedAudioActive() || getSoundscapeState().on) return;
      const at = latest.current.now();
      if (at - lastTick < PACKET_TICK_GAP_MS) return;
      lastTick = at;
      latest.current.play();
    });
  }, [enabled]);
}
