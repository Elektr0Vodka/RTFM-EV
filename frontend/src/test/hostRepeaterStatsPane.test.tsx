import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { HostRepeaterStatsPane } from '../components/settings/hostRepeater/HostRepeaterStatsPane';
import type { Contact, HostRepeaterFilterStats, HostRepeaterStats } from '../types';

const none = { p50: null, p95: null, p99: null, count: 0 };

function show(filter: Partial<HostRepeaterFilterStats>) {
  const clear = vi.fn();
  const stats = {
    since: 1790000000,
    observed: 0,
    would_forward: 0,
    would_drop: 0,
    lock_busy: 0,
    by_reason: { filter_forged: 4, 'dryrun:filter_air': 2 },
    latency_ms: none,
    delay_ms: none,
    echo: { gap_ms: none, neighbour_before_our_tx: 0, neighbour_after_our_tx: 0 },
    airtime: {
      would_forward_last_minute_ms: 0,
      budget_per_minute_ms: 3600,
      would_forward_last_hour_ms: 0,
      would_forward_percent_last_hour: 0,
      own_tx_last_hour_ms: 0,
      sub_band_limit_percent: 10,
    },
    invisible_rx: { estimate: null, radio_recv: 0, pushes: 0 },
    rx_airtime_calibration: { ratio: null },
    recent: [],
    filter: {
      enabled: false,
      dryrun: false,
      totals: {},
      air_ms: 0,
      dryrun_hits: 0,
      malformed: {},
      allow: [],
      top_sources: [],
      advert: { window_h: 0, cache: 0, cache_size: 1 },
      age: { max_mins: 0, clock_set: true },
      ...filter,
    },
  } as unknown as HostRepeaterStats;
  render(
    <HostRepeaterStatsPane
      stats={stats}
      repeaters={[
        { type: 2, name: 'Hilltop', public_key: 'a1b2' + '0'.repeat(60) } as Contact,
        { type: 1, name: 'Handheld', public_key: 'c3d4' + '0'.repeat(60) } as Contact,
      ]}
      contacts={[
        { type: 2, name: 'Hilltop', public_key: 'a1b2' + '0'.repeat(60) } as Contact,
        { type: 1, name: 'Handheld', public_key: 'c3d4' + '0'.repeat(60) } as Contact,
      ]}
      onReset={vi.fn()}
      onResetWhitelistLimit={vi.fn()}
      onClearFilterMemory={clear}
    />
  );
  return clear;
}

describe('HostRepeaterStatsPane airtime per neighbour', () => {
  it('lists the neighbours with the filter off, and clears them', async () => {
    const clear = show({
      air: {
        enabled: false,
        limit: 10,
        over: 1,
        drops: 0,
        neighbours: [
          { hash: 'a1b2', used_ms: 410400, over: true },
          { hash: 'c3d4', used_ms: 359995, over: false },
        ],
      },
    });
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    // Rounded down, so a neighbour just under the limit does not read as at it.
    expect(rows).toEqual(expect.arrayContaining(['A1B2 11.4% (at the limit)', 'C3D4 9.9%']));
    expect(screen.getByText('Gate off, limit 10%')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show names' }));
    const named = screen.getAllByRole('listitem').map((li) => li.textContent);
    // C3D4 fits a handheld only, which does not relay: it stays a hash.
    expect(named).toEqual(expect.arrayContaining(['Hilltop 11.4% (at the limit)', 'C3D4 9.9%']));
    await userEvent.click(screen.getByRole('button', { name: 'Clear the airtime per neighbor' }));
    expect(clear).toHaveBeenCalledWith('air');
  });

  it('says when the gate has no limit to apply', () => {
    show({ air: { enabled: true, limit: null, over: 0, drops: 0, neighbours: [] } });
    expect(screen.getByText(/The gate drops nothing/)).toBeInTheDocument();
  });

  it('names both drop reasons and clears the advert memory', async () => {
    const clear = show({ enabled: true, advert: { window_h: 24, cache: 3, cache_size: 9 } });
    expect(screen.getByText('Filter: made-up hops')).toBeInTheDocument();
    expect(screen.getByText('Dry-run: Filter: airtime gate')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Forget remembered adverts' }));
    expect(clear).toHaveBeenCalledWith('adverts');
  });
});

describe('HostRepeaterStatsPane public keys and conversations', () => {
  const flow = {
    enabled: false,
    direct: false,
    acl_mult: 4,
    classes: {
      req: { burst: 3, secs: 60, drops: 7 },
      conv: { burst: 6, secs: 20, drops: 0 },
      group: { burst: 10, secs: 12, drops: 2 },
      anon: { burst: 4, secs: 150, drops: 0 },
    },
    direct_drops: 3,
    evicted: 1,
    table: { tracked: 5, slots: 32, machine: 2 },
    sweep: { targets: 0, mins: 60, drops: 0, tracked: 0 },
    dead: { requests: 0, mins: 10, drops: 0, revived: 0, tracked: 0, held: 0 },
  };
  const heading = 'Public keys and conversations';

  it('stays away while none of these checks is on', () => {
    show({ enabled: true, keys: [], flow });
    expect(screen.queryByText(heading)).toBeNull();
  });

  it('names the node of a key rule, and says when it is not a contact', () => {
    show({
      enabled: true,
      keys: [
        { prefix: 'C3D40000', secs: 0, drops: 4 },
        { prefix: 'FFFFFFFF', secs: 60, drops: 0 },
      ],
      flow,
    });
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toEqual(
      expect.arrayContaining([
        'C3D40000 Handheld 4 dropped',
        'FFFFFFFF (not in your contacts) 0 dropped',
      ])
    );
    // Key rules alone remember no conversations.
    expect(screen.queryByRole('button', { name: 'Forget the conversations' })).toBeNull();
  });

  it('shows what each check dropped, and forgets the conversations', async () => {
    const clear = show({
      enabled: true,
      keys: [],
      flow: {
        ...flow,
        enabled: true,
        direct: true,
        sweep: { targets: 3, mins: 60, drops: 6, tracked: 1 },
        dead: { requests: 5, mins: 10, drops: 9, revived: 1, tracked: 4, held: 2 },
      },
    });
    expect(
      screen.getByText(/Requests and answers 7, .*Channel messages 2, .*3 of them direct/)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/5 of at most 32 conversations, 2 at an even pace/)
    ).toBeInTheDocument();
    expect(screen.getByText(/6 dropped, keys followed: 1/)).toBeInTheDocument();
    expect(screen.getByText(/9 dropped, 2 on hold, 1 answered after all/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Forget the conversations' }));
    expect(clear).toHaveBeenCalledWith('flow');
  });
});
