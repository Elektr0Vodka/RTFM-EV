import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { NodeWatch, NodeWatchEvent, NodeWatchRules } from '../types';

const mockGetNodeWatch = vi.fn<(key: string) => Promise<NodeWatch | null>>();
const mockPutNodeWatch = vi.fn<(key: string, rules?: NodeWatchRules) => Promise<NodeWatch>>();
const mockDeleteNodeWatch = vi.fn<(key: string) => Promise<{ deleted: boolean }>>();
const mockGetNodeWatches = vi.fn<() => Promise<NodeWatch[]>>();
const mockGetNodeWatchEvents = vi.fn<() => Promise<NodeWatchEvent[]>>();
const mockGetNodeWatchSettings = vi.fn<() => Promise<{ push: boolean }>>();
const mockUpdateNodeWatchSettings = vi.fn<(s: { push: boolean }) => Promise<{ push: boolean }>>();

vi.mock('../api', () => ({
  isAbortError: () => false,
  api: {
    getNodeWatch: (key: string) => mockGetNodeWatch(key),
    putNodeWatch: (key: string, rules?: NodeWatchRules) => mockPutNodeWatch(key, rules),
    deleteNodeWatch: (key: string) => mockDeleteNodeWatch(key),
    getNodeWatches: () => mockGetNodeWatches(),
    getNodeWatchEvents: () => mockGetNodeWatchEvents(),
    getNodeWatchSettings: () => mockGetNodeWatchSettings(),
    updateNodeWatchSettings: (s: { push: boolean }) => mockUpdateNodeWatchSettings(s),
  },
}));

import { describeBuddyEvent, formatWatchNumber } from '../buddy/buddyCatalog';
import { BUDDY_GROUPS } from '../buddy/buddyLogic';
import {
  ContactNodeWatchSection,
  draftToRules,
} from '../components/nodeWatch/ContactNodeWatchSection';
import { NodeWatchSettings } from '../components/nodeWatch/NodeWatchSettings';
import { pushStrings } from '../lib/pushI18n';
import { emitNodeWatchEvent } from '../utils/nodeWatchEvents';
import { parseWsEvent } from '../wsEvents';

const KEY = 'a1b2c3'.padEnd(64, '0');

const RULES: NodeWatchRules = {
  silent: true,
  silent_hours: 24,
  battery: true,
  battery_pct: 20,
  battery_volts: 3.5,
  snr: true,
  snr_drop_db: 6,
  snr_min_samples: 20,
};

function silentEvent(overrides: Partial<NodeWatchEvent> = {}): NodeWatchEvent {
  return {
    id: 7,
    public_key: KEY,
    name: 'Hilltop',
    kind: 'silent',
    value: 30,
    detail: { last_heard: 1000, hours: 24 },
    notified: true,
    fired_at: 2000,
    cleared_at: null,
    clear_value: null,
    ...overrides,
  };
}

function watch(overrides: Partial<NodeWatch> = {}): NodeWatch {
  return {
    public_key: KEY,
    name: 'Hilltop',
    type: 2,
    rules: RULES,
    silent_hours: 24,
    created_at: 1000,
    status: {
      last_heard: 1000,
      battery_volts: 3.9,
      battery_pct: 74,
      battery_at: 1000,
      snr_recent: 3,
      snr_baseline: 10,
      snr_recent_samples: 30,
      snr_baseline_samples: 40,
      snr_available: true,
    },
    open_events: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ContactNodeWatchSection', () => {
  it('watches a node with the defaults', async () => {
    mockGetNodeWatch.mockResolvedValue(null);
    mockPutNodeWatch.mockImplementation(async () => {
      mockGetNodeWatch.mockResolvedValue(watch());
      return watch();
    });
    render(<ContactNodeWatchSection publicKey={KEY} />);
    fireEvent.click(await screen.findByTestId('node-watch-start'));
    await waitFor(() => expect(mockPutNodeWatch).toHaveBeenCalledWith(KEY, undefined));
    expect(await screen.findByTestId('node-watch-save')).toBeInTheDocument();
    expect(screen.getByText(/SNR median: 3 dB last 24 h \(30 receptions\)/)).toBeInTheDocument();
  });

  it('shows open alerts and saves edited rules', async () => {
    mockGetNodeWatch.mockResolvedValue(watch({ open_events: [silentEvent()] }));
    mockPutNodeWatch.mockResolvedValue(watch());
    render(<ContactNodeWatchSection publicKey={KEY} />);
    expect(await screen.findByTestId('node-watch-open-silent')).toHaveTextContent(
      'Silent for 30 h'
    );
    fireEvent.change(
      screen.getByLabelText('Not heard for', { selector: 'input:not([type="checkbox"])' }),
      {
        target: { value: '12' },
      }
    );
    fireEvent.change(screen.getByLabelText('Battery percent'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('node-watch-save'));
    await waitFor(() =>
      expect(mockPutNodeWatch).toHaveBeenCalledWith(KEY, {
        ...RULES,
        silent_hours: 12,
        battery_pct: null,
      })
    );
  });

  it('refuses a field that is not a number', async () => {
    mockGetNodeWatch.mockResolvedValue(watch());
    render(<ContactNodeWatchSection publicKey={KEY} />);
    fireEvent.change(await screen.findByLabelText('Battery voltage'), {
      target: { value: 'abc' },
    });
    fireEvent.click(screen.getByTestId('node-watch-save'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter numbers only');
    expect(mockPutNodeWatch).not.toHaveBeenCalled();
  });

  it('stops watching', async () => {
    mockGetNodeWatch.mockResolvedValue(watch());
    mockDeleteNodeWatch.mockImplementation(async () => {
      mockGetNodeWatch.mockResolvedValue(null);
      return { deleted: true };
    });
    render(<ContactNodeWatchSection publicKey={KEY} />);
    fireEvent.click(await screen.findByTestId('node-watch-stop'));
    await waitFor(() => expect(mockDeleteNodeWatch).toHaveBeenCalledWith(KEY));
    expect(await screen.findByTestId('node-watch-start')).toBeInTheDocument();
  });

  it('reloads when an alert for this node arrives', async () => {
    mockGetNodeWatch.mockResolvedValue(watch());
    render(<ContactNodeWatchSection publicKey={KEY} />);
    await screen.findByTestId('node-watch-save');
    mockGetNodeWatch.mockResolvedValue(watch({ open_events: [silentEvent()] }));
    act(() => emitNodeWatchEvent({ phase: 'fired', notify: true, event: silentEvent() }));
    expect(await screen.findByTestId('node-watch-open-silent')).toBeInTheDocument();
  });

  it('draftToRules keeps empty battery fields as not used', () => {
    expect(
      draftToRules({
        silent: true,
        silentHours: '24',
        battery: true,
        batteryPct: '',
        batteryVolts: '3,4',
        snr: false,
        snrDrop: '6',
        snrSamples: '20',
      })
    ).toEqual({ ...RULES, battery_pct: null, battery_volts: 3.4, snr: false });
  });
});

describe('NodeWatchSettings', () => {
  it('lists watched nodes and recent alerts, and opens a node', async () => {
    mockGetNodeWatchSettings.mockResolvedValue({ push: true });
    mockGetNodeWatches.mockResolvedValue([watch({ open_events: [silentEvent()] })]);
    mockGetNodeWatchEvents.mockResolvedValue([silentEvent({ notified: false })]);
    const onOpen = vi.fn();
    render(<NodeWatchSettings onOpenContactInfo={onOpen} />);
    expect(await screen.findByTestId('node-watch-row')).toHaveTextContent('Hilltop');
    expect(await screen.findByText(/raised again too soon/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hilltop' }));
    expect(onOpen).toHaveBeenCalledWith(KEY, 'Hilltop');
  });

  it('switches push', async () => {
    mockGetNodeWatchSettings.mockResolvedValue({ push: true });
    mockGetNodeWatches.mockResolvedValue([]);
    mockGetNodeWatchEvents.mockResolvedValue([]);
    mockUpdateNodeWatchSettings.mockResolvedValue({ push: false });
    render(<NodeWatchSettings />);
    expect(await screen.findByText(/No node is watched yet/)).toBeInTheDocument();
    const box = screen.getByRole('checkbox', { name: 'Web Push for watched nodes' });
    await waitFor(() => expect(box).toBeEnabled());
    fireEvent.click(box);
    await waitFor(() => expect(mockUpdateNodeWatchSettings).toHaveBeenCalledWith({ push: false }));
  });
});

describe('Node watch Buddy lines and push strings', () => {
  const t = (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key;
  const base = {
    kind: 'node-watch' as const,
    publicKey: KEY,
    name: 'Hilltop',
    value: 30,
    detail: {},
    clearValue: null,
  };

  it('says silent, battery and SNR alerts in the watch group', () => {
    const silent = describeBuddyEvent(
      { ...base, phase: 'fired', watchKind: 'silent' },
      t as never,
      [],
      []
    );
    expect(silent?.kind).toBe('watch-silent');
    expect(silent?.group).toBe('watch');
    expect(silent?.text).toBe('buddy_watch_silent:{"name":"Hilltop","hours":"30"}');
    expect(silent?.target).toMatchObject({
      kind: 'conversation',
      conversation: { type: 'contact-info', id: KEY },
    });
    const battery = describeBuddyEvent(
      {
        ...base,
        phase: 'fired',
        watchKind: 'battery',
        value: 3.41,
        detail: { volts: 3.41, pct: 19 },
      },
      t as never,
      [],
      []
    );
    expect(battery?.text).toBe('buddy_watch_battery:{"name":"Hilltop","volts":"3.41","pct":19}');
    const snr = describeBuddyEvent(
      { ...base, phase: 'fired', watchKind: 'snr', value: 7 },
      t as never,
      [],
      []
    );
    expect(snr?.kind).toBe('watch-snr');
    expect(BUDDY_GROUPS).toContain('watch');
  });

  it('says back only for a silent node', () => {
    const back = describeBuddyEvent(
      { ...base, phase: 'cleared', watchKind: 'silent' },
      t as never,
      [],
      []
    );
    expect(back?.kind).toBe('watch-back');
    expect(
      describeBuddyEvent({ ...base, phase: 'cleared', watchKind: 'battery' }, t as never, [], [])
    ).toBeNull();
  });

  it('formats numbers without trailing zeros', () => {
    expect(formatWatchNumber(30)).toBe('30');
    expect(formatWatchNumber(30.25)).toBe('30.3');
    expect(formatWatchNumber(3.4, 2)).toBe('3.4');
    expect(formatWatchNumber(null)).toBe('?');
  });

  it('stores only push_ strings, English filling gaps', () => {
    expect(
      pushStrings(
        { push_a: 'NL a', other: 'x', push_plural: { one: 'a', other: 'b' } },
        { push_a: 'EN a', push_b: 'EN b' }
      )
    ).toEqual({ push_a: 'NL a', push_b: 'EN b' });
  });

  it('parses the node_watch WS event', () => {
    const parsed = parseWsEvent(
      JSON.stringify({
        type: 'node_watch',
        data: { phase: 'fired', notify: true, event: silentEvent() },
      })
    );
    expect(parsed.type).toBe('node_watch');
  });
});

describe('NodeWatchSettings in Settings', () => {
  it('shows the push switch and a link to the Watches page, without the list', async () => {
    mockGetNodeWatchSettings.mockResolvedValue({ push: true });
    const onOpenWatches = vi.fn();
    render(<NodeWatchSettings onOpenWatches={onOpenWatches} />);
    await waitFor(() => expect(mockGetNodeWatchSettings).toHaveBeenCalled());
    expect(screen.queryByText('Watched nodes')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('node-watch-open-watches'));
    expect(onOpenWatches).toHaveBeenCalled();
  });
});

describe('NodeWatchSettings on the Watches page', () => {
  const OTHER = 'ff'.repeat(32);
  const contacts = [
    { public_key: KEY, name: 'Hilltop' },
    { public_key: OTHER, name: 'Valley' },
  ] as unknown as import('../types').Contact[];

  it('edits a watched node in place', async () => {
    mockGetNodeWatchSettings.mockResolvedValue({ push: true });
    mockGetNodeWatches.mockResolvedValue([watch()]);
    mockGetNodeWatchEvents.mockResolvedValue([]);
    mockGetNodeWatch.mockResolvedValue(watch());
    render(<NodeWatchSettings contacts={contacts} />);
    fireEvent.click(await screen.findByTestId('node-watch-edit'));
    expect(await screen.findByTestId('contact-node-watch')).toBeInTheDocument();
  });

  it('watches another node picked by name', async () => {
    mockGetNodeWatchSettings.mockResolvedValue({ push: true });
    mockGetNodeWatches.mockResolvedValue([watch()]);
    mockGetNodeWatchEvents.mockResolvedValue([]);
    mockGetNodeWatch.mockResolvedValue(null);
    mockPutNodeWatch.mockResolvedValue(watch({ public_key: OTHER, name: 'Valley' }));
    render(<NodeWatchSettings contacts={contacts} />);
    const input = await screen.findByTestId('node-watch-add-input');
    fireEvent.change(input, { target: { value: 'Nobody' } });
    expect(screen.getByText(/No single node has this name/)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'Valley' } });
    fireEvent.click(await screen.findByTestId('node-watch-start'));
    await waitFor(() => expect(mockPutNodeWatch).toHaveBeenCalledWith(OTHER, undefined));
  });
});
