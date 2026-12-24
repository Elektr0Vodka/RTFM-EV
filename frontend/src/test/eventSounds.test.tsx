import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useBatterySound } from '../hooks/useBatterySound';
import { PACKET_TICK_GAP_MS, usePacketTick } from '../hooks/usePacketTick';
import { emitNodeWatchEvent } from '../utils/nodeWatchEvents';
import { registerFeedAudio } from '../utils/signalAudioActivity';
import { recordRawPacket, resetRawPacketStore } from '../stores/rawPacketStore';
import type { NodeWatchEventPayload, RawPacket } from '../types';

const nodeEvent = (over: {
  phase?: 'fired' | 'cleared';
  kind?: string;
  notify?: boolean;
}): NodeWatchEventPayload =>
  ({
    phase: over.phase ?? 'fired',
    notify: over.notify ?? true,
    event: { kind: over.kind ?? 'battery', public_key: 'aa' },
  }) as NodeWatchEventPayload;

describe('useBatterySound', () => {
  beforeEach(() => localStorage.clear());

  function setup(enabled = true, ownBatteryMv: number | null = 4100) {
    const play = vi.fn();
    const view = renderHook(
      (props: { ownBatteryMv: number | null; enabled: boolean }) =>
        useBatterySound({ ...props, play }),
      { initialProps: { ownBatteryMv, enabled } }
    );
    const read = (mv: number) => view.rerender({ ownBatteryMv: mv, enabled });
    return { play, read, view };
  }

  it('plays once when the own radio drops low, and again only after it recovered', () => {
    const { play, read } = setup();
    read(3300); // 10 %
    read(3290);
    expect(play).toHaveBeenCalledTimes(1);
    read(3440); // 22 %, not clear of the 20 % level by enough
    read(3300);
    expect(play).toHaveBeenCalledTimes(1);
    read(3900);
    read(3300);
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('does not repeat after a reload while still low', () => {
    setup(true, 3300).view.unmount();
    const { play } = setup(true, 3300);
    expect(play).not.toHaveBeenCalled();
  });

  it('is silent when switched off and ignores a missing reading', () => {
    const off = setup(false, 3300);
    expect(off.play).not.toHaveBeenCalled();
    localStorage.clear();
    expect(setup(true, 0).play).not.toHaveBeenCalled();
  });

  it('plays for a watched node battery alert only', () => {
    const { play } = setup();
    act(() => {
      emitNodeWatchEvent(nodeEvent({ kind: 'silent' }));
      emitNodeWatchEvent(nodeEvent({ phase: 'cleared' }));
      emitNodeWatchEvent(nodeEvent({ notify: false }));
      emitNodeWatchEvent(null);
    });
    expect(play).not.toHaveBeenCalled();
    act(() => emitNodeWatchEvent(nodeEvent({})));
    expect(play).toHaveBeenCalledTimes(1);
  });
});

describe('usePacketTick', () => {
  let id = 0;
  const packet = () =>
    ({
      id: ++id,
      observation_id: id,
      timestamp: 1,
      data: 'AA',
      payload_type: 'ADVERT',
      snr: 1,
      rssi: -90,
      decrypted: false,
      decrypted_info: null,
    }) as unknown as RawPacket;

  beforeEach(() => resetRawPacketStore());

  function setup(enabled = true) {
    const play = vi.fn();
    let clock = 0;
    renderHook(() => usePacketTick({ enabled, play, now: () => clock }));
    const hear = (atMs: number) => {
      clock = atMs;
      act(() => recordRawPacket(packet()));
    };
    return { play, hear };
  }

  it('ticks for new packets at most four times a second', () => {
    const { play, hear } = setup();
    hear(0); // takes its place; nothing heard before it
    for (let at = 1000; at < 2000; at += 50) hear(at);
    expect(PACKET_TICK_GAP_MS).toBe(250);
    expect(play).toHaveBeenCalledTimes(4);
  });

  it('stays silent when switched off', () => {
    const { play, hear } = setup(false);
    hear(0);
    hear(1000);
    expect(play).not.toHaveBeenCalled();
  });

  it('stays silent while the live feed sound plays', () => {
    const { play, hear } = setup();
    hear(0);
    const release = registerFeedAudio();
    hear(1000);
    expect(play).not.toHaveBeenCalled();
    release();
    hear(2000);
    expect(play).toHaveBeenCalledTimes(1);
  });
});
