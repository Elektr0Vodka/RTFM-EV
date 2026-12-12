import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MqttHaConfigEditor } from '../components/settings/fanout/MqttHaConfigEditor';
import type { TFn } from '../i18n/I18nProvider';
import { translate, type Catalog } from '../i18n/i18n';
import en from '../i18n/locales/en.json';
import type { Contact } from '../types';

const mocks = vi.hoisted(() => ({
  getContacts: vi.fn(),
  getRadioConfig: vi.fn(),
  getSettings: vi.fn(),
}));

vi.mock('../api', () => ({ api: mocks }));

// The scope picker has its own tests; here only what the editor hands it matters.
vi.mock('../components/settings/fanout/ScopeSelector', () => ({
  ScopeSelector: ({
    scope,
    onChange,
  }: {
    scope: Record<string, unknown>;
    onChange: (scope: Record<string, unknown>) => void;
  }) => (
    <button type="button" onClick={() => onChange({ ...scope, messages: 'all' })}>
      scope-selector {JSON.stringify(scope)}
    </button>
  ),
}));

const t: TFn = (key, params) =>
  translate({ en: en as unknown as Catalog, nl: {}, de: {} }, 'en', key, params);

const RADIO_KEY = 'f0'.repeat(32);
const REPEATER_KEY = 'a1'.repeat(32);
const OTHER_REPEATER_KEY = 'a2'.repeat(32);
const ALICE_KEY = 'b1'.repeat(32);
const BOB_KEY = 'b2'.repeat(32);

function contact(public_key: string, name: string, type: number): Contact {
  return { public_key, name, type } as Contact;
}

const CONTACTS = [
  contact(ALICE_KEY, 'Alice', 1),
  contact(BOB_KEY, 'Bob', 1),
  contact(REPEATER_KEY, 'Hill repeater', 2),
  contact(OTHER_REPEATER_KEY, 'Untracked repeater', 2),
  contact('c1'.repeat(32), 'Sensor 1', 4),
];

function setup(initial: Record<string, unknown> = {}, initialScope: Record<string, unknown> = {}) {
  const calls: Record<string, unknown>[] = [];
  const scopeCalls: Record<string, unknown>[] = [];
  let latest = initial;
  function Harness() {
    const [config, setConfig] = useState(initial);
    return (
      <MqttHaConfigEditor
        config={config}
        scope={initialScope}
        onChange={(next) => {
          calls.push(next);
          latest = next;
          setConfig(next);
        }}
        onScopeChange={(next) => scopeCalls.push(next)}
      />
    );
  }
  render(<Harness />);
  return { calls, scopeCalls, current: () => latest };
}

describe('MqttHaConfigEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getContacts.mockResolvedValue(CONTACTS);
    mocks.getRadioConfig.mockResolvedValue({ public_key: RADIO_KEY, name: 'My radio' });
    mocks.getSettings.mockResolvedValue({ tracked_telemetry_repeaters: [REPEATER_KEY] });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows the broker form with the defaults of a new integration', async () => {
    setup();
    expect(
      screen.getByRole('heading', { name: t('settings_fanout_type_mqtt_ha_discovery') })
    ).toBeInTheDocument();
    expect(screen.getByLabelText(t('settings_fanout_broker_host_label'))).toHaveValue('');
    expect(screen.getByLabelText(t('settings_fanout_broker_port_label'))).toHaveValue(1883);
    expect(screen.getByLabelText(t('settings_fanout_topic_prefix_label'))).toHaveValue('');
    expect(screen.getByLabelText(t('settings_fanout_password_label'))).toHaveAttribute(
      'type',
      'password'
    );
    await screen.findByText('Alice');
  });

  it('shows a translated error when a load fails and does not claim no repeaters are tracked', async () => {
    mocks.getSettings.mockRejectedValue(new Error('boom'));
    mocks.getContacts.mockRejectedValue(new Error('down'));
    setup();
    const alerts = await screen.findAllByRole('alert');
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toHaveTextContent(
      'Could not load the contacts: down. The lists below may be incomplete; reload to try again.'
    );
    expect(alerts[1]).toHaveTextContent('Could not load the tracked repeaters: boom.');
    expect(
      screen.queryByText(t('settings_fanout_ha_no_repeaters_tracked'))
    ).not.toBeInTheDocument();
  });

  it('shows no error when every load works', async () => {
    setup();
    await screen.findByText('Alice');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('writes the broker fields to the config', async () => {
    const { current } = setup();
    await screen.findByText('Alice');
    fireEvent.change(screen.getByLabelText(t('settings_fanout_broker_host_label')), {
      target: { value: 'mqtt.local' },
    });
    expect(current().broker_host).toBe('mqtt.local');
    fireEvent.change(screen.getByLabelText(t('settings_fanout_broker_port_label')), {
      target: { value: '8883' },
    });
    expect(current().broker_port).toBe(8883);
    fireEvent.change(screen.getByLabelText(t('settings_fanout_username_label')), {
      target: { value: 'ha' },
    });
    fireEvent.change(screen.getByLabelText(t('settings_fanout_password_label')), {
      target: { value: 'pw' },
    });
    fireEvent.change(screen.getByLabelText(t('settings_fanout_topic_prefix_label')), {
      target: { value: 'mesh' },
    });
    expect(current()).toMatchObject({ username: 'ha', password: 'pw', topic_prefix: 'mesh' });
  });

  it('shows the certificate option only with TLS on', async () => {
    const { current } = setup();
    await screen.findByText('Alice');
    expect(
      screen.queryByRole('checkbox', { name: t('settings_fanout_skip_cert_verification_label') })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: t('settings_fanout_use_tls_label') }));
    expect(current().use_tls).toBe(true);
    fireEvent.click(
      screen.getByRole('checkbox', { name: t('settings_fanout_skip_cert_verification_label') })
    );
    expect(current().tls_insecure).toBe(true);
  });

  it('lists the companion contacts (not repeaters or sensors) from every loaded page', async () => {
    setup();
    expect(await screen.findByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.queryByText('Sensor 1')).not.toBeInTheDocument();
    expect(mocks.getContacts).toHaveBeenCalledWith(1000, 0);
    expect(
      screen.getByLabelText(t('settings_fanout_search_contacts_placeholder', { count: 2 }))
    ).toBeInTheDocument();
  });

  it('loads a second page of contacts when the first one is full', async () => {
    const page = Array.from({ length: 1000 }, (_, i) =>
      contact(i.toString(16).padStart(64, '0'), `Peer ${i}`, 1)
    );
    mocks.getContacts
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce([contact(ALICE_KEY, 'Alice', 1)]);
    setup();
    expect(
      await screen.findByLabelText(
        t('settings_fanout_search_contacts_placeholder', { count: 1001 })
      )
    ).toBeInTheDocument();
    expect(mocks.getContacts).toHaveBeenNthCalledWith(2, 1000, 1000);
  });

  it('filters contacts by name or key prefix and says when none match', async () => {
    setup();
    await screen.findByText('Alice');
    const search = screen.getByLabelText(
      t('settings_fanout_search_contacts_placeholder', { count: 2 })
    );
    fireEvent.change(search, { target: { value: 'ali' } });
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.queryByText('Bob')).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: BOB_KEY.slice(0, 6) } });
    expect(screen.getByText('Bob')).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(
      screen.getByText(t('settings_fanout_no_contacts_match', { search: 'zzz' }))
    ).toBeInTheDocument();
  });

  it('tracks a contact, shows it as a removable chip and untracks it again', async () => {
    const { current } = setup();
    await screen.findByText('Alice');
    fireEvent.click(
      screen.getByRole('checkbox', { name: new RegExp(`Alice\\s*${ALICE_KEY.slice(0, 12)}`) })
    );
    expect(current().tracked_contacts).toEqual([ALICE_KEY]);
    const remove = await screen.findByRole('button', {
      name: t('settings_fanout_remove_item_aria', { name: 'Alice' }),
    });
    fireEvent.click(remove);
    expect(current().tracked_contacts).toEqual([]);
  });

  it('sorts tracked contacts to the top of the list', async () => {
    setup({ tracked_contacts: [BOB_KEY] });
    await screen.findByText('Alice');
    const names = screen.getAllByRole('checkbox').map((c) => c.closest('label')?.textContent ?? '');
    const bob = names.findIndex((n) => n.includes('Bob'));
    const alice = names.findIndex((n) => n.includes('Alice'));
    expect(bob).toBeGreaterThanOrEqual(0);
    expect(bob).toBeLessThan(alice);
  });

  it('shows only the repeaters that are tracked for telemetry and toggles them', async () => {
    const { current } = setup();
    const box = await screen.findByRole('checkbox', {
      name: new RegExp(`Hill repeater\\s*${REPEATER_KEY.slice(0, 12)}`),
    });
    expect(screen.queryByText('Untracked repeater')).not.toBeInTheDocument();
    fireEvent.click(box);
    expect(current().tracked_repeaters).toEqual([REPEATER_KEY]);
  });

  it('says so when no repeater is tracked for telemetry', async () => {
    mocks.getSettings.mockResolvedValue({ tracked_telemetry_repeaters: [] });
    setup();
    expect(
      await screen.findByText(t('settings_fanout_ha_no_repeaters_tracked'))
    ).toBeInTheDocument();
  });

  it('says so when tracked repeaters are not among the contacts', async () => {
    mocks.getContacts.mockResolvedValue([contact(ALICE_KEY, 'Alice', 1)]);
    setup();
    expect(
      await screen.findByText(t('settings_fanout_ha_repeaters_not_found'))
    ).toBeInTheDocument();
  });

  it('says so when there are no companion contacts', async () => {
    mocks.getContacts.mockResolvedValue([]);
    setup();
    expect(await screen.findByText(t('settings_fanout_no_contacts_available'))).toBeInTheDocument();
  });

  it('still renders the form when the contacts, radio and settings cannot be loaded', async () => {
    mocks.getContacts.mockRejectedValue(new Error('down'));
    mocks.getRadioConfig.mockRejectedValue(new Error('down'));
    mocks.getSettings.mockRejectedValue(new Error('down'));
    setup();
    await waitFor(() => expect(console.error).toHaveBeenCalledTimes(3));
    expect(screen.getByLabelText(t('settings_fanout_broker_host_label'))).toBeInTheDocument();
    expect(screen.getByText(t('settings_fanout_no_contacts_available'))).toBeInTheDocument();
  });

  describe('topic summary', () => {
    const open = () => {
      const summary = screen.getByText(t('settings_fanout_ha_topic_summary_heading'));
      fireEvent.click(summary);
      return summary.closest('details') as HTMLElement;
    };

    it('says there are no topics until the radio is known', async () => {
      mocks.getRadioConfig.mockReturnValue(new Promise(() => {}));
      setup();
      await screen.findByText('Alice');
      expect(
        within(open()).getByText(t('settings_fanout_ha_topic_summary_empty'))
      ).toBeInTheDocument();
    });

    it('lists the radio, its message events and each tracked repeater and contact with the prefix', async () => {
      setup({
        topic_prefix: 'mesh',
        tracked_contacts: [ALICE_KEY],
        tracked_repeaters: [REPEATER_KEY],
      });
      await screen.findByRole('checkbox', { name: /Alice/ });
      const details = open();
      const radioId = RADIO_KEY.slice(0, 12);
      expect(within(details).getByText(`mesh/${radioId}/health`)).toBeInTheDocument();
      expect(within(details).getByText(`mesh/${radioId}/events/message`)).toBeInTheDocument();
      expect(
        within(details).getByText(`mesh/${REPEATER_KEY.slice(0, 12)}/telemetry`)
      ).toBeInTheDocument();
      expect(within(details).getByText(`mesh/${ALICE_KEY.slice(0, 12)}/gps`)).toBeInTheDocument();
      expect(
        within(details).getByText(t('settings_fanout_ha_kind_local_radio_state'))
      ).toBeInTheDocument();
    });

    it('uses "meshcore" as the prefix when none is set', async () => {
      setup();
      await screen.findByText('Alice');
      expect(
        within(open()).getByText(`meshcore/${RADIO_KEY.slice(0, 12)}/health`)
      ).toBeInTheDocument();
    });
  });

  it('opens the documentation links in a new tab by click and by Enter', async () => {
    const openWindow = vi.spyOn(window, 'open').mockImplementation(() => null);
    setup();
    await screen.findByText('Alice');
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual([
      'MQTT Discovery',
      'docs/integrations/home-assistant.md',
    ]);
    fireEvent.click(links[0]);
    expect(openWindow).toHaveBeenLastCalledWith(
      'https://www.home-assistant.io/integrations/mqtt/#mqtt-discovery',
      '_blank'
    );
    fireEvent.keyDown(links[1], { key: 'Enter' });
    expect(openWindow).toHaveBeenLastCalledWith(
      'https://github.com/Elektr0Vodka/RTFM-EV/blob/main/docs/integrations/home-assistant.md',
      '_blank'
    );
    fireEvent.keyDown(links[1], { key: 'a' });
    expect(openWindow).toHaveBeenCalledTimes(2);
  });

  it('hands its scope to the scope selector and forwards the change', async () => {
    const { scopeCalls } = setup({}, { messages: 'none' });
    await screen.findByText('Alice');
    const selector = screen.getByRole('button', { name: /scope-selector/ });
    expect(selector).toHaveTextContent('"messages":"none"');
    fireEvent.click(selector);
    expect(scopeCalls[scopeCalls.length - 1]).toEqual({ messages: 'all' });
  });

  it('gives every field and button an accessible name', async () => {
    setup({ tracked_contacts: [ALICE_KEY] });
    await screen.findByRole('checkbox', { name: /Alice/ });
    const controls = [
      ...screen.getAllByRole('textbox'),
      ...screen.getAllByRole('spinbutton'),
      ...screen.getAllByRole('checkbox'),
      ...screen.getAllByRole('button'),
    ];
    for (const control of controls) expect(control).toHaveAccessibleName();
  });
});
