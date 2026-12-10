import { act, render } from '@testing-library/react';
import { useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useRealtimeAppState } from '../hooks/useRealtimeAppState';
import type { Conversation, HealthStatus } from '../types';

vi.mock('../api', () => ({ api: {} }));
vi.mock('../components/ui/sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const baseHealth: HealthStatus = {
  status: 'ok',
  radio_connected: true,
  radio_initializing: false,
  radio_state: 'connected',
  connection_info: 'Serial: /dev/ttyUSB0',
  radio_stats: { timestamp: 1700000000, battery_mv: 4100 } as HealthStatus['radio_stats'],
  database_size_mb: 12.5,
  oldest_undecrypted_timestamp: null,
  fanout_statuses: { a: { name: 'MQTT', type: 'mqtt', status: 'connected' } },
};

function setup() {
  const renders = { count: 0, child: 0 };
  function Child({ health }: { health: HealthStatus | null }) {
    renders.child += 1;
    return <span>{health?.status ?? ''}</span>;
  }
  const seen: (HealthStatus | null)[] = [];
  let onHealth: ((data: HealthStatus) => void) | undefined;

  function Harness() {
    renders.count += 1;
    const [health, setHealth] = useState<HealthStatus | null>(null);
    seen.push(health);
    const prevHealthRef = useRef<HealthStatus | null>(null);
    const handlers = useRealtimeAppState({
      prevHealthRef,
      setHealth,
      fetchConfig: vi.fn(),
      reconcileOnReconnect: vi.fn(),
      refreshUnreads: vi.fn(async () => {}),
      setChannels: vi.fn(),
      fetchAllContacts: vi.fn(async () => []),
      setContacts: vi.fn(),
      blockedKeysRef: { current: [] },
      blockedNamesRef: { current: [] },
      channelsRef: { current: [] },
      activeConversationRef: { current: null as Conversation | null },
      observeMessage: vi.fn(() => ({ added: false, activeConversation: false })),
      recordMessageEvent: vi.fn(),
      renameConversationState: vi.fn(),
      removeConversationState: vi.fn(),
      checkMention: vi.fn(() => false),
      pendingDeleteFallbackRef: { current: false },
      setActiveConversation: vi.fn(),
      renameConversationMessages: vi.fn(),
      removeConversationMessages: vi.fn(),
      receiveMessageAck: vi.fn(),
      removeMessage: vi.fn(),
      removeMessagesFromSender: vi.fn(),
      notifyIncomingMessage: vi.fn(),
    });
    onHealth = handlers.onHealth;
    return <Child health={health} />;
  }

  render(<Harness />);
  return { renders, seen, send: (data: HealthStatus) => act(() => onHealth?.(data)) };
}

describe('health events and renders', () => {
  it('re-renders once for the first payload and not for identical repeats', () => {
    const { renders, seen, send } = setup();
    const start = renders.child;
    send(structuredClone(baseHealth));
    const afterFirst = renders.child;
    const ownerBefore = renders.count;
    for (let i = 0; i < 10; i++) send(structuredClone(baseHealth));
    const afterRepeats = renders.child;
     
    console.log(
      `[health renders] first=${afterFirst - start} ten-identical-repeats: children=${afterRepeats - afterFirst} owner=${renders.count - ownerBefore}`
    );
    expect(afterFirst - start).toBe(1);
    // React may run the state owner once more before it bails out, but the
    // tree below it does not re-render.
    expect(afterRepeats - afterFirst).toBe(0);
    expect(renders.count - ownerBefore).toBeLessThanOrEqual(1);
    expect(seen[seen.length - 1]).toEqual(baseHealth);
  });

  it('still updates when a field changes (radio stats tick)', () => {
    const { renders, seen, send } = setup();
    send(structuredClone(baseHealth));
    const before = renders.count;
    const next = structuredClone(baseHealth);
    next.radio_stats = {
      ...next.radio_stats,
      timestamp: 1700000060,
    } as HealthStatus['radio_stats'];
    send(next);
    expect(renders.count - before).toBe(1);
    expect(seen[seen.length - 1]?.radio_stats?.timestamp).toBe(1700000060);
    const fanout = structuredClone(next);
    fanout.fanout_statuses.a.status = 'error';
    send(fanout);
    expect(seen[seen.length - 1]?.fanout_statuses.a.status).toBe('error');
  });
});

describe('jsonEqual', () => {
  it('compares nested JSON structurally', async () => {
    const { jsonEqual } = await import('../utils/jsonEqual');
    expect(jsonEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(jsonEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(jsonEqual({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(jsonEqual({ a: null }, { a: 0 })).toBe(false);
    expect(jsonEqual([], {})).toBe(false);
    expect(jsonEqual(null, { a: 1 })).toBe(false);
  });
});
