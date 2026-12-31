import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n/I18nProvider';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { LanObserversView } from '../components/lanObservers/LanObserversView';
import {
  SILENT_AFTER_SECONDS,
  observerState,
  setupHints,
} from '../components/lanObservers/lanObserverShared';
import { needsPasswordAgain } from '../components/lanObservers/LanBrokerForm';
import { ReportButton } from '../components/report/ReportButton';
import { resetViewpointStore, useViewpoint } from '../stores/viewpointStore';
import { emitLanObserverEvent } from '../utils/lanObserverEvents';
import { setSavedReportButton } from '../utils/reportButtonPreference';
import type { LanConfig, LanObserver, LanObserverOverview, LanStatus } from '../types';

const mocks = vi.hoisted(() => ({
  lanObservers: vi.fn(),
  saveLanObserverSettings: vi.fn(),
  addLanObserver: vi.fn(),
  updateLanObserver: vi.fn(),
  deleteLanObserver: vi.fn(),
  lanObserverHistory: vi.fn(),
}));

vi.mock('../api', () => ({ api: mocks, isAbortError: () => false }));

const KEY = 'a1'.repeat(32);
const OTHER = 'b2'.repeat(32);
const now = () => Math.floor(Date.now() / 1000);

const STATUS: LanStatus = {
  status: 'online',
  model: 'Test Board',
  firmware_version: 'v1.18.0-test',
  client_version: null,
  radio: null,
  role: 'repeater',
  repeat: null,
  battery_mv: 4100,
  uptime_secs: 7200,
  noise_floor: -104,
  tx_air_secs: 72,
  rx_air_secs: null,
  packets_sent: 5,
  packets_received: 42,
  recv_errors: null,
  errors: null,
  queue_len: null,
  mqtt_slots_up: 2,
  mqtt_slots_total: 3,
};

const CONFIG: LanConfig = {
  node_name: 'Attic Observer',
  advert_interval: null,
  flood_advert_interval: null,
  radio: { freq: 869.61798, bw: 62.5, sf: 8, cr: 8, tx_power: 22 },
  repeat: { disable_fwd: 1, flood_max: null },
  mqtt: {
    status: 1,
    packets: 1,
    raw: 0,
    tx: 2,
    rx: 1,
    status_interval: 300000,
    filter_interval: 60000,
    iata: 'TST',
    slot_presets: ['none', 'custom'],
    slot_filters: [65535, 65535],
  },
};

function observer(overrides: Partial<LanObserver> = {}): LanObserver {
  return {
    data_source: 'lan_observer',
    public_key: KEY,
    name: 'Attic',
    color: null,
    enabled: true,
    own_radio: false,
    created_at: 1,
    last_seen: now() - 60,
    reported_name: 'Attic Observer',
    status: {
      data_source: 'lan_observer',
      received_at: now() - 60,
      reported_at: null,
      data: STATUS,
    },
    config: {
      data_source: 'lan_observer',
      received_at: now() - 60,
      reported_at: null,
      data: CONFIG,
    },
    filter: null,
    accepted: 2,
    packets: 0,
    rejected: {},
    ...overrides,
  };
}

function withMqtt(mqtt: Partial<LanConfig['mqtt']>): LanObserver {
  return observer({
    config: {
      data_source: 'lan_observer',
      received_at: 1,
      reported_at: null,
      data: { ...CONFIG, mqtt: { ...CONFIG.mqtt, tx: 1, ...mqtt } },
    },
  });
}

function overview(overrides: Partial<LanObserverOverview> = {}): LanObserverOverview {
  return {
    settings: {
      enabled: true,
      broker_host: 'broker.lan',
      broker_port: 1883,
      transport: 'tcp',
      websocket_path: '/mqtt',
      username: 'reader',
      use_tls: false,
      tls_insecure: false,
      topic_prefix: 'meshcore',
      history_days: 7,
      read_filter: false,
      read_packets: false,
      packet_days: 3,
      packet_max_rows: 100_000,
      viewpoints: false,
      add_contacts: false,
      reply: false,
      password_set: true,
    },
    link: {
      state: 'connected',
      error: null,
      error_code: null,
      since: 1,
      last_message_at: now(),
    },
    observers: [observer()],
    unlisted: [],
    own_keys: [],
    ignored: {},
    refusals: {},
    ...overrides,
  };
}

function show(data: LanObserverOverview = overview(), observerKey: string | null = null) {
  mocks.lanObservers.mockResolvedValue(data);
  return render(
    <I18nProvider>
      <ConfirmProvider>
        <LanObserversView observerKey={observerKey} contacts={[]} onOpen={() => {}} />
      </ConfirmProvider>
    </I18nProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.lanObserverHistory.mockResolvedValue([]);
});

describe('observerState', () => {
  const at = 10_000;
  it.each([
    ['own', { own_radio: true }],
    ['off', { enabled: false }],
    ['waiting', { last_seen: null }],
    ['ok', { last_seen: at - SILENT_AFTER_SECONDS }],
    ['silent', { last_seen: at - SILENT_AFTER_SECONDS - 1 }],
  ] as const)('is %s', (state, overrides) => {
    expect(observerState(observer(overrides), at)).toBe(state);
  });
});

describe('setupHints', () => {
  it('has none when everything is on, or before any settings came in', () => {
    expect(setupHints(withMqtt({}))).toEqual([]);
    expect(setupHints(observer({ config: null }))).toEqual([]);
  });

  it('names mqtt.tx for both off and "own adverts only"', () => {
    for (const tx of [0, 2]) {
      expect(setupHints(withMqtt({ tx }))).toEqual([
        { id: 'tx_not_on', command: 'set mqtt.tx on' },
      ]);
    }
  });

  it('looks at the packet filter of custom slots only', () => {
    const hints = setupHints(withMqtt({ slot_presets: ['x', 'custom'], slot_filters: [4, 16] }));
    expect(hints).toEqual([{ id: 'slot_filter', command: 'set mqtt2.filter all', slot: 2 }]);
  });
});

describe('needsPasswordAgain', () => {
  const { settings } = overview();
  const draft = {
    ...settings,
    broker_port: '1883',
    history_days: '7',
    packet_days: '3',
    packet_max_rows: '100000',
    password: null,
  };

  it('is only for another broker or less protection', () => {
    expect(needsPasswordAgain(settings, draft)).toBe(false);
    expect(needsPasswordAgain(settings, { ...draft, history_days: '9' })).toBe(false);
    expect(needsPasswordAgain(settings, { ...draft, broker_host: 'other.lan' })).toBe(true);
    expect(needsPasswordAgain(settings, { ...draft, broker_port: '1884' })).toBe(true);
    expect(needsPasswordAgain({ ...settings, use_tls: true }, draft)).toBe(true);
    expect(needsPasswordAgain(settings, { ...draft, broker_host: 'x', password: 'p' })).toBe(false);
  });
});

describe('LanObserversView', () => {
  it('shows the broker form with the bridge warning until a broker is set', async () => {
    const empty = overview({ observers: [] });
    show({
      ...empty,
      settings: { ...empty.settings, enabled: false, broker_host: '', password_set: false },
      link: { ...empty.link, state: 'off', last_message_at: null },
    });
    expect(await screen.findByTestId('lan-obs-broker-form')).toBeInTheDocument();
    expect(screen.getByTestId('lan-obs-bridge-warning')).toHaveTextContent(/bridge/);
    expect(screen.getByTestId('lan-obs-link')).toHaveTextContent('Off');

    fireEvent.click(screen.getByRole('switch', { name: 'Read observers' }));
    expect(screen.getByText(/Fill in the address/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('shows status, settings and hints of an observer', async () => {
    show(overview(), KEY);
    const card = await screen.findByTestId(`lan-obs-${KEY}`);
    expect(card).toHaveTextContent('Reporting');
    expect(card).toHaveTextContent('4.10 V');
    expect(card).toHaveTextContent('-104 dBm');
    expect(card).toHaveTextContent('2 / 3');
    expect(within(card).getByTestId('lan-obs-hints')).toHaveTextContent('set mqtt.tx on');

    expect(card).toHaveTextContent('869.618 MHz, 62.5 kHz, SF8, CR8');
    expect(card).toHaveTextContent('only its own adverts');
    expect(card).toHaveTextContent('2: custom');
  });

  it('asks how long to keep packets once they are read', async () => {
    show();
    mocks.saveLanObserverSettings.mockResolvedValue(overview());
    fireEvent.click(await screen.findByRole('button', { name: 'Broker' }));
    expect(screen.queryByLabelText('Keep packets (days)')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Read packets' }));
    fireEvent.change(screen.getByLabelText('Keep packets (days)'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Keep at most (reports)'), {
      target: { value: '20000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.saveLanObserverSettings).toHaveBeenCalledTimes(1));
    expect(mocks.saveLanObserverSettings.mock.calls[0][0]).toMatchObject({
      read_packets: true,
      packet_days: 5,
      packet_max_rows: 20000,
    });
  });

  it('has reading filter statistics off until it is switched on, without packets', async () => {
    show();
    mocks.saveLanObserverSettings.mockResolvedValue(overview());
    fireEvent.click(await screen.findByRole('button', { name: 'Broker' }));
    const filter = screen.getByRole('switch', { name: 'Read filter statistics' });
    expect(filter).not.toBeChecked();
    fireEvent.click(filter);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.saveLanObserverSettings).toHaveBeenCalledTimes(1));
    expect(mocks.saveLanObserverSettings.mock.calls[0][0]).toMatchObject({
      read_filter: true,
      read_packets: false,
    });
  });

  it('switches viewpoints on once packets are read, and the app follows at once', async () => {
    const viewpoint = renderHook(() => useViewpoint()).result;
    show();
    const base = overview();
    const saved = {
      ...base,
      settings: { ...base.settings, read_packets: true, viewpoints: true },
    };
    mocks.saveLanObserverSettings.mockResolvedValue(saved);
    fireEvent.click(await screen.findByRole('button', { name: 'Broker' }));
    expect(screen.queryByRole('switch', { name: 'Viewpoints' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Read packets' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Viewpoints' }));
    expect(viewpoint.current.available).toBe(false);
    mocks.lanObservers.mockResolvedValue(saved);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(viewpoint.current.available).toBe(true));
    expect(mocks.saveLanObserverSettings.mock.calls[0][0]).toMatchObject({ viewpoints: true });
    act(resetViewpointStore);
  });

  it('has a switch per thing a user may do with what only an observer heard, all off', async () => {
    show();
    mocks.saveLanObserverSettings.mockResolvedValue(overview());
    fireEvent.click(await screen.findByRole('button', { name: 'Broker' }));
    const action = (name: string) => screen.queryByRole('switch', { name });
    fireEvent.click(screen.getByRole('switch', { name: 'Read packets' }));
    expect(action('Reply to a message')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Viewpoints' }));
    expect(action('Add a node as contact')).not.toBeChecked();
    expect(action('Reply to a message')).not.toBeChecked();
    fireEvent.click(action('Reply to a message')!);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.saveLanObserverSettings).toHaveBeenCalledTimes(1));
    expect(mocks.saveLanObserverSettings.mock.calls[0][0]).toMatchObject({
      add_contacts: false,
      reply: true,
    });
  });

  it('leaves the password out unless it was typed, and never shows a stored one', async () => {
    show();
    mocks.saveLanObserverSettings.mockResolvedValue(overview());
    fireEvent.click(await screen.findByRole('button', { name: 'Broker' }));
    expect(screen.getByLabelText('Password')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.saveLanObserverSettings).toHaveBeenCalledTimes(1));
    const sent = mocks.saveLanObserverSettings.mock.calls[0][0];
    expect(sent).not.toHaveProperty('password');
    expect(sent).not.toHaveProperty('password_set');
    expect(sent).toMatchObject({ broker_host: 'broker.lan', broker_port: 1883, history_days: 7 });

    fireEvent.click(await screen.findByRole('button', { name: 'Broker' }));
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'typed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.saveLanObserverSettings).toHaveBeenCalledTimes(2));
    expect(mocks.saveLanObserverSettings.mock.calls[1][0]).toMatchObject({ password: 'typed' });
  });

  it('does not hide an error that came in while the settings were being saved', async () => {
    show();
    const base = overview();
    const failed = { ...base.link, state: 'error' as const, error: 'Not authorized' };
    mocks.saveLanObserverSettings.mockImplementation(async () => {
      emitLanObserverEvent({ link: failed });
      return { ...base, link: { ...base.link, state: 'connecting' } };
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Broker' }));
    mocks.lanObservers.mockResolvedValue({ ...base, link: failed });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not authorized');
    expect(screen.getByTestId('lan-obs-link')).toHaveTextContent('No connection');
  });

  it('says so when it is connected but nothing came in yet', async () => {
    const base = overview();
    show({ ...base, link: { ...base.link, since: 100, last_message_at: 90 } });
    expect(await screen.findByTestId('lan-obs-nothing-yet')).toHaveTextContent(/may read/);
    act(() => emitLanObserverEvent({ observer: observer() }));
    expect(screen.queryByTestId('lan-obs-nothing-yet')).not.toBeInTheDocument();
  });

  it('shows the time of day of the observer, not only the date', async () => {
    const reported = Math.floor(new Date(2026, 11, 24, 14, 37).getTime() / 1000);
    show(
      overview({
        observers: [
          observer({
            status: {
              data_source: 'lan_observer',
              received_at: now(),
              reported_at: reported,
              data: STATUS,
            },
          }),
        ],
      }),
      KEY
    );
    expect(await screen.findByText(/Time on the observer/)).toHaveTextContent(/:37/);
  });

  it('adds a node that is already on the broker', async () => {
    show(
      overview({
        observers: [],
        unlisted: [{ data_source: 'lan_observer', public_key: OTHER, last_seen: now() - 5 }],
      })
    );
    mocks.addLanObserver.mockResolvedValue(
      observer({ public_key: OTHER, name: 'Shed', status: null, config: null, last_seen: null })
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Add observer b2b2b2b2' }));
    const editor = screen.getByTestId('lan-obs-editor');
    expect(within(editor).getByLabelText('Public key')).toHaveValue(OTHER);
    fireEvent.change(within(editor).getByLabelText('Name'), { target: { value: ' Shed ' } });
    fireEvent.click(within(editor).getByRole('button', { name: 'Add observer' }));

    const card = await screen.findByTestId(`lan-obs-${OTHER}`);
    expect(card).toHaveTextContent('Waiting for a message');
    expect(screen.queryByText('Also on your broker')).not.toBeInTheDocument();
    expect(mocks.addLanObserver.mock.calls[0][0]).toMatchObject({
      public_key: OTHER,
      name: 'Shed',
    });
  });

  it('says in the language of the app why an observer is refused', async () => {
    show(overview({ observers: [] }));
    mocks.addLanObserver.mockRejectedValue(
      Object.assign(new Error('server text'), { code: 'own_radio', params: {} })
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Add observer' }));
    fireEvent.change(screen.getByLabelText('Public key'), { target: { value: KEY } });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mine' } });
    fireEvent.submit(screen.getByTestId('lan-obs-editor'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not saved: this is the radio RTFM-EV itself uses'
    );
  });

  it('works in live events, and drops one for an observer that is not listed', async () => {
    show(overview(), KEY);
    const card = await screen.findByTestId(`lan-obs-${KEY}`);
    act(() => {
      emitLanObserverEvent({
        observer: observer({
          status: {
            data_source: 'lan_observer',
            received_at: now(),
            reported_at: null,
            data: { ...STATUS, noise_floor: -99 },
          },
          rejected: { too_large: 3, retained: 1 },
        }),
      });
      emitLanObserverEvent({ observer: observer({ public_key: OTHER }) });
      emitLanObserverEvent({
        link: { ...overview().link, state: 'error', error: 'refused by broker' },
      });
    });
    expect(card).toHaveTextContent('-99 dBm');
    expect(within(card).getByTestId('lan-obs-rejected')).toHaveTextContent(
      '3 too large, 1 old, kept by the broker'
    );
    expect(screen.queryByTestId(`lan-obs-${OTHER}`)).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('refused by broker');
  });

  it('removes an observer after a confirmation', async () => {
    show(overview(), KEY);
    mocks.deleteLanObserver.mockResolvedValue({ status: 'ok' });
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Attic' }));
    expect(mocks.deleteLanObserver).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByTestId(`lan-obs-${KEY}`)).not.toBeInTheDocument());
    expect(mocks.deleteLanObserver).toHaveBeenCalledWith(KEY);
  });

  it('tells when the send guard had to stop something', async () => {
    show(overview({ refusals: { mqtt: 2 } }));
    expect(await screen.findByRole('alert')).toHaveTextContent('stopped 2 attempts');
  });
});

describe('the report button in the top bar', () => {
  it('is away while the page is open: its screenshot is meant for a public issue', async () => {
    setSavedReportButton(true);
    render(<ReportButton />);
    expect(screen.getByRole('button', { name: 'Report a bug' })).toBeInTheDocument();
    const { unmount } = show();
    await screen.findByText('Attic');
    expect(screen.queryByRole('button', { name: 'Report a bug' })).not.toBeInTheDocument();
    unmount();
    expect(screen.getByRole('button', { name: 'Report a bug' })).toBeInTheDocument();
  });
});
