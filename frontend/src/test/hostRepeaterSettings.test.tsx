import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../api';
import { HostRepeaterSettings } from '../components/settings/hostRepeater/HostRepeaterSettings';
import { toast } from '../components/ui/sonner';
import type {
  Contact,
  HealthStatus,
  HostRepeaterSettings as Settings,
  HostRepeaterState,
  HostRepeaterStats,
} from '../types';
import { emitHostRepeaterEvent } from '../utils/hostRepeaterEvents';
import { confirmMock } from './confirmMock';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

function health(is_openhop: boolean): HealthStatus {
  return {
    status: 'ok',
    radio_connected: true,
    radio_initializing: false,
    connection_info: 'TCP',
    radio_device_info: {
      model: is_openhop ? 'openHop-Repeater-Companion' : 'Heltec V3',
      firmware_build: 'b',
      firmware_version: '1.16',
      max_contacts: 350,
      max_channels: 40,
      is_meshcomod: false,
      is_openhop,
    },
    database_size_mb: 1,
  } as HealthStatus;
}

function settings(overrides: Partial<Settings> = {}): Settings {
  return {
    admin_enabled: false,
    shadow_enabled: false,
    auto_rearm_after_reconnect: false,
    tx_delay_factor: 1,
    direct_tx_delay_factor: 0.5,
    max_tx_delay_ms: 5000,
    max_forward_latency_ms: 5000,
    preamble_symbols: 16,
    rx_delay_base: 0,
    use_score_for_tx: false,
    duty_cycle_enforced: true,
    max_airtime_per_minute_ms: 3600,
    flood_max: 64,
    flood_max_unscoped: 64,
    flood_max_advert: 8,
    loop_detect: 'minimal',
    unscoped_flood_allow: true,
    regions: [],
    home_region: null,
    seen_ttl_seconds: 3600,
    filter_enabled: false,
    filter_acl_bypass: 'favorites',
    filter_min_hash_bytes: 1,
    filter_malformed: false,
    filter_types: { GRP_TXT: { hops_max: 32, rate_limit: 20, rate_secs: 60, soft: 0 } },
    filter_channels: [],
    filter_dryrun: false,
    filter_advert_hours: 0,
    filter_paths: [],
    filter_sender_rules: [],
    filter_text_rules: [],
    filter_allow: [],
    filter_watch: [],
    filter_watch_keys: {},
    filter_snr_min: null,
    filter_age_minutes: 0,
    filter_loop_check: false,
    filter_path_first: 0,
    filter_forged_hops: [],
    filter_forged_run: 3,
    filter_forged_dm: false,
    filter_air_gate: false,
    filter_air_limit: 0,
    filter_keys: [],
    filter_flow: false,
    filter_flow_direct: false,
    filter_flow_acl: 4,
    filter_flow_classes: {
      req: { burst: 3, secs: 60 },
      conv: { burst: 6, secs: 20 },
      group: { burst: 10, secs: 12 },
      anon: { burst: 4, secs: 150 },
    },
    filter_sweep_targets: 0,
    filter_sweep_minutes: 60,
    filter_dead_requests: 0,
    filter_dead_minutes: 10,
    filter_unscoped_hops: {},
    filter_advert_time: false,
    filter_advert_skew_minutes: 60,
    filter_whitelist_enabled: false,
    filter_whitelist: [],
    filter_whitelist_limit: 0,
    filter_whitelist_limit_hour: 0,
    neighbor_poll_enabled: false,
    neighbor_poll_interval_hours: 24,
    advert_limiter_enabled: false,
    advert_bucket_capacity: 2,
    advert_refill_tokens: 1,
    advert_refill_interval_seconds: 36000,
    advert_min_interval_seconds: 3600,
    dc_gate_enabled: false,
    dc_gate_duty_threshold: 5,
    dc_gate_duty_hysteresis: 2,
    arm_min_sub_band_percent: 1,
    max_pending_forwards: 20,
    max_in_flight: 2,
    policy: {
      enabled: false,
      default_action: 'allow',
      rules: [],
      objects: { channel_hash_groups: {}, pubkey_groups: {} },
    },
    ...overrides,
  };
}

function state(
  version: number,
  s: Settings = settings(),
  live: Partial<HostRepeaterState> = {}
): HostRepeaterState {
  return {
    version,
    settings: s,
    state: s.shadow_enabled ? 'shadow' : 'off',
    env_enabled: false,
    armed_since: null,
    disarm_reason: null,
    rearm_pending: false,
    capabilities: {
      connected: true,
      identity_known: true,
      firmware_ver_code: 13,
      raw_send_supported: true,
      firmware_repeat: false,
      openhop: false,
      freq_mhz: 869.618,
      sub_band_limit_percent: 10,
      arm_blockers: ['env_switch_off', 'admin_switch_off'],
    },
    ...live,
  };
}

/** A state where every arming precondition passes (env on, admin on, no blockers). */
function armable(version: number, extra: Partial<HostRepeaterState> = {}): HostRepeaterState {
  const base = state(version, settings({ admin_enabled: true, shadow_enabled: true }));
  return {
    ...base,
    env_enabled: true,
    capabilities: { ...base.capabilities, arm_blockers: [] },
    ...extra,
  };
}

const emptyStats: HostRepeaterStats = {
  active: true,
  since: 1_700_000_000,
  observed: 12,
  would_forward: 5,
  would_drop: 7,
  by_reason: { 'forward:flood': 5, duplicate: 7 },
  by_type: {},
  policy_matches: {},
  latency_ms: { count: 12, p50: 4, p95: 9, p99: 11, max: 12 },
  delay_ms: { count: 5, p50: 300, p95: 900, p99: 950, max: 960 },
  lock_busy: 0,
  airtime: {
    would_forward_total_ms: 1500,
    would_forward_last_minute_ms: 300,
    would_forward_last_hour_ms: 1500,
    would_forward_percent_last_hour: 0.04,
    budget_per_minute_ms: 3600,
    own_tx_last_hour_ms: 0,
    sub_band_limit_percent: 10,
  },
  echo: {
    gap_ms: { count: 0, p50: null, p95: null, p99: null, max: null },
    neighbour_before_our_tx: 0,
    neighbour_after_our_tx: 0,
    late_fraction: null,
  },
  invisible_rx: { samples: 0, radio_recv: 0, pushes: 0, estimate: null },
  rx_airtime_calibration: { model_ms: 0, radio_ms: 0, ratio: null },
  tx: {
    armed: false,
    armed_since: null,
    disarm_reason: null,
    rearm_pending: false,
    queued: 0,
    in_flight: 0,
    sent: 0,
    sent_airtime_ms: 0,
    send_errors: 0,
    table_full: 0,
    dropped_queue_full: 0,
    dropped_too_late: 0,
    dropped_lock_busy: 0,
    dropped_disarmed: 0,
    lock_retries: 0,
    last_error: null,
    last_sent_at: null,
  },
  recent: [],
};

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, 'validateHostRepeaterSettings').mockResolvedValue({ valid: true, errors: [] });
  vi.spyOn(api, 'getHostRepeaterStats').mockResolvedValue(emptyStats);
});

describe('HostRepeaterSettings', () => {
  it('shows a disabled option for OpenHop radios and never loads settings', () => {
    const get = vi.spyOn(api, 'getHostRepeater');
    render(
      <HostRepeaterSettings
        health={health(true)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );

    expect(screen.getByRole('checkbox', { name: 'Shadow mode' })).toBeDisabled();
    expect(screen.getByText(/OpenHop already repeats packets itself/)).toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });

  it('turns shadow mode on with the loaded version and then shows statistics', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(state(2));
    const save = vi
      .spyOn(api, 'saveHostRepeaterSettings')
      .mockResolvedValue(state(3, settings({ shadow_enabled: true })));
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={['nl']}
        repeaters={[]}
        contacts={[]}
      />
    );

    const shadow = await screen.findByRole('checkbox', { name: 'Shadow mode' });
    expect(screen.getByText('State:').nextSibling).toHaveTextContent('Off');
    await userEvent.click(shadow);
    await userEvent.click(screen.getByRole('button', { name: 'Save host repeater settings' }));

    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0][0]).toBe(2);
    expect(save.mock.calls[0][1].shadow_enabled).toBe(true);
    // The empty region list was pre-filled with the radio's flood scope.
    expect(save.mock.calls[0][1].regions).toEqual([
      { name: 'nl', parent: null, deny_flood: false },
    ]);
    expect(await screen.findByText('Shadow statistics')).toBeInTheDocument();
    expect(await screen.findByText('Would forward: 5')).toBeInTheDocument();
    expect(screen.getByText('Duplicate (already seen)')).toBeInTheDocument();
  });

  it('saves the score-delay and advert-limiter fields (Phase 4)', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(state(2));
    const save = vi.spyOn(api, 'saveHostRepeaterSettings').mockResolvedValue(state(3));
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );
    await screen.findByRole('checkbox', { name: 'Shadow mode' });

    const rxDelay = screen.getByLabelText('Score-based receive delay (rxdelay base)');
    await userEvent.clear(rxDelay);
    await userEvent.type(rxDelay, '10');
    await userEvent.click(screen.getByRole('checkbox', { name: /Shorter retransmit delay/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Limit adverts per node' }));
    const capacity = screen.getByLabelText('Bucket capacity (adverts)');
    await userEvent.clear(capacity);
    await userEvent.type(capacity, '3');
    await userEvent.click(screen.getByRole('button', { name: 'Save host repeater settings' }));

    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    const saved = save.mock.calls[0][1];
    expect(saved.rx_delay_base).toBe(10);
    expect(saved.use_score_for_tx).toBe(true);
    expect(saved.advert_limiter_enabled).toBe(true);
    expect(saved.advert_bucket_capacity).toBe(3);
    expect(saved.advert_min_interval_seconds).toBe(3600);
  });

  it('blocks a channel by name, next to hash entries', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(
      state(
        2,
        settings({ filter_channels: [{ hash: '42', label: 'old', name: '', hash_only: false }] })
      )
    );
    const save = vi.spyOn(api, 'saveHostRepeaterSettings').mockResolvedValue(state(3));
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );
    const list = await screen.findByRole('group', { name: 'Blocked channels' });
    const input = within(list).getByLabelText('#channel or Public');
    const button = screen.getByRole('button', { name: 'Block channel' });
    await userEvent.type(input, 'bot');
    expect(button).toBeDisabled();
    await userEvent.clear(input);
    await userEvent.type(input, '#bot');
    await userEvent.click(button);
    expect(input).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: 'Save host repeater settings' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0][1].filter_channels).toEqual([
      { hash: '42', label: 'old', name: '', hash_only: false },
      { hash: '', label: '', name: '#bot', hash_only: false },
    ]);
  });

  it('saves the dmc-observer-dev filter options and the neighbour poll', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(state(2));
    const save = vi.spyOn(api, 'saveHostRepeaterSettings').mockResolvedValue(state(3));
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );
    await screen.findByRole('checkbox', { name: 'Shadow mode' });

    await userEvent.click(screen.getByRole('checkbox', { name: 'Dry-run' }));
    const hours = screen.getByLabelText('Advert window per node (hours)');
    await userEvent.clear(hours);
    await userEvent.type(hours, '48');
    const age = screen.getByLabelText('Message age limit (minutes)');
    await userEvent.clear(age);
    await userEvent.type(age, '60');

    // "Block" buttons: blocked channel, then path prefix. "Add": sender, text, watch.
    const blockPath = () => screen.getAllByRole('button', { name: 'Block' })[1];
    const add = (i: number) => screen.getAllByRole('button', { name: 'Add' })[i];
    const pathInput = screen.getByLabelText('Hex prefix');
    await userEvent.type(pathInput, 'abc');
    expect(blockPath()).toBeDisabled(); // 3 hex digits is not a whole byte
    await userEvent.type(pathInput, 'd');
    await userEvent.click(blockPath());
    expect(screen.getByText('ABCD')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Sender name'), 'Bob');
    await userEvent.clear(screen.getByLabelText('Sender rules Seconds (0 = block)'));
    await userEvent.type(screen.getByLabelText('Sender rules Seconds (0 = block)'), '60');
    await userEvent.click(add(0));
    await userEvent.type(screen.getByLabelText('Text pattern'), '^BEACON');
    await userEvent.click(add(1));
    await userEvent.type(screen.getByLabelText('#channel'), 'bots');
    expect(add(2)).toBeDisabled(); // needs the leading '#'
    await userEvent.clear(screen.getByLabelText('#channel'));
    await userEvent.type(screen.getByLabelText('#channel'), '#bots');
    await userEvent.click(add(2));
    await userEvent.type(screen.getByLabelText('Sender to allow'), 'Alice');
    await userEvent.selectOptions(screen.getByLabelText('Channel of the exception'), '#bots');
    await userEvent.click(add(3));
    await userEvent.type(screen.getByLabelText('Minimum SNR (dB)'), '-7.5');

    await userEvent.click(
      screen.getByRole('checkbox', { name: 'Poll neighbors periodically (transmits)' })
    );
    const interval = screen.getByLabelText('Poll interval (hours)');
    await userEvent.clear(interval);
    await userEvent.type(interval, '48');
    await userEvent.click(screen.getByRole('button', { name: 'Save host repeater settings' }));

    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    const saved = save.mock.calls[0][1];
    expect(saved.filter_dryrun).toBe(true);
    expect(saved.filter_advert_hours).toBe(48);
    expect(saved.filter_age_minutes).toBe(60);
    expect(saved.filter_paths).toEqual(['ABCD']);
    expect(saved.filter_sender_rules).toEqual([{ pattern: 'Bob', secs: 60, prob: 100 }]);
    expect(saved.filter_text_rules).toEqual([{ pattern: '^BEACON', secs: 0, prob: 100 }]);
    expect(saved.filter_watch).toEqual(['#bots']);
    expect(saved.filter_allow).toEqual([{ pattern: 'Alice', channel: '#bots' }]);
    expect(saved.filter_snr_min).toBe(-7.5);
    expect(saved.neighbor_poll_enabled).toBe(true);
    expect(saved.neighbor_poll_interval_hours).toBe(48);
  });

  it('edits the region gate as TX duty over the last minute', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(state(2));
    vi.spyOn(api, 'validateHostRepeaterSettings').mockResolvedValue({ valid: true, errors: [] });
    const save = vi
      .spyOn(api, 'saveHostRepeaterSettings')
      .mockImplementation(async (v, s) => state(v + 1, s));
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );

    const threshold = await screen.findByLabelText('Threshold (% of the last minute transmitting)');
    const hysteresis = screen.getByLabelText('Hysteresis (percentage points)');
    expect(threshold).toHaveValue(5);
    expect(hysteresis).toHaveValue(2);
    expect(
      screen.getByText(/Closes regions above 5%, about 3 s .* Opens them again below 3%\./)
    ).toBeInTheDocument();

    await userEvent.clear(hysteresis);
    await userEvent.type(hysteresis, '5');
    expect(screen.getByText(/a closed region never opens again/)).toBeInTheDocument();
    expect(screen.queryByText(/Closes regions above/)).not.toBeInTheDocument();

    await userEvent.clear(threshold);
    expect(screen.queryByText(/a closed region never opens again/)).not.toBeInTheDocument();
    await userEvent.type(threshold, '8');
    expect(screen.getByText(/above 8%, about 4\.8 s/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Enable region gating' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save host repeater settings' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0][1]).toMatchObject({
      dc_gate_enabled: true,
      dc_gate_duty_threshold: 8,
      dc_gate_duty_hysteresis: 5,
    });
  });

  it('shows a refused pattern as a translated error', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(state(2));
    vi.spyOn(api, 'validateHostRepeaterSettings').mockResolvedValue({
      valid: false,
      errors: [
        {
          loc: 'filter_sender_rules.0.pattern',
          msg: 'bad pattern syntax: Bot[0-9',
          code: 'filter_pattern_syntax',
          value: 'Bot[0-9',
        },
        { loc: 'flood_max', msg: 'Input should be less than or equal to 64', code: 'less_than' },
      ],
    });
    const save = vi.spyOn(api, 'saveHostRepeaterSettings');
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );
    await userEvent.type(await screen.findByLabelText('Sender name'), 'Bot[[0-9');
    await userEvent.click(screen.getAllByRole('button', { name: 'Add' })[0]);
    await userEvent.click(screen.getByRole('button', { name: 'Save host repeater settings' }));

    expect(await screen.findByText(/Pattern "Bot\[0-9" has broken syntax/)).toBeInTheDocument();
    expect(screen.queryByText(/bad pattern syntax/)).not.toBeInTheDocument();
    expect(screen.getByText(/Input should be less than/)).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('shows filter dry-run hits, rule counters and the neighbours table', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(
      state(
        2,
        settings({
          shadow_enabled: true,
          filter_enabled: true,
          filter_dryrun: true,
          filter_sender_rules: [{ pattern: 'Bob', secs: 60, prob: 100 }],
        })
      )
    );
    vi.spyOn(api, 'getHostRepeaterStats').mockResolvedValue({
      ...emptyStats,
      by_reason: { 'forward:flood': 5, 'dryrun:filter_sender': 2 },
      region_gate: {
        enabled: true,
        level: 2,
        max_level: 3,
        duty_percent: 7,
        threshold: 5,
        hysteresis: 2,
        wildcard_gated: true,
        gated_regions: ['nl'],
      },
      filter: {
        enabled: true,
        dryrun: true,
        totals: { hops: 0, sender: 2, snr: 3, allow: 4 },
        air_ms: 812.4,
        dryrun_hits: 2,
        hops: {},
        rate: {},
        hash: { size: { '1B': 0, '2B': 0, '3B': 0, '4B': 0 }, top_types: {} },
        malformed: { short: 0, time: 0, empty: 0, utf8: 0 },
        channels: [],
        top_sources: [],
        advert: { window_h: 0, cache: 0, cache_size: 65536 },
        age: { max_mins: 0, clock_set: true },
        paths: [],
        senders: [{ pattern: 'Bob', secs: 60, prob: 100, drops: 2, pass: 1 }],
        texts: [],
        watch: [],
        watch_private: [],
        allow: [
          { pattern: 'Alice', channel: 'Public', hash: '11', hits: 4 },
          { pattern: 'Eve', channel: 'any', hits: 0 },
        ],
        snr: { min_db: -7.5 },
      },
      neighbors: {
        count: 1,
        version: 1,
        poll: {
          running: false,
          last_started: 1_700_000_000,
          last_finished: 1_700_000_070,
          next_due: 1_700_086_470,
          discovered: 1,
          queried: 1,
          responded: 1,
          last_error: null,
        },
        neighbors: [
          {
            pubkey: 'ab'.repeat(32),
            snr: 6.5,
            heard_secs_ago: 120,
            scopes: '*,nl',
            status: 'responded',
          },
        ],
      },
    });
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );

    expect(
      await screen.findByText('DMC filter (dry-run: counted, still forwarded)')
    ).toBeInTheDocument();
    expect(screen.getByText('Dry-run: Filter: sender rule')).toBeInTheDocument();
    expect(screen.getByText('Saved airtime: 812 ms')).toBeInTheDocument();
    expect(
      screen.getByText(/Region gate: level 2 of 3, transmitting 7% of the last minute\./)
    ).toHaveTextContent('Closed now: *, nl');
    expect(screen.getByText('sender: 2 | snr: 3')).toBeInTheDocument(); // allow is not a drop
    expect(
      screen.getByText('Let past the sender and text rules: Alice@Public: 4')
    ).toBeInTheDocument();
    expect(screen.getByText('2 dropped, 1 passed')).toBeInTheDocument();
    expect(screen.getByText('Neighbors: 1')).toBeInTheDocument();
    expect(screen.getByText('abababababab')).toBeInTheDocument();
    expect(screen.getByText('*,nl')).toBeInTheDocument();
    expect(screen.getByText('responded')).toBeInTheDocument();
  });

  it('shows the newer filter counters and resets the daily counts', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(
      state(2, settings({ shadow_enabled: true, filter_enabled: true }))
    );
    const reset = vi
      .spyOn(api, 'resetHostRepeaterWhitelistLimit')
      .mockResolvedValue({ status: 'ok' });
    vi.spyOn(api, 'getHostRepeaterStats').mockResolvedValue({
      ...emptyStats,
      by_reason: {
        filter_loop: 1,
        filter_unscoped: 2,
        filter_advert_time: 3,
        filter_whitelist: 4,
      },
      airtime: { ...emptyStats.airtime, hour_used_ms: 1200, hour_budget_ms: 32400 },
      filter: {
        enabled: true,
        dryrun: false,
        totals: { loop: 1, unscoped: 2, advert_time: 3, whitelist: 4 },
        air_ms: 0,
        dryrun_hits: 0,
        hops: {},
        rate: {},
        hash: { size: {}, top_types: {} },
        malformed: {},
        channels: [],
        top_sources: [],
        advert: {
          window_h: 0,
          cache: 0,
          cache_size: 65536,
        },
        advert_time: { enabled: true, skew_mins: 60, replay: 1, future: 2 },
        loop: { enabled: true, types: { GRP_TXT: 1 } },
        path_first: { hops: 1, later: 7 },
        unscoped: { hops_max: { ADVERT: 3 }, drops: { ADVERT: 2 } },
        whitelist: {
          enabled: true,
          channels: 1,
          limit: {
            per_day: 20,
            hour: 0,
            passed: 30,
            over: 4,
            checks: 1,
            blocked: 2,
            next_check_secs: 9000,
            unlisted: [
              { hash: '5a', count: 24, state: 'over' },
              { hash: 'c3', count: 1, state: 'held' },
              { hash: '7f', count: 2, state: 'ok' },
            ],
          },
        },
        age: { max_mins: 0, clock_set: true },
        paths: [],
        senders: [],
        texts: [],
        watch: [],
        watch_private: [],
        allow: [],
        snr: { min_db: null },
      },
    });
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );

    for (const text of [
      'Filter: loop in the path',
      'Filter: too many hops without a region',
      'Filter: advert time',
      'Filter: channel not on the whitelist',
      'Loops: GRP_TXT: 1',
      'Too many hops without a region: ADVERT: 2',
      'Blocked prefix past the first hops, forwarded: 7',
      'Advert time: 1 not newer, 2 too far ahead',
      'Unlisted channels (20 a day): 30 passed, 4 over, 2 blocked now. Next check in about 2.5 h.',
      'Today per hash: 5a: 24 (over the limit), c3: 1 (blocked since yesterday), 7f: 2',
      'Counted for this band in the last hour: 1200 ms of 32400 ms',
    ]) {
      expect(await screen.findByText(text)).toBeInTheDocument();
    }
    await userEvent.click(screen.getByRole('button', { name: 'Reset the daily counts' }));
    expect(reset).toHaveBeenCalledOnce();
  });

  it('shows the lifetime totals and resets them separately from the session', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(
      state(2, settings({ shadow_enabled: true }))
    );
    vi.spyOn(api, 'getHostRepeaterStats').mockResolvedValue({
      ...emptyStats,
      rx_delay: {
        enabled: true,
        held: 4,
        yielded: 3,
        pending: 1,
        delay_ms: { count: 4, p50: 300, p95: 900, p99: 900, max: 900 },
      },
      advert_limiter: { enabled: true, tracked: 5, allowed: 9, dropped: 2 },
      lifetime: {
        since: 1_700_000_000,
        runs: 3,
        persisted: true,
        observed: 1234,
        would_forward: 500,
        would_drop: 734,
        forward_airtime_total_ms: 65_000,
        rx_delayed: 4,
        rx_delay_yielded: 3,
        by_reason: {},
        by_type: {},
        policy_matches: {},
      },
    });
    const reset = vi.spyOn(api, 'resetHostRepeaterStats').mockResolvedValue({ status: 'ok' });
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );

    expect(await screen.findByText('Lifetime totals')).toBeInTheDocument();
    expect(screen.getByText(/3 server runs/)).toBeInTheDocument();
    expect(screen.getByText(/Observed 1234, would forward 500/)).toBeInTheDocument();
    expect(screen.getByText(/Held 4 weak floods; 3 were relayed/)).toBeInTheDocument();
    expect(screen.getByText(/Advert limiter: 9 allowed, 2 dropped, 5 nodes/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Reset lifetime' }));
    await waitFor(() => expect(reset).toHaveBeenCalledWith(true));
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(reset).toHaveBeenCalledWith(false));
  });

  it('reloads the latest version after a 409 conflict', async () => {
    const get = vi
      .spyOn(api, 'getHostRepeater')
      .mockResolvedValueOnce(state(1))
      .mockResolvedValueOnce(state(4, settings({ flood_max: 10 })));
    vi.spyOn(api, 'saveHostRepeaterSettings').mockRejectedValue(new ApiError('stale', 409));
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );

    await userEvent.click(await screen.findByRole('checkbox', { name: 'Admin switch' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save host repeater settings' }));

    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('checkbox', { name: 'Admin switch' })).not.toBeChecked();
  });

  it('shows validation errors instead of saving', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(state(1));
    vi.spyOn(api, 'validateHostRepeaterSettings').mockResolvedValue({
      valid: false,
      errors: [{ loc: 'flood_max', msg: 'Input should be less than or equal to 64' }],
    });
    const save = vi.spyOn(api, 'saveHostRepeaterSettings');
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );

    await userEvent.click(await screen.findByRole('checkbox', { name: 'Admin switch' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save host repeater settings' }));

    expect(await screen.findByText(/less than or equal to 64/)).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('follows a change made in another browser when there are no local edits', async () => {
    const get = vi
      .spyOn(api, 'getHostRepeater')
      .mockResolvedValueOnce(state(1))
      .mockResolvedValueOnce(state(2, settings({ admin_enabled: true })));
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );
    const admin = await screen.findByRole('checkbox', { name: 'Admin switch' });
    expect(admin).not.toBeChecked();

    act(() => {
      emitHostRepeaterEvent({
        version: 2,
        settings: settings({ admin_enabled: true }),
        state: 'off',
        env_enabled: false,
      });
    });

    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Admin switch' })).toBeChecked()
    );
  });

  it('keeps local edits and offers a reload when another browser saves', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(state(1));
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Admin switch' }));

    act(() => {
      emitHostRepeaterEvent({ version: 2, settings: settings(), state: 'off', env_enabled: false });
    });

    expect(
      await screen.findByText('These settings were changed in another browser.')
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Admin switch' })).toBeChecked();
  });

  it("pre-fills an empty region list with the radio's flood scopes without saving", async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(state(1));
    const save = vi.spyOn(api, 'saveHostRepeaterSettings');
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={['nl', 'be']}
        repeaters={[]}
        contacts={[]}
      />
    );

    expect(await screen.findByText(/Pre-filled with the radio's flood scopes/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Rule for region nl' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Rule for region be' })).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('does not pre-fill when regions were already saved', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(
      state(1, settings({ regions: [{ name: 'de', parent: null, deny_flood: false }] }))
    );
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={['nl']}
        repeaters={[]}
        contacts={[]}
      />
    );

    expect(await screen.findByRole('combobox', { name: 'Rule for region de' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Rule for region nl' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Pre-filled/)).not.toBeInTheDocument();
  });

  it('imports a region tree from a repeater only after confirmation', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(state(1));
    const fetchRegions = vi.spyOn(api, 'repeaterRegions').mockResolvedValue({
      regions: [
        { name: '*', depth: 0, flood_allowed: false, is_home: false },
        { name: 'nl', depth: 1, flood_allowed: true, is_home: false },
        { name: 'nl-nh', depth: 2, flood_allowed: true, is_home: true },
      ],
      raw: null,
      truncated: false,
      source: 'cli',
    });
    const repeater = { public_key: 'ab'.repeat(32), name: 'Hill', type: 2 } as Contact;
    const confirm = confirmMock
      .mockReset()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[repeater]}
        contacts={[repeater]}
      />
    );

    await userEvent.selectOptions(
      await screen.findByLabelText('Import from a repeater'),
      repeater.public_key
    );
    const importButton = screen.getByRole('button', { name: 'Import' });
    await userEvent.click(importButton);
    expect(confirm).toHaveBeenCalledOnce();
    expect(fetchRegions).not.toHaveBeenCalled();

    await userEvent.click(importButton);
    await waitFor(() => expect(fetchRegions).toHaveBeenCalledWith(repeater.public_key));
    expect(await screen.findByRole('combobox', { name: 'Parent of region nl-nh' })).toHaveValue(
      'nl'
    );
    expect(screen.getByLabelText('Home region')).toHaveValue('nl-nh');
    expect(
      screen.getByRole('checkbox', { name: 'Forward floods without a region' })
    ).not.toBeChecked();
  });

  it('hides the arm controls entirely while the server switch (env) is off', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(state(1));
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );

    await screen.findByRole('checkbox', { name: 'Shadow mode' });
    expect(
      screen.getByText(/Server switch MESHCORE_HOST_REPEATER_ENABLED: off/)
    ).toBeInTheDocument();
    expect(screen.queryByText('Live repeating (armed mode)')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Arm live repeating...' })).not.toBeInTheDocument();
  });

  it('keeps Arm disabled and lists the blockers while a precondition fails', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(
      armable(1, {
        settings: settings({ admin_enabled: false, shadow_enabled: true }),
        capabilities: { ...armable(1).capabilities, arm_blockers: ['admin_switch_off'] },
      })
    );
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );

    expect(await screen.findByRole('button', { name: 'Arm live repeating...' })).toBeDisabled();
    expect(screen.getByText(/admin switch is off/)).toBeInTheDocument();
  });

  it('arms only after the confirmation checkbox and shows the kill switch', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(armable(1));
    const setMode = vi.spyOn(api, 'setHostRepeaterMode').mockImplementation(async () => {
      // Once armed, the stats poll reports live forwards.
      vi.spyOn(api, 'getHostRepeaterStats').mockResolvedValue({
        ...emptyStats,
        tx: { ...emptyStats.tx!, armed: true, sent: 3, sent_airtime_ms: 360 },
      });
      return armable(1, { state: 'armed', armed_since: 1_700_000_000 });
    });
    const disarm = vi
      .spyOn(api, 'disarmHostRepeater')
      .mockResolvedValue(armable(1, { disarm_reason: 'user' }));
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Arm live repeating...' }));
    const armNow = screen.getByRole('button', { name: 'Arm now' });
    expect(armNow).toBeDisabled();
    expect(screen.getByText(/retransmit other nodes' packets on 869.618 MHz/)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('checkbox', { name: /I understand this transmits on air/ })
    );
    expect(armNow).toBeEnabled();
    expect(setMode).not.toHaveBeenCalled();

    await userEvent.click(armNow);
    await waitFor(() => expect(setMode).toHaveBeenCalledWith('armed', true));
    expect(await screen.findByText('Live repeating is ON')).toBeInTheDocument();
    expect(screen.getByText('State:').nextSibling).toHaveTextContent('Armed (live)');
    expect(screen.getByText('Live forwards')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Disarm (kill switch)' }));
    await waitFor(() => expect(disarm).toHaveBeenCalledOnce());
    expect(await screen.findByText(/Disarmed: stopped by the operator/)).toBeInTheDocument();
    expect(screen.queryByText('Live repeating is ON')).not.toBeInTheDocument();
  });

  it('shows a pending re-arm and can cancel it', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(
      armable(1, { disarm_reason: 'radio_disconnected', rearm_pending: true })
    );
    const disarm = vi
      .spyOn(api, 'disarmHostRepeater')
      .mockResolvedValue(armable(1, { disarm_reason: 'user' }));
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );
    const cancel = await screen.findByRole('button', { name: 'Cancel re-arming' });
    expect(screen.getByRole('status')).toHaveTextContent('Re-arms automatically');
    await userEvent.click(cancel);
    expect(disarm).toHaveBeenCalledOnce();
    await waitFor(() => expect(cancel).not.toBeInTheDocument());
  });

  it('shows the blockers from a 409 when arming is refused', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(armable(1));
    vi.spyOn(api, 'setHostRepeaterMode').mockRejectedValue(
      new ApiError('cannot arm', 409, { message: 'cannot arm', blockers: ['firmware_repeat_on'] })
    );
    const errorToast = vi.spyOn(toast, 'error');
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Arm live repeating...' }));
    await userEvent.click(
      screen.getByRole('checkbox', { name: /I understand this transmits on air/ })
    );
    await userEvent.click(screen.getByRole('button', { name: 'Arm now' }));

    await waitFor(() =>
      expect(errorToast).toHaveBeenCalledWith('Could not arm the host repeater', {
        description: 'firmware client repeat is on',
      })
    );
    expect(screen.queryByText('Live repeating is ON')).not.toBeInTheDocument();
  });

  it('follows an armed state pushed by another browser even with local edits', async () => {
    vi.spyOn(api, 'getHostRepeater').mockResolvedValue(armable(1));
    render(
      <HostRepeaterSettings
        health={health(false)}
        floodScopeRegions={[]}
        repeaters={[]}
        contacts={[]}
      />
    );
    await userEvent.click(
      await screen.findByRole('checkbox', { name: 'Re-arm after a radio reconnect' })
    );

    act(() => {
      emitHostRepeaterEvent({
        version: 2,
        settings: settings({ admin_enabled: true, shadow_enabled: true }),
        state: 'armed',
        env_enabled: true,
        armed_since: 1_700_000_000,
        disarm_reason: null,
        rearm_pending: false,
      });
    });

    expect(await screen.findByText('Live repeating is ON')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Re-arm after a radio reconnect' })).toBeChecked();
  });
});
