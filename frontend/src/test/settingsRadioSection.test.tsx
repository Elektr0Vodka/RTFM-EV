import { DEFAULT_SOUND_EVENTS } from '../lib/soundEvents';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AppSettings, HealthStatus, RadioConfig, RadioConfigUpdate } from '../types';
import { RADIO_PRESETS } from '../utils/radioPresets';
import { confirmMock } from './confirmMock';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

const { toast, downloadBlob } = vi.hoisted(() => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
  downloadBlob: vi.fn(),
}));
vi.mock('../components/ui/sonner', () => ({ toast, Toaster: () => null }));
vi.mock('../utils/download', () => ({ downloadBlob }));

// Their own sections have their own tests; here only the radio form is under test.
vi.mock('../components/settings/MeshcomodSettings', () => ({ MeshcomodSettings: () => null }));
vi.mock('../components/settings/CompanionFilterSettings', () => ({
  CompanionFilterSettings: () => null,
}));
vi.mock('../components/CompanionCliConsole', () => ({ CompanionCliConsole: () => null }));
vi.mock('../components/settings/GpsSettings', () => ({ GpsSettings: () => null }));
vi.mock('../components/settings/OpenHopSettings', () => ({ OpenHopSettings: () => null }));
vi.mock('../components/settings/RadioIdentitiesSettings', () => ({
  RadioIdentitiesSettings: () => null,
}));
vi.mock('../components/ContactLinkShare', () => ({ ContactLinkShare: () => null }));
vi.mock('../components/CatalogRegionsDialog', () => ({ CatalogRegionsDialog: () => null }));
vi.mock('../components/settings/radio/RadioAdvertisingSettings', () => ({
  RadioAdvertisingSettings: () => null,
}));

import { api } from '../api';
import { SettingsRadioSection } from '../components/settings/SettingsRadioSection';

const baseConfig: RadioConfig = {
  public_key: 'aa'.repeat(32),
  name: 'TestNode',
  lat: 1,
  lon: 2,
  tx_power: 17,
  max_tx_power: 22,
  radio: {
    freq: 910.525,
    bw: 62.5,
    sf: 7,
    cr: 5,
  },
  path_hash_mode: 0,
  path_hash_mode_supported: false,
  advert_location_source: 'current',
  multi_acks_enabled: false,
};

const baseHealth: HealthStatus = {
  status: 'connected',
  radio_connected: true,
  radio_initializing: false,
  connection_info: 'Serial: /dev/ttyUSB0',
  database_size_mb: 1.2,
  oldest_undecrypted_timestamp: null,
  fanout_statuses: {},
};

const baseSettings: AppSettings = {
  max_radio_contacts: 200,
  auto_decrypt_dm_on_advert: false,
  advert_retention_days: 30,
  raw_packet_retention_days: 0,
  retention_prune_interval_hours: 24,
  telemetry_retention_days: 30,
  telemetry_max_rows_per_node: 1000,
  link_signal_retention_days: 30,
  link_edge_retention_days: 365,
  packet_reception_retention_days: 2,
  device_history_retention_days: 0,
  relay_history_retention_days: 365,
  advert_paths_per_contact: 10,
  noise_floor_retention_days: 0,
  battery_retention_days: 0,
  airtime_retention_days: 0,
  message_retention_days: 0,
  last_message_times: {},

  advert_interval: 0,
  last_advert_time: 0,
  flood_scope: '',
  known_regions: [],
  blocked_keys: [],
  blocked_names: [],
  hidden_hop_widths: [],
  hide_malformed: false,
  ollama_enabled: false,
  ollama_base_url: 'http://localhost:11434',
  ollama_model: '',
  sidebar_section_order: [],
  sidebar_tool_order: [],
  sidebar_favorites_order: [],
  sidebar_hidden: { sections: [], tools: [], favorites: [] },
  sidebar_favorite_sort_orders: {
    channels: 'recent',
    companions: 'recent',
    repeaters: 'recent',
    rooms: 'recent',
    sensors: 'recent',
  },
  contact_groups: [],
  packet_feed_sort: 'oldest',
  packet_history_sort: 'oldest',
  mesh_health_page_size: 50,
  date_time_format: 'auto',
  battery_chemistry: 'lipo',
  packet_group_by_content: false,
  map_home_mode: 'auto',
  map_home_lat: null,
  map_home_lon: null,
  map_home_zoom: null,
  discovery_blocked_types: [],
  tracked_telemetry_repeaters: [],
  tracked_telemetry_contacts: [],
  auto_resend_channel: false,
  telemetry_interval_hours: 8,
  telemetry_routed_hourly: false,
  telemetry_schedule_minute: -1,
  send_gap_seconds: 5,
  show_mention_ticker: true,
  sound_events: DEFAULT_SOUND_EVENTS,
  mention_sound_volume: 80,
  mention_sound_custom: null,
  auto_add_mentioned_channels: false,
  chat_parse_pubkeys: false,
  chat_parse_coordinates: false,
  chat_url_previews: false,
  chat_linkify_urls: true,
  registry_sync_url: '',
  region_sync_url: '',
  wordlist_sync_url: '',
  analyzer_sites: [],
  handy_info: { overrides: {}, custom: [] },
  team_beacon: { enabled: false, channel_key: '', interval_seconds: 240 },
  external_map_enabled: false,
  external_map_sync_url: '',
  analyzer_url: 'https://meshcore-analyzer.eu',
  external_map_sync_interval_hours: 0,
  external_map_source: 'meshcore_map',
  backup_to_path_enabled: false,
  backup_destination_path: '',
  backup_schedule_enabled: false,
  backup_schedule_interval_hours: 24,
  backup_schedule_keep: 7,
  brand_name: '',
  brand_hidden: false,
  brand_icon: '',
  openhop_api_url: null,
  openhop_api_token: null,
};

const NEVER_SYNCED = { synced_at: null, entries: [], info_message: '' };

type SectionProps = React.ComponentProps<typeof SettingsRadioSection>;

function renderSection(over: Partial<SectionProps> = {}) {
  const props: SectionProps = {
    config: baseConfig,
    health: baseHealth,
    appSettings: baseSettings,
    pageMode: false,
    onSave: vi.fn(async (_update: RadioConfigUpdate) => {}),
    onSaveAppSettings: vi.fn(async () => {}),
    onSetPrivateKey: vi.fn(async () => {}),
    onReboot: vi.fn(async () => {}),
    onDisconnect: vi.fn(async () => {}),
    onReconnect: vi.fn(async () => {}),
    onAdvertise: vi.fn(async () => {}),
    onClose: vi.fn(),
    ...over,
  };
  render(<SettingsRadioSection {...props} />);
  return props;
}

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  toast.info.mockReset();
  downloadBlob.mockReset();
  confirmMock.mockReset().mockResolvedValue(true);
  vi.spyOn(api, 'getRadioContactOccupancy').mockResolvedValue({} as never);
  vi.spyOn(api, 'getRadioPresets').mockResolvedValue(NEVER_SYNCED as never);
  vi.spyOn(api, 'getChannelSets').mockResolvedValue([]);
});

describe('SettingsRadioSection', () => {
  it('fills the form from the radio config', () => {
    renderSection();
    expect(screen.getByLabelText('Radio name')).toHaveValue('TestNode');
    expect(screen.getByLabelText('Frequency (MHz)')).toHaveValue(910.525);
    expect(screen.getByLabelText('TX power (dBm)')).toHaveValue(17);
    expect(screen.getByLabelText('Latitude')).toHaveValue(1);
    expect(screen.getByLabelText('Preset')).toHaveValue('USA/Canada');
  });

  it('shows "Custom" for settings that match no preset, and fills the fields from a chosen preset', () => {
    renderSection({
      config: { ...baseConfig, radio: { ...baseConfig.radio, freq: 868.1 } },
    });
    expect(screen.getByLabelText('Preset')).toHaveValue('custom');
    const aus = RADIO_PRESETS.find((p) => p.name === 'Australia')!;
    fireEvent.change(screen.getByLabelText('Preset'), { target: { value: 'Australia' } });
    expect(screen.getByLabelText('Frequency (MHz)')).toHaveValue(aus.freq);
    expect(screen.getByLabelText('Bandwidth (kHz)')).toHaveValue(aus.bw);
    expect(screen.getByLabelText('Preset')).toHaveValue('Australia');
  });

  it('saves only through the save button, with the edited values', async () => {
    const props = renderSection();
    fireEvent.change(screen.getByLabelText('Radio name'), { target: { value: 'Renamed' } });
    fireEvent.change(screen.getByLabelText('TX power (dBm)'), { target: { value: '20' } });
    expect(props.onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save radio config' }));
    await waitFor(() => expect(props.onSave).toHaveBeenCalledTimes(1));
    expect(props.onSave).toHaveBeenCalledWith({
      name: 'Renamed',
      lat: 1,
      lon: 2,
      tx_power: 20,
      radio: { freq: 910.525, bw: 62.5, sf: 7, cr: 5 },
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Radio config saved'));
  });

  it('refuses a number field that is not a number and says so', () => {
    const props = renderSection();
    fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save radio config' }));
    expect(screen.getByText('All numeric fields must have valid values')).toBeInTheDocument();
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it('shows the error when the radio refuses the save', async () => {
    const props = renderSection({
      onSave: vi.fn(async () => {
        throw new Error('radio said no');
      }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save radio config' }));
    expect(await screen.findByText('radio said no')).toBeInTheDocument();
    expect(props.onReboot).not.toHaveBeenCalled();
  });

  it('asks before save and reboot, and does nothing when declined', async () => {
    confirmMock.mockResolvedValue(false);
    const props = renderSection();
    fireEvent.click(screen.getByRole('button', { name: 'Save radio config & reboot' }));
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    expect(props.onSave).not.toHaveBeenCalled();
    expect(props.onReboot).not.toHaveBeenCalled();
  });

  it('saves, reboots and closes the dialog once confirmed', async () => {
    const props = renderSection();
    fireEvent.click(screen.getByRole('button', { name: 'Save radio config & reboot' }));
    await waitFor(() => expect(props.onReboot).toHaveBeenCalledTimes(1));
    expect(props.onSave).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
  });

  it('stays open after a reboot when shown as a page', async () => {
    const props = renderSection({ pageMode: true });
    fireEvent.click(screen.getByRole('button', { name: 'Save radio config & reboot' }));
    await waitFor(() => expect(props.onReboot).toHaveBeenCalledTimes(1));
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('sends a changed path hash mode only when the radio supports it', async () => {
    const props = renderSection({
      config: { ...baseConfig, path_hash_mode_supported: true },
    });
    fireEvent.change(screen.getByLabelText('Path hash mode'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save radio config' }));
    await waitFor(() => expect(props.onSave).toHaveBeenCalled());
    expect(vi.mocked(props.onSave).mock.calls[0][0]).toMatchObject({ path_hash_mode: 2 });
  });

  it('needs a private key before it will set one', () => {
    const props = renderSection();
    expect(screen.getByRole('button', { name: 'Set private key & reboot' })).toBeDisabled();
    expect(props.onSetPrivateKey).not.toHaveBeenCalled();
  });

  it('sets the private key after confirmation, reboots and clears the field', async () => {
    const props = renderSection();
    const field = screen.getByLabelText('Set private key (write-only)');
    fireEvent.change(field, { target: { value: '  deadbeef ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set private key & reboot' }));
    await waitFor(() => expect(props.onSetPrivateKey).toHaveBeenCalledWith('deadbeef'));
    await waitFor(() => expect(props.onReboot).toHaveBeenCalled());
    expect(field).toHaveValue('');
  });

  it('shows the error of a rejected private key', async () => {
    renderSection({
      onSetPrivateKey: vi.fn(async () => {
        throw new Error('bad key');
      }),
    });
    fireEvent.change(screen.getByLabelText('Set private key (write-only)'), {
      target: { value: 'abc' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set private key & reboot' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('bad key');
  });

  it('pauses the connection from the Disconnect button', async () => {
    const props = renderSection({ health: { ...baseHealth, radio_state: 'connected' } });
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(props.onDisconnect).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith('Radio connection paused');
  });

  it('offers Reconnect while paused and uses it', async () => {
    const props = renderSection({
      health: { ...baseHealth, radio_connected: false, radio_state: 'paused' },
    });
    expect(screen.getByText(/Connection paused/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }));
    await waitFor(() => expect(props.onReconnect).toHaveBeenCalledTimes(1));
  });

  it('reports a failed disconnect instead of staying silent', async () => {
    renderSection({
      health: { ...baseHealth, radio_state: 'connected' },
      onDisconnect: vi.fn(async () => {
        throw new Error('port busy');
      }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][1]).toMatchObject({ description: 'port busy' });
  });

  it('syncs the presets from the official list, and shows a failure', async () => {
    vi.spyOn(api, 'syncRadioPresets').mockRejectedValue(new Error('offline'));
    renderSection();
    fireEvent.click(screen.getByRole('button', { name: 'Sync from official presets' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('offline');
  });

  it('uses synced presets in the dropdown, with a way back to the built-in list', async () => {
    vi.spyOn(api, 'getRadioPresets').mockResolvedValue({
      synced_at: 1_700_000_000,
      entries: [{ name: 'Synced region', freq: 868.1, bw: 125, sf: 8, cr: 5 }],
      info_message: '',
    } as never);
    const reset = vi.spyOn(api, 'resetRadioPresets').mockResolvedValue(NEVER_SYNCED as never);
    renderSection();
    expect(await screen.findByRole('option', { name: 'Synced region' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset to built-in' }));
    await waitFor(() => expect(reset).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByRole('option', { name: 'Synced region' })).not.toBeInTheDocument()
    );
  });

  it('saves only the messaging settings that changed', async () => {
    const props = renderSection();
    fireEvent.change(screen.getByLabelText('Known regions (for decoding)'), {
      target: { value: 'nl\n de ,fr' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save messaging settings' }));
    await waitFor(() =>
      expect(props.onSaveAppSettings).toHaveBeenCalledWith({ known_regions: ['nl', 'de', 'fr'] })
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Settings saved'));
  });

  it('shows the error when saving the messaging settings fails', async () => {
    renderSection({
      onSaveAppSettings: vi.fn(async () => {
        throw new Error('db locked');
      }),
    });
    fireEvent.change(screen.getByLabelText('Flood scope / region'), { target: { value: 'nl' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save messaging settings' }));
    expect(await screen.findByText('db locked')).toBeInTheDocument();
  });

  it('keeps the spacing between sends inside 0 to 30 and saves it when the field is left', () => {
    const props = renderSection();
    const gap = screen.getByLabelText('Spacing between sends (seconds)');
    fireEvent.change(gap, { target: { value: '99' } });
    fireEvent.blur(gap);
    expect(gap).toHaveValue(30);
    expect(props.onSaveAppSettings).toHaveBeenCalledWith({ send_gap_seconds: 30 });
  });

  it('puts back the old spacing when the field is left empty', () => {
    const props = renderSection({ appSettings: { ...baseSettings, send_gap_seconds: 7 } });
    const gap = screen.getByLabelText('Spacing between sends (seconds)');
    fireEvent.change(gap, { target: { value: '' } });
    fireEvent.blur(gap);
    expect(gap).toHaveValue(7);
    expect(props.onSaveAppSettings).not.toHaveBeenCalled();
  });

  it('exports the config with the private key when the radio gives it', async () => {
    vi.spyOn(api, 'getPrivateKey').mockResolvedValue({ private_key: 'secret' } as never);
    renderSection();
    fireEvent.click(screen.getByRole('button', { name: 'Export config' }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(downloadBlob.mock.calls[0][1]).toMatch(/^TestNode-config-.*\.json$/);
  });

  it('exports without the key and says so when the key cannot be read', async () => {
    vi.spyOn(api, 'getPrivateKey').mockRejectedValue(new Error('nope'));
    renderSection();
    fireEvent.click(screen.getByRole('button', { name: 'Export config' }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
    expect(toast.info).toHaveBeenCalledWith(
      'Export generated without private key',
      expect.anything()
    );
  });

  it('rejects an import file that is not a radio config', async () => {
    const props = renderSection();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    const file = new File(['{"hello": 1}'], 'x.json', { type: 'application/json' });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toBe('Invalid config file');
    expect(props.onSave).not.toHaveBeenCalled();
  });
});
