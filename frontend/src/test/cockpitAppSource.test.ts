import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppCockpitSource } from '../cockpit/appSource';
import type { CockpitEvent } from '../cockpit/cockpitRuntime';
import type { SpamGuardSummary } from '../types';
import { emitBuddyEvent } from '../buddy/buddyEvents';
import { emitSpamGuardEvent } from '../utils/spamGuardEvents';

// The two reads of stored state the cockpit makes at its start.
const reads = vi.hoisted(() => ({
  guard: vi.fn(),
  watches: vi.fn(),
}));
vi.mock('../api', () => ({
  api: { getSpamGuard: reads.guard, getNodeWatchEvents: reads.watches },
}));

const guardState = (enabled: boolean, lockdown: boolean) =>
  ({ enabled, lockdown }) as unknown as SpamGuardSummary;

function started() {
  const source = new AppCockpitSource();
  const events: CockpitEvent[] = [];
  source.onEvent((event) => events.push(event));
  const lockdowns = () =>
    events.flatMap((event) => (event.type === 'lockdown' ? [[event.on, event.enabled]] : []));
  const watches = () => events.flatMap((event) => (event.type === 'watch' ? [event] : []));
  return { source, lockdowns, watches };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

let source: AppCockpitSource | null = null;
afterEach(() => {
  source?.close();
  source = null;
  reads.guard.mockReset();
  reads.watches.mockReset();
});

describe('what was the case before the cockpit started', () => {
  it('says whether Spam Guard is on, and whether it is in lockdown', async () => {
    reads.guard.mockResolvedValue(guardState(true, true));
    reads.watches.mockResolvedValue([]);
    const made = started();
    source = made.source;
    await settle();
    expect(made.lockdowns()).toEqual([[true, true]]);
  });

  it('a lockdown that starts while that read is under way is not cleared by its older answer', async () => {
    let answer: (state: SpamGuardSummary) => void = () => {};
    reads.guard.mockReturnValue(new Promise<SpamGuardSummary>((resolve) => (answer = resolve)));
    reads.watches.mockResolvedValue([]);
    const made = started();
    source = made.source;
    // The lockdown starts now; the read was sent before it.
    emitSpamGuardEvent(guardState(true, true));
    answer(guardState(true, false));
    await settle();
    expect(made.lockdowns()).toEqual([[true, true]]);
  });

  it('Spam Guard that cannot be read leaves the state unknown', async () => {
    reads.guard.mockRejectedValue(new Error('no'));
    reads.watches.mockResolvedValue([]);
    const made = started();
    source = made.source;
    await settle();
    expect(made.lockdowns()).toEqual([]);
  });

  it('a node watch that clears while the stored list is being read is not shown as open', async () => {
    reads.guard.mockResolvedValue(guardState(false, false));
    const key = 'cc'.repeat(32);
    let answer: (events: unknown[]) => void = () => {};
    reads.watches.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const made = started();
    source = made.source;
    await settle();
    // The watch clears now; the list was read before it.
    emitBuddyEvent({ kind: 'node-watch', phase: 'cleared', publicKey: key } as never);
    answer([{ cleared_at: null, public_key: key, name: 'Hilltop', kind: 'silent' }]);
    await settle();
    expect(made.watches()).toEqual([{ type: 'watch', watch: null, known: true }]);
  });

  it('node watch: read and nothing open is known and quiet; a read that failed says nothing', async () => {
    reads.guard.mockResolvedValue(guardState(false, false));
    reads.watches.mockResolvedValue([
      { cleared_at: 5, public_key: 'aa', name: 'Old', kind: 'silent' },
    ]);
    const quiet = started();
    source = quiet.source;
    await settle();
    expect(quiet.watches()).toEqual([{ type: 'watch', watch: null, known: true }]);
    quiet.source.close();

    reads.watches.mockRejectedValue(new Error('no'));
    const failed = started();
    source = failed.source;
    await settle();
    expect(failed.watches()).toEqual([]);
    failed.source.close();

    reads.watches.mockResolvedValue([
      { cleared_at: null, public_key: 'bb'.repeat(32), name: 'Hilltop', kind: 'battery' },
    ]);
    const open = started();
    source = open.source;
    await settle();
    expect(open.watches()).toEqual([
      { type: 'watch', watch: { name: 'Hilltop', kind: 'battery' } },
    ]);
  });
});
