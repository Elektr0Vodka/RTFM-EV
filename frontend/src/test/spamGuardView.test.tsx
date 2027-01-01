import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n/I18nProvider';
import { SpamGuardView } from '../components/SpamGuardView';
import { SpamGuardStatusLine } from '../components/spamGuard/SpamGuardStatusLine';
import { CONTACT_TYPE_REPEATER } from '../types';
import type {
  Channel,
  Contact,
  HealthStatus,
  SpamBlock,
  SpamGuardReplayResult,
  SpamGuardState,
  SpamGuardTunables,
  SpamPatternResult,
  SpamTotals,
} from '../types';
import { setBotListsState } from '../utils/botLists';
import { formatDateTime } from '../utils/dateTimeFormat';
import { emitSpamGuardEvent } from '../utils/spamGuardEvents';
import { requestSpamGuardTab } from '../utils/spamGuardNavigation';
import { confirmMock } from './confirmMock';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

const mocks = vi.hoisted(() => ({
  getSpamGuard: vi.fn(),
  saveSpamGuardSettings: vi.fn(),
  spamGuardAction: vi.fn(),
  trySpamGuardPattern: vi.fn(),
  getSpamGuardRules: vi.fn(),
  spamGuardEvidenceUrl: vi.fn(),
  replaySpamGuard: vi.fn(),
  getOpenHopPolicy: vi.fn(),
  getFilterProfiles: vi.fn(),
  getSpamGuardKnown: vi.fn(),
  getSpamGuardContacts: vi.fn(),
  getSpamGuardMetrics: vi.fn(),
  getBotLists: vi.fn(),
}));

vi.mock('../api', () => ({
  api: mocks,
  ApiError: class ApiError extends Error {
    status = 0;
  },
}));

vi.mock('../components/spamGuard/SpamSourcesMap', () => ({
  SpamSourcesMap: ({ points }: { points: { label: string }[] }) => (
    <div data-testid="spam-map">{points.map((p) => p.label).join(';')}</div>
  ),
}));

const PUBLIC = '8B3387E9C5CDEA6AC9E5EDBAA115CD72';
const OTHER = 'EE'.repeat(16);
const CLUB = 'CC'.repeat(16);
const NOW = Date.now() / 1000;

const TUNABLES: SpamGuardTunables = {
  enable_hop_rules: true,
  hop_match_mode: 'contains_known',
  mark_hop_catches: false,
  hop_random_senders: 3,
  hop_new_senders: 6,
  hop_campaign_senders: 3,
  hop_random_senders_long: 5,
  enable_rotation_guard: true,
  auto_lockdown: true,
  auto_protect: false,
  rotate_first_hops: 3,
  route_memory_days: 7,
  max_paths_per_hop: 50,
  max_origins_per_route: 60,
  enable_text_rules: true,
  text_distinct_senders: 3,
  similarity: 65,
  min_rule_chars: 14,
  dedupe_enabled: true,
  dedupe_scope: 'others',
  dedupe_seconds: 900,
  dedupe_min_chars: 30,
  text_rule_chars: 40,
  repeat_guard: true,
  repeat_max: 3,
  repeat_window_seconds: 600,
  repeat_block_seconds: 3600,
  known_min_msgs: 3,
  known_days: 30,
  hold_links: 'campaign',
  name_score_threshold: 3,
  random_name_patterns: ['(?=.*\\d)(?=.*[a-z])[a-z0-9]{8}'],
  malformed_signal: false,
  detect_unreadable: true,
  learn_known: true,
  window_seconds: 600,
  long_window_seconds: 7200,
  block_ttl_seconds: 21600,
  hop_block_ttl_seconds: 7200,
  spam_text_hours: 168,
  max_total_rules: 300,
  evidence_log: false,
  evidence_days: 7,
};

function totals(overrides: Partial<SpamTotals> = {}): SpamTotals {
  return {
    messages: 40,
    stopped: 6,
    let_through: 2,
    held_genuine: 1,
    airtime_ms: 4200,
    spam: 8,
    stop_rate: 75,
    spam_share: 20,
    ...overrides,
  };
}

function block(overrides: Partial<SpamBlock>): SpamBlock {
  return {
    key: 'hop:27',
    kind: 'hop',
    value: '27',
    channel: null,
    reason: 'hop_random',
    source: 'hop',
    created: NOW - 60,
    expires: NOW + 3600,
    detail: { count: 3 },
    hits: 4,
    last_hit: NOW - 10,
    observe: false,
    match: null,
    sender: null,
    paths: [],
    ignored_paths: [],
    user_allowed: [],
    gated: true,
    mode: 'contains_known',
    ...overrides,
  };
}

function makeState(overrides: Partial<SpamGuardState> = {}): SpamGuardState {
  return {
    enabled: true,
    version: 4,
    mode: 'monitor',
    paused: false,
    backend: 'host',
    backend_state: 'off',
    blocks: 2,
    lockdown: false,
    settings: {
      mode: 'monitor',
      paused: false,
      sensitivity: 'balanced',
      overrides: {},
      channels: [{ key: PUBLIC, name: 'Public' }],
      allow_hops: [],
      allow_senders: [],
      deny_senders: [],
      trust_contacts: true,
      trust_allow_senders: true,
      allow_texts: [],
    },
    tunables: TUNABLES,
    defaults: TUNABLES,
    presets: {
      relaxed: { similarity: 80, text_distinct_senders: 4 },
      balanced: { similarity: 65, text_distinct_senders: 3 },
      strict: { similarity: 55, text_distinct_senders: 2 },
    },
    health: {
      state: 'ok',
      problems: [],
      warnings: [],
      running: true,
      backend: 'host',
      backend_state: 'off',
      rules_expected: 0,
      rules_present: 0,
      sync_state: null,
      repairs: 0,
      last_sync_at: null,
      last_message_at: NOW - 120,
      last_saved_at: NOW - 30,
    },
    metrics: {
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
      sources: [
        { hop: '27', d7: 9, d1: 4, last: NOW - 300, blocked: true, allowed: false },
        { hop: 'A1', d7: 2, d1: 0, last: NOW - 90000, blocked: false, allowed: false },
        { hop: 'DIRECT', d7: 1, d1: 1, last: NOW - 50, blocked: false, allowed: false },
      ],
      since: NOW - 86400,
    },
    block_list: [
      block({}),
      block({
        key: 'text:abc',
        kind: 'text',
        value: 'cheap radios today',
        channel: PUBLIC,
        reason: 'campaign',
        source: 'campaign',
        detail: { senders: 3 },
        gated: false,
        mode: null,
      }),
    ],
    held: [
      {
        ts: NOW - 40,
        sender: 'Newcomer',
        text: 'hello from a new person',
        channel: PUBLIC,
        path: ['27', 'B1'],
        matched: 'hop:27',
        kind: 'hop',
        message_id: 77,
      },
    ],
    messages: [
      {
        ts: NOW - 20,
        message_id: 91,
        sender: 'UD6DWREK',
        text: 'Amazing offer cheap radios today',
        channel: PUBLIC,
        path: ['27', 'B1'],
        name_score: 6,
        random: true,
        disguised: false,
        known: false,
        exempt: false,
        matched: 'text:abc',
        spam: true,
        campaign: 0,
      },
      {
        ts: NOW - 30,
        message_id: 90,
        sender: 'Dave',
        text: 'evening all',
        channel: PUBLIC,
        path: [],
        name_score: 0,
        random: false,
        disguised: false,
        known: true,
        exempt: false,
        matched: null,
        spam: false,
        campaign: null,
      },
    ],
    campaigns: [
      {
        id: 0,
        senders: 3,
        messages: 3,
        suspect: true,
        strong: true,
        confirmed: true,
        sample: 'Amazing offer cheap radios today',
        last: NOW - 20,
      },
    ],
    activity: [{ ts: NOW - 60, event: 'block_started', key: 'hop:27', kind: 'hop' }],
    known_names: ['Dave'],
    contact_names: 2,
    suppressed: {},
    private_channels: [],
    bot_forward: { state: 'off', channels: 0, names: 0 },
    ...overrides,
  };
}

const CHANNELS = [
  { key: PUBLIC, name: 'Public' },
  { key: OTHER, name: '#other' },
] as Channel[];

const CONTACTS = [
  {
    public_key: '27ab' + '00'.repeat(30),
    name: 'Hilltop',
    type: CONTACT_TYPE_REPEATER,
    lat: 52.1,
    lon: 5.1,
  },
  { public_key: '27cd' + '00'.repeat(30), name: 'Valley', type: CONTACT_TYPE_REPEATER },
  { public_key: '27ef' + '00'.repeat(30), name: 'Not a repeater', type: 1 },
] as Contact[];

async function renderView(
  state: SpamGuardState = makeState(),
  channels: Channel[] = CHANNELS,
  health: HealthStatus | null = null
) {
  mocks.getSpamGuard.mockResolvedValue(state);
  render(
    <I18nProvider>
      <SpamGuardView contacts={CONTACTS} channels={channels} health={health} />
    </I18nProvider>
  );
  await screen.findByRole('tab', { name: 'Overview' });
  await waitFor(() => expect(screen.queryByText('Loading RichGuard...')).toBeNull());
}

function openTab(name: RegExp | string) {
  fireEvent.click(screen.getByRole('tab', { name }));
}

/** Settings tab: find a channel by name and add it to the protected ones. */
function protectChannel(name: string) {
  fireEvent.change(screen.getByLabelText('Search your channels to protect one'), {
    target: { value: name },
  });
  fireEvent.click(screen.getByRole('button', { name: `Protect ${name}` }));
}

function protectedChannels() {
  return within(screen.getByTestId('spam-protected-channels'));
}

beforeEach(() => {
  vi.clearAllMocks();
  // Which list groups are folded is remembered in the browser.
  localStorage.clear();
  setBotListsState(null);
  mocks.getBotLists.mockResolvedValue({
    lists: [],
    exceptions: [],
    effective: { names: [], keys: [] },
    limits: { entries_per_list: 1000, effective: 5000 },
    forward: { state: 'off', channels: 0, names: 0 },
  });
  mocks.spamGuardAction.mockImplementation(async () => ({ result: {}, state: makeState() }));
  mocks.getSpamGuardKnown.mockResolvedValue({ total: 0, people: [] });
  mocks.getSpamGuardContacts.mockResolvedValue({ total: 0, names: [] });
  mocks.saveSpamGuardSettings.mockImplementation(async () => makeState({ version: 5 }));
  mocks.getFilterProfiles.mockResolvedValue({
    kind: 'spam_guard',
    profiles: [],
    in_use: null,
    limits: { per_kind: 100 },
  });
});

describe('SpamGuardView overview', () => {
  it('shows the graphs for one channel when picked, and remembers it', async () => {
    localStorage.removeItem('spamGuardChartChannel');
    const state = makeState();
    mocks.getSpamGuardMetrics.mockResolvedValue({
      ...state.metrics,
      channel: OTHER,
      channel_since: NOW - 3600,
    });
    await renderView({
      ...state,
      settings: {
        ...state.settings,
        channels: [
          { key: PUBLIC, name: 'Public' },
          { key: OTHER, name: '#other' },
        ],
      },
    });
    const picker = screen.getByLabelText('Show the graphs for');
    expect(picker).toHaveValue('');
    fireEvent.change(picker, { target: { value: OTHER } });
    await waitFor(() => expect(mocks.getSpamGuardMetrics).toHaveBeenCalledWith(OTHER));
    expect(await screen.findByText(/Counted per channel since/)).toBeInTheDocument();
    expect(localStorage.getItem('spamGuardChartChannel')).toBe(OTHER);
    localStorage.removeItem('spamGuardChartChannel');
  });

  it('says when it switches to Protect by itself and can stay in Monitor', async () => {
    await renderView(
      makeState({
        auto_protect: { since: NOW - 3600, due: NOW + 86400, spam: 4, held: 0, waiting: null },
      })
    );
    const line = screen.getByTestId('spam-auto-protect');
    expect(within(line).getByText(/Switches to Protect by itself on/)).toBeInTheDocument();
    expect(within(line).queryByRole('button', { name: 'Watch again' })).toBeNull();
    fireEvent.click(within(line).getByRole('button', { name: 'Stay in Monitor' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('stay_in_monitor', {}, undefined)
    );
  });

  it('says what auto-Protect waits for and can watch again', async () => {
    await renderView(
      makeState({
        auto_protect: {
          since: NOW - 3600,
          due: NOW + 86400,
          spam: 4,
          held: 0,
          waiting: 'marked_genuine',
        },
      })
    );
    const line = screen.getByTestId('spam-auto-protect');
    expect(within(line).getByText(/you marked a message/)).toBeInTheDocument();
    fireEvent.click(within(line).getByRole('button', { name: 'Watch again' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('watch_again', {}, undefined)
    );
  });

  it('shows no auto-Protect line when it is off', async () => {
    await renderView();
    expect(screen.queryByTestId('spam-auto-protect')).toBeNull();
  });

  it('has no channel picker with one protected channel', async () => {
    await renderView();
    expect(screen.queryByLabelText('Show the graphs for')).toBeNull();
  });

  it('shows mode, health and the numbers', async () => {
    await renderView();
    expect(screen.getByRole('button', { name: 'Monitor' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Protect' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(screen.getByText('Working')).toBeInTheDocument();
    expect(screen.getByText('Forwarding backend: host repeater (off)')).toBeInTheDocument();
    // Once in the health summary, once next to Lockdown, which lets them through.
    expect(screen.getAllByText('Known people: 1')).toHaveLength(2);
    // Stop rate, once for 24 hours and once for 7 days.
    expect(screen.getAllByText('75%')).toHaveLength(2);
    expect(screen.getByRole('img', { name: 'Spam per hour, last 24 hours' })).toBeInTheDocument();
    // The Active blocks tab carries the number of active blocks.
    expect(screen.getByRole('tab', { name: 'Active blocks (2)' })).toBeInTheDocument();
  });

  it('saves the whole settings document with the current version when the mode changes', async () => {
    await renderView();
    fireEvent.click(screen.getByRole('button', { name: 'Protect' }));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalledTimes(1));
    const [version, settings] = mocks.saveSpamGuardSettings.mock.calls[0];
    expect(version).toBe(4);
    expect(settings).toMatchObject({ mode: 'protect', sensitivity: 'balanced' });
  });

  it('changes sensitivity and pauses through the same save', async () => {
    await renderView();
    fireEvent.change(screen.getByLabelText('Sensitivity'), { target: { value: 'strict' } });
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalledTimes(1));
    expect(mocks.saveSpamGuardSettings.mock.calls[0][1]).toMatchObject({ sensitivity: 'strict' });
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalledTimes(2));
    expect(mocks.saveSpamGuardSettings.mock.calls[1][1]).toMatchObject({ paused: true });
  });

  it('words health problems and warnings', async () => {
    const state = makeState();
    await renderView({
      ...state,
      mode: 'protect',
      health: { ...state.health, state: 'warn', warnings: ['host_not_armed'] },
    });
    expect(screen.getByText('Check')).toBeInTheDocument();
    expect(screen.getByText(/host repeater is not armed/)).toBeInTheDocument();
  });

  it('shows only Bot lists while RichGuard is switched off', async () => {
    const state = makeState();
    mocks.getSpamGuard.mockResolvedValue({
      ...state,
      enabled: false,
      health: { ...state.health, state: 'off', running: false },
    });
    render(
      <I18nProvider>
        <SpamGuardView contacts={CONTACTS} channels={CHANNELS} />
      </I18nProvider>
    );
    expect(await screen.findByText(/RichGuard is switched off/)).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Bot lists']);
    expect(screen.getByRole('tab', { name: 'Bot lists' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('No bot lists yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Protect' })).toBeNull();
  });

  it('has a Bot lists tab that saves Hide bots through the app settings', async () => {
    const onSave = vi.fn();
    mocks.getSpamGuard.mockResolvedValue(makeState());
    render(
      <I18nProvider>
        <SpamGuardView
          contacts={CONTACTS}
          channels={CHANNELS}
          hideBots
          onSaveAppSettings={onSave}
        />
      </I18nProvider>
    );
    await screen.findByRole('tab', { name: 'Overview' });
    openTab('Bot lists');
    const hide = await screen.findByLabelText('Hide bots in chat');
    expect(hide).toBeChecked();
    fireEvent.click(hide);
    expect(onSave).toHaveBeenCalledWith({ hide_bots: false });
  });

  it('opens at the tab another page asked for, also while it is open', async () => {
    requestSpamGuardTab('bot-lists');
    await renderView();
    expect(screen.getByRole('tab', { name: 'Bot lists' })).toHaveAttribute('aria-selected', 'true');
    act(() => requestSpamGuardTab('sources'));
    expect(screen.getByRole('tab', { name: 'Spam sources' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  it('refetches when a spam_guard event arrives', async () => {
    await renderView();
    expect(mocks.getSpamGuard).toHaveBeenCalledTimes(1);
    emitSpamGuardEvent({
      enabled: true,
      version: 4,
      mode: 'monitor',
      paused: false,
      backend: 'host',
      backend_state: 'off',
      blocks: 3,
      lockdown: false,
    });
    await waitFor(() => expect(mocks.getSpamGuard).toHaveBeenCalledTimes(2), { timeout: 2000 });
  });

  it('shows a load error', async () => {
    mocks.getSpamGuard.mockRejectedValue(new Error('boom'));
    render(
      <I18nProvider>
        <SpamGuardView contacts={[]} channels={[]} />
      </I18nProvider>
    );
    expect(await screen.findByText('Could not load RichGuard: boom')).toBeInTheDocument();
  });
});

describe('SpamGuardView blocks, lockdown and hand-made blocks', () => {
  it('words each block and its reason', async () => {
    await renderView();
    openTab(/^Active blocks/);
    const rows = screen.getAllByTestId('spam-block');
    expect(rows).toHaveLength(2);
    expect(
      within(rows[0]).getByText('Anything via repeater 27, except people it knows')
    ).toBeInTheDocument();
    expect(within(rows[0]).getByText('3 random-looking names')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Text "cheap radios today"')).toBeInTheDocument();
    expect(within(rows[1]).getByText(/Sent under 3 different names/)).toBeInTheDocument();
  });

  it('keeps routine duplicate blocks out of the list until asked', async () => {
    const state = makeState();
    await renderView({
      ...state,
      block_list: [
        ...state.block_list,
        block({
          key: 'text:dup',
          kind: 'text',
          value: 'evening all, anyone on tonight',
          channel: PUBLIC,
          reason: 'duplicate',
          source: 'dedupe',
          detail: {},
          gated: false,
          mode: null,
          sender: 'Dave',
        }),
      ],
    });
    openTab(/^Active blocks/);
    expect(screen.getByRole('heading', { name: 'Active blocks (2)' })).toBeInTheDocument();
    expect(screen.getAllByTestId('spam-block')).toHaveLength(2);
    fireEvent.click(screen.getByLabelText('Also show duplicate suppression (1)'));
    expect(screen.getAllByTestId('spam-block')).toHaveLength(3);
    expect(screen.getByText('Copies under other names are blocked | Public')).toBeInTheDocument();
  });

  it('says whose repeats a duplicate block holds back', async () => {
    const state = makeState();
    const duplicate = (key: string, extra: Partial<SpamBlock>) =>
      block({
        key,
        kind: 'text',
        value: `text of ${key}`,
        channel: PUBLIC,
        reason: 'duplicate',
        source: 'dedupe',
        detail: {},
        gated: false,
        mode: null,
        ...extra,
      });
    await renderView({
      ...state,
      block_list: [
        duplicate('text:same', { sender: 'Dave', sender_only: true }),
        duplicate('text:all', { sender: null }),
      ],
    });
    openTab(/^Active blocks/);
    fireEvent.click(screen.getByLabelText('Also show duplicate suppression (2)'));
    expect(screen.getByText('Repeats by the same name are blocked | Public')).toBeInTheDocument();
    expect(screen.getByText('Repeats by anyone are blocked | Public')).toBeInTheDocument();
  });

  it('removes, extends and observes a block', async () => {
    await renderView();
    openTab(/^Active blocks/);
    const row = screen.getAllByTestId('spam-block')[0];
    fireEvent.click(within(row).getByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('unblock', { key: 'hop:27' }, undefined)
    );
    fireEvent.click(within(row).getByRole('button', { name: 'Keep' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'extend',
        { key: 'hop:27', permanent: true },
        undefined
      )
    );
    fireEvent.click(within(row).getByRole('button', { name: 'Observe only' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'block_action',
        { key: 'hop:27', observe: true },
        undefined
      )
    );
  });

  it('offers the first-hop mode on the host repeater only', async () => {
    await renderView();
    openTab(/^Active blocks/);
    const row = screen.getAllByTestId('spam-block')[0];
    const select = within(row).getByRole('combobox');
    expect(within(select).getByText(/host repeater only/)).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'starts_at' } });
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'hop_mode',
        { key: 'hop:27', match: 'starts_at' },
        undefined
      )
    );
  });

  it('starts and ends a lockdown', async () => {
    await renderView();
    // Lockdown sits on Overview, under Mode and Sensitivity.
    fireEvent.change(screen.getByLabelText('Duration'), { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start lockdown' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('lockdown', { minutes: 120 }, undefined)
    );
    // Monitor mode: the page says a lockdown blocks nothing yet.
    expect(screen.getByText(/nothing is actually blocked/)).toBeInTheDocument();
  });

  it('shows an active lockdown with a way to end it', async () => {
    const state = makeState();
    await renderView({
      ...state,
      lockdown: true,
      block_list: [
        block({
          key: 'lockdown',
          kind: 'lockdown',
          value: null,
          reason: 'lockdown',
          source: 'lockdown',
          detail: { minutes: 30 },
          mode: null,
        }),
      ],
    });
    // Lockdown sits on Overview, under Mode and Sensitivity.
    expect(screen.getByText(/Lockdown active/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'End lockdown' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('lockdown', { minutes: 0 }, undefined)
    );
  });

  it('lets a held genuine sender through', async () => {
    await renderView();
    openTab('Blocking by source repeater');
    expect(screen.getByText('Possibly genuine, held')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Let through' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'not_spam',
        { sender: 'Newcomer', matched: 'hop:27' },
        77
      )
    );
  });

  it('empties the held list', async () => {
    await renderView();
    openTab('Blocking by source repeater');
    const section = screen.getByText('Possibly genuine, held').closest('section')!;
    fireEvent.click(within(section).getByRole('button', { name: 'Clear list' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('clear_held', {}, undefined)
    );
  });

  it('blocks a repeater on one channel only', async () => {
    const state = makeState();
    await renderView({
      ...state,
      settings: {
        ...state.settings,
        channels: [
          { key: PUBLIC, name: 'Public' },
          { key: OTHER, name: '#other' },
        ],
      },
    });
    openTab('Blocking by source repeater');
    const scope = screen.getByLabelText('Channel for the repeater block');
    expect(
      within(scope)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['All protected channels', 'Public', '#other']);
    fireEvent.change(scope, { target: { value: OTHER } });
    fireEvent.change(screen.getByLabelText('Repeater hash'), { target: { value: '5C20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Block repeater' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'block_hop',
        { hop: '5C20', channel: OTHER },
        undefined
      )
    );
  });

  it('puts the hand-made blocks above the settings of their tab', async () => {
    await renderView();
    const order = (...texts: string[]) => {
      const all = document.body.textContent ?? '';
      const at = texts.map((text) => all.indexOf(text));
      expect(at).not.toContain(-1);
      expect(at).toEqual([...at].sort((a, b) => a - b));
    };
    openTab('Blocking by source repeater');
    order('Block a repeater yourself', 'How to block a repeater', 'Save settings');
    openTab('Blocking by message text');
    order(
      'Block a text yourself',
      'Block a pattern yourself',
      'Automatic blocks last for',
      'Save settings'
    );
  });

  it('says a typed repeater is not blocked until Block repeater is pressed', async () => {
    mocks.spamGuardAction.mockResolvedValue({ result: {}, state: makeState() });
    await renderView();
    openTab('Blocking by source repeater');
    expect(screen.queryByText(/This block is not made yet/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Repeater hash'), { target: { value: '924F' } });
    expect(screen.getByText(/Save settings does not do it/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Block repeater' }));
    await waitFor(() => expect(screen.queryByText(/This block is not made yet/)).toBeNull());
    expect(screen.getByLabelText('Repeater hash')).toHaveValue('');
  });

  it('blocks a repeater chosen from the list, showing the hash and who shares it', async () => {
    await renderView();
    openTab('Blocking by source repeater');
    fireEvent.click(screen.getByRole('button', { name: 'Choose from known repeaters' }));
    const rows = screen.getAllByTestId('node-picker-option');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Hilltop'),
      expect.stringContaining('Valley'),
    ]);
    fireEvent.change(screen.getByLabelText('Search nodes'), { target: { value: 'hill' } });
    fireEvent.click(screen.getByRole('button', { name: /Hilltop/ }));

    // 2 bytes by default: the recent messages only carried the 1 byte hash, so 1 byte.
    expect(screen.getByLabelText('Repeater hash')).toHaveValue('27');
    const preview = screen.getByTestId('repeater-hop-preview');
    expect(preview).toHaveTextContent('Will block hash 27 (1 byte).');
    expect(preview).toHaveTextContent('blocked along with it: Valley');

    fireEvent.click(screen.getByRole('radio', { name: /2 bytes: 27AB/ }));
    expect(screen.getByLabelText('Repeater hash')).toHaveValue('27AB');
    expect(preview).toHaveTextContent('No other known repeater has this hash.');
    fireEvent.click(screen.getByRole('button', { name: 'Block repeater' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('block_hop', { hop: '27AB' }, undefined)
    );
  });

  it('shows who has a typed hash and refuses one that is none', async () => {
    await renderView();
    openTab('Blocking by source repeater');
    const input = screen.getByLabelText('Repeater hash');
    const button = screen.getByRole('button', { name: 'Block repeater' });

    fireEvent.change(input, { target: { value: '2' } });
    expect(button).toBeDisabled();
    expect(screen.getByText(/A repeater hash is 2, 4 or 6 hex characters/)).toBeInTheDocument();
    expect(screen.queryByTestId('repeater-hop-preview')).toBeNull();

    fireEvent.change(input, { target: { value: '27' } });
    const preview = screen.getByTestId('repeater-hop-preview');
    expect(preview).toHaveTextContent('all blocked: Hilltop, Valley');
    // hop:27 is already blocked in this state.
    expect(preview).toHaveTextContent('27 is already blocked.');
  });

  it('blocks a repeater and a text by hand', async () => {
    await renderView();
    openTab('Blocking by source repeater');
    fireEvent.change(screen.getByLabelText('Repeater hash'), { target: { value: '5C' } });
    fireEvent.click(screen.getByRole('button', { name: 'Block repeater' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('block_hop', { hop: '5C' }, undefined)
    );
    // The text half of "block something yourself" is on the message text tab.
    expect(screen.queryByRole('button', { name: 'Block text' })).toBeNull();
    openTab('Blocking by message text');
    expect(screen.queryByRole('button', { name: 'Block repeater' })).toBeNull();
    const blockText = screen.getByRole('button', { name: 'Block text' });
    fireEvent.change(screen.getByLabelText(/Text \(at least 12/), {
      target: { value: 'buy it now' },
    });
    expect(blockText).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Text \(at least 12/), {
      target: { value: 'buy this now' },
    });
    fireEvent.click(blockText);
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'block_text',
        { text: 'buy this now', channel: PUBLIC },
        undefined
      )
    );
  });

  describe('block a pattern', () => {
    const tried = (extra: Partial<SpamPatternResult> = {}): SpamPatternResult => ({
      pattern: 'x',
      days: 7,
      checked: 120,
      limited: false,
      matched: 2,
      known: 1,
      known_people: 1,
      refusal: null,
      samples: [
        { ts: NOW, sender: 'Qx7', text: 'zz9 zz9', channel: PUBLIC, known: false },
        { ts: NOW, sender: 'Anouk', text: 'zz9 indeed', channel: PUBLIC, known: true },
      ],
      ...extra,
    });
    const open = async () => {
      await renderView();
      openTab('Blocking by message text');
    };
    const field = () => screen.getByLabelText('Pattern (regular expression)');
    const type = (value: string) => fireEvent.change(field(), { target: { value } });
    const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

    it('shows what a pattern matches before it is saved, and drops an answer that is outdated', async () => {
      mocks.trySpamGuardPattern.mockResolvedValue(tried());
      await open();
      expect(screen.getByRole('button', { name: 'Block pattern' })).toBeDisabled();
      type('zz9');
      press('Try it');
      expect(
        await screen.findByText(/2 of 120 stored messages from the last 7 days match/)
      ).toBeInTheDocument();
      expect(mocks.trySpamGuardPattern).toHaveBeenCalledWith('zz9', PUBLIC);
      expect(mocks.spamGuardAction).not.toHaveBeenCalled();
      expect(screen.getByText('zz9 zz9')).toBeInTheDocument();
      expect(screen.getAllByText(/known, would pass/)).toHaveLength(1);
      type('zz8');
      expect(screen.queryByText('zz9 zz9')).toBeNull();
    });

    it('asks before it blocks a pattern that matches ordinary chat', async () => {
      mocks.trySpamGuardPattern.mockResolvedValue(
        tried({ known: 9, known_people: 4, refusal: 'known_people' })
      );
      await open();
      type('e');
      expect(screen.queryByRole('button', { name: 'Block anyway' })).toBeNull();
      // Straight to blocking, without trying it first.
      press('Block pattern');
      expect(await screen.findByText(/messages of 4 known people/)).toBeInTheDocument();
      expect(mocks.spamGuardAction).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Block pattern' })).toBeDisabled();
      press('Block anyway');
      await waitFor(() =>
        expect(mocks.spamGuardAction).toHaveBeenCalledWith(
          'block_pattern',
          { pattern: 'e', channel: PUBLIC, anyway: true },
          undefined
        )
      );
      await waitFor(() => expect(field()).toHaveValue(''));
      expect(screen.queryByRole('button', { name: 'Block anyway' })).toBeNull();
    });

    it('takes the question back when the pattern changes', async () => {
      mocks.trySpamGuardPattern.mockResolvedValue(
        tried({ known: 9, known_people: 4, refusal: 'known_people' })
      );
      await open();
      type('e');
      press('Try it');
      expect(await screen.findByRole('button', { name: 'Block anyway' })).toBeInTheDocument();
      type('ee');
      expect(screen.queryByRole('button', { name: 'Block anyway' })).toBeNull();
    });

    it('keeps spaces at the ends of a pattern and says that they count', async () => {
      mocks.trySpamGuardPattern.mockResolvedValue(tried());
      await open();
      type('zz9');
      expect(screen.queryByText(/Spaces at the start or end/)).toBeNull();
      type(' {2,}$');
      expect(screen.getByText(/Spaces at the start or end/)).toBeInTheDocument();
      press('Try it');
      await waitFor(() => expect(mocks.trySpamGuardPattern).toHaveBeenCalledWith(' {2,}$', PUBLIC));
      type('   ');
      expect(screen.getByRole('button', { name: 'Try it' })).toBeDisabled();
    });

    it('says that an OpenHop node cannot see the spaces a message ends in', async () => {
      const note = /OpenHop removes those before its rules see the text/;
      await renderView({ ...makeState(), backend: 'openhop' });
      openTab('Blocking by message text');
      type('\\s{2,}$');
      expect(screen.getByText(note)).toBeInTheDocument();
      type('^\\S{3,8}$');
      expect(screen.queryByText(note)).toBeNull();
    });

    it('does not say so for the host repeater, which does see them', async () => {
      await open();
      type('\\s{2,}$');
      expect(screen.queryByText(/OpenHop removes those/)).toBeNull();
    });

    it('shows why the server refuses a pattern', async () => {
      mocks.trySpamGuardPattern.mockRejectedValue(new Error('Too many open-ended repeats'));
      await open();
      type('.*.*.*x');
      press('Try it');
      expect(await screen.findByRole('alert')).toHaveTextContent('Too many open-ended repeats');
    });

    it('blocks on the first channel for the usual time by default', async () => {
      mocks.trySpamGuardPattern.mockResolvedValue(tried());
      await open();
      type('zz9');
      press('Block pattern');
      await waitFor(() =>
        expect(mocks.spamGuardAction).toHaveBeenCalledWith(
          'block_pattern',
          { pattern: 'zz9', channel: PUBLIC },
          undefined
        )
      );
    });

    it('can cover every channel and stay until removed, and says what that means', async () => {
      mocks.trySpamGuardPattern.mockResolvedValue(tried());
      await open();
      type('zz9');
      expect(
        screen.queryByText(/keeps stopping matching messages from names RichGuard does not know/)
      ).toBeNull();
      fireEvent.change(screen.getByLabelText('Channel for the pattern'), { target: { value: '' } });
      fireEvent.change(screen.getByLabelText('How long the pattern lasts'), {
        target: { value: 'keep' },
      });
      expect(
        screen.getByText(/keeps stopping matching messages from names RichGuard does not know/)
      ).toBeInTheDocument();
      press('Block pattern');
      await waitFor(() =>
        expect(mocks.spamGuardAction).toHaveBeenCalledWith(
          'block_pattern',
          { pattern: 'zz9', keep: true },
          undefined
        )
      );
    });

    it('shows spaces at the ends of a blocked pattern', async () => {
      await renderView(
        makeState({ block_list: [block({ key: 'pattern:s', kind: 'pattern', value: ' {2,}$' })] })
      );
      openTab(/^Active blocks/);
      expect(screen.getByText('Pattern " {2,}$"')).toBeInTheDocument();
    });

    it('lists a kept pattern among the active blocks', async () => {
      await renderView(
        makeState({
          block_list: [
            block({
              key: 'pattern:a',
              kind: 'pattern',
              value: '^\\S{3,8}$',
              reason: 'manual',
              source: 'manual',
              expires: NOW + 100 * 365 * 86400,
              kept: true,
              gated: true,
              mode: null,
            }),
          ],
        })
      );
      openTab(/^Active blocks/);
      expect(screen.getByRole('button', { name: /^Patterns/ })).toHaveAccessibleName(
        'Patterns (1)'
      );
      expect(screen.getByText(/stays until removed/)).toBeInTheDocument();
    });

    const spares = () => screen.getByLabelText('Who it lets through');
    const nobody = () => fireEvent.change(spares(), { target: { value: 'nobody' } });
    const lasts = () => screen.getByLabelText('How long the pattern lasts');
    const keepOption = () => within(lasts()).getByRole('option', { name: 'Until I remove it' });

    it('lets known people and trusted names through unless you say otherwise', async () => {
      await open();
      expect(spares()).toHaveValue('known');
      expect(spares()).toHaveDisplayValue('Known people and trusted names');
      expect(screen.queryByText(/are stopped too/)).toBeNull();
      expect(keepOption()).toBeEnabled();
    });

    it('can count for everyone, and says who that stops', async () => {
      mocks.trySpamGuardPattern.mockResolvedValue(tried());
      await open();
      type('zz9');
      press('Try it');
      expect(await screen.findByText(/known, would pass/)).toBeInTheDocument();
      // An answer belongs to the choice it was asked for.
      nobody();
      expect(screen.queryByText('zz9 zz9')).toBeNull();
      expect(
        screen.getByText('Known people, trusted names and trusted contacts are stopped too.')
      ).toBeInTheDocument();
      press('Try it');
      expect(await screen.findByText(/known, would be caught too/)).toBeInTheDocument();
      expect(
        screen.getByText(/1 of those are from known people and would be caught too/)
      ).toBeInTheDocument();
      expect(screen.queryByText(/would pass/)).toBeNull();
      expect(mocks.trySpamGuardPattern).toHaveBeenLastCalledWith('zz9', PUBLIC, true);
      press('Block pattern');
      await waitFor(() =>
        expect(mocks.spamGuardAction).toHaveBeenCalledWith(
          'block_pattern',
          { pattern: 'zz9', channel: PUBLIC, everyone: true },
          undefined
        )
      );
      // The next pattern starts from the default again.
      await waitFor(() => expect(spares()).toHaveValue('known'));
    });

    it('can keep one for everyone, and says plainly that it has no end', async () => {
      mocks.trySpamGuardPattern.mockResolvedValue(tried());
      await open();
      type('zz9');
      fireEvent.change(lasts(), { target: { value: 'keep' } });
      expect(
        screen.getByText(/keeps stopping matching messages from names RichGuard does not know/)
      ).toBeInTheDocument();
      nobody();
      expect(lasts()).toHaveValue('keep');
      expect(keepOption()).toBeEnabled();
      expect(
        screen.getByText(/also stops messages from people you know and trust, with no end/)
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/keeps stopping matching messages from names RichGuard does not know/)
      ).toBeNull();
      press('Block pattern');
      await waitFor(() =>
        expect(mocks.spamGuardAction).toHaveBeenCalledWith(
          'block_pattern',
          { pattern: 'zz9', channel: PUBLIC, keep: true, everyone: true },
          undefined
        )
      );
    });

    it('can only mark the matches, without a rule in OpenHop', async () => {
      mocks.trySpamGuardPattern.mockResolvedValue(tried());
      await renderView({ ...makeState(), backend: 'openhop' });
      openTab('Blocking by message text');
      const what = () => screen.getByLabelText('What happens to a match');
      const still = /No rule is made, so your repeater still forwards them/;
      type('\\s{2,}$');
      expect(what()).toHaveDisplayValue('Mark it, and make a rule in OpenHop');
      expect(screen.queryByText(still)).toBeNull();
      expect(screen.getByText(/OpenHop removes those before its rules/)).toBeInTheDocument();
      fireEvent.change(what(), { target: { value: 'none' } });
      expect(screen.getByText(still)).toBeInTheDocument();
      // There is no rule for OpenHop's limit to matter to.
      expect(screen.queryByText(/OpenHop removes those before its rules/)).toBeNull();
      nobody();
      fireEvent.change(lasts(), { target: { value: 'keep' } });
      expect(screen.getByText(/trusted contacts are marked too/)).toBeInTheDocument();
      expect(screen.getByText(/keeps marking matching messages until/)).toBeInTheDocument();
      expect(screen.queryByText(/stops messages|are stopped too|keeps stopping/)).toBeNull();
      press('Block pattern');
      await waitFor(() =>
        expect(mocks.spamGuardAction).toHaveBeenCalledWith(
          'block_pattern',
          { pattern: '\\s{2,}$', channel: PUBLIC, keep: true, everyone: true, observe: true },
          undefined
        )
      );
      // The next pattern makes a rule again.
      await waitFor(() => expect(what()).toHaveValue('rule'));
    });

    it('says among the active blocks that a pattern has no rule, and can make one', async () => {
      const never = Date.now() / 1000 + 100 * 365 * 86400;
      const pattern = {
        kind: 'pattern' as const,
        reason: 'manual',
        source: 'manual' as const,
        expires: never,
        kept: true,
        everyone: true,
        gated: false,
      };
      await renderView(
        makeState({
          block_list: [
            block({ ...pattern, key: 'pattern:a', value: 'aaa', observe: true }),
            block({ ...pattern, key: 'pattern:b', value: 'bbb' }),
          ],
        })
      );
      openTab(/^Active blocks/);
      const [marks, stops] = screen.getAllByTestId('spam-block');
      expect(marks).toHaveTextContent('counts for everyone | no rule, only marked here');
      expect(marks).not.toHaveTextContent('it also stops people');
      expect(stops).not.toHaveTextContent('only marked here');
      expect(stops).toHaveTextContent('it also stops people');
      press('Make a rule');
      await waitFor(() =>
        expect(mocks.spamGuardAction).toHaveBeenCalledWith(
          'block_action',
          { key: 'pattern:a', observe: false },
          undefined
        )
      );
    });

    it('words the question about a broad pattern for everyone', async () => {
      mocks.trySpamGuardPattern.mockResolvedValue(
        tried({ known: 9, known_people: 4, refusal: 'known_people' })
      );
      await open();
      type('e');
      nobody();
      press('Block pattern');
      expect(
        await screen.findByText(/messages of 4 known people. They would be caught too/)
      ).toBeInTheDocument();
      expect(screen.queryByText(/They would still pass/)).toBeNull();
      press('Block anyway');
      await waitFor(() =>
        expect(mocks.spamGuardAction).toHaveBeenCalledWith(
          'block_pattern',
          { pattern: 'e', channel: PUBLIC, everyone: true, anyway: true },
          undefined
        )
      );
    });

    it('marks the patterns that count for everyone among the active blocks', async () => {
      const pattern = { kind: 'pattern' as const, reason: 'manual', source: 'manual' as const };
      await renderView(
        makeState({
          block_list: [
            block({ ...pattern, key: 'pattern:a', value: 'aaa', everyone: true, gated: false }),
            block({ ...pattern, key: 'pattern:b', value: 'bbb', gated: true }),
          ],
        })
      );
      openTab(/^Active blocks/);
      const [all, some] = screen.getAllByTestId('spam-block');
      expect(all).toHaveTextContent('counts for everyone');
      expect(all).not.toHaveTextContent('known people pass');
      expect(some).toHaveTextContent('known people pass');
      expect(some).not.toHaveTextContent('counts for everyone');
    });

    it('says plainly when one for everyone has no end', async () => {
      const pattern = { kind: 'pattern' as const, reason: 'manual', source: 'manual' as const };
      const never = Date.now() / 1000 + 100 * 365 * 86400;
      const kept = { ...pattern, expires: never, week_at_most: false };
      await renderView(
        makeState({
          block_list: [
            block({ ...kept, key: 'pattern:a', value: 'aaa', everyone: true, gated: false }),
            block({ ...kept, key: 'pattern:b', value: 'bbb', gated: true }),
          ],
        })
      );
      openTab(/^Active blocks/);
      const [all, some] = screen.getAllByTestId('spam-block');
      const warning = 'For everyone, with no end: it also stops people you know and trust.';
      expect(within(all).getByText(warning)).toHaveClass('text-warning');
      expect(within(some).queryByText(warning)).toBeNull();
      expect(all).toHaveTextContent('stays until removed');
    });
  });

  it('lists known people, searches and trusts, never trusts or forgets one', async () => {
    const now = Date.now() / 1000;
    mocks.getSpamGuardKnown.mockResolvedValue({
      total: 2,
      people: [
        {
          name: 'Anouk',
          genuine: 5,
          first: now - 900,
          last: now - 120,
          known: true,
          contact: true,
        },
        {
          name: 'Bram',
          genuine: 1,
          first: now - 900,
          last: now - 60,
          known: false,
          contact: false,
        },
      ],
    });
    await renderView();
    openTab('Exceptions');
    const card = await screen.findByTestId('spam-known-people');
    await waitFor(() => expect(within(card).getAllByTestId('spam-known-person')).toHaveLength(2));
    expect(within(card).getByText(/Known, 5 genuine messages/)).toBeInTheDocument();
    expect(within(card).getAllByText(/trusted as a contact/)).toHaveLength(1);
    expect(within(card).getByText(/Being learnt, 1 of 3/)).toBeInTheDocument();
    fireEvent.change(within(card).getByLabelText('Find a name'), { target: { value: 'ano' } });
    await waitFor(() => expect(mocks.getSpamGuardKnown).toHaveBeenCalledWith('ano', 50, 0));
    const anouk = within(card).getAllByTestId('spam-known-person')[0];
    fireEvent.click(within(anouk).getByRole('button', { name: 'Add to Trusted names' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'allow_sender',
        { sender: 'Anouk' },
        undefined
      )
    );
    fireEvent.click(within(anouk).getByRole('button', { name: 'Never trust' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'deny_sender',
        { sender: 'Anouk' },
        undefined
      )
    );
    fireEvent.click(within(anouk).getByRole('button', { name: 'Forget' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'forget_known',
        { name: 'Anouk' },
        undefined
      )
    );
  });

  it('pages known people past the 200 the backend serves per request', async () => {
    // The endpoint answers 422 for limit > 200, as /api/spam-guard/known does.
    const now = Date.now() / 1000;
    const everyone = Array.from({ length: 224 }, (_, i) => ({
      name: `Person ${i}`,
      genuine: 1,
      first: now - 900,
      last: now - i,
      known: false,
      contact: false,
    }));
    mocks.getSpamGuardKnown.mockImplementation((_q: string, limit: number, offset = 0) =>
      limit > 200
        ? Promise.reject(new Error('Input should be less than or equal to 200'))
        : Promise.resolve({
            total: everyone.length,
            people: everyone.slice(offset, offset + limit),
          })
    );
    await renderView();
    openTab('Exceptions');
    const card = await screen.findByTestId('spam-known-people');
    for (const rows of [50, 100, 150, 200]) {
      await waitFor(() =>
        expect(within(card).getAllByTestId('spam-known-person')).toHaveLength(rows)
      );
      fireEvent.click(within(card).getByRole('button', { name: /Show more/ }));
    }
    await waitFor(() => expect(within(card).getAllByTestId('spam-known-person')).toHaveLength(224));
    expect(within(card).queryByText('Could not load the list.')).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /Show more/ })).not.toBeInTheDocument();
    expect(mocks.getSpamGuardKnown).toHaveBeenCalledWith('', 50, 200);
  });

  it('has no way to block a sender by name', async () => {
    await renderView();
    for (const tab of [
      'Active blocks (2)',
      'Blocking by source repeater',
      'Blocking by message text',
    ]) {
      openTab(tab);
      expect(screen.queryByRole('button', { name: /block sender/i })).toBeNull();
    }
  });
});

describe('SpamGuardView messages', () => {
  it('shows what a caught message ends in and that its pattern counts for everyone', async () => {
    const state = makeState();
    const pattern = (everyone: boolean) => ({
      ...state.block_list[0],
      key: 'pattern:end',
      kind: 'pattern' as const,
      value: '\\s{2,}$',
      channel: PUBLIC,
      source: 'manual' as const,
      everyone,
    });
    const message = (text: string, matched: string | null) => ({
      ...state.messages[1],
      message_id: 500 + text.length,
      text,
      matched,
    });
    const messages = [
      message('HNY  ', 'pattern:end'),
      message(`Hi${' '.repeat(20)}\n`, 'pattern:end'),
      message('fine   ', null),
    ];
    await renderView({ ...state, block_list: [pattern(true)], messages });
    openTab('Messages');
    const rows = screen.getAllByTestId('spam-message');
    expect(rows[0]).toHaveTextContent('HNY\u2423\u2423 (ends with 2 spaces or line breaks)');
    expect(
      within(rows[0]).getByText(
        'Caught by: Pattern \\s{2,}$ (counts for everyone) in channel Public'
      )
    ).toBeInTheDocument();
    // A long end is cut short; the number still says all of it.
    expect(rows[1]).toHaveTextContent(
      `Hi${'\u2423'.repeat(12)}\u2026 (ends with 21 spaces or line breaks)`
    );
    // Nothing is marked on a message that was not caught.
    expect(rows[2].textContent).not.toMatch(/\u2423|ends with/);
    cleanup();

    await renderView({ ...state, block_list: [pattern(false)], messages });
    openTab('Messages');
    expect(
      screen.getAllByText('Caught by: Pattern \\s{2,}$ in channel Public').length
    ).toBeGreaterThan(0);
  });

  it('shows the signals and feeds answers back with the message id', async () => {
    await renderView();
    openTab('Messages');
    const rows = screen.getAllByTestId('spam-message');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('Random name')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Campaign')).toBeInTheDocument();
    expect(
      within(rows[0]).getByText('Caught by: Text "cheap radios today" in channel Public')
    ).toBeInTheDocument();
    expect(within(rows[1]).getByText('Known')).toBeInTheDocument();

    fireEvent.click(within(rows[1]).getByRole('button', { name: 'This is spam' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'mark_spam',
        { text: 'evening all', channel: PUBLIC },
        90
      )
    );
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Not spam' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'not_spam',
        { sender: 'UD6DWREK', matched: 'text:abc' },
        91
      )
    );
  });

  it('empties the recent messages list', async () => {
    await renderView();
    openTab('Messages');
    const section = screen.getByText('Recent messages').closest('section')!;
    fireEvent.click(within(section).getByRole('button', { name: 'Clear list' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('clear_messages', {}, undefined)
    );
  });

  it('offers no clear button for an empty list', async () => {
    await renderView(makeState({ messages: [] }));
    openTab('Messages');
    expect(screen.getByText('No messages read yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear list' })).toBeNull();
  });

  it('lists campaigns and activity in words', async () => {
    await renderView();
    openTab('Messages');
    expect(screen.getByText('3 names, 3 messages')).toBeInTheDocument();
    expect(screen.getByText(/Started blocking hop:27/)).toBeInTheDocument();
  });
});

describe('SpamGuardView sources', () => {
  it('lists every repeater that fits a route code and maps the located ones', async () => {
    await renderView();
    openTab('Spam sources');
    const rows = screen.getAllByTestId('spam-source');
    expect(rows).toHaveLength(3);
    // Two repeaters share the code 27: both are listed, a non-repeater is not.
    expect(within(rows[0]).getByText('Hilltop, Valley')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Not in your contacts')).toBeInTheDocument();
    expect(within(rows[2]).getByText('direct')).toBeInTheDocument();
    expect(await screen.findByTestId('spam-map')).toHaveTextContent('Hilltop (27)');
  });

  it('blocks, unblocks and exempts a source', async () => {
    await renderView();
    openTab('Spam sources');
    const rows = screen.getAllByTestId('spam-source');
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Unblock' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('unblock', { key: 'hop:27' }, undefined)
    );
    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Block' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('block_hop', { hop: 'A1' }, undefined)
    );
    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Never block' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('allow_hop', { hop: 'A1' }, undefined)
    );
    // Heard directly: there is no repeater to block or exempt.
    expect(
      within(rows[2])
        .getAllByRole('button')
        .map((b) => b.textContent)
    ).toEqual(['Remove']);
  });

  it('takes a source off the list', async () => {
    await renderView();
    openTab('Spam sources');
    const rows = screen.getAllByTestId('spam-source');
    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('forget_source', { hop: 'A1' }, undefined)
    );
  });
});

describe('SpamGuardView settings', () => {
  it('saves a changed tunable as an override and can reset it', async () => {
    await renderView();
    openTab('Blocking by message text');
    const save = screen.getByRole('button', { name: 'Save settings' });
    expect(save).toBeDisabled();

    const similarity = screen.getByLabelText('How similar counts as the same');
    expect(similarity).toHaveValue(65);
    fireEvent.change(similarity, { target: { value: '80' } });
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    fireEvent.click(save);
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalledTimes(1));
    const [version, settings] = mocks.saveSpamGuardSettings.mock.calls[0];
    expect(version).toBe(4);
    expect(settings.overrides).toEqual({ similarity: 80 });

    // Back at the preset value is not an override any more.
    fireEvent.change(screen.getByLabelText('How similar counts as the same'), {
      target: { value: '65' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalledTimes(2));
    expect(mocks.saveSpamGuardSettings.mock.calls[1][1].overrides).toEqual({});
  });

  it('shows help and a watch-out note for every setting', async () => {
    await renderView();
    openTab('Duplicate suppression');
    const setting = screen.getByTestId('spam-setting-dedupe_enabled');
    expect(
      within(setting).getByText('Only let the first copy of a message through')
    ).toBeInTheDocument();
    expect(within(setting).getByText(/^Watch out: /)).toBeInTheDocument();
    // Every setting is on one of the tabs; shared ones are on more than one.
    let notes = 0;
    for (const tab of [
      'Overview',
      'Active blocks (2)',
      'Exceptions',
      'Blocking by source repeater',
      'Blocking by message text',
      'Duplicate suppression',
      'Sender names',
      'Settings',
    ]) {
      openTab(tab);
      for (const row of screen.getAllByTestId(/^spam-setting-[a-z_]+$/)) {
        expect(within(row).getByText(/^Watch out: /)).toBeInTheDocument();
        notes += 1;
      }
    }
    expect(notes).toBe(46);
  });

  it('protects another channel found by searching', async () => {
    await renderView();
    openTab('Channels');
    expect(protectedChannels().getByText('Public')).toBeInTheDocument();
    // Channels are only offered once the user searches.
    expect(screen.queryByRole('button', { name: 'Protect #other' })).toBeNull();
    const search = screen.getByLabelText('Search your channels to protect one');
    fireEvent.change(search, { target: { value: 'nothing like it' } });
    expect(screen.getByText('No other channel of yours has that in its name.')).toBeInTheDocument();
    // A protected channel is not offered again.
    fireEvent.change(search, { target: { value: 'publ' } });
    expect(screen.queryByRole('button', { name: 'Protect Public' })).toBeNull();
    fireEvent.change(search, { target: { value: 'OTH' } });
    fireEvent.click(screen.getByRole('button', { name: 'Protect #other' }));
    expect(protectedChannels().getByText('#other')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Protect #other' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalledTimes(1));
    expect(mocks.saveSpamGuardSettings.mock.calls[0][1].channels).toEqual([
      { key: PUBLIC, name: 'Public' },
      { key: OTHER, name: '#other' },
    ]);
  });

  it('stops protecting a channel and says so when none is left', async () => {
    await renderView();
    openTab('Channels');
    fireEvent.click(screen.getByRole('button', { name: 'Stop protecting Public' }));
    expect(screen.queryByTestId('spam-protected-channels')).toBeNull();
    expect(
      screen.getByText('No channel is protected, so RichGuard reads nothing.')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalledTimes(1));
    expect(mocks.saveSpamGuardSettings.mock.calls[0][1].channels).toEqual([]);
  });

  it('keeps a long search result short', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      key: (i + 16).toString(16).toUpperCase().repeat(16),
      name: `#club-${i}`,
    })) as Channel[];
    await renderView(makeState(), [...CHANNELS, ...many]);
    openTab('Channels');
    fireEvent.change(screen.getByLabelText('Search your channels to protect one'), {
      target: { value: 'club' },
    });
    const matches = within(screen.getByTestId('spam-channel-matches'));
    expect(matches.getAllByRole('button')).toHaveLength(8);
    expect(matches.getByText('4 more match. Type more to narrow it down.')).toBeInTheDocument();
  });

  it('lists a protected channel that is no longer stored, so it can be removed', async () => {
    const state = makeState();
    await renderView({
      ...state,
      settings: {
        ...state.settings,
        channels: [
          { key: PUBLIC, name: 'Public' },
          { key: CLUB, name: 'Club' },
        ],
      },
    });
    openTab('Channels');
    expect(protectedChannels().getByText('Club (no longer in your channels)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop protecting Club' }));
    expect(protectedChannels().queryByText(/Club/)).toBeNull();
  });

  it('forgets what was learnt only after a confirmation', async () => {
    const confirm = confirmMock.mockReset().mockResolvedValueOnce(false).mockResolvedValue(true);
    await renderView();
    openTab('Settings');
    const forget = screen.getByRole('button', { name: 'Forget what was learnt' });
    fireEvent.click(forget);
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringContaining('also the ones you made') })
    );
    expect(mocks.spamGuardAction).not.toHaveBeenCalled();
    fireEvent.click(forget);
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('reset_learned', {}, undefined)
    );
  });

  it('puts the settings back to defaults and drops unsaved edits', async () => {
    const confirm = confirmMock.mockReset().mockResolvedValueOnce(false).mockResolvedValue(true);
    await renderView();
    openTab('Channels');
    protectChannel('#other');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    // The edit is kept while another tab is open.
    openTab('Settings');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    const reset = screen.getByRole('button', { name: 'Settings back to defaults' });
    fireEvent.click(reset);
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringContaining('back to their defaults') })
    );
    expect(mocks.spamGuardAction).not.toHaveBeenCalled();
    fireEvent.click(reset);
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('reset_settings', {}, undefined)
    );
    // The form shows what the server answered, not the edit that was pending.
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).toBeNull());
    // The form follows the server in an effect, one render after the edits are dropped.
    openTab('Channels');
    await waitFor(() => expect(protectedChannels().queryByText('#other')).toBeNull());
  });

  it('adds and removes exceptions at once', async () => {
    const state = makeState();
    await renderView({ ...state, settings: { ...state.settings, allow_senders: ['Sue'] } });
    openTab('Exceptions');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Sue' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'unallow_sender',
        { sender: 'Sue' },
        undefined
      )
    );
    fireEvent.change(screen.getByLabelText('Trusted names'), { target: { value: 'Dave' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[0]);
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'allow_sender',
        { sender: 'Dave' },
        undefined
      )
    );
  });

  it('switches the Trusted names list off and keeps the names', async () => {
    const state = makeState();
    await renderView({ ...state, settings: { ...state.settings, allow_senders: ['Sue'] } });
    openTab('Exceptions');
    expect(screen.queryByTestId('spam-senders-off')).toBeNull();
    fireEvent.click(screen.getByLabelText('Use the Trusted names list'));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalledTimes(1));
    expect(mocks.saveSpamGuardSettings.mock.calls[0][1]).toMatchObject({
      trust_allow_senders: false,
      allow_senders: ['Sue'],
    });
  });

  it('shows the Trusted names list as off, still editable', async () => {
    const state = makeState();
    await renderView({
      ...state,
      settings: { ...state.settings, allow_senders: ['Sue'], trust_allow_senders: false },
    });
    openTab('Exceptions');
    expect(screen.getByLabelText('Use the Trusted names list')).not.toBeChecked();
    expect(screen.getByTestId('spam-senders-off')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Sue' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'unallow_sender',
        { sender: 'Sue' },
        undefined
      )
    );
  });

  it('keeps a never-trusted list and lists the trusted contacts', async () => {
    mocks.getSpamGuardContacts.mockResolvedValue({ total: 2, names: ['Anna', 'Carl'] });
    const state = makeState();
    await renderView({ ...state, settings: { ...state.settings, deny_senders: ['Mallory'] } });
    openTab('Exceptions');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Mallory' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'undeny_sender',
        { sender: 'Mallory' },
        undefined
      )
    );
    fireEvent.change(screen.getByLabelText('Never-trusted names'), { target: { value: 'Eve' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[1]);
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'deny_sender',
        { sender: 'Eve' },
        undefined
      )
    );
    const card = screen.getByTestId('spam-trusted-contacts');
    fireEvent.click(within(card).getByRole('button', { name: /^Show the names/ }));
    expect(
      within(card).getByText(/people you exchanged direct messages with count as trusted, 2 now/)
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(within(card).getAllByTestId('spam-trusted-contact')).toHaveLength(2)
    );
    const anna = within(card).getAllByTestId('spam-trusted-contact')[0];
    fireEvent.click(within(anna).getByRole('button', { name: 'Never trust' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'deny_sender',
        { sender: 'Anna' },
        undefined
      )
    );
    // The switch saves at once, like the lists.
    fireEvent.click(within(card).getByLabelText('Trust the names of stored contacts'));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalledTimes(1));
    expect(mocks.saveSpamGuardSettings.mock.calls[0][1]).toMatchObject({ trust_contacts: false });
  });

  it('pages trusted contacts past the 200 the backend serves per request', async () => {
    // The endpoint answers 422 for limit > 200, as /api/spam-guard/contacts does.
    const names = Array.from({ length: 230 }, (_, i) => `Contact ${i}`);
    mocks.getSpamGuardContacts.mockImplementation((_q: string, limit: number, offset = 0) =>
      limit > 200
        ? Promise.reject(new Error('Input should be less than or equal to 200'))
        : Promise.resolve({ total: names.length, names: names.slice(offset, offset + limit) })
    );
    await renderView();
    openTab('Exceptions');
    const card = screen.getByTestId('spam-trusted-contacts');
    fireEvent.click(within(card).getByRole('button', { name: /^Show the names/ }));
    for (const rows of [50, 100, 150, 200]) {
      await waitFor(() =>
        expect(within(card).getAllByTestId('spam-trusted-contact')).toHaveLength(rows)
      );
      fireEvent.click(within(card).getByRole('button', { name: /Show more/ }));
    }
    await waitFor(() =>
      expect(within(card).getAllByTestId('spam-trusted-contact')).toHaveLength(230)
    );
    expect(within(card).queryByText('Could not load the list.')).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /Show more/ })).not.toBeInTheDocument();
  });

  const openContacts = async (answer: (q: string) => object) => {
    mocks.getSpamGuardContacts.mockImplementation((q: string) => Promise.resolve(answer(q)));
    await renderView(makeState({ contact_names: 0 }));
    openTab('Exceptions');
    const card = screen.getByTestId('spam-trusted-contacts');
    fireEvent.click(within(card).getByRole('button', { name: /^Show the names/ }));
    return card;
  };
  const nothing = { total: 0, names: [], on_trusted: 0, on_never: 0 };

  it('says what makes a contact count when no name is listed', async () => {
    const card = await openContacts(() => nothing);
    expect(
      await within(card).findByText(/No names to list. A contact counts when/)
    ).toBeInTheDocument();
    expect(within(card).queryByText(/left out/)).toBeNull();
  });

  it('says how many contacts are left out because they are on your own lists', async () => {
    const card = await openContacts(() => ({ ...nothing, on_trusted: 3, on_never: 1 }));
    expect(
      await within(card).findByText('3 left out: already on Trusted names.')
    ).toBeInTheDocument();
    expect(within(card).getByText('1 left out: on Never-trusted names.')).toBeInTheDocument();
  });

  it('says a search has no match, not that there are no names', async () => {
    const card = await openContacts((q) =>
      q ? nothing : { total: 1, names: ['Anna'], on_trusted: 0, on_never: 0 }
    );
    await within(card).findByText('Anna');
    fireEvent.change(within(card).getByLabelText('Find a contact'), {
      target: { value: ' Nobody Here ' },
    });
    expect(await within(card).findByText('No match for "Nobody Here".')).toBeInTheDocument();
    expect(within(card).queryByText(/No names to list/)).toBeNull();
  });

  describe('blocks without an end', () => {
    const NEVER = Math.floor(Date.now() / 1000) + 10 * 365 * 86400;
    const lasts = () => screen.getAllByLabelText('How long the block lasts')[0];
    const block = (more: Partial<SpamBlock>) =>
      ({ ...makeState().block_list[0], key: 'x', sender_only: false, ...more }) as SpamBlock;

    it('keeps a repeater block you make until you remove it, and says what that means', async () => {
      await renderView();
      openTab('Blocking by source repeater');
      fireEvent.change(screen.getByLabelText('Repeater hash'), { target: { value: '44' } });
      fireEvent.change(lasts(), { target: { value: 'keep' } });
      expect(screen.getByText(/It stays until you remove it/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Block repeater' }));
      await waitFor(() =>
        expect(mocks.spamGuardAction).toHaveBeenCalledWith(
          'block_hop',
          { hop: '44', keep: true },
          undefined
        )
      );
    });

    it('keeps a text block you make, and goes back to the usual time after it', async () => {
      await renderView();
      openTab('Blocking by message text');
      fireEvent.change(screen.getByLabelText('Text (at least 12 characters)'), {
        target: { value: 'cheap radios today' },
      });
      fireEvent.change(lasts(), { target: { value: 'keep' } });
      fireEvent.click(screen.getByRole('button', { name: 'Block text' }));
      await waitFor(() =>
        expect(mocks.spamGuardAction).toHaveBeenCalledWith(
          'block_text',
          expect.objectContaining({ text: 'cheap radios today', keep: true }),
          undefined
        )
      );
      await waitFor(() => expect(lasts()).toHaveValue('default'));
    });

    it('starts a lockdown that stays until it is ended', async () => {
      await renderView(makeState({ block_list: [] }));
      fireEvent.change(screen.getByLabelText('Duration'), { target: { value: '0' } });
      expect(screen.getByText(/held back on the protected channels until/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Start lockdown' }));
      await waitFor(() =>
        expect(mocks.spamGuardAction).toHaveBeenCalledWith('lockdown', { keep: true }, undefined)
      );
    });

    it('offers Keep on every block but a kept one, and warns when known people are stopped', async () => {
      await renderView(
        makeState({
          block_list: [
            block({ key: 'a', kind: 'text', value: 'week text', week_at_most: true, gated: false }),
            block({
              key: 'b',
              kind: 'text',
              value: 'kept text',
              kept: true,
              gated: false,
              expires: NEVER,
            }),
            block({
              key: 'c',
              kind: 'text',
              value: 'gated text',
              kept: true,
              gated: true,
              expires: NEVER,
            }),
          ],
        })
      );
      openTab(/^Active blocks/);
      const row = (text: RegExp) =>
        screen.getAllByTestId('spam-block').find((el) => text.test(el.textContent ?? ''))!;
      expect(within(row(/week text/)).getByRole('button', { name: 'Keep' })).toBeInTheDocument();
      expect(within(row(/kept text/)).queryByRole('button', { name: 'Keep' })).toBeNull();
      expect(row(/kept text/)).toHaveTextContent(/it also stops people you know and trust/);
      expect(row(/gated text/)).not.toHaveTextContent(/it also stops people you know and trust/);
    });

    it('lets automatic blocks stay until removed, and gives the usual time back', async () => {
      await renderView();
      openTab('Blocking by source repeater');
      const setting = screen.getByTestId('spam-setting-hop_block_ttl_seconds');
      const usual = within(setting).getByRole('spinbutton');
      const before = (usual as HTMLInputElement).value;
      fireEvent.click(within(setting).getByLabelText('Until I remove them'));
      expect(within(setting).queryByRole('spinbutton')).toBeNull();
      expect(within(setting).getByTestId('spam-setting-no-end')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
      await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalled());
      expect(mocks.saveSpamGuardSettings.mock.calls[0][1].overrides).toMatchObject({
        hop_block_ttl_seconds: 315360000,
      });
      fireEvent.click(within(setting).getByRole('checkbox'));
      expect(within(setting).getByRole('spinbutton')).toHaveValue(Number(before));
    });
  });

  describe('a search for a contact that does not count', () => {
    const contact = (name: string, key: string, more: Partial<Contact> = {}) =>
      ({ public_key: key.repeat(32), name, type: 1, favorite: false, ...more }) as Contact;
    const search = async (contacts: Contact[], text: string, listed: string[] = []) => {
      const onToggleFavorite = vi.fn().mockResolvedValue(undefined);
      mocks.getSpamGuardContacts.mockResolvedValue({
        ...nothing,
        total: listed.length,
        names: listed,
      });
      const state = makeState({ contact_names: listed.length });
      mocks.getSpamGuard.mockResolvedValue({
        ...state,
        settings: { ...state.settings, allow_senders: ['Anna B'], deny_senders: ['Anna C'] },
      });
      render(
        <I18nProvider>
          <SpamGuardView
            contacts={contacts}
            channels={CHANNELS}
            onToggleFavorite={onToggleFavorite}
          />
        </I18nProvider>
      );
      fireEvent.click(await screen.findByRole('tab', { name: 'Exceptions' }));
      const card = await screen.findByTestId('spam-trusted-contacts');
      fireEvent.click(within(card).getByRole('button', { name: /^Show the names/ }));
      fireEvent.change(within(card).getByLabelText('Find a contact'), { target: { value: text } });
      return { card, onToggleFavorite };
    };

    it('finds it, says why and makes it a favorite', async () => {
      const { card, onToggleFavorite } = await search(
        [contact('NL-AER Richard', 'a1'), contact('Someone', 'b2')],
        'NL_AER Richard'
      );
      const row = await within(card).findByTestId('spam-other-contact');
      expect(row).toHaveTextContent('NL-AER Richard a1a1a1a1');
      expect(row).toHaveTextContent(/Not a favorite, not pinned to the radio/);
      expect(within(card).queryByText(/^No match/)).toBeNull();
      fireEvent.click(within(row).getByRole('button', { name: 'Make NL-AER Richard a favorite' }));
      expect(onToggleFavorite).toHaveBeenCalledWith('contact', 'a1'.repeat(32));
    });

    it('gives the other reasons without a button, and leaves out what counts', async () => {
      const { card } = await search(
        [
          contact('Anna A', 'a1', { type: CONTACT_TYPE_REPEATER }),
          contact('Anna B', 'b2', { favorite: true }),
          contact('Anna C', 'c3'),
          contact('Anna D', 'd4', { favorite: true }),
          contact('Anna E', 'e5', { radio_policy: 'pinned' }),
          contact('Anna F', 'f6'),
          contact('Anna G', '17'),
        ],
        'anna',
        ['Anna F']
      );
      await waitFor(() =>
        expect(
          within(card)
            .getAllByTestId('spam-other-contact')
            .map((row) => row.textContent)
        ).toEqual([
          expect.stringMatching(/^Anna G.*Not a favorite.*Make favorite$/),
          expect.stringMatching(/^Anna A.*A repeater, room server or sensor does not count\.$/),
          expect.stringMatching(/^Anna B.*Already on Trusted names\.$/),
          expect.stringMatching(/^Anna C.*On Never-trusted names\.$/),
        ])
      );
    });

    it('names ten and counts the rest', async () => {
      const many = Array.from({ length: 13 }, (_, i) => contact(`Bot ${i}`, String(10 + i)));
      const { card } = await search(many, 'bot');
      expect(await within(card).findByText('and 3 more; type more of the name.')).toBeVisible();
      expect(within(card).getAllByTestId('spam-other-contact')).toHaveLength(10);
    });
  });

  it('previews the forwarding rules', async () => {
    mocks.getSpamGuardRules.mockResolvedValue({
      backend: 'host',
      before: [{ id: 'spam:text:abc', name: 'spam:text:abc' }],
      after: [],
      known_senders: ['Dave'],
      truncated: false,
    });
    await renderView();
    openTab('Settings');
    fireEvent.click(screen.getByRole('button', { name: 'Show rules' }));
    expect(
      await screen.findByText('1 before your rules, 0 after them, 1 known names')
    ).toBeInTheDocument();
    expect(mocks.getSpamGuardRules).toHaveBeenCalledWith(true);
    expect(screen.getByText(/spam:text:abc/)).toBeInTheDocument();
  });

  it('does not offer the first-hop match mode on an OpenHop radio', async () => {
    const state = makeState();
    await renderView({ ...state, backend: 'openhop', backend_state: 'idle' });
    openTab('Blocking by source repeater');
    const select = screen.getByLabelText('How to block a repeater');
    expect(within(select).queryByText(/host repeater only/)).toBeNull();
    expect(within(select).getByText(/recommended/)).toBeInTheDocument();
  });
});

describe('SpamGuardView tabs per protection function', () => {
  it('gives every protection function a tab of its own, right after Overview', async () => {
    await renderView();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Overview',
      'Active blocks (2)',
      'Channels',
      'Exceptions',
      'Blocking by source repeater',
      'Blocking by message text',
      'Duplicate suppression',
      'Sender names',
      'Messages',
      'Spam sources',
      'Bot lists',
      'Settings',
    ]);
  });

  it('moves the timings to the tabs that use them and drops Timing and limits', async () => {
    await renderView();
    expect(screen.getByLabelText('Switch to Protect by itself after watching')).toBeInTheDocument();
    openTab('Active blocks (2)');
    expect(screen.getByLabelText('Most rules at once')).toBeInTheDocument();
    openTab('Blocking by source repeater');
    expect(screen.getByLabelText('Detection window')).toBeInTheDocument();
    expect(screen.getByLabelText('Repeater blocks last for')).toBeInTheDocument();
    openTab('Blocking by message text');
    expect(screen.getByLabelText('Remember spam texts for')).toBeInTheDocument();
    openTab('Settings');
    expect(screen.queryByText('Timing and limits')).toBeNull();
    expect(screen.queryByLabelText('Detection window')).toBeNull();
    expect(screen.getByTestId('spam-setting-evidence_log')).toBeInTheDocument();
  });

  it('shows a shared setting on each tab that uses it, as one value', async () => {
    await renderView();
    openTab('Blocking by source repeater');
    expect(screen.getByTestId('spam-setting-shared-long_window_seconds')).toHaveTextContent(
      'Blocking by message text, Duplicate suppression'
    );
    fireEvent.change(screen.getByLabelText('Long window (slow spam)'), {
      target: { value: '3600' },
    });
    openTab('Blocking by message text');
    expect(screen.getByLabelText('Long window (slow spam)')).toHaveValue(3600);
    fireEvent.change(screen.getByLabelText('How similar counts as the same'), {
      target: { value: '80' },
    });
    openTab('Duplicate suppression');
    expect(screen.getByLabelText('Long window (slow spam)')).toHaveValue(3600);
    // One Save stores the edits made on every tab.
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalledTimes(1));
    expect(mocks.saveSpamGuardSettings.mock.calls[0][1].overrides).toEqual({
      long_window_seconds: 3600,
      similarity: 80,
    });
  });

  it('shows the Save bar on a tab without a form only while there are edits', async () => {
    await renderView();
    expect(screen.queryByRole('button', { name: 'Save settings' })).toBeNull();
    fireEvent.click(screen.getByLabelText('Switch to Protect by itself after watching'));
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.queryByRole('button', { name: 'Save settings' })).toBeNull();
  });
});

const WITH_CLUB = [...CHANNELS, { key: CLUB, name: 'Club' }] as Channel[];

function openHopState(
  overrides: Partial<SpamGuardState> = {},
  health: Partial<SpamGuardState['health']> = {}
): SpamGuardState {
  const state = makeState();
  return {
    ...state,
    backend: 'openhop',
    backend_state: 'synced',
    ...overrides,
    health: {
      ...state.health,
      backend: 'openhop',
      backend_state: 'synced',
      sync_state: 'synced',
      ...health,
    },
  };
}

describe('SpamGuardView on an OpenHop radio', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows where the rule sync stands and how often rules were put back', async () => {
    await renderView(
      openHopState({}, { rules_expected: 3, rules_present: 3, repairs: 2, last_sync_at: NOW - 30 })
    );
    expect(
      screen.getByText('Forwarding backend: OpenHop radio (rules in sync)')
    ).toBeInTheDocument();
    expect(screen.getByText('Forwarding rules in place: 3 of 3')).toBeInTheDocument();
    expect(
      screen.getByText('Rules put back after they were changed on the node: 2')
    ).toBeInTheDocument();
    expect(screen.getByText(/^Node last checked /)).toBeInTheDocument();
  });

  it('explains why nothing is written next to a real SpamGuard', async () => {
    await renderView(
      openHopState(
        { backend_state: 'refused' },
        { state: 'warn', warnings: ['openhop_spamguard_present'], sync_state: 'refused' }
      )
    );
    expect(screen.getByText('Forwarding backend: OpenHop radio (not syncing)')).toBeInTheDocument();
    expect(screen.getByText(/already has SpamGuard rules/)).toBeInTheDocument();
  });

  it.each([
    ['openhop_not_configured', /API address and token are not set/],
    ['openhop_sync_failed', /could not be synced to the OpenHop node/],
    ['openhop_key_not_shared', /private channel is not enforced on the OpenHop node/],
    ['openhop_no_patterns', /does not accept pattern blocks/],
  ])('words the health issue %s', async (code, text) => {
    await renderView(openHopState({}, { state: 'warn', warnings: [code] }));
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('asks before a private channel key is copied to the node', async () => {
    const confirm = confirmMock.mockReset().mockResolvedValueOnce(false).mockResolvedValue(true);
    const state = openHopState({ private_channels: [CLUB] });
    await renderView(
      {
        ...state,
        settings: {
          ...state.settings,
          channels: [
            { key: PUBLIC, name: 'Public', share_key: false },
            { key: CLUB, name: 'Club', share_key: false },
          ],
        },
      },
      WITH_CLUB
    );
    openTab('Channels');
    const share = screen.getByLabelText(/Also enforce on the OpenHop node/);
    expect(share).not.toBeChecked();

    await act(async () => {
      fireEvent.click(share);
    });
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringContaining('Club') })
    );
    expect(share).not.toBeChecked();

    fireEvent.click(share);
    await waitFor(() => expect(share).toBeChecked());
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalledTimes(1));
    expect(mocks.saveSpamGuardSettings.mock.calls[0][1].channels).toEqual([
      { key: PUBLIC, name: 'Public', share_key: false },
      { key: CLUB, name: 'Club', share_key: true },
    ]);
  });

  it('makes one protected channel bots only', async () => {
    const state = openHopState({ private_channels: [CLUB] });
    await renderView(
      {
        ...state,
        settings: {
          ...state.settings,
          channels: [
            { key: PUBLIC, name: 'Public' },
            { key: CLUB, name: 'Club', share_key: true },
          ],
        },
      },
      WITH_CLUB
    );
    openTab('Channels');
    const boxes = screen.getAllByLabelText(/Detect spam here/);
    expect(boxes).toHaveLength(2);
    // Left out means on, as the server defaults it.
    boxes.forEach((box) => expect(box).toBeChecked());

    fireEvent.click(boxes[1]);
    expect(boxes[1]).not.toBeChecked();
    // The bot rule stays on for the channel.
    expect(screen.getAllByLabelText(/Block listed bots here/)[1]).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalledTimes(1));
    expect(mocks.saveSpamGuardSettings.mock.calls[0][1].channels).toEqual([
      { key: PUBLIC, name: 'Public' },
      { key: CLUB, name: 'Club', share_key: true, detect: false },
    ]);
  });

  it('turns bot rules off for one protected channel', async () => {
    const state = openHopState({ private_channels: [CLUB] });
    await renderView(
      {
        ...state,
        settings: {
          ...state.settings,
          channels: [
            { key: PUBLIC, name: 'Public' },
            { key: CLUB, name: 'Club', share_key: true },
          ],
        },
      },
      WITH_CLUB
    );
    openTab('Channels');
    const boxes = screen.getAllByLabelText(/Block listed bots here/);
    expect(boxes).toHaveLength(2);
    // Left out means on, as the server defaults it.
    boxes.forEach((box) => expect(box).toBeChecked());

    fireEvent.click(boxes[1]);
    expect(boxes[1]).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalledTimes(1));
    expect(mocks.saveSpamGuardSettings.mock.calls[0][1].channels).toEqual([
      { key: PUBLIC, name: 'Public' },
      { key: CLUB, name: 'Club', share_key: true, drop_bots: false },
    ]);
  });

  it('takes the agreement back without asking', async () => {
    const confirm = confirmMock.mockReset();
    const state = openHopState({ private_channels: [CLUB] });
    await renderView(
      {
        ...state,
        settings: {
          ...state.settings,
          channels: [
            { key: PUBLIC, name: 'Public' },
            { key: CLUB, name: 'Club', share_key: true },
          ],
        },
      },
      WITH_CLUB
    );
    openTab('Channels');
    const share = screen.getByLabelText(/Also enforce on the OpenHop node/);
    expect(share).toBeChecked();
    fireEvent.click(share);
    expect(share).not.toBeChecked();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('offers it for a private channel that is being added, off by default', async () => {
    const confirm = confirmMock.mockReset();
    await renderView(openHopState(), WITH_CLUB);
    openTab('Channels');
    expect(screen.queryByLabelText(/Also enforce on the OpenHop node/)).toBeNull();
    protectChannel('Club');
    expect(screen.getByLabelText(/Also enforce on the OpenHop node/)).not.toBeChecked();
    expect(confirm).not.toHaveBeenCalled();
    // Public and hashtag channels have no secret key: nothing to agree to.
    protectChannel('#other');
    expect(screen.getAllByLabelText(/Also enforce on the OpenHop node/)).toHaveLength(1);
  });

  it('does not bring it up on the host repeater', async () => {
    const state = makeState({ private_channels: [CLUB] });
    await renderView(
      {
        ...state,
        settings: {
          ...state.settings,
          channels: [
            { key: PUBLIC, name: 'Public' },
            { key: CLUB, name: 'Club' },
          ],
        },
      },
      WITH_CLUB
    );
    openTab('Channels');
    expect(protectedChannels().getByText('Club')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Also enforce on the OpenHop node/)).toBeNull();
  });
});

const REPLAY_RESULT: SpamGuardReplayResult = {
  source: 'stored',
  scrambled: false,
  skipped: 0,
  messages: 120,
  first_ts: NOW - 3600,
  last_ts: NOW - 60,
  stopped: 31,
  flagged: 40,
  recorded_stopped: 12,
  blocks: { text: 2, hop: 1 },
  duplicate_blocks: 9,
  labels: { spam: 5, genuine: 2 },
  caught: 3,
  flagged_later: 1,
  missed: 1,
  passed: 1,
  wrongly_held: 1,
  missed_samples: [{ ts: NOW - 500, sender: 'TR9XK2LM', text: 'a one off advert', matched: null }],
  wrongly_held_samples: [{ ts: NOW - 400, sender: 'Dave', text: 'evening all', matched: 'hop:27' }],
};

describe('SpamGuardView evidence log', () => {
  beforeEach(() => {
    mocks.spamGuardEvidenceUrl.mockImplementation(
      (days: number, scramble: boolean) => `/evidence?days=${days}&scramble=${scramble}`
    );
    mocks.replaySpamGuard.mockResolvedValue(REPLAY_RESULT);
  });

  it('offers the evidence log switch and how long to keep it', async () => {
    await renderView();
    openTab('Settings');
    const log = screen.getByTestId('spam-setting-evidence_log');
    expect(within(log).getByText('Keep an evidence log')).toBeInTheDocument();
    expect(within(log).getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByTestId('spam-setting-evidence_days')).toBeInTheDocument();
  });

  it('links to the plain and the scrambled download for the chosen period', async () => {
    await renderView();
    openTab('Settings');
    expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute(
      'href',
      '/evidence?days=7&scramble=false'
    );
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: '3' } });
    expect(screen.getByRole('link', { name: 'Download scrambled' })).toHaveAttribute(
      'href',
      '/evidence?days=3&scramble=true'
    );
  });

  it('replays the stored log with the settings in the form and shows the outcome', async () => {
    const state = makeState();
    await renderView(state);
    // Changed on its own tab, tried from Settings: one form across the tabs.
    openTab('Duplicate suppression');
    fireEvent.click(
      within(screen.getByTestId('spam-setting-dedupe_enabled')).getByRole('checkbox')
    );
    openTab('Settings');
    fireEvent.click(screen.getByRole('button', { name: 'Replay with the settings in this form' }));
    await waitFor(() => expect(mocks.replaySpamGuard).toHaveBeenCalledTimes(1));
    const body = mocks.replaySpamGuard.mock.calls[0][0];
    expect(body.days).toBe(7);
    expect(body.evidence).toBeUndefined();
    // The unsaved change in the form is what gets tried.
    expect(body.settings.overrides).toEqual({ dedupe_enabled: false });
    expect(mocks.saveSpamGuardSettings).not.toHaveBeenCalled();

    expect(await screen.findByText('120 messages replayed')).toBeInTheDocument();
    expect(screen.getByText('Stopped on arrival: 31 (at the time: 12)')).toBeInTheDocument();
    expect(screen.getByText('Flagged as spam: 40')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Of 5 messages you marked as spam: 3 stopped, 1 flagged afterwards, 1 missed'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText('Of 2 messages you marked as not spam: 1 let through, 1 wrongly held')
    ).toBeInTheDocument();
    expect(screen.getByText(/TR9XK2LM/)).toBeInTheDocument();
    expect(screen.getByText(/evening all/)).toBeInTheDocument();
  });

  it('replays an evidence file', async () => {
    mocks.replaySpamGuard.mockResolvedValue({
      ...REPLAY_RESULT,
      source: 'upload',
      scrambled: true,
      skipped: 2,
      labels: { spam: 0, genuine: 0 },
    });
    await renderView();
    openTab('Settings');
    fireEvent.click(screen.getByLabelText('An evidence file'));
    fireEvent.click(screen.getByRole('button', { name: 'Replay with the settings in this form' }));
    expect(await screen.findByText('Choose an evidence file first.')).toBeInTheDocument();
    expect(mocks.replaySpamGuard).not.toHaveBeenCalled();

    const file = new File(['{"type":"meta"}\n{"type":"msg"}\n'], 'evidence.jsonl');
    fireEvent.change(screen.getByLabelText('Evidence file'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Replay with the settings in this form' }));
    await waitFor(() => expect(mocks.replaySpamGuard).toHaveBeenCalledTimes(1));
    const body = mocks.replaySpamGuard.mock.calls[0][0];
    expect(body.evidence).toBe('{"type":"meta"}\n{"type":"msg"}\n');
    expect(body.days).toBeUndefined();
    expect(
      await screen.findByText('2 lines in the file were not usable and were skipped.')
    ).toBeInTheDocument();
    expect(screen.getByText(/This file is scrambled/)).toBeInTheDocument();
    expect(screen.getByText(/nothing to score against/)).toBeInTheDocument();
  });

  it('says why a replay failed', async () => {
    mocks.replaySpamGuard.mockRejectedValue(new Error('more than 20000 evidence records'));
    await renderView();
    openTab('Settings');
    fireEvent.click(screen.getByRole('button', { name: 'Replay with the settings in this form' }));
    expect(
      await screen.findByText('The replay failed: more than 20000 evidence records')
    ).toBeInTheDocument();
  });
});

describe('SpamGuardStatusLine', () => {
  it('says that the rules go to the node on an OpenHop radio', async () => {
    mocks.getSpamGuard.mockResolvedValue(
      makeState({ mode: 'protect', backend: 'openhop', backend_state: 'synced' })
    );
    render(
      <I18nProvider>
        <SpamGuardStatusLine />
      </I18nProvider>
    );
    expect(await screen.findByTestId('spam-guard-status-line')).toHaveTextContent(
      /written to this node's policy/
    );
  });

  it('summarises RichGuard while it is on', async () => {
    mocks.getSpamGuard.mockResolvedValue(makeState({ mode: 'protect', blocks: 3 }));
    render(
      <I18nProvider>
        <SpamGuardStatusLine />
      </I18nProvider>
    );
    expect(await screen.findByTestId('spam-guard-status-line')).toHaveTextContent(
      'RichGuard: Protect, 3 active blocks.'
    );
  });

  it('renders nothing while it is off', async () => {
    mocks.getSpamGuard.mockResolvedValue(makeState({ enabled: false }));
    const { container } = render(
      <I18nProvider>
        <SpamGuardStatusLine />
      </I18nProvider>
    );
    await waitFor(() => expect(mocks.getSpamGuard).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe('SpamGuardView round 2', () => {
  const openHop = { radio_device_info: { is_openhop: true } } as HealthStatus;

  it('marks a malformed message and a caught repeat on the Messages tab', async () => {
    const state = makeState();
    state.messages[1] = { ...state.messages[1], malformed: true, duplicate: true };
    await renderView(state);
    openTab('Messages');
    const rows = screen.getAllByTestId('spam-message');
    expect(within(rows[1]).getByText('Malformed')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Duplicate')).toBeInTheDocument();
    expect(within(rows[0]).queryByText('Malformed')).toBeNull();
  });

  it('names a channel without a stored name by the start of its key', async () => {
    const state = makeState();
    state.messages[0] = { ...state.messages[0], channel: OTHER };
    await renderView(state);
    openTab('Messages');
    expect(
      within(screen.getAllByTestId('spam-message')[0]).getByText(/in channel EEEEEEEE$/)
    ).toBeInTheDocument();
  });

  it('saves whose repeats duplicate suppression blocks', async () => {
    await renderView();
    openTab('Duplicate suppression');
    const scope = within(screen.getByTestId('spam-setting-dedupe_scope')).getByRole('combobox');
    expect(scope).toHaveValue('others');
    fireEvent.change(scope, { target: { value: 'same' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalled());
    expect(mocks.saveSpamGuardSettings.mock.calls[0][1].overrides).toEqual({
      dedupe_scope: 'same',
    });
  });

  it('offers and saves the everyone-except-known duplicate scope', async () => {
    await renderView();
    openTab('Duplicate suppression');
    const scope = within(screen.getByTestId('spam-setting-dedupe_scope')).getByRole('combobox');
    expect(
      within(scope).getByRole('option', {
        name: 'Everyone except known people and trusted names',
      })
    ).toBeInTheDocument();
    fireEvent.change(scope, { target: { value: 'except_known' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalled());
    expect(mocks.saveSpamGuardSettings.mock.calls[0][1].overrides).toEqual({
      dedupe_scope: 'except_known',
    });
  });

  it('offers the malformed signal as a setting', async () => {
    await renderView();
    openTab('Sender names');
    const setting = screen.getByTestId('spam-setting-malformed_signal');
    expect(within(setting).getByText('Treat malformed messages as spam')).toBeInTheDocument();
    expect(within(setting).getByRole('checkbox')).not.toBeChecked();
  });

  it('offers and saves marking what a repeater block catches', async () => {
    await renderView();
    openTab('Blocking by source repeater');
    const setting = screen.getByTestId('spam-setting-mark_hop_catches');
    expect(
      within(setting).getByText('Mark what a repeater block catches as spam in chat')
    ).toBeInTheDocument();
    const box = within(setting).getByRole('checkbox');
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalled());
    expect(mocks.saveSpamGuardSettings.mock.calls[0][1].overrides).toEqual({
      mark_hop_catches: true,
    });
  });

  it('offers and saves the learn-known-people switch', async () => {
    await renderView();
    openTab('Exceptions');
    const setting = screen.getByTestId('spam-setting-learn_known');
    expect(within(setting).getByText('Learn Known people by itself')).toBeInTheDocument();
    const box = within(setting).getByRole('checkbox');
    expect(box).toBeChecked();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(mocks.saveSpamGuardSettings).toHaveBeenCalled());
    expect(mocks.saveSpamGuardSettings.mock.calls[0][1].overrides).toEqual({
      learn_known: false,
    });
  });

  it('has no Policy tab on a radio that is not an OpenHop node', async () => {
    await renderView();
    expect(screen.queryByRole('tab', { name: 'Policy' })).toBeNull();
    expect(mocks.getOpenHopPolicy).not.toHaveBeenCalled();
  });

  it('holds the node policy editor on an OpenHop node', async () => {
    mocks.getOpenHopPolicy.mockResolvedValue({
      success: true,
      data: {
        policy_file: '/p',
        exists: true,
        policy_engine: {
          enabled: true,
          default_action: 'allow',
          rules: [
            {
              id: 1,
              name: 'T-flood txt-msg 1byte spam',
              enabled: true,
              if: { all: [{ field: 'payload_type', op: 'equals', value: 5 }] },
              then: { action: 'drop' },
            },
          ],
          objects: { channel_hash_groups: {}, pubkey_groups: {} },
        },
        groups: { channel_hashes: [], pubkeys: [] },
      },
    });
    await renderView(makeState({ backend: 'openhop' }), CHANNELS, openHop);
    openTab('Policy');
    expect(await screen.findByText('T-flood txt-msg 1byte spam')).toBeInTheDocument();
    expect(screen.getByText(/The node does the filtering/)).toBeInTheDocument();
  });
});

describe('SpamGuardView list order', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('shows the messages newest first, and oldest first on request, remembered', async () => {
    await renderView();
    openTab('Messages');
    const senders = () =>
      screen.getAllByTestId('spam-message').map((row) => row.textContent?.slice(0, 4));
    expect(senders()).toEqual(['UD6D', 'Dave']);
    fireEvent.click(within(screen.getByTestId('spam-messages-order')).getByText('Oldest first'));
    expect(senders()).toEqual(['Dave', 'UD6D']);
    expect(localStorage.getItem('rtfm-list-order-spam-messages')).toBe('oldest');
  });

  it('opens oldest first when that was chosen, and "Show more" goes on in that order', async () => {
    localStorage.setItem('rtfm-list-order-spam-messages', 'oldest');
    const base = makeState().messages[0];
    const many = Array.from({ length: 12 }, (_, i) => ({
      ...base,
      message_id: 500 + i,
      sender: `S${String(i).padStart(2, '0')}`,
      ts: NOW - i, // index 0 is the newest
    }));
    await renderView(makeState({ messages: many }));
    openTab('Messages');
    const senders = () =>
      screen.getAllByTestId('spam-message').map((row) => row.textContent?.slice(0, 3));
    expect(senders()).toEqual(
      Array.from({ length: 10 }, (_, i) => `S${String(11 - i).padStart(2, '0')}`)
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show more (2)' }));
    expect(senders()[11]).toBe('S00');
  });

  it('orders the held list and the activity log', async () => {
    const held = makeState().held[0];
    await renderView(
      makeState({
        held: [
          { ...held, sender: 'HeldNew', ts: NOW - 10 },
          { ...held, sender: 'HeldOld', ts: NOW - 90 },
        ],
        activity: [
          { ts: NOW - 5, event: 'block_started', key: 'hop:27', kind: 'hop' },
          { ts: NOW - 500, event: 'block_started', key: 'hop:99', kind: 'hop' },
        ],
      })
    );
    openTab('Blocking by source repeater');
    const heldSection = screen.getByText('Possibly genuine, held').closest('section')!;
    const names = () =>
      Array.from(heldSection.querySelectorAll('li div.text-sm')).map((el) => el.textContent);
    expect(names()).toEqual(['HeldNew', 'HeldOld']);
    fireEvent.click(within(screen.getByTestId('spam-held-order')).getByText('Oldest first'));
    expect(names()).toEqual(['HeldOld', 'HeldNew']);

    openTab('Messages');
    const lines = () =>
      Array.from(screen.getByText('Activity').closest('section')!.querySelectorAll('li')).map(
        (li) => li.textContent ?? ''
      );
    expect(lines()[0]).toMatch(/hop:27/);
    fireEvent.click(within(screen.getByTestId('spam-activity-order')).getByText('Oldest first'));
    expect(lines()[0]).toMatch(/hop:99/);
  });

  it('shows the clock time instead of the age on request, in both lists, remembered', async () => {
    const at = new Date();
    at.setHours(0, 0, 7, 0); // today, whenever the test runs
    const today = at.getTime() / 1000;
    const earlier = today - 3 * 86400;
    const { messages, held } = makeState();
    const clock = (ts: number) =>
      formatDateTime(ts * 1000, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const day = formatDateTime(earlier * 1000, { month: 'short', day: 'numeric' });
    await renderView(
      makeState({
        messages: [
          { ...messages[0], ts: today },
          { ...messages[1], ts: earlier },
        ],
        held: [{ ...held[0], ts: today }],
      })
    );
    openTab('Messages');
    const rows = () => screen.getAllByTestId('spam-message').map((row) => row.textContent ?? '');
    expect(rows()[1]).toMatch(/\d d ago/);
    fireEvent.click(within(screen.getByTestId('spam-messages-time')).getByText('Clock time'));
    expect(rows()[0]).toContain(`| ${clock(today)}`);
    expect(rows()[0]).not.toContain(day);
    expect(rows()[1]).toContain(`| ${day} ${clock(earlier)}`);
    expect(rows().join()).not.toMatch(/ ago/);

    openTab('Blocking by source repeater');
    const section = screen.getByText('Possibly genuine, held').closest('section')!;
    expect(section.textContent).toContain(`, ${clock(today)}`);
    fireEvent.click(within(screen.getByTestId('spam-held-time')).getByText('Time ago'));
    expect(section.textContent).toMatch(/ ago/);
    openTab('Messages');
    expect(rows()[1]).toMatch(/\d d ago/);
  });

  it('opens with the clock time when that was chosen', async () => {
    localStorage.setItem('rtfm-spam-time-style', 'clock');
    await renderView();
    openTab('Messages');
    expect(screen.getAllByTestId('spam-message')[0].textContent).not.toMatch(/ ago/);
  });

  it('words the lockdown limit and the trusted contacts notes in the activity log', async () => {
    await renderView(
      makeState({
        activity: [
          { ts: NOW - 5, event: 'lockdown_limit', hours: 2 },
          { ts: NOW - 50, event: 'contact_trust_changed' },
        ],
      })
    );
    openTab('Messages');
    const section = screen.getByText('Activity').closest('section')!;
    expect(within(section).getByText(/has used its 2 hours for today/)).toBeInTheDocument();
    expect(within(section).getByText(/Trusted contacts now means/)).toBeInTheDocument();
  });
});

describe('SpamGuardView grouped and folding lists', () => {
  const textBlock = (key: string, extra: Partial<SpamBlock> = {}) =>
    block({
      key,
      kind: 'text',
      value: `text of ${key}`,
      channel: PUBLIC,
      reason: 'campaign',
      source: 'campaign',
      detail: { senders: 3 },
      gated: false,
      mode: null,
      ...extra,
    });
  const hopBlock = (i: number, extra: Partial<SpamBlock> = {}) =>
    block({ key: `hop:${i}`, value: String(i), ...extra });
  const group = (name: RegExp) => screen.getByRole('button', { name });
  const groupSection = (name: RegExp) => group(name).closest('section')!;
  const rowsIn = (name: RegExp, testId = 'spam-block') =>
    within(groupSection(name)).queryAllByTestId(testId);

  it('groups the active blocks by kind, in a fixed order, with counts', async () => {
    await renderView(
      makeState({
        block_list: [
          textBlock('text:a'),
          block({
            key: 'words:a',
            kind: 'words',
            value: ['cheap', 'radios'],
            source: 'campaign',
            mode: null,
          }),
          hopBlock(11),
          textBlock('text:b'),
        ],
      })
    );
    openTab(/^Active blocks/);
    expect(
      screen
        .getAllByRole('heading', { level: 4 })
        .map((heading) => heading.textContent?.replace(/\s+/g, ' '))
    ).toEqual(['Repeaters (1)', 'Texts (2)', 'Messages containing all of (1)']);
    expect(rowsIn(/^Texts/)).toHaveLength(2);
    // Kinds without a block have no group.
    expect(screen.queryByRole('button', { name: /^Routes|^Links|^Lockdown/ })).toBeNull();
  });

  it('counts duplicate blocks in their group only while they are shown', async () => {
    await renderView(
      makeState({
        block_list: [
          textBlock('text:a'),
          textBlock('text:dup', { source: 'dedupe', reason: 'duplicate', sender: 'Dave' }),
        ],
      })
    );
    openTab(/^Active blocks/);
    expect(group(/^Texts/)).toHaveAccessibleName('Texts (1)');
    fireEvent.click(screen.getByLabelText('Also show duplicate suppression (1)'));
    expect(group(/^Texts/)).toHaveAccessibleName('Texts (2)');
    expect(rowsIn(/^Texts/)).toHaveLength(2);
  });

  it('shows more of one group at a time, and the buttons still act', async () => {
    const state = makeState({
      block_list: [
        ...Array.from({ length: 12 }, (_, i) => hopBlock(20 + i)),
        ...Array.from({ length: 11 }, (_, i) => textBlock(`text:${i}`)),
      ],
    });
    // An action answers with the new state: here the same blocks.
    mocks.spamGuardAction.mockResolvedValue({ result: {}, state });
    await renderView(state);
    openTab(/^Active blocks/);
    expect(rowsIn(/^Repeaters/)).toHaveLength(10);
    expect(rowsIn(/^Texts/)).toHaveLength(10);
    fireEvent.click(
      within(groupSection(/^Repeaters/)).getByRole('button', { name: 'Show more (2)' })
    );
    expect(rowsIn(/^Repeaters/)).toHaveLength(12);
    expect(rowsIn(/^Texts/)).toHaveLength(10);
    fireEvent.click(within(rowsIn(/^Repeaters/)[11]).getByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('unblock', { key: 'hop:31' }, undefined)
    );
    fireEvent.click(within(rowsIn(/^Texts/)[0]).getByRole('button', { name: '+1 h' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'extend',
        { key: 'text:0', seconds: 3600 },
        undefined
      )
    );
  });

  it('folds a group away and remembers it', async () => {
    await renderView();
    openTab(/^Active blocks/);
    fireEvent.click(group(/^Repeaters/));
    expect(group(/^Repeaters/)).toHaveAttribute('aria-expanded', 'false');
    expect(rowsIn(/^Repeaters/)).toHaveLength(0);
    expect(rowsIn(/^Texts/)).toHaveLength(1);
    openTab('Messages');
    openTab(/^Active blocks/);
    expect(group(/^Repeaters/)).toHaveAttribute('aria-expanded', 'false');
    expect(localStorage.getItem('rtfm-spam-group-blocks-hop')).toBe('closed');
  });

  it('shows a few learnt routes of a block and the rest on request', async () => {
    const paths = Array.from({ length: 8 }, (_, i) => `27>${i}a`);
    await renderView(
      makeState({ block_list: [block({ mode: 'exact_paths', match: 'exact_paths', paths })] })
    );
    openTab(/^Active blocks/);
    const row = screen.getByTestId('spam-block');
    const forget = () => within(row).getAllByRole('button', { name: 'do not block this route' });
    expect(forget()).toHaveLength(5);
    fireEvent.click(within(row).getByRole('button', { name: 'Show more (3)' }));
    expect(forget()).toHaveLength(8);
    fireEvent.click(forget()[7]);
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'forget_path',
        { key: 'hop:27', path: '27>7a' },
        undefined
      )
    );
  });

  it('folds the message lists and caps the campaigns', async () => {
    const campaign = makeState().campaigns[0];
    await renderView(
      makeState({
        campaigns: Array.from({ length: 13 }, (_, i) => ({
          ...campaign,
          id: i,
          sample: `campaign number ${i}`,
        })),
      })
    );
    openTab('Messages');
    expect(group(/^Recent messages/)).toHaveAccessibleName('Recent messages (2)');
    expect(group(/^Activity/)).toHaveAccessibleName('Activity (1)');
    const campaigns = groupSection(/^Similar messages/);
    expect(campaigns.querySelectorAll('li')).toHaveLength(10);
    fireEvent.click(within(campaigns).getByRole('button', { name: 'Show more (3)' }));
    expect(campaigns.querySelectorAll('li')).toHaveLength(13);
    fireEvent.click(group(/^Recent messages/));
    expect(screen.queryAllByTestId('spam-message')).toHaveLength(0);
    expect(screen.queryByTestId('spam-messages-order')).toBeNull();
  });

  it('folds the held list', async () => {
    await renderView();
    openTab('Blocking by source repeater');
    expect(group(/^Possibly genuine, held/)).toHaveAccessibleName('Possibly genuine, held (1)');
    fireEvent.click(group(/^Possibly genuine, held/));
    expect(screen.queryByRole('button', { name: 'Let through' })).toBeNull();
  });

  it('caps a long exception list and still removes a revealed entry', async () => {
    const state = makeState();
    const allow = Array.from({ length: 53 }, (_, i) => `Friend ${i}`);
    await renderView({ ...state, settings: { ...state.settings, allow_senders: allow } });
    openTab('Exceptions');
    expect(group(/^Trusted names/)).toHaveAccessibleName('Trusted names (53)');
    const section = groupSection(/^Trusted names/);
    expect(within(section).queryByRole('button', { name: 'Remove Friend 52' })).toBeNull();
    fireEvent.click(within(section).getByRole('button', { name: 'Show more (3)' }));
    fireEvent.click(within(section).getByRole('button', { name: 'Remove Friend 52' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith(
        'unallow_sender',
        { sender: 'Friend 52' },
        undefined
      )
    );
    for (const name of [/^Never-trusted names/, /^Repeaters never blocked/, /^Allowed texts/]) {
      expect(group(name)).toHaveAttribute('aria-expanded', 'true');
    }
  });

  it('counts the known people and folds the list away', async () => {
    mocks.getSpamGuardKnown.mockResolvedValue({
      total: 1,
      people: [{ name: 'Anouk', known: true, genuine: 4, last: NOW - 60, contact: false }],
    });
    await renderView();
    openTab('Exceptions');
    await waitFor(() => expect(group(/^Known people/)).toHaveAccessibleName('Known people (1)'));
    fireEvent.click(group(/^Known people/));
    expect(screen.queryByTestId('spam-known-person')).toBeNull();
  });

  it('caps a long list of spam sources and still blocks a revealed one', async () => {
    const state = makeState();
    state.metrics.sources = Array.from({ length: 23 }, (_, i) => ({
      hop: `B${String(i).padStart(2, '0')}`,
      d7: 40 - i,
      d1: 1,
      last: NOW - 60,
      blocked: false,
      allowed: false,
    }));
    await renderView(state);
    openTab('Spam sources');
    expect(group(/^Spam sources/)).toHaveAccessibleName('Spam sources (23)');
    expect(screen.getAllByTestId('spam-source')).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: 'Show more (3)' }));
    const rows = screen.getAllByTestId('spam-source');
    expect(rows).toHaveLength(23);
    fireEvent.click(within(rows[22]).getByRole('button', { name: 'Block' }));
    await waitFor(() =>
      expect(mocks.spamGuardAction).toHaveBeenCalledWith('block_hop', { hop: 'B22' }, undefined)
    );
  });
});
