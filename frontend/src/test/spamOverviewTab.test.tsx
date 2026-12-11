import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SpamGuardMetrics, SpamGuardState, SpamTotals } from '../types';
import type { SpamGuardController } from '../hooks/useSpamGuard';
import type { SpamSettingsForm } from '../components/spamGuard/useSpamSettingsForm';

const { getSpamGuardMetrics } = vi.hoisted(() => ({ getSpamGuardMetrics: vi.fn() }));
vi.mock('../api', () => ({ api: { getSpamGuardMetrics } }));
vi.mock('../components/spamGuard/SpamLockdownSection', () => ({
  SpamLockdownSection: () => <div data-testid="lockdown" />,
}));
vi.mock('../components/spamGuard/SpamTunableList', () => ({
  SpamTunableList: () => <div data-testid="tunables" />,
}));

import { SpamOverviewTab } from '../components/spamGuard/SpamOverviewTab';

const NOW = Date.now() / 1000;
const PUBLIC = '8B3387E9C5CDEA6AC9E5EDBAA115CD72';
const OTHER = 'EE'.repeat(16);

function totals(over: Partial<SpamTotals> = {}): SpamTotals {
  return {
    messages: 40,
    stopped: 6,
    let_through: 2,
    held_genuine: 1,
    airtime_ms: 4200,
    spam: 8,
    stop_rate: 75,
    spam_share: 20,
    ...over,
  };
}

function metrics(over: Partial<SpamGuardMetrics> = {}): SpamGuardMetrics {
  return {
    d1: totals(),
    d7: totals({ stopped: 30 }),
    hourly: Array.from({ length: 24 }, (_, i) => ({
      t: Math.floor(NOW / 3600) * 3600 - (23 - i) * 3600,
      messages: i,
      stopped: i % 3,
      let_through: i % 2,
    })),
    daily: Array.from({ length: 7 }, (_, i) => ({
      t: Math.floor(NOW / 86400) * 86400 - (6 - i) * 86400,
      messages: 10,
      stopped: i,
      let_through: 1,
    })),
    by_hour: Array.from({ length: 24 }, (_, i) => i),
    sources: [],
    since: NOW - 86400,
    ...over,
  } as SpamGuardMetrics;
}

function makeState(over: Record<string, unknown> = {}): SpamGuardState {
  return {
    enabled: true,
    mode: 'monitor',
    paused: false,
    backend: 'host',
    backend_state: 'off',
    settings: {
      mode: 'monitor',
      paused: false,
      sensitivity: 'balanced',
      overrides: {},
      channels: [{ key: PUBLIC, name: 'Public' }],
    },
    health: {
      state: 'ok',
      problems: [],
      warnings: [],
      rules_expected: 4,
      rules_present: 3,
      sync_state: null,
      repairs: 0,
      last_sync_at: null,
      last_message_at: NOW - 120,
    },
    metrics: metrics(),
    known_names: ['a', 'b'],
    ...over,
  } as unknown as SpamGuardState;
}

function makeGuard(over: Partial<SpamGuardController> = {}) {
  return {
    busy: false,
    save: vi.fn().mockResolvedValue(undefined),
    action: vi.fn().mockResolvedValue(undefined),
    ...over,
  } as unknown as SpamGuardController & {
    save: ReturnType<typeof vi.fn>;
    action: ReturnType<typeof vi.fn>;
  };
}

const form = {} as SpamSettingsForm;

function renderTab(state = makeState(), guard = makeGuard()) {
  render(<SpamOverviewTab state={state} guard={guard} form={form} />);
  return guard;
}

beforeEach(() => {
  localStorage.clear();
  getSpamGuardMetrics.mockReset().mockResolvedValue(metrics());
});

describe('SpamOverviewTab', () => {
  it('shows mode, health, the stat tiles for both windows and three graphs', () => {
    renderTab();
    expect(screen.getByRole('button', { name: 'Monitor' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Protect' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(screen.getByText('Working')).toBeInTheDocument();
    expect(screen.getByText('Forwarding rules in place: 3 of 4')).toBeInTheDocument();
    expect(screen.getByText('Known people: 2')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Last 24 hours' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Last 7 days' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Spam per hour, last 24 hours' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Spam per day, last 7 days' })).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Spam by hour of day, last 7 days' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('lockdown')).toBeInTheDocument();
    expect(screen.getByTestId('tunables')).toBeInTheDocument();
  });

  it('shows the share and stop rate as percentages, and a dash when there is none', () => {
    renderTab(
      makeState({ metrics: metrics({ d1: totals({ spam_share: null, stop_rate: null }) }) })
    );
    const d1 = screen.getByRole('heading', { name: 'Last 24 hours' }).closest('section')!;
    expect(within(d1).getAllByText('-')).toHaveLength(2);
    const d7 = screen.getByRole('heading', { name: 'Last 7 days' }).closest('section')!;
    expect(within(d7).getByText('20%')).toBeInTheDocument();
    expect(within(d7).getByText('75%')).toBeInTheDocument();
  });

  it('saves the other mode, the pause switch and a new sensitivity', () => {
    const guard = renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'Protect' }));
    expect(guard.save).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'protect' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(guard.save).toHaveBeenLastCalledWith(expect.objectContaining({ paused: true }));
    fireEvent.change(screen.getByLabelText('Sensitivity'), { target: { value: 'strict' } });
    expect(guard.save).toHaveBeenLastCalledWith(expect.objectContaining({ sensitivity: 'strict' }));
  });

  it('offers Resume and the paused explanation while paused', () => {
    renderTab(makeState({ settings: { ...makeState().settings, paused: true } }));
    expect(screen.getByRole('button', { name: 'Resume' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Paused: nothing is blocked/)).toBeInTheDocument();
  });

  it('disables the controls while busy or while Spam Guard is off', () => {
    const first = render(
      <SpamOverviewTab state={makeState()} guard={makeGuard({ busy: true })} form={form} />
    );
    expect(screen.getByRole('button', { name: 'Protect' })).toBeDisabled();
    expect(screen.getByLabelText('Sensitivity')).toBeDisabled();
    first.unmount();
    render(
      <SpamOverviewTab state={makeState({ enabled: false })} guard={makeGuard()} form={form} />
    );
    expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled();
  });

  it('lists problems in the health block and the OpenHop details', () => {
    renderTab(
      makeState({
        backend: 'openhop',
        health: {
          state: 'bad',
          problems: ['not_running'],
          warnings: ['no_channels'],
          rules_expected: 0,
          rules_present: 0,
          sync_state: 'idle',
          repairs: 2,
          last_sync_at: NOW - 30,
          last_message_at: null,
        },
      })
    );
    expect(screen.getByText('Problem')).toBeInTheDocument();
    expect(screen.getByText(/The detector is not running/)).toBeInTheDocument();
    expect(screen.getByText(/No channel is protected/)).toBeInTheDocument();
    expect(screen.getByText('Forwarding backend: OpenHop radio (nothing to sync)')).toBeVisible();
    expect(screen.getByText(/Rules put back after they were changed on the node: 2/)).toBeVisible();
    expect(screen.getByText('No channel message read yet')).toBeVisible();
  });

  it('shows the auto-protect line with the actions that fit its state', () => {
    const guard = renderTab(
      makeState({ auto_protect: { waiting: 'held', due: NOW + 3600, spam: 4 } })
    );
    const line = screen.getByTestId('spam-auto-protect');
    expect(
      within(line).getByText(/Not switching to Protect by itself: several genuine/)
    ).toBeVisible();
    fireEvent.click(within(line).getByRole('button', { name: 'Watch again' }));
    expect(guard.action).toHaveBeenCalledWith('watch_again');
    fireEvent.click(within(line).getByRole('button', { name: 'Stay in Monitor' }));
    expect(guard.action).toHaveBeenCalledWith('stay_in_monitor');
  });

  it('offers no "watch again" while auto-protect only waits for a pause to end', () => {
    renderTab(makeState({ auto_protect: { waiting: 'paused', due: NOW + 3600, spam: 0 } }));
    const line = screen.getByTestId('spam-auto-protect');
    expect(within(line).queryByRole('button', { name: 'Watch again' })).not.toBeInTheDocument();
    expect(within(line).getByRole('button', { name: 'Stay in Monitor' })).toBeInTheDocument();
  });

  it('has no channel picker for a single channel', () => {
    renderTab();
    expect(screen.queryByLabelText('Show the graphs for')).not.toBeInTheDocument();
  });

  describe('with several channels', () => {
    const several = () =>
      makeState({
        settings: {
          ...makeState().settings,
          channels: [
            { key: PUBLIC, name: 'Public' },
            { key: OTHER, name: 'Club' },
          ],
        },
      });

    it('loads and remembers the metrics of the picked channel', async () => {
      getSpamGuardMetrics.mockResolvedValue(
        metrics({
          channel: OTHER.toUpperCase(),
          channel_since: NOW - 7200,
        } as Partial<SpamGuardMetrics>)
      );
      renderTab(several());
      fireEvent.change(screen.getByLabelText('Show the graphs for'), {
        target: { value: OTHER },
      });
      await waitFor(() => expect(getSpamGuardMetrics).toHaveBeenCalledWith(OTHER));
      expect(localStorage.getItem('spamGuardChartChannel')).toBe(OTHER);
      expect(await screen.findByText(/Counted per channel since/)).toBeInTheDocument();
    });

    it('goes back to all channels and forgets the choice', async () => {
      localStorage.setItem('spamGuardChartChannel', OTHER);
      renderTab(several());
      await waitFor(() => expect(getSpamGuardMetrics).toHaveBeenCalledWith(OTHER));
      fireEvent.change(screen.getByLabelText('Show the graphs for'), { target: { value: '' } });
      expect(localStorage.getItem('spamGuardChartChannel')).toBeNull();
    });

    it('ignores a remembered channel that is no longer protected', () => {
      localStorage.setItem('spamGuardChartChannel', 'DD'.repeat(16));
      renderTab(several());
      expect(getSpamGuardMetrics).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Show the graphs for')).toHaveValue('');
    });

    it('keeps the all-channel graphs when the channel request fails', async () => {
      getSpamGuardMetrics.mockRejectedValue(new Error('down'));
      renderTab(several());
      fireEvent.change(screen.getByLabelText('Show the graphs for'), { target: { value: OTHER } });
      await waitFor(() => expect(getSpamGuardMetrics).toHaveBeenCalled());
      expect(screen.getByRole('img', { name: 'Spam per hour, last 24 hours' })).toBeInTheDocument();
    });
  });
});
