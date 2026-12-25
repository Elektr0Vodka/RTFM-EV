import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DistressEvent, DistressEventPayload } from '../types';

const mockGetDistressEvents = vi.fn<(...args: unknown[]) => Promise<DistressEvent[]>>();
const mockAcknowledge = vi.fn<(id: number) => Promise<{ acknowledged: number[] }>>();
const mockAcknowledgeAll = vi.fn<() => Promise<{ acknowledged: number[] }>>();
const sirenPlay = vi.fn();
const sirenStop = vi.fn();

vi.mock('../api', () => ({
  api: {
    getDistressEvents: (...args: unknown[]) => mockGetDistressEvents(...args),
    acknowledgeDistress: (id: number) => mockAcknowledge(id),
    acknowledgeAllDistress: () => mockAcknowledgeAll(),
  },
}));

vi.mock('../lib/distressSiren', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/distressSiren')>();
  return {
    ...actual,
    sharedSiren: () => ({ play: sirenPlay, stop: sirenStop, unlock: vi.fn() }),
  };
});

import { describeBuddyEvent } from '../buddy/buddyCatalog';
import { DistressBadge } from '../components/DistressBadge';
import { DistressBanner } from '../components/DistressBanner';
import { getDistressSirenPrefs, setDistressSirenPrefs } from '../lib/distressSiren';
import {
  getDistressEvents,
  markDistressAcknowledged,
  mergeDistressEvents,
  recordDistressEvent,
  resetDistressStore,
  subscribeDistressAlarms,
} from '../stores/distressStore';
import { distressHeadline } from '../utils/distressLabels';
import { parseWsEvent } from '../wsEvents';

function alert(overrides: Partial<DistressEvent> = {}): DistressEvent {
  return {
    id: 1,
    message_id: 10,
    msg_type: 'CHAN',
    conversation_key: 'AB'.repeat(16),
    conversation_name: 'Public',
    sender_key: null,
    sender_name: 'Alice',
    kind: 'mecp',
    severity: 0,
    codes: ['M01', 'P02'],
    drill: false,
    alarm: true,
    throttled: false,
    lat: 52.1,
    lon: 5.1,
    battery: null,
    text: 'MECP/0/M01 P02 52.1,5.1',
    received_at: 1_700_000_000,
    acknowledged_at: null,
    ...overrides,
  };
}

function payload(overrides: Partial<DistressEvent> = {}, notify = true): DistressEventPayload {
  return { ...alert(overrides), notify };
}

beforeEach(() => {
  resetDistressStore();
  localStorage.clear();
  mockGetDistressEvents.mockReset().mockResolvedValue([]);
  mockAcknowledge.mockReset();
  mockAcknowledgeAll.mockReset();
  sirenPlay.mockReset();
  sirenStop.mockReset();
});

afterEach(() => {
  resetDistressStore();
});

describe('distress store', () => {
  it('notifies alarm listeners once per new alert that should sound', () => {
    const heard = vi.fn();
    const unsubscribe = subscribeDistressAlarms(heard);
    recordDistressEvent(payload({ id: 1 }));
    recordDistressEvent(payload({ id: 1 }));
    recordDistressEvent(payload({ id: 2, throttled: true }, false));
    unsubscribe();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(getDistressEvents().map((e) => e.id)).toEqual([2, 1]);
  });

  it('acknowledging removes alerts from the open list', () => {
    mergeDistressEvents([alert({ id: 1 }), alert({ id: 2, received_at: 1_700_000_100 })]);
    markDistressAcknowledged([2], 1_700_000_200);
    const events = getDistressEvents();
    expect(events.find((e) => e.id === 2)?.acknowledged_at).toBe(1_700_000_200);
    expect(events.find((e) => e.id === 1)?.acknowledged_at).toBeNull();
  });

  it('parses the distress WS events', () => {
    const event = parseWsEvent(JSON.stringify({ type: 'distress', data: payload() }));
    expect(event.type).toBe('distress');
    const ack = parseWsEvent(JSON.stringify({ type: 'distress_ack', data: { ids: [1] } }));
    expect(ack.type).toBe('distress_ack');
  });
});

describe('DistressBanner', () => {
  it('shows the open alarm, plays the siren for a new one and acknowledges it', async () => {
    const onOpenMessage = vi.fn();
    const onShowOnMap = vi.fn();
    render(<DistressBanner onOpenMessage={onOpenMessage} onShowOnMap={onShowOnMap} />);
    expect(screen.queryByTestId('distress-banner')).toBeNull();
    await waitFor(() => expect(mockGetDistressEvents).toHaveBeenCalledWith(false, 500));

    act(() => recordDistressEvent(payload()));
    const banner = await screen.findByTestId('distress-banner');
    expect(banner.textContent).toContain('MAYDAY');
    expect(banner.textContent).toContain('M01 P02');
    expect(banner.textContent).toContain('Alice');
    expect(sirenPlay).toHaveBeenCalledWith(80);

    fireEvent.click(screen.getByRole('button', { name: /Open message/ }));
    expect(onOpenMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    fireEvent.click(screen.getByRole('button', { name: /Show on map/ }));
    expect(onShowOnMap).toHaveBeenCalledWith(52.1, 5.1, 'MAYDAY Alice');

    mockAcknowledge.mockResolvedValue({ acknowledged: [1] });
    fireEvent.click(screen.getByRole('button', { name: /^Acknowledge$/ }));
    await waitFor(() => expect(screen.queryByTestId('distress-banner')).toBeNull());
    expect(mockAcknowledge).toHaveBeenCalledWith(1);
  });

  it('stays silent when the siren is off, and for throttled or drill alerts', async () => {
    setDistressSirenPrefs({ enabled: false, volume: 50 });
    render(<DistressBanner onOpenMessage={vi.fn()} onShowOnMap={vi.fn()} />);
    act(() => recordDistressEvent(payload({ id: 1 })));
    expect(sirenPlay).not.toHaveBeenCalled();

    setDistressSirenPrefs({ enabled: true, volume: 50 });
    act(() => recordDistressEvent(payload({ id: 2, throttled: true }, false)));
    act(() => recordDistressEvent(payload({ id: 3, drill: true, alarm: false }, false)));
    expect(sirenPlay).not.toHaveBeenCalled();
    // The throttled one still waits in the banner; the drill does not.
    await screen.findByTestId('distress-banner');
    expect(screen.getByRole('button', { name: /Acknowledge all \(2\)/ })).toBeTruthy();
  });

  it('loads open alerts that arrived while no tab was open', async () => {
    mockGetDistressEvents.mockResolvedValue([
      alert({ kind: 'fieldmesh', severity: null, codes: [] }),
    ]);
    render(<DistressBanner onOpenMessage={vi.fn()} onShowOnMap={vi.fn()} />);
    const banner = await screen.findByTestId('distress-banner');
    expect(banner.textContent).toContain('SOS');
    expect(sirenPlay).not.toHaveBeenCalled();
  });
});

describe('DistressBanner, alarms held without siren', () => {
  it('lists them and keeps the newest alarm that sounded in front', async () => {
    mockGetDistressEvents.mockResolvedValue([
      alert({ id: 3, throttled: true, sender_name: 'Carol', received_at: 3000 }),
      alert({ id: 2, throttled: true, sender_name: 'Bob', received_at: 2000 }),
      alert({ id: 1, sender_name: 'Alice', received_at: 1000 }),
    ]);
    render(<DistressBanner onOpenMessage={vi.fn()} onShowOnMap={vi.fn()} />);

    const held = await screen.findByTestId('distress-held');
    expect(held).toHaveTextContent('Kept without siren or push: 2.');
    expect(held).toHaveTextContent('Carol');
    expect(held).toHaveTextContent('Bob');
    expect(held).not.toHaveTextContent('Alice');
    // The headline is the alarm that sounded, not the newer held ones.
    expect(screen.getByTestId('distress-banner')).toHaveTextContent('Alice');
    expect(screen.queryByTestId('distress-held-mark')).toBeNull();
  });

  it('marks the headline when every open alarm was held', async () => {
    mockGetDistressEvents.mockResolvedValue([
      alert({ id: 3, throttled: true, sender_name: 'Carol', received_at: 3000 }),
      alert({ id: 2, throttled: true, sender_name: 'Bob', received_at: 2000 }),
    ]);
    render(<DistressBanner onOpenMessage={vi.fn()} onShowOnMap={vi.fn()} />);

    expect(await screen.findByTestId('distress-held-mark')).toHaveTextContent('held, no siren');
  });

  it('shows nothing of the kind while every alarm sounded', async () => {
    mockGetDistressEvents.mockResolvedValue([alert({ id: 1 })]);
    render(<DistressBanner onOpenMessage={vi.fn()} onShowOnMap={vi.fn()} />);

    await screen.findByTestId('distress-banner');
    expect(screen.queryByTestId('distress-held')).toBeNull();
    expect(screen.queryByTestId('distress-held-mark')).toBeNull();
  });
});

describe('DistressBadge', () => {
  it('marks the row of a distress message and a drill', () => {
    mergeDistressEvents([
      alert({ id: 1, message_id: 10 }),
      alert({ id: 2, message_id: 11, drill: true, alarm: false, codes: ['M01', 'D01'] }),
    ]);
    const { rerender } = render(<DistressBadge messageId={10} />);
    expect(screen.getByTestId('distress-badge').textContent).toBe('MAYDAYM01 P02');
    rerender(<DistressBadge messageId={11} />);
    expect(screen.getByTestId('distress-badge').textContent).toContain('Drill');
    rerender(<DistressBadge messageId={12} />);
    expect(screen.queryByTestId('distress-badge')).toBeNull();
  });
});

describe('buddy distress line', () => {
  const t = (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key;

  it('has no group, so quiet hours and switched-off groups do not hold it back', () => {
    const line = describeBuddyEvent(
      {
        kind: 'distress',
        eventId: 1,
        messageId: 10,
        msgType: 'CHAN',
        conversationKey: 'AB'.repeat(16),
        senderName: 'Alice',
        severity: 1,
        distressKind: 'mecp',
      },
      t,
      [],
      [
        {
          key: 'AB'.repeat(16),
          name: 'sos',
        } as never,
      ]
    );
    expect(line?.kind).toBe('distress');
    expect(line?.group).toBeNull();
    expect(line?.mood).toBe('alert');
    expect(line?.text).toContain('buddy_distress_channel');
    expect(line?.text).toContain('distress_severity_1');
    expect(line?.target).toEqual({ kind: 'mention', channelKey: 'AB'.repeat(16), messageId: 10 });
  });
});

describe('labels and siren prefs', () => {
  it('names MECP severities and SOS', () => {
    const t = (key: string) => key;
    expect(distressHeadline(t, { kind: 'mecp', severity: 0 })).toBe('distress_severity_0');
    expect(distressHeadline(t, { kind: 'mecp', severity: 3 })).toBe('distress_severity_3');
    expect(distressHeadline(t, { kind: 'keyword', severity: null })).toBe('distress_kind_sos');
  });

  it('defaults the siren on at 80 and clamps stored values', () => {
    expect(getDistressSirenPrefs()).toEqual({ enabled: true, volume: 80 });
    localStorage.setItem('rtfm:distress-siren', JSON.stringify({ enabled: false, volume: 400 }));
    expect(getDistressSirenPrefs()).toEqual({ enabled: false, volume: 100 });
  });
});
