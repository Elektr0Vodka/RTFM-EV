import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Separator } from '../../ui/separator';
import { useT } from '../../../i18n';
import {
  COMMUNITY_MQTT_PRESETS,
  REGION_ORDER,
  applyPresetToConfig,
  detectPresetId,
  CUSTOM_PRESET_ID,
  type CommunityPresetRegion,
} from '../communityMqttPresets';
import { Select } from '../../ui/select';
import { Checkbox } from '../../ui/checkbox';
import {
  DEFAULT_COMMUNITY_AUTH_MODE,
  DEFAULT_COMMUNITY_BROKER_HOST,
  DEFAULT_COMMUNITY_BROKER_PORT,
  DEFAULT_COMMUNITY_PACKET_TOPIC_TEMPLATE,
  DEFAULT_COMMUNITY_TRANSPORT,
  DEFAULT_OFFLINE_QUEUE_MAX,
  MAX_OFFLINE_QUEUE_MAX,
  getNumberInputValue,
  parseIntegerInputValue,
} from './fanoutConfig';

// MeshCore payload types (header bits 2-5); protocol names, not translated.
const PAYLOAD_TYPE_NAMES: ReadonlyArray<readonly [number, string]> = [
  [0, 'REQ'],
  [1, 'RESPONSE'],
  [2, 'TXT_MSG'],
  [3, 'ACK'],
  [4, 'ADVERT'],
  [5, 'GRP_TXT'],
  [6, 'GRP_DATA'],
  [7, 'ANON_REQ'],
  [8, 'PATH'],
  [9, 'TRACE'],
  [10, 'MULTIPART'],
  [11, 'CONTROL'],
  [12, '12'],
  [13, '13'],
  [14, '14'],
  [15, 'RAW_CUSTOM'],
];

/** Which payload types go to the broker; none ticked publishes every type. */
function CommunityPacketTypeFilter({
  config,
  onChange,
}: {
  config: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
}) {
  const t = useT();
  const selected = new Set(
    Array.isArray(config.packet_types) ? (config.packet_types as number[]) : []
  );
  const toggle = (type: number, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(type);
    else next.delete(type);
    onChange({ ...config, packet_types: [...next].sort((a, b) => a - b) });
  };
  return (
    <fieldset className="ml-7 space-y-1">
      <legend className="text-sm">{t('settings_fanout_packet_types')}</legend>
      <p className="text-xs text-muted-foreground">
        {selected.size === 0
          ? t('settings_fanout_packet_types_all')
          : t('settings_fanout_packet_types_some', { count: selected.size })}
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1">
        {PAYLOAD_TYPE_NAMES.map(([type, name]) => (
          <label key={type} className="flex items-center gap-2 cursor-pointer text-xs">
            <Checkbox
              size="sm"
              checked={selected.has(type)}
              onCheckedChange={(checked) => toggle(type, checked === true)}
            />
            <span className="font-mono">{name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function CommunityTopicControls({
  config,
  onChange,
}: {
  config: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
}) {
  const t = useT();
  const intervalMinutes = (() => {
    const ms = Number(config.status_interval_ms);
    if (!Number.isFinite(ms) || ms <= 0) return 5;
    return Math.round(ms / 60000);
  })();
  const filterIntervalSeconds = (() => {
    const ms = Number(config.filter_interval_ms);
    if (!Number.isFinite(ms) || ms <= 0) return 60;
    return Math.round(ms / 1000);
  })();

  return (
    <div className="space-y-2">
      <Separator />
      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={config.publish_status !== false}
          onCheckedChange={(checked) => onChange({ ...config, publish_status: checked === true })}
        />
        <span className="text-sm">{t('settings_fanout_publish_status')}</span>
      </label>
      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={config.publish_packets !== false}
          onCheckedChange={(checked) => onChange({ ...config, publish_packets: checked === true })}
        />
        <span className="text-sm">{t('settings_fanout_publish_packets')}</span>
      </label>
      {config.publish_packets !== false && (
        <CommunityPacketTypeFilter config={config} onChange={onChange} />
      )}
      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={config.offline_queue !== false}
          onCheckedChange={(checked) => onChange({ ...config, offline_queue: checked === true })}
        />
        <span className="text-sm">{t('settings_fanout_offline_queue')}</span>
      </label>
      <p className="text-xs text-muted-foreground">{t('settings_fanout_offline_queue_desc')}</p>
      {config.offline_queue !== false && (
        <div className="space-y-2">
          <Label htmlFor="fanout-comm-queue-max">{t('settings_fanout_offline_queue_max')}</Label>
          <Input
            id="fanout-comm-queue-max"
            type="number"
            min="1"
            max={MAX_OFFLINE_QUEUE_MAX}
            className="w-32"
            value={Number(config.offline_queue_max) || DEFAULT_OFFLINE_QUEUE_MAX}
            onChange={(e) => {
              const n = Number.parseInt(e.target.value, 10);
              const clamped = Number.isNaN(n)
                ? DEFAULT_OFFLINE_QUEUE_MAX
                : Math.min(MAX_OFFLINE_QUEUE_MAX, Math.max(1, n));
              onChange({ ...config, offline_queue_max: clamped });
            }}
          />
        </div>
      )}
      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={config.listen_broker_errors === true}
          onCheckedChange={(checked) =>
            onChange({ ...config, listen_broker_errors: checked === true })
          }
        />
        <span className="text-sm">{t('settings_fanout_listen_broker_errors')}</span>
      </label>
      <p className="text-xs text-muted-foreground">
        {t('settings_fanout_listen_broker_errors_desc')}
      </p>
      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={config.publish_config === true}
          onCheckedChange={(checked) => onChange({ ...config, publish_config: checked === true })}
        />
        <span className="text-sm">{t('settings_fanout_publish_config')}</span>
      </label>
      <p className="text-xs text-muted-foreground">{t('settings_fanout_publish_config_desc')}</p>
      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={config.publish_filter === true}
          onCheckedChange={(checked) => onChange({ ...config, publish_filter: checked === true })}
        />
        <span className="text-sm">{t('settings_fanout_publish_filter')}</span>
      </label>
      <p className="text-xs text-muted-foreground">{t('settings_fanout_publish_filter_desc')}</p>
      {config.publish_filter === true && (
        <div className="space-y-2">
          <Label htmlFor="fanout-comm-filter-interval">
            {t('settings_fanout_filter_interval_sec')}
          </Label>
          <Input
            id="fanout-comm-filter-interval"
            type="number"
            min="60"
            max="600"
            className="w-32"
            value={filterIntervalSeconds}
            onChange={(e) => {
              const s = Number.parseInt(e.target.value, 10);
              const clamped = Number.isNaN(s) ? 60 : Math.min(600, Math.max(60, s));
              onChange({ ...config, filter_interval_ms: clamped * 1000 });
            }}
          />
        </div>
      )}
      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={config.publish_own_neighbors === true}
          onCheckedChange={(checked) =>
            onChange({ ...config, publish_own_neighbors: checked === true })
          }
        />
        <span className="text-sm">{t('settings_fanout_publish_own_neighbors')}</span>
      </label>
      <p className="text-xs text-muted-foreground">
        {t('settings_fanout_publish_own_neighbors_desc')}
      </p>
      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={config.publish_snmp_telemetry === true}
          onCheckedChange={(checked) =>
            onChange({ ...config, publish_snmp_telemetry: checked === true })
          }
        />
        <span className="text-sm">{t('settings_fanout_publish_snmp_telemetry')}</span>
      </label>
      <p className="text-xs text-muted-foreground">
        {t('settings_fanout_publish_snmp_telemetry_desc')}
      </p>
      <div className="space-y-2">
        <Label htmlFor="fanout-comm-interval">{t('settings_fanout_status_interval_min')}</Label>
        <Input
          id="fanout-comm-interval"
          type="number"
          min="1"
          max="60"
          className="w-32"
          value={intervalMinutes}
          onChange={(e) => {
            const m = Number.parseInt(e.target.value, 10);
            const clamped = Number.isNaN(m) ? 5 : Math.min(60, Math.max(1, m));
            onChange({ ...config, status_interval_ms: clamped * 60000 });
          }}
        />
        <p className="text-compact text-muted-foreground">
          {t('settings_fanout_status_interval_help')}
        </p>
      </div>
    </div>
  );
}

export function MqttCommunityConfigEditor({
  config,
  onChange,
}: {
  config: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
}) {
  const t = useT();
  const authMode = (config.auth_mode as string) || DEFAULT_COMMUNITY_AUTH_MODE;
  const currentPresetId = detectPresetId(config);
  const activePreset = COMMUNITY_MQTT_PRESETS.find((p) => p.id === currentPresetId);
  const regionLabels: Record<CommunityPresetRegion, string> = {
    europe: t('settings_fanout_preset_region_europe'),
    north_america: t('settings_fanout_preset_region_north_america'),
    oceania: t('settings_fanout_preset_region_oceania'),
    other: t('settings_fanout_preset_region_other'),
  };

  return (
    <div className="space-y-3">
      <p className="text-compact text-muted-foreground">
        {t('settings_fanout_mqtt_community_desc')}
      </p>

      <div className="space-y-2">
        <Label htmlFor="fanout-comm-preset">{t('settings_fanout_preset_label')}</Label>
        <Select
          id="fanout-comm-preset"
          value={currentPresetId}
          onChange={(e) => {
            const preset = COMMUNITY_MQTT_PRESETS.find((p) => p.id === e.target.value);
            if (preset) onChange(applyPresetToConfig(config, preset));
          }}
        >
          <option value={CUSTOM_PRESET_ID}>{t('settings_fanout_preset_custom')}</option>
          {REGION_ORDER.map((region) => (
            <optgroup key={region} label={regionLabels[region]}>
              {COMMUNITY_MQTT_PRESETS.filter((p) => p.region === region).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        {activePreset?.hasEmbeddedCredentials && (
          <p className="text-compact text-muted-foreground">
            {t('settings_fanout_preset_note_embedded_creds')}
          </p>
        )}
        {activePreset?.needsBackendSubstitution && (
          <p className="text-compact text-muted-foreground">
            {t('settings_fanout_preset_note_pubkey_username')}
          </p>
        )}
        {activePreset?.requiresTopicTemplate && (
          <p className="text-compact text-muted-foreground">
            {t('settings_fanout_preset_note_topic_required')}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="fanout-comm-host">{t('settings_fanout_broker_host_label')}</Label>
          <Input
            id="fanout-comm-host"
            type="text"
            placeholder={DEFAULT_COMMUNITY_BROKER_HOST}
            value={(config.broker_host as string | undefined) ?? ''}
            onChange={(e) => onChange({ ...config, broker_host: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="fanout-comm-port">{t('settings_fanout_broker_port_label')}</Label>
          <Input
            id="fanout-comm-port"
            type="number"
            min="1"
            max="65535"
            value={getNumberInputValue(config.broker_port, DEFAULT_COMMUNITY_BROKER_PORT)}
            onChange={(e) =>
              onChange({
                ...config,
                broker_port: parseIntegerInputValue(e.target.value),
              })
            }
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="fanout-comm-transport">{t('settings_fanout_transport_label')}</Label>
          <Select
            id="fanout-comm-transport"
            value={(config.transport as string) || DEFAULT_COMMUNITY_TRANSPORT}
            onChange={(e) => onChange({ ...config, transport: e.target.value })}
          >
            <option value="websockets">{t('settings_fanout_transport_websockets')}</option>
            <option value="tcp">{t('settings_fanout_transport_tcp')}</option>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="fanout-comm-auth-mode">{t('settings_fanout_authentication_label')}</Label>
          <Select
            id="fanout-comm-auth-mode"
            value={authMode}
            onChange={(e) => onChange({ ...config, auth_mode: e.target.value })}
          >
            <option value="token">{t('settings_fanout_auth_token')}</option>
            <option value="none">{t('settings_fanout_auth_none')}</option>
            <option value="password">{t('settings_fanout_auth_username_password')}</option>
          </Select>
          <p className="text-compact text-muted-foreground">
            {t('settings_fanout_auth_hint_letsmesh')}{' '}
            {/* eslint-disable-next-line i18next/no-literal-string */}
            <code>token</code> {t('settings_fanout_auth_hint_meshrank')}{' '}
            {/* eslint-disable-next-line i18next/no-literal-string */}
            <code>none</code>.
          </p>
        </div>
      </div>

      {((config.transport as string) || DEFAULT_COMMUNITY_TRANSPORT) === 'websockets' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="fanout-comm-ws-path">{t('settings_fanout_websocket_path_label')}</Label>
            <Input
              id="fanout-comm-ws-path"
              type="text"
              placeholder="/"
              value={(config.websocket_path as string | undefined) ?? ''}
              onChange={(e) => onChange({ ...config, websocket_path: e.target.value })}
            />
            <p className="text-compact text-muted-foreground">
              {t('settings_fanout_websocket_path_hint_prefix')} <code>/</code>{' '}
              {t('settings_fanout_websocket_path_hint_middle')}{' '}
              {/* eslint-disable-next-line i18next/no-literal-string */}
              <code>/mqtt</code> {t('settings_fanout_websocket_path_hint_suffix')}
            </p>
          </div>
        </div>
      )}

      {authMode === 'token' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="fanout-comm-token-audience">
              {t('settings_fanout_token_audience_label')}
            </Label>
            <Input
              id="fanout-comm-token-audience"
              type="text"
              placeholder={(config.broker_host as string) || DEFAULT_COMMUNITY_BROKER_HOST}
              value={(config.token_audience as string | undefined) ?? ''}
              onChange={(e) => onChange({ ...config, token_audience: e.target.value })}
            />
            <p className="text-compact text-muted-foreground">
              {t('settings_fanout_token_audience_hint')}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="fanout-comm-email">{t('settings_fanout_owner_email_label')}</Label>
            <Input
              id="fanout-comm-email"
              type="email"
              placeholder="you@example.com"
              value={(config.email as string) || ''}
              onChange={(e) => onChange({ ...config, email: e.target.value })}
            />
            <p className="text-compact text-muted-foreground">
              {t('settings_fanout_owner_email_hint')}
            </p>
          </div>
        </div>
      )}

      {authMode === 'password' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="fanout-comm-username">{t('settings_fanout_username_label')}</Label>
            <Input
              id="fanout-comm-username"
              type="text"
              value={(config.username as string) || ''}
              onChange={(e) => onChange({ ...config, username: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="fanout-comm-password">{t('settings_fanout_password_label')}</Label>
            <Input
              id="fanout-comm-password"
              type="password"
              value={(config.password as string) || ''}
              onChange={(e) => onChange({ ...config, password: e.target.value })}
            />
          </div>
        </div>
      )}

      <div className="space-y-2">
        <label className="flex items-center gap-3 cursor-pointer">
          <Checkbox
            checked={config.use_tls === undefined ? true : !!config.use_tls}
            onCheckedChange={(checked) => onChange({ ...config, use_tls: checked === true })}
          />
          <span className="text-sm">{t('settings_fanout_use_tls_label')}</span>
        </label>

        <label className="flex items-center gap-3 cursor-pointer ml-7">
          <Checkbox
            checked={config.tls_verify === undefined ? true : !!config.tls_verify}
            onCheckedChange={(checked) => onChange({ ...config, tls_verify: checked === true })}

            disabled={config.use_tls === undefined ? false : !config.use_tls}
          />
          <span className="text-sm">{t('settings_fanout_verify_tls_certificates_label')}</span>
        </label>
      </div>

      <div className="space-y-2">
        <Label htmlFor="fanout-comm-iata">{t('settings_fanout_region_code_iata_label')}</Label>
        <Input
          id="fanout-comm-iata"
          type="text"
          maxLength={3}
          placeholder={t('settings_fanout_iata_placeholder')}
          value={(config.iata as string) || ''}
          onChange={(e) => onChange({ ...config, iata: e.target.value.toUpperCase() })}
          className="w-32"
        />
        <p className="text-compact text-muted-foreground">{t('settings_fanout_iata_hint')}</p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="fanout-comm-topic-template">
          {t('settings_fanout_packet_topic_template_label')}
        </Label>
        <Input
          id="fanout-comm-topic-template"
          type="text"
          placeholder={DEFAULT_COMMUNITY_PACKET_TOPIC_TEMPLATE}
          value={(config.topic_template as string | undefined) ?? ''}
          onChange={(e) => onChange({ ...config, topic_template: e.target.value })}
        />
        <p className="text-compact text-muted-foreground">
          {t('settings_fanout_topic_template_hint_prefix')} <code>{'{IATA}'}</code>{' '}
          {t('settings_fanout_topic_template_hint_and')} <code>{'{PUBLIC_KEY}'}</code>.{' '}
          {t('settings_fanout_topic_template_hint_default')}{' '}
          <code>{DEFAULT_COMMUNITY_PACKET_TOPIC_TEMPLATE}</code>
        </p>
      </div>

      <CommunityTopicControls config={config} onChange={onChange} />
    </div>
  );
}
