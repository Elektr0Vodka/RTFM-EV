import { DEFAULT_SOUND_EVENTS } from '../lib/soundEvents';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { SettingsModal } from '../components/SettingsModal';
import type {
  AppSettings,
  AppSettingsUpdate,
  Contact,
  HealthStatus,
  RadioAdvertMode,
  RadioConfig,
  RadioConfigUpdate,
} from '../types';
import {
  SETTINGS_SECTION_ORDER,
  type SettingsSection,
} from '../components/settings/settingsConstants';
import {
  LAST_VIEWED_CONVERSATION_KEY,
  REOPEN_LAST_CONVERSATION_KEY,
} from '../utils/lastViewedConversation';
import { api } from '../api';
import { DISTANCE_UNIT_KEY } from '../utils/distanceUnits';
import { SHOW_PATH_HOP_WIDTH_KEY } from '../utils/pathHopWidthPreference';
import {
  DEFAULT_FONT_SCALE,
  FONT_SCALE_KEY,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
} from '../utils/fontScale';
import { confirmMock } from './confirmMock';
import { requestSettingsSection } from '../utils/settingsNavigation';
import { SettingsUnsavedProvider } from '../components/settings/settingsUnsavedGuard';
import { SettingsAppShellGuardProbe } from './settingsGuardProbe';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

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

function renderModal(overrides?: {
  config?: RadioConfig | null;
  appSettings?: AppSettings;
  health?: HealthStatus;
  onSaveAppSettings?: (update: AppSettingsUpdate) => Promise<void>;
  onRefreshAppSettings?: () => Promise<void>;
  onSave?: (update: RadioConfigUpdate) => Promise<void>;
  onClose?: () => void;
  onSetPrivateKey?: (key: string) => Promise<void>;
  onReboot?: () => Promise<void>;
  onDisconnect?: () => Promise<void>;
  onReconnect?: () => Promise<void>;
  onAdvertise?: (mode: RadioAdvertMode) => Promise<void>;
  contacts?: Contact[];
  trackedTelemetryRepeaters?: string[];
  open?: boolean;
  pageMode?: boolean;
  externalSidebarNav?: boolean;
  desktopSection?: SettingsSection;
  onSectionChange?: (section: SettingsSection) => void;
  mobile?: boolean;
  wrapper?: React.JSXElementConstructor<{ children: React.ReactNode }>;
}) {
  setMatchMedia(overrides?.mobile ?? false);

  const onSaveAppSettings = overrides?.onSaveAppSettings ?? vi.fn(async () => {});
  const onRefreshAppSettings = overrides?.onRefreshAppSettings ?? vi.fn(async () => {});
  const onSave = overrides?.onSave ?? vi.fn(async (_update: RadioConfigUpdate) => {});
  const onClose = overrides?.onClose ?? vi.fn();
  const onSetPrivateKey = overrides?.onSetPrivateKey ?? vi.fn(async () => {});
  const onReboot = overrides?.onReboot ?? vi.fn(async () => {});
  const onDisconnect = overrides?.onDisconnect ?? vi.fn(async () => {});
  const onReconnect = overrides?.onReconnect ?? vi.fn(async () => {});
  const onAdvertise = overrides?.onAdvertise ?? vi.fn(async (_mode: RadioAdvertMode) => {});

  const commonProps = {
    open: overrides?.open ?? true,
    pageMode: overrides?.pageMode,
    config: overrides?.config === undefined ? baseConfig : overrides.config,
    health: overrides?.health ?? baseHealth,
    appSettings: overrides?.appSettings ?? baseSettings,
    onClose,
    onSave,
    onSaveAppSettings,
    onSetPrivateKey,
    onReboot,
    onDisconnect,
    onReconnect,
    onAdvertise,
    onHealthRefresh: vi.fn(async () => {}),
    onRefreshAppSettings,
    contacts: overrides?.contacts,
    trackedTelemetryRepeaters: overrides?.trackedTelemetryRepeaters,
  };

  const view = overrides?.externalSidebarNav
    ? render(
        <SettingsModal
          {...commonProps}
          externalSidebarNav
          desktopSection={overrides.desktopSection ?? 'radio'}
          onSectionChange={overrides.onSectionChange}
        />,
        { wrapper: overrides.wrapper }
      )
    : render(<SettingsModal {...commonProps} />, { wrapper: overrides?.wrapper });

  return {
    onSaveAppSettings,
    onRefreshAppSettings,
    onSave,
    onClose,
    onSetPrivateKey,
    onReboot,
    onDisconnect,
    onReconnect,
    onAdvertise,
    view,
  };
}

function setMatchMedia(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation(() => ({
      matches,
      media: '(max-width: 767px)',
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function openSection(name: RegExp) {
  fireEvent.click(screen.getByRole('button', { name }));
}

// The old Radio section now spans Radio, Connection and (external map) Map.
function openRadioSection() {
  openSection(/^Radio$/i);
  openSection(/^Connection$/i);
  openSection(/^Map and location$/i);
}

// The old Local Configuration section is now spread over these task sections.
function openLocalSection() {
  openSection(/^Connection$/i);
  openSection(/^Messages and chat$/i);
  openSection(/^Notifications and sound$/i);
  openSection(/^Protection$/i);
  openSection(/^Map and location$/i);
  openSection(/^Appearance and accessibility$/i);
}

function openDatabaseSection() {
  openSection(/^Data and storage$/i);
}

const NEVER_SYNCED_PRESETS = {
  entries: [],
  info_message: '',
  synced_at: null,
  source_url: 'https://api.meshcore.nz/api/v1/config',
};

describe('SettingsModal', () => {
  // Sections load lazily. Show each once so every test below renders them
  // synchronously, as the assertions expect.
  beforeAll(async () => {
    vi.spyOn(api, 'getFanoutConfigs').mockResolvedValue([]);
    vi.spyOn(api, 'getRadioPresets').mockResolvedValue(NEVER_SYNCED_PRESETS);
    for (const section of SETTINGS_SECTION_ORDER) {
      const { view } = renderModal({
        pageMode: true,
        externalSidebarNav: true,
        desktopSection: section,
      });
      // A cold import of a section can take long while the whole suite runs.
      // Unmount even when the wait fails: a modal left mounted would take the
      // section another test requests (settingsNavigation).
      try {
        await waitFor(() => expect(screen.queryByText('Loading app settings...')).toBeNull(), {
          timeout: 30_000,
        });
      } finally {
        view.unmount();
      }
    }
    vi.restoreAllMocks();
  }, 240_000);

  beforeEach(() => {
    vi.spyOn(api, 'getFanoutConfigs').mockResolvedValue([]);
    vi.spyOn(api, 'getRadioPresets').mockResolvedValue(NEVER_SYNCED_PRESETS);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    window.location.hash = '';
    document.documentElement.style.fontSize = '';
  });

  it('refreshes app settings when opened', async () => {
    const { onRefreshAppSettings } = renderModal();

    await waitFor(() => {
      expect(onRefreshAppSettings).toHaveBeenCalledTimes(1);
    });
  });

  it('refreshes app settings in page mode even when open is false', async () => {
    const { onRefreshAppSettings } = renderModal({ open: false, pageMode: true });

    await waitFor(() => {
      expect(onRefreshAppSettings).toHaveBeenCalledTimes(1);
    });
  });

  it('does not render when closed outside page mode', () => {
    renderModal({ open: false });
    expect(screen.queryByLabelText('Preset')).not.toBeInTheDocument();
  });

  it('shows favorite-contact radio sync helper text in radio tab', async () => {
    renderModal();
    openRadioSection();

    expect(screen.getByText(/Configured radio contact capacity/i)).toBeInTheDocument();
  });

  it('renders flood and zero-hop advert buttons and passes the selected mode', async () => {
    const onAdvertise = vi.fn(async (_mode: RadioAdvertMode) => {});
    renderModal({ onAdvertise });
    openRadioSection();

    fireEvent.click(screen.getByRole('button', { name: 'Send flood advert' }));
    await waitFor(() => {
      expect(onAdvertise).toHaveBeenCalledWith('flood');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Send zero-hop advert' }));
    await waitFor(() => {
      expect(onAdvertise).toHaveBeenCalledWith('zero_hop');
    });
  });

  it('shows radio-unavailable message when config is null', () => {
    renderModal({ config: null });

    const radioToggle = screen.getByRole('button', { name: /^Radio$/i });
    expect(radioToggle).not.toBeDisabled();

    fireEvent.click(radioToggle);
    expect(screen.getByText('Radio is not available.')).toBeInTheDocument();
  });

  it('keeps messaging, advert interval and the OpenHop link visible but disabled without a radio', () => {
    renderModal({ config: null });
    fireEvent.click(screen.getByRole('button', { name: /^Radio$/i }));

    expect(screen.getByText('Radio is not available.')).toBeInTheDocument();
    for (const id of ['radio-messaging', 'radio-advertising', 'radio-openhop-link']) {
      const block = document.querySelector(`[data-settings-block="${id}"]`) as HTMLElement;
      expect(block).not.toBeNull();
      expect(within(block).getByTestId('settings-needs-radio')).toHaveTextContent(
        'Needs a connected radio'
      );
      const fieldset = block.querySelector('fieldset') as HTMLFieldSetElement;
      expect(fieldset.disabled).toBe(true);
    }
    // Blocks that read the radio itself stay out.
    expect(document.querySelector('[data-settings-block="radio-config"]')).toBeNull();
    expect(document.querySelector('[data-settings-block="radio-identity"]')).toBeNull();
  });

  it('shows no needs-radio note when a radio is connected', () => {
    renderModal();
    openRadioSection();
    expect(screen.queryByTestId('settings-needs-radio')).not.toBeInTheDocument();
  });

  it('shows radio-unavailable message in sidebar-nav mode when config is null', () => {
    renderModal({
      config: null,
      externalSidebarNav: true,
      desktopSection: 'radio',
    });

    expect(screen.getByText('Radio is not available.')).toBeInTheDocument();
  });

  it('shows cached radio firmware and capacity info under the connection status', () => {
    renderModal({
      health: {
        ...baseHealth,
        radio_device_info: {
          model: 'T-Echo',
          firmware_build: '2025-02-01',
          firmware_version: '1.2.3',
          max_contacts: 350,
          max_channels: 64,
          is_meshcomod: false,
          is_openhop: false,
        },
      },
    });
    openRadioSection();

    expect(
      screen.getByText('T-Echo running 2025-02-01/1.2.3 (max: 350 contacts, 64 channels)')
    ).toBeInTheDocument();
  });

  it('shows reconnect action when radio connection is paused', () => {
    renderModal({
      health: { ...baseHealth, radio_state: 'paused' },
    });
    openRadioSection();

    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeInTheDocument();
  });

  it('no longer shows the mesh discovery sweep in the radio tab', () => {
    renderModal();
    openRadioSection();

    expect(screen.queryByRole('button', { name: 'Discover repeaters' })).not.toBeInTheDocument();
  });

  it('no longer shows region discovery in the radio tab', () => {
    renderModal();
    openRadioSection();

    expect(screen.queryByRole('button', { name: 'Discover regions' })).not.toBeInTheDocument();
  });

  it('stages analyzer-synced regions into the known-regions field, additively', async () => {
    const syncRegions = vi
      .spyOn(api, 'syncRegions')
      .mockResolvedValue({ regions: ['Drenthe', 'nl-gr'] });
    renderModal({
      appSettings: { ...baseSettings, region_sync_url: 'https://analyzer.test/api/regions/scopes' },
    });
    openRadioSection();

    const knownRegions = screen.getByLabelText(
      'Known regions (for decoding)'
    ) as HTMLTextAreaElement;
    fireEvent.change(knownRegions, { target: { value: 'nl-gr' } });

    fireEvent.click(screen.getByRole('button', { name: 'Sync regions' }));

    await waitFor(() => expect(syncRegions).toHaveBeenCalled());
    // Existing 'nl-gr' kept (case-insensitive dedupe), only 'Drenthe' appended.
    await waitFor(() => expect(knownRegions.value).toBe('nl-gr\nDrenthe'));
  });

  it('disables the region sync button when no sync URL is configured', () => {
    renderModal({ appSettings: { ...baseSettings, region_sync_url: '' } });
    openRadioSection();

    expect(screen.getByRole('button', { name: 'Sync regions' })).toBeDisabled();
  });

  it('saves advert location source through radio config save', async () => {
    const { onSave } = renderModal();
    openRadioSection();

    fireEvent.change(screen.getByLabelText('Advert location source'), {
      target: { value: 'off' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save radio config' }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ advert_location_source: 'off' })
      );
    });
  });

  it('saves multi-acks through radio config save', async () => {
    const { onSave } = renderModal();
    openRadioSection();

    fireEvent.click(screen.getByLabelText('Extra direct ACK transmission'));
    fireEvent.click(screen.getByRole('button', { name: 'Save radio config' }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ multi_acks_enabled: true }));
    });
  });

  it('saves changed max contacts value through onSaveAppSettings', async () => {
    const { onSaveAppSettings } = renderModal();
    openRadioSection();

    const maxContactsInput = screen.getByLabelText('Max contacts on radio');
    fireEvent.change(maxContactsInput, { target: { value: '250' } });

    // Click the "Save messaging settings" button
    const saveButtons = screen.getAllByRole('button', { name: 'Save messaging settings' });
    fireEvent.click(saveButtons[0]);

    await waitFor(() => {
      expect(onSaveAppSettings).toHaveBeenCalledWith({ max_radio_contacts: 250 });
    });
  });

  it('saves the spacing between sends, clamped to 0-30 seconds', async () => {
    const { onSaveAppSettings } = renderModal();
    openRadioSection();

    const input = screen.getByLabelText('Spacing between sends (seconds)');
    expect(input).toHaveValue(5);
    fireEvent.change(input, { target: { value: '45' } });
    fireEvent.blur(input);

    await waitFor(() => {
      expect(onSaveAppSettings).toHaveBeenCalledWith({ send_gap_seconds: 30 });
    });
  });

  it('switches the analyzer node source through onSaveAppSettings', async () => {
    const { onSaveAppSettings } = renderModal();
    openRadioSection();

    const sourceSelect = screen.getByLabelText('Node source') as HTMLSelectElement;
    expect(sourceSelect.value).toBe('meshcore_map');
    fireEvent.change(sourceSelect, { target: { value: 'analyzer' } });

    await waitFor(() => {
      expect(onSaveAppSettings).toHaveBeenCalledWith({ external_map_source: 'analyzer' });
    });
  });

  it('shows the MeshCore map as the default node source, without a URL field', () => {
    renderModal();
    openRadioSection();

    const sourceSelect = screen.getByLabelText('Node source') as HTMLSelectElement;
    expect(sourceSelect.selectedOptions[0]).toHaveTextContent('MeshCore map (default)');
    expect(screen.queryByLabelText('Analyzer node list URL')).not.toBeInTheDocument();
    expect(screen.getByText(/about 20 MB to download/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset to default' })).not.toBeInTheDocument();
  });

  it('asks for a URL when the node source is an analyzer, with no analyzer filled in', () => {
    renderModal({ appSettings: { ...baseSettings, external_map_source: 'analyzer' } });
    openRadioSection();

    const url = screen.getByLabelText('Analyzer node list URL');
    expect(url).toHaveValue('');
    expect(url).toHaveAttribute('placeholder', 'https://analyzer.example.org/api/nodes');
    expect(screen.queryByText(/about 20 MB to download/)).not.toBeInTheDocument();
  });

  it('resets the node source to the MeshCore map', async () => {
    const { onSaveAppSettings } = renderModal({
      appSettings: {
        ...baseSettings,
        external_map_source: 'analyzer',
        external_map_sync_url: 'https://analyzer.example.org/api/nodes',
      },
    });
    openRadioSection();

    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));

    await waitFor(() => {
      expect(onSaveAppSettings).toHaveBeenCalledWith({
        external_map_source: 'meshcore_map',
        external_map_sync_url: '',
      });
    });
  });

  it('says where the cached external nodes came from', async () => {
    vi.spyOn(api, 'getExternalMapStatus').mockResolvedValue({
      enabled: true,
      count: 12,
      last_synced_at: 1789237846,
      interval_hours: 0,
      source_url: 'https://analyzer.example.org/api/nodes',
    });
    renderModal();
    openRadioSection();

    expect(
      await screen.findByText(/12 nodes cached from analyzer\.example\.org, last synced/)
    ).toBeInTheDocument();
  });

  it('toggles chat pubkey parsing through onSaveAppSettings', async () => {
    const { onSaveAppSettings } = renderModal();
    openLocalSection();

    fireEvent.click(screen.getByLabelText('Detect public keys'));

    await waitFor(() => {
      expect(onSaveAppSettings).toHaveBeenCalledWith({ chat_parse_pubkeys: true });
    });
  });

  it('toggles chat url previews through onSaveAppSettings', async () => {
    const { onSaveAppSettings } = renderModal();
    openLocalSection();

    fireEvent.click(screen.getByLabelText('Link previews'));

    await waitFor(() => {
      expect(onSaveAppSettings).toHaveBeenCalledWith({ chat_url_previews: true });
    });
  });

  it('does not save max contacts when unchanged', async () => {
    const { onSaveAppSettings } = renderModal({
      appSettings: { ...baseSettings, max_radio_contacts: 200 },
    });
    openRadioSection();

    // Click the "Save messaging settings" button
    const saveButtons = screen.getAllByRole('button', { name: 'Save messaging settings' });
    fireEvent.click(saveButtons[0]);

    await waitFor(() => {
      expect(onSaveAppSettings).not.toHaveBeenCalled();
    });
  });

  it('renders selected section from external sidebar nav on desktop mode', async () => {
    renderModal({
      externalSidebarNav: true,
      desktopSection: 'integrations',
    });

    await waitFor(() => {
      expect(api.getFanoutConfigs).toHaveBeenCalled();
    });
    expect(screen.getByRole('button', { name: 'Add integration' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Appearance and accessibility/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Preset')).not.toBeInTheDocument();
  });

  it('does not clip the fanout add-integration menu in external desktop mode', async () => {
    renderModal({
      externalSidebarNav: true,
      desktopSection: 'integrations',
    });

    const addIntegrationButton = await screen.findByRole('button', { name: 'Add integration' });
    const wrapperSection = addIntegrationButton.closest('section');
    expect(wrapperSection).not.toHaveClass('overflow-hidden');
  });

  it('lets non-fanout settings content use the full width', () => {
    renderModal({
      externalSidebarNav: true,
      desktopSection: 'appearance',
    });

    const column = screen.getByText('Local label', { selector: 'h3' }).closest('.w-full');
    expect(column).toHaveClass('w-full');
    expect(column).not.toHaveClass('mx-auto');
    expect(column).not.toHaveClass('max-w-[800px]');
  });

  it('toggles sections in mobile accordion mode', async () => {
    renderModal({ mobile: true });
    const localToggle = screen.getByRole('button', { name: /Appearance and accessibility/i });

    expect(screen.queryByLabelText('Preset')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Local label text')).not.toBeInTheDocument();

    fireEvent.click(localToggle);
    expect(screen.getByLabelText('Local label text')).toBeInTheDocument();

    // Collapsing goes through the unsaved-edits guard, which answers async.
    fireEvent.click(localToggle);
    await waitFor(() =>
      expect(screen.queryByLabelText('Local label text')).not.toBeInTheDocument()
    );
  });

  it('lists the new Windows 95 and iPhone themes', () => {
    renderModal();
    openLocalSection();

    expect(screen.getByText('Windows 95')).toBeInTheDocument();
    expect(screen.getByText('iPhone')).toBeInTheDocument();
  });

  it('switches one event sound on and leaves the others alone', () => {
    const { onSaveAppSettings } = renderModal();
    openLocalSection();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Channel message' }));
    expect(onSaveAppSettings).toHaveBeenCalledWith({
      sound_events: {
        ...DEFAULT_SOUND_EVENTS,
        channel: { enabled: true, choice: 'beep' },
      },
    });
  });

  it('saves the mention mode and hides the unused mention sound', () => {
    const { onSaveAppSettings } = renderModal();
    openLocalSection();

    expect(screen.getByRole('button', { name: 'Test: Mention' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'When a mention sounds' }), {
      target: { value: 'always' },
    });
    expect(onSaveAppSettings).toHaveBeenCalledWith({
      sound_events: {
        ...DEFAULT_SOUND_EVENTS,
        mention: { enabled: false, choice: 'beep', mode: 'always' },
      },
    });
  });

  it('shows the custom-sound upload control and preset options', () => {
    renderModal();
    openLocalSection();

    expect(screen.getByText('No custom sound uploaded')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload sound' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Test: Direct message' })).toBeInTheDocument();
  });

  it('shows Handy Info (links and external tools) inside About and links', () => {
    renderModal({ mobile: true });

    fireEvent.click(screen.getByRole('button', { name: /^About and links$/i }));
    expect(screen.getByRole('heading', { name: 'Links and external tools' })).toBeInTheDocument();
  });

  it('applies an analyzer preset from the Handy Info section', async () => {
    const { onSaveAppSettings } = renderModal({ mobile: true });

    fireEvent.click(screen.getByRole('button', { name: /^About and links$/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply Cornmeister' }));

    await waitFor(() => {
      expect(onSaveAppSettings).toHaveBeenCalledWith({
        analyzer_sites: [
          {
            name: 'Cornmeister',
            node_url_template: 'https://cornmeister.nl/#node?id={pubkey}',
            packet_url_template: null,
            channel_url_template: 'https://cornmeister.nl/#channels?channel={name}',
            node_api_url_template: 'https://cornmeister.nl/api/nodes/{pubkey}/detail',
            resolution_enabled: false,
          },
        ],
      });
    });
  });

  it('reverts checkbox state when auto-persist fails on the database section', async () => {
    // Auto-persist replaced the old "Save Settings" button on this section.
    // The risk is now: a toggle gets applied optimistically, the PATCH fails,
    // and we're left with the UI out of sync with saved state. Verify the
    // revert-on-error path keeps the checkbox consistent with the server.
    const onSaveAppSettings = vi.fn(async () => {
      throw new Error('Save failed');
    });

    renderModal({
      externalSidebarNav: true,
      desktopSection: 'data',
      onSaveAppSettings,
    });

    const checkbox = screen.getByRole('checkbox', {
      name: /Auto-decrypt historical DMs/i,
    }) as HTMLInputElement;
    const initialChecked = checkbox.checked;

    fireEvent.click(checkbox);

    await waitFor(() => {
      expect(onSaveAppSettings).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(checkbox.checked).toBe(initialChecked);
    });
  });

  it('serializes rapid auto-persist clicks so stale writes cannot win', async () => {
    // Regression test for a race where rapid consecutive checkbox toggles
    // fire overlapping PATCHes that can land out of order. The page now
    // chains saves through a single promise, so the server sees them in
    // the order the user clicked. This test hand-controls resolution
    // order to force the "stale write" scenario if serialization were off.

    const deferred: { resolve: () => void }[] = [];
    const callOrder: number[] = [];

    const onSaveAppSettings = vi.fn(async (_update: unknown) => {
      const index = deferred.length;
      callOrder.push(index);
      await new Promise<void>((res) => {
        deferred.push({ resolve: res });
      });
    });

    renderModal({
      externalSidebarNav: true,
      desktopSection: 'contacts',
      onSaveAppSettings,
    });

    // Two distinct checkboxes in quick succession.
    const blockClients = screen.getByRole('checkbox', { name: /Block clients/i });
    const blockRepeaters = screen.getByRole('checkbox', { name: /Block repeaters/i });

    fireEvent.click(blockClients);
    fireEvent.click(blockRepeaters);

    // Wait for the first PATCH to be registered. Only the first should be
    // in-flight - the second must be queued behind it.
    await waitFor(() => {
      expect(deferred.length).toBe(1);
    });
    expect(callOrder).toEqual([0]);

    // Resolve the first PATCH. The chain should now dispatch the second.
    deferred[0].resolve();
    await waitFor(() => {
      expect(deferred.length).toBe(2);
    });
    expect(callOrder).toEqual([0, 1]);

    // Resolve the second so the test tears down cleanly.
    deferred[1].resolve();
    await waitFor(() => {
      expect(onSaveAppSettings).toHaveBeenCalledTimes(2);
    });
  });

  it('saves "skip if no location" per type', async () => {
    const onSaveAppSettings = vi.fn(async (_update: unknown) => {});
    renderModal({
      externalSidebarNav: true,
      desktopSection: 'contacts',
      onSaveAppSettings,
    });

    fireEvent.click(screen.getByRole('checkbox', { name: /Skip clients without location/i }));

    await waitFor(() => {
      expect(onSaveAppSettings).toHaveBeenCalledWith({ discovery_require_location_types: [1] });
    });
  });

  it('does not call onClose after save/reboot flows in page mode', async () => {
    const onClose = vi.fn();
    const onSave = vi.fn(async () => {});
    const onSetPrivateKey = vi.fn(async () => {});
    const onReboot = vi.fn(async () => {});
    confirmMock.mockReset().mockResolvedValue(true);

    renderModal({
      pageMode: true,
      onClose,
      onSave,
      onSetPrivateKey,
      onReboot,
      onDisconnect: vi.fn(async () => {}),
      onReconnect: vi.fn(async () => {}),
    });
    openRadioSection();

    fireEvent.click(screen.getByRole('button', { name: 'Save radio config & reboot' }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onReboot).toHaveBeenCalledTimes(1);
    });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Set private key (write-only)'), {
      target: { value: 'a'.repeat(64) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set private key & reboot' }));

    await waitFor(() => {
      expect(onSetPrivateKey).toHaveBeenCalledWith('a'.repeat(64));
      expect(onReboot).toHaveBeenCalledTimes(2);
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('neither saves, sets the key nor reboots when the confirmation is declined', async () => {
    const onSave = vi.fn(async () => {});
    const onSetPrivateKey = vi.fn(async () => {});
    const onReboot = vi.fn(async () => {});
    const confirmSpy = confirmMock.mockReset().mockResolvedValue(false);

    renderModal({ pageMode: true, onSave, onSetPrivateKey, onReboot });
    openRadioSection();

    fireEvent.click(screen.getByRole('button', { name: 'Save radio config & reboot' }));
    fireEvent.change(screen.getByLabelText('Set private key (write-only)'), {
      target: { value: 'a'.repeat(64) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set private key & reboot' }));

    expect(confirmSpy).toHaveBeenCalledTimes(2);
    await act(async () => {});
    expect(onSave).not.toHaveBeenCalled();
    expect(onSetPrivateKey).not.toHaveBeenCalled();
    expect(onReboot).not.toHaveBeenCalled();
  });

  it('offers a loadout before disconnecting when one exists', async () => {
    vi.spyOn(api, 'getChannelSets').mockResolvedValue([
      {
        id: 'set1',
        name: 'Field kit',
        channels: [{ key: 'AA'.repeat(16), name: '#alpha' }],
        contacts: [],
        created_at: 1,
        updated_at: 1,
      },
    ]);
    const onDisconnect = vi.fn(async () => {});
    renderModal({ health: { ...baseHealth, radio_state: 'connected' }, onDisconnect });
    openRadioSection();

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));

    expect(await screen.findByText('Load a loadout before disconnecting?')).toBeInTheDocument();
    expect(onDisconnect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect without loading' }));
    await waitFor(() => expect(onDisconnect).toHaveBeenCalledTimes(1));
  });

  it('disconnects straight away when there are no loadouts', async () => {
    vi.spyOn(api, 'getChannelSets').mockResolvedValue([]);
    const onDisconnect = vi.fn(async () => {});
    renderModal({ health: { ...baseHealth, radio_state: 'connected' }, onDisconnect });
    openRadioSection();

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));

    await waitFor(() => expect(onDisconnect).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Load a loadout before disconnecting?')).not.toBeInTheDocument();
  });

  it('stores and clears reopen-last-conversation preference locally', () => {
    window.location.hash = '#raw';
    renderModal();
    openLocalSection();

    const checkbox = screen.getByLabelText('Reopen last conversation');
    expect(checkbox).not.toBeChecked();

    fireEvent.click(checkbox);

    expect(localStorage.getItem(REOPEN_LAST_CONVERSATION_KEY)).toBe('1');
    expect(localStorage.getItem(LAST_VIEWED_CONVERSATION_KEY)).toContain('"type":"raw"');

    fireEvent.click(checkbox);

    expect(localStorage.getItem(REOPEN_LAST_CONVERSATION_KEY)).toBeNull();
    expect(localStorage.getItem(LAST_VIEWED_CONVERSATION_KEY)).toBeNull();
  });

  it('defaults the path-hop-width toggle to off and persists enabling it', () => {
    renderModal();
    openLocalSection();

    const checkbox = screen.getByLabelText('Show path hop width');
    expect(checkbox).not.toBeChecked();
    expect(localStorage.getItem(SHOW_PATH_HOP_WIDTH_KEY)).toBeNull();

    fireEvent.click(checkbox);

    expect(localStorage.getItem(SHOW_PATH_HOP_WIDTH_KEY)).toBe('true');
  });

  it('defaults distance units to metric and stores local changes', () => {
    renderModal();
    openLocalSection();

    const select = screen.getByLabelText('Distance units');
    expect(select).toHaveValue('metric');

    fireEvent.change(select, { target: { value: 'smoots' } });

    expect(localStorage.getItem(DISTANCE_UNIT_KEY)).toBe('smoots');
  });

  it('defaults relative font size to 100% and exposes the expected input bounds', () => {
    renderModal();
    openLocalSection();

    const slider = screen.getByLabelText('Relative font size slider');
    const input = screen.getByLabelText('Relative font size percentage');

    expect(slider).toHaveValue(String(DEFAULT_FONT_SCALE));
    expect(slider).toHaveAttribute('step', '5');
    expect(input).toHaveValue(DEFAULT_FONT_SCALE);
    expect(input).toHaveAttribute('min', String(MIN_FONT_SCALE));
    expect(input).toHaveAttribute('max', String(MAX_FONT_SCALE));
  });

  it('stores and applies relative font size changes locally', async () => {
    renderModal();
    openLocalSection();

    const slider = screen.getByLabelText('Relative font size slider');

    fireEvent.change(slider, { target: { value: '135' } });

    expect(localStorage.getItem(FONT_SCALE_KEY)).toBeNull();
    expect(document.documentElement.style.fontSize).toBe('');

    fireEvent.mouseUp(slider);

    await waitFor(() => {
      expect(localStorage.getItem(FONT_SCALE_KEY)).toBe('135');
      expect(document.documentElement.style.fontSize).toBe('135%');
    });

    fireEvent.change(screen.getByLabelText('Relative font size percentage'), {
      target: { value: '137.5' },
    });

    await waitFor(() => {
      expect(localStorage.getItem(FONT_SCALE_KEY)).toBe('137.5');
      expect(document.documentElement.style.fontSize).toBe('137.5%');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));

    await waitFor(() => {
      expect(localStorage.getItem(FONT_SCALE_KEY)).toBeNull();
      expect(document.documentElement.style.fontSize).toBe('100%');
    });
  });

  it('purges decrypted raw packets via maintenance endpoint action', async () => {
    confirmMock.mockReset().mockResolvedValue(true);
    const runMaintenanceSpy = vi.spyOn(api, 'runMaintenance').mockResolvedValue({
      packets_deleted: 12,
      vacuumed: true,
    });

    renderModal();
    openDatabaseSection();

    expect(
      screen.getByText(/removes packet-analysis availability for those messages/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Purge archival packets' }));

    await waitFor(() => {
      expect(runMaintenanceSpy).toHaveBeenCalledWith({ purgeLinkedRawPackets: true });
    });
  });

  it('syncs the channel-finder wordlist and reports the cached count', async () => {
    const syncWordlist = vi
      .spyOn(api, 'syncWordlist')
      .mockResolvedValue({ words: ['amsterdam', 'saarland', 'wetter'] });
    try {
      localStorage.removeItem('meshcore-wordlist-sync-cache');
    } catch {
      // ignore
    }
    renderModal({
      appSettings: { ...baseSettings, wordlist_sync_url: 'https://analyzer.test/wordlist.json' },
    });
    openDatabaseSection();

    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));

    await waitFor(() => expect(syncWordlist).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText('3 synced words cached')).toBeInTheDocument());
  });

  it('shows which wordlist URL failed while keeping the words of the other', async () => {
    const goodUrl = 'https://good.test/words.json';
    const badUrl = 'https://bad.test/words.json';
    vi.spyOn(api, 'syncWordlist').mockResolvedValue({
      words: ['saarland', 'wetter'],
      sources: [
        { url: badUrl, ok: false, count: 0, error: 'Could not reach sync URL: boom' },
        { url: goodUrl, ok: true, count: 2, error: null },
      ],
    });
    try {
      localStorage.removeItem('meshcore-wordlist-sync-cache');
    } catch {
      // ignore
    }
    renderModal({
      appSettings: { ...baseSettings, wordlist_sync_urls: [badUrl, goodUrl] },
    });
    openDatabaseSection();

    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));

    expect(
      await screen.findByText('Last sync failed: Could not reach sync URL: boom')
    ).toBeInTheDocument();
    expect(screen.getByText('Last sync: 2 names from this URL')).toBeInTheDocument();
    expect(screen.getByText('2 synced words cached')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('meshcore-wordlist-sync-cache') ?? '[]')).toEqual([
      'saarland',
      'wetter',
    ]);
  });

  it('adds and removes wordlist sync URLs as one list', async () => {
    const firstUrl = 'https://a.test/words.json';
    const onSaveAppSettings = vi.fn(async (_update: AppSettingsUpdate) => {});
    renderModal({
      appSettings: { ...baseSettings, wordlist_sync_urls: [firstUrl] },
      onSaveAppSettings,
    });
    openDatabaseSection();

    fireEvent.change(screen.getByLabelText('Wordlist sync URLs'), {
      target: { value: ' https://b.test/words.json ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() =>
      expect(onSaveAppSettings).toHaveBeenCalledWith({
        wordlist_sync_urls: [firstUrl, 'https://b.test/words.json'],
      })
    );

    fireEvent.click(screen.getByRole('button', { name: `Remove wordlist sync URL ${firstUrl}` }));
    await waitFor(() =>
      expect(onSaveAppSettings).toHaveBeenLastCalledWith({
        wordlist_sync_urls: ['https://b.test/words.json'],
      })
    );
  });

  it('stops adding wordlist sync URLs at the cap of 10', () => {
    const urls = Array.from({ length: 10 }, (_, i) => `https://w${i}.test/words.json`);
    renderModal({ appSettings: { ...baseSettings, wordlist_sync_urls: urls } });
    openDatabaseSection();

    expect(screen.getByLabelText('Wordlist sync URLs')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
  });

  it('disables the wordlist sync button when no URL is configured', () => {
    renderModal({ appSettings: { ...baseSettings, wordlist_sync_url: '' } });
    openDatabaseSection();

    expect(screen.getByRole('button', { name: 'Sync now' })).toBeDisabled();
  });

  it('renders routed hourly checkbox and calls save on toggle', async () => {
    const onSaveAppSettings = vi.fn(async () => {});

    renderModal({
      externalSidebarNav: true,
      desktopSection: 'contacts',
      onSaveAppSettings,
    });

    const checkbox = screen.getByRole('checkbox', {
      name: /Poll direct\/routed-path repeaters hourly/i,
    });

    expect(checkbox).toBeInTheDocument();
    expect(checkbox).not.toBeChecked();

    fireEvent.click(checkbox);

    await waitFor(() => {
      expect(onSaveAppSettings).toHaveBeenCalledWith(
        expect.objectContaining({ telemetry_routed_hourly: true })
      );
    });
  });

  it('shows route badge per tracked repeater', async () => {
    const directKey = 'bb'.repeat(32);

    renderModal({
      externalSidebarNav: true,
      desktopSection: 'contacts',
      appSettings: {
        ...baseSettings,
        tracked_telemetry_repeaters: [directKey],
      },
      trackedTelemetryRepeaters: [directKey],
      contacts: [
        {
          public_key: directKey,
          name: 'DirectRepeater',
          type: 2,
          flags: 0,
          direct_path: 'aabb',
          direct_path_len: 1,
          direct_path_hash_mode: 1,
          last_advert: null,
          lat: null,
          lon: null,
          last_seen: null,
          on_radio: false,
          favorite: false,
          radio_policy: 'auto',
          last_contacted: null,
          last_read_at: null,
          first_seen: null,
          effective_route: { path: 'aabb', path_len: 1, path_hash_mode: 1 },
          effective_route_source: 'direct',
        },
      ],
    });

    expect(screen.getByText('DirectRepeater')).toBeInTheDocument();
    expect(screen.getByText('direct')).toBeInTheDocument();
  });

  it('syncs presets from the official API and replaces the dropdown list', async () => {
    const syncRadioPresets = vi.spyOn(api, 'syncRadioPresets').mockResolvedValue({
      entries: [{ name: 'Netherlands', freq: 869.618, bw: 62.5, sf: 7, cr: 5 }],
      info_message: 'Community radio presets.',
      synced_at: 1700000000,
      source_url: 'https://api.meshcore.nz/api/v1/config',
    });

    renderModal();
    openRadioSection();

    // Built-in preset is present before syncing.
    expect(screen.getByRole('option', { name: 'USA/Canada' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sync from official presets' }));

    await waitFor(() => {
      expect(syncRadioPresets).toHaveBeenCalledTimes(1);
    });

    // Replace: the official entry is now offered, the built-in list is gone.
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Netherlands' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('option', { name: 'USA/Canada' })).not.toBeInTheDocument();
    expect(screen.getByText(/Community radio presets\./)).toBeInTheDocument();
  });

  it('loads a previously synced preset list on mount', async () => {
    vi.spyOn(api, 'getRadioPresets').mockResolvedValue({
      entries: [{ name: 'Netherlands', freq: 869.618, bw: 62.5, sf: 7, cr: 5 }],
      info_message: 'Synced earlier.',
      synced_at: 1700000000,
      source_url: 'https://api.meshcore.nz/api/v1/config',
    });

    renderModal();
    openRadioSection();

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Netherlands' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('option', { name: 'USA/Canada' })).not.toBeInTheDocument();
  });

  it('resets a synced preset list back to the built-in list', async () => {
    vi.spyOn(api, 'getRadioPresets').mockResolvedValue({
      entries: [{ name: 'Hungary', freq: 869.618, bw: 62.5, sf: 7, cr: 5 }],
      info_message: 'Synced earlier.',
      synced_at: 1700000000,
      source_url: 'https://api.meshcore.nz/api/v1/config',
    });
    const resetRadioPresets = vi
      .spyOn(api, 'resetRadioPresets')
      .mockResolvedValue(NEVER_SYNCED_PRESETS);

    renderModal();
    openRadioSection();

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Hungary' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Reset to built-in' }));

    await waitFor(() => {
      expect(resetRadioPresets).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'USA/Canada' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('option', { name: 'Hungary' })).not.toBeInTheDocument();
  });

  it('shows an error and keeps the list when sync fails', async () => {
    vi.spyOn(api, 'syncRadioPresets').mockRejectedValue(
      new Error('Could not reach the official presets API')
    );

    renderModal();
    openRadioSection();

    fireEvent.click(screen.getByRole('button', { name: 'Sync from official presets' }));

    await waitFor(() => {
      expect(screen.getByText(/Could not reach the official presets API/)).toBeInTheDocument();
    });
    // The built-in list is untouched.
    expect(screen.getByRole('option', { name: 'USA/Canada' })).toBeInTheDocument();
  });

  describe('task sections, search, scope and save feedback', () => {
    it('shows where each block is stored with a scope badge', () => {
      renderModal({ externalSidebarNav: true, desktopSection: 'appearance' });

      const language = document.querySelector('[data-settings-block="language"]');
      expect(language?.querySelector('[data-settings-scope="browser"]')).toHaveTextContent(
        'This browser'
      );
      const branding = document.querySelector('[data-settings-block="branding"]');
      expect(branding?.querySelector('[data-settings-scope="server"]')).toHaveTextContent('Server');
    });

    it('marks radio-stored blocks as Radio', () => {
      renderModal({ externalSidebarNav: true, desktopSection: 'radio' });

      const identity = document.querySelector('[data-settings-block="radio-identity"]');
      expect(identity?.querySelector('[data-settings-scope="radio"]')).toHaveTextContent('Radio');
    });

    it('filters settings by label across sections and opens the hit', async () => {
      renderModal({ mobile: true });

      fireEvent.change(screen.getByRole('searchbox', { name: /Search settings/i }), {
        target: { value: 'font size' },
      });
      const results = screen.getByTestId('settings-search-results');
      expect(results).toHaveTextContent('Relative font size');
      expect(results).toHaveTextContent('Appearance and accessibility');
      // Sections are hidden while searching.
      expect(screen.queryByRole('button', { name: /^Radio$/i })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Relative font size/i }));
      expect(screen.queryByTestId('settings-search-results')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Relative font size percentage')).toBeInTheDocument();
    });

    it('says when nothing matches', () => {
      renderModal({ mobile: true });

      fireEvent.change(screen.getByRole('searchbox', { name: /Search settings/i }), {
        target: { value: 'zzqqxx' },
      });
      expect(screen.getByText('No settings match "zzqqxx".')).toBeInTheDocument();
    });

    it('asks the page to switch section for a hit in another section (desktop)', () => {
      const onSectionChange = vi.fn();
      renderModal({ externalSidebarNav: true, desktopSection: 'radio', onSectionChange });

      fireEvent.change(screen.getByRole('searchbox', { name: /Search settings/i }), {
        target: { value: 'mention' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Sounds per event/i }));
      expect(onSectionChange).toHaveBeenCalledWith('notifications');
    });

    it('shows Saving, then Saved, for an auto-saved setting', async () => {
      let resolveSave: () => void = () => {};
      const onSaveAppSettings = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveSave = resolve;
          })
      );
      renderModal({ externalSidebarNav: true, desktopSection: 'chat', onSaveAppSettings });

      fireEvent.click(screen.getByLabelText('Link previews'));
      expect(onSaveAppSettings).toHaveBeenCalledWith({ chat_url_previews: true });
      await waitFor(() =>
        expect(document.querySelector('[data-save-state]')).toHaveAttribute(
          'data-save-state',
          'saving'
        )
      );
      await act(async () => resolveSave());
      await waitFor(() => expect(screen.getByText('Saved')).toBeInTheDocument());
    });

    it('shows Save failed when the save is rejected, and still rejects to the caller', async () => {
      const onSaveAppSettings = vi.fn(async () => {
        throw new Error('nope');
      });
      renderModal({ externalSidebarNav: true, desktopSection: 'chat', onSaveAppSettings });

      fireEvent.click(screen.getByLabelText('Link previews'));
      await waitFor(() => expect(screen.getByText('Save failed')).toBeInTheDocument());
    });

    it('asks before collapsing a section with unsaved radio edits', async () => {
      confirmMock.mockReset().mockResolvedValue(false);
      renderModal({ mobile: true, wrapper: SettingsUnsavedProvider });

      fireEvent.click(screen.getByRole('button', { name: /^Radio$/i }));
      fireEvent.change(screen.getByLabelText('Radio name'), { target: { value: 'Changed name' } });

      // Stay: the section stays open with the edit.
      fireEvent.click(screen.getByRole('button', { name: /^Radio$/i }));
      await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(1));
      expect(confirmMock.mock.calls[0][0]).toMatchObject({ title: 'Unsaved changes' });
      expect(screen.getByLabelText('Radio name')).toHaveValue('Changed name');

      // Discard: the section closes.
      confirmMock.mockResolvedValue(true);
      fireEvent.click(screen.getByRole('button', { name: /^Radio$/i }));
      await waitFor(() => expect(screen.queryByLabelText('Radio name')).not.toBeInTheDocument());
    });

    it('does not ask when nothing is unsaved', async () => {
      confirmMock.mockReset().mockResolvedValue(false);
      renderModal({ mobile: true, wrapper: SettingsUnsavedProvider });

      fireEvent.click(screen.getByRole('button', { name: /^Radio$/i }));
      fireEvent.click(screen.getByRole('button', { name: /^Radio$/i }));
      await waitFor(() => expect(screen.queryByLabelText('Radio name')).not.toBeInTheDocument());
      expect(confirmMock).not.toHaveBeenCalled();
    });

    it('leave guard: asks while a form is dirty and lets go after discard', async () => {
      confirmMock.mockReset().mockResolvedValue(false);
      const onLeave = vi.fn();
      render(
        <SettingsUnsavedProvider>
          <SettingsAppShellGuardProbe dirty onLeave={onLeave} />
        </SettingsUnsavedProvider>
      );
      fireEvent.click(screen.getByRole('button', { name: 'leave' }));
      await waitFor(() => expect(confirmMock).toHaveBeenCalledTimes(1));
      expect(onLeave).not.toHaveBeenCalled();

      confirmMock.mockResolvedValue(true);
      fireEvent.click(screen.getByRole('button', { name: 'leave' }));
      await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
    });
  });
  // Characterisation tests for the radio host blocks moved out of
  // SettingsRadioSection.tsx (radio details, advertising, external map).

  it('shows radio details with formatted uptime under the connection status', () => {
    renderModal({
      health: {
        ...baseHealth,
        radio_stats: {
          timestamp: null,
          battery_mv: 4100,
          uptime_secs: 90_060,
          queue_len: 0,
          errors: 0,
          noise_floor: -110,
          last_rssi: -90,
          last_snr: 5,
          tx_air_secs: 45,
          rx_air_secs: 3_700,
          packets_recv: 10,
          packets_sent: 4,
          flood_tx: 1,
          direct_tx: 3,
          flood_rx: 6,
          direct_rx: 4,
        },
      },
    });
    openRadioSection();
    expect(screen.getByText('Radio details')).toBeInTheDocument();
    expect(screen.getByText('Uptime').nextElementSibling).toHaveTextContent('1d 1h 1m');
  });

  it('saves the advert interval in seconds', async () => {
    const onSaveAppSettings = vi.fn(async (_update: AppSettingsUpdate) => {});
    renderModal({ onSaveAppSettings });
    openRadioSection();
    fireEvent.change(screen.getByLabelText('Periodic advertising interval'), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save advertising interval' }));
    await waitFor(() => expect(onSaveAppSettings).toHaveBeenCalledWith({ advert_interval: 7200 }));
  });

  it('shows the advert interval save error', async () => {
    const onSaveAppSettings = vi.fn(async () => {
      throw new Error('interval refused');
    });
    renderModal({ onSaveAppSettings });
    openRadioSection();
    fireEvent.change(screen.getByLabelText('Periodic advertising interval'), {
      target: { value: '3' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save advertising interval' }));
    expect(await screen.findByText('interval refused')).toBeInTheDocument();
  });

  it('saves the external map URL trimmed and the interval clamped on blur', async () => {
    const onSaveAppSettings = vi.fn(async (_update: AppSettingsUpdate) => {});
    renderModal({
      appSettings: { ...baseSettings, external_map_source: 'analyzer' },
      onSaveAppSettings,
    });
    openRadioSection();
    const url = screen.getByLabelText('Analyzer node list URL');
    fireEvent.change(url, { target: { value: '  https://map.example  ' } });
    fireEvent.blur(url);
    await waitFor(() =>
      expect(onSaveAppSettings).toHaveBeenCalledWith({
        external_map_sync_url: 'https://map.example',
      })
    );
    expect(url).toHaveValue('https://map.example');

    const interval = screen.getByLabelText('Auto-sync every (hours, 0 = manual)');
    fireEvent.change(interval, { target: { value: '500' } });
    fireEvent.blur(interval);
    await waitFor(() =>
      expect(onSaveAppSettings).toHaveBeenCalledWith({ external_map_sync_interval_hours: 168 })
    );
    expect(interval).toHaveValue(168);
  });

  it('shows the external node overlay without a radio config', async () => {
    const status = vi.spyOn(api, 'getExternalMapStatus').mockResolvedValue({
      enabled: true,
      count: 7,
      last_synced_at: 1789237846,
      interval_hours: 0,
      source_url: 'https://map.meshcore.io/api/v1/nodes',
    });
    const { onSaveAppSettings } = renderModal({ config: null });
    openSection(/^Map and location$/i);

    expect(screen.getByLabelText('Node source')).toBeInTheDocument();
    const block = document.getElementById('settings-block-external-map')!;
    expect(within(block).getByRole('button', { name: 'Sync now' })).toBeEnabled();
    expect(
      await screen.findByText(/7 nodes cached from map\.meshcore\.io, last synced/)
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Node source'), { target: { value: 'analyzer' } });
    await waitFor(() =>
      expect(onSaveAppSettings).toHaveBeenCalledWith({ external_map_source: 'analyzer' })
    );
    status.mockRestore();
  });

  it('syncs the external map and shows the cached node count', async () => {
    const sync = vi
      .spyOn(api, 'syncExternalMap')
      .mockResolvedValue({ count: 42, synced_at: 1_700_000_000 } as Awaited<
        ReturnType<typeof api.syncExternalMap>
      >);
    renderModal({
      appSettings: { ...baseSettings, external_map_sync_url: 'https://map.example' },
    });
    openRadioSection();
    const block = document.getElementById('settings-block-external-map')!;
    fireEvent.click(within(block).getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(sync).toHaveBeenCalled());
    expect(await screen.findByText(/^42 nodes cached, last synced /)).toBeInTheDocument();
    sync.mockRestore();
  });
});

describe('SettingsModal section asked for from outside', () => {
  const radioButton = () => screen.getByRole('button', { name: /^Radio$/i });

  it('unfolds it in the phone list when it opens', () => {
    requestSettingsSection('radio');
    renderModal({ mobile: true, externalSidebarNav: true, desktopSection: 'radio' });
    expect(radioButton()).toHaveAttribute('aria-expanded', 'true');
  });

  it('unfolds it when the list is already open', () => {
    renderModal({ mobile: true, externalSidebarNav: true, desktopSection: 'radio' });
    expect(radioButton()).toHaveAttribute('aria-expanded', 'false');
    act(() => requestSettingsSection('radio'));
    expect(radioButton()).toHaveAttribute('aria-expanded', 'true');
  });
});
