import { type TFn } from '../../../i18n';
import type { FanoutConfig } from '../../../types';

export function getTypeLabels(t: TFn): Record<string, string> {
  return {
    mqtt_private: t('settings_fanout_type_private_mqtt'),
    mqtt_community: t('settings_fanout_type_community_sharing'),
    mqtt_ha: t('settings_fanout_type_home_assistant'),
    webhook: t('settings_fanout_type_webhook'),
    apprise: t('settings_fanout_type_apprise'),
    sqs: t('settings_fanout_type_amazon_sqs'),
    map_upload: t('settings_fanout_type_map_upload'),
    observer_poll: t('settings_fanout_type_observer_poll'),
  };
}

// Mirrors app/fanout/mqtt_community.py.
export const DEFAULT_OFFLINE_QUEUE_MAX = 500;
export const MAX_OFFLINE_QUEUE_MAX = 5000;
export const DEFAULT_COMMUNITY_PACKET_TOPIC_TEMPLATE = 'meshcore/{IATA}/{PUBLIC_KEY}/packets';
export const DEFAULT_COMMUNITY_BROKER_HOST = 'mqtt-us-v1.letsmesh.net';
export const DEFAULT_COMMUNITY_BROKER_PORT = 443;
export const DEFAULT_COMMUNITY_TRANSPORT = 'websockets';
export const DEFAULT_COMMUNITY_AUTH_MODE = 'token';
export const EMPTY_TRACKED_KEYS: string[] = [];

export function createCommunityConfigDefaults(
  overrides: Partial<Record<string, unknown>> = {}
): Record<string, unknown> {
  return {
    broker_host: DEFAULT_COMMUNITY_BROKER_HOST,
    broker_port: DEFAULT_COMMUNITY_BROKER_PORT,
    transport: DEFAULT_COMMUNITY_TRANSPORT,
    use_tls: true,
    tls_verify: true,
    auth_mode: DEFAULT_COMMUNITY_AUTH_MODE,
    username: '',
    password: '',
    iata: '',
    email: '',
    token_audience: '',
    topic_template: DEFAULT_COMMUNITY_PACKET_TOPIC_TEMPLATE,
    publish_status: true,
    publish_packets: true,
    publish_config: false,
    publish_filter: false,
    publish_own_neighbors: false,
    publish_snmp_telemetry: false,
    filter_interval_ms: 60000,
    status_interval_ms: 300000,
    packet_types: [],
    offline_queue: true,
    offline_queue_max: DEFAULT_OFFLINE_QUEUE_MAX,
    listen_broker_errors: false,
    ...overrides,
  };
}

export type DraftType =
  | 'mqtt_private'
  | 'mqtt_ha'
  | 'mqtt_community'
  | 'webhook'
  | 'apprise'
  | 'sqs'
  | 'map_upload'
  | 'observer_poll';

export type CreateIntegrationDefinition = {
  value: DraftType;
  savedType: string;
  label: string;
  section: string;
  description: string;
  defaultName: string;
  nameMode: 'counted' | 'fixed';
  defaults: {
    config: Record<string, unknown>;
    scope: Record<string, unknown>;
  };
};

export function getCreateIntegrationDefinitions(t: TFn): readonly CreateIntegrationDefinition[] {
  return [
    {
      value: 'mqtt_private',
      savedType: 'mqtt_private',
      label: t('settings_fanout_type_private_mqtt'),
      section: t('settings_fanout_section_private_forwarding'),
      description: t('settings_fanout_desc_mqtt_private'),
      defaultName: 'Private MQTT',
      nameMode: 'counted',
      defaults: {
        config: {
          broker_host: '',
          broker_port: 1883,
          username: '',
          password: '',
          use_tls: false,
          tls_insecure: false,
          topic_prefix: 'meshcore',
        },
        scope: { messages: 'all', raw_packets: 'all' },
      },
    },
    {
      value: 'mqtt_ha',
      savedType: 'mqtt_ha',
      label: t('settings_fanout_type_mqtt_ha_discovery'),
      section: t('settings_fanout_section_private_forwarding'),
      description: t('settings_fanout_desc_mqtt_ha'),
      defaultName: t('settings_fanout_type_home_assistant'),
      nameMode: 'fixed',
      defaults: {
        config: {
          broker_host: '',
          broker_port: 1883,
          username: '',
          password: '',
          use_tls: false,
          tls_insecure: false,
          topic_prefix: 'meshcore',
          tracked_contacts: [],
          tracked_repeaters: [],
        },
        scope: { messages: 'all', raw_packets: 'none' },
      },
    },
    {
      value: 'mqtt_community',
      savedType: 'mqtt_community',
      label: t('settings_fanout_type_community_mqtt_generic'),
      section: t('settings_fanout_type_community_sharing'),
      description: t('settings_fanout_desc_mqtt_community'),
      defaultName: 'Community MQTT',
      nameMode: 'counted',
      defaults: {
        config: createCommunityConfigDefaults(),
        scope: { messages: 'none', raw_packets: 'all' },
      },
    },
    {
      value: 'webhook',
      savedType: 'webhook',
      label: t('settings_fanout_type_webhook'),
      section: t('settings_fanout_section_automation'),
      description: t('settings_fanout_desc_webhook'),
      defaultName: 'Webhook',
      nameMode: 'counted',
      defaults: {
        config: {
          url: '',
          method: 'POST',
          headers: {},
          hmac_secret: '',
          hmac_header: '',
        },
        scope: { messages: 'all', raw_packets: 'none' },
      },
    },
    {
      value: 'apprise',
      savedType: 'apprise',
      label: t('settings_fanout_type_apprise'),
      section: t('settings_fanout_section_automation'),
      description: t('settings_fanout_desc_apprise'),
      defaultName: 'Apprise',
      nameMode: 'counted',
      defaults: {
        config: {
          urls: '',
          preserve_identity: true,
          include_outgoing: false,
          markdown_format: true,
          body_format_dm: '**DM:** {sender_name}: {text} **via:** [{hops_backticked}]',
          body_format_channel:
            '**{channel_name}:** {sender_name}: {text} **via:** [{hops_backticked}]',
        },
        scope: { messages: 'all', raw_packets: 'none' },
      },
    },
    {
      value: 'sqs',
      savedType: 'sqs',
      label: t('settings_fanout_type_amazon_sqs'),
      section: t('settings_fanout_section_private_forwarding'),
      description: t('settings_fanout_desc_sqs'),
      defaultName: 'Amazon SQS',
      nameMode: 'counted',
      defaults: {
        config: {
          queue_url: '',
          region_name: '',
          endpoint_url: '',
          access_key_id: '',
          secret_access_key: '',
          session_token: '',
        },
        scope: { messages: 'all', raw_packets: 'none' },
      },
    },
    {
      value: 'map_upload',
      savedType: 'map_upload',
      label: t('settings_fanout_type_map_upload'),
      section: t('settings_fanout_type_community_sharing'),
      description: t('settings_fanout_desc_map_upload'),
      defaultName: 'Map Upload',
      nameMode: 'counted',
      defaults: {
        config: {
          api_url: '',
          dry_run: true,
        },
        scope: { messages: 'none', raw_packets: 'all' },
      },
    },
    {
      value: 'observer_poll',
      savedType: 'observer_poll',
      label: t('settings_fanout_type_observer_poll'),
      section: t('settings_fanout_type_community_sharing'),
      description: t('settings_fanout_desc_observer_poll'),
      defaultName: 'Observer poll readings',
      nameMode: 'counted',
      defaults: {
        config: {
          broker_host: '',
          broker_port: 1883,
          transport: 'tcp',
          websocket_path: '',
          username: '',
          password: '',
          use_tls: false,
          tls_insecure: false,
          topic_prefix: 'meshcore',
          iata: '',
          observers: [],
        },
        scope: { messages: 'none', raw_packets: 'none' },
      },
    },
  ];
}

export function getNumberInputValue(value: unknown, fallback: number): string | number {
  if (value === '') return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return fallback;
}

export function getOptionalNumberInputValue(value: unknown): string | number {
  if (value === '') return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return '';
}

export function parseIntegerInputValue(value: string): number | string {
  if (value === '') return '';
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? value : parsed;
}

export function parseFloatInputValue(value: string): number | string {
  if (value === '') return '';
  const parsed = Number.parseFloat(value);
  return Number.isNaN(parsed) ? value : parsed;
}

export function normalizeIntegrationConfigForSave(
  configType: string,
  config: Record<string, unknown>
): Record<string, unknown> {
  const normalized = { ...config };

  if (configType === 'mqtt_private') {
    const port = normalized.broker_port;
    if (port === '' || port === undefined || port === null) {
      normalized.broker_port = 1883;
    } else if (typeof port === 'string') {
      const parsed = Number.parseInt(port, 10);
      normalized.broker_port = Number.isNaN(parsed) ? 1883 : parsed;
    }

    const topicPrefix = String(normalized.topic_prefix ?? '').trim();
    normalized.topic_prefix = topicPrefix || 'meshcore';
  }

  if (configType === 'mqtt_community') {
    const brokerHost = String(normalized.broker_host ?? '').trim();
    normalized.broker_host = brokerHost || DEFAULT_COMMUNITY_BROKER_HOST;

    const port = normalized.broker_port;
    if (port === '' || port === undefined || port === null) {
      normalized.broker_port = DEFAULT_COMMUNITY_BROKER_PORT;
    } else if (typeof port === 'string') {
      const parsed = Number.parseInt(port, 10);
      normalized.broker_port = Number.isNaN(parsed) ? DEFAULT_COMMUNITY_BROKER_PORT : parsed;
    }

    const topicTemplate = String(normalized.topic_template ?? '').trim();
    normalized.topic_template = topicTemplate || DEFAULT_COMMUNITY_PACKET_TOPIC_TEMPLATE;

    normalized.publish_status = normalized.publish_status !== false;
    normalized.publish_packets = normalized.publish_packets !== false;
    normalized.publish_config = normalized.publish_config === true;
    normalized.publish_filter = normalized.publish_filter === true;
    normalized.publish_own_neighbors = normalized.publish_own_neighbors === true;
    normalized.publish_snmp_telemetry = normalized.publish_snmp_telemetry === true;
    const filterInterval = Number(normalized.filter_interval_ms);
    normalized.filter_interval_ms =
      Number.isInteger(filterInterval) && filterInterval >= 60000 && filterInterval <= 600000
        ? filterInterval
        : 60000;
    const interval =
      typeof normalized.status_interval_ms === 'string'
        ? Number.parseInt(normalized.status_interval_ms, 10)
        : Number(normalized.status_interval_ms);
    normalized.status_interval_ms =
      Number.isFinite(interval) && interval >= 1000 && interval <= 3600000 ? interval : 300000;
    normalized.packet_types = Array.isArray(normalized.packet_types)
      ? [...new Set(normalized.packet_types as unknown[])]
          .filter(
            (v): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 15
          )
          .sort((a, b) => a - b)
      : [];
    normalized.offline_queue = normalized.offline_queue !== false;
    const queueMax = Number(normalized.offline_queue_max);
    normalized.offline_queue_max =
      Number.isInteger(queueMax) && queueMax >= 1 && queueMax <= MAX_OFFLINE_QUEUE_MAX
        ? queueMax
        : DEFAULT_OFFLINE_QUEUE_MAX;
    normalized.listen_broker_errors = normalized.listen_broker_errors === true;
  }

  if (configType === 'observer_poll') {
    const port = normalized.broker_port;
    if (port === '' || port === undefined || port === null) {
      normalized.broker_port = 1883;
    } else if (typeof port === 'string') {
      const parsed = Number.parseInt(port, 10);
      normalized.broker_port = Number.isNaN(parsed) ? 1883 : parsed;
    }
    normalized.topic_prefix = String(normalized.topic_prefix ?? '').trim() || 'meshcore';
    normalized.iata = String(normalized.iata ?? '')
      .trim()
      .toUpperCase();
    normalized.observers = parseObserverKeys(normalized.observers);
  }

  if (configType === 'map_upload') {
    const radius = normalized.geofence_radius_km;
    if (radius === '' || radius === undefined || radius === null) {
      normalized.geofence_radius_km = 0;
    } else if (typeof radius === 'string') {
      const parsed = Number.parseFloat(radius);
      normalized.geofence_radius_km = Number.isNaN(parsed) ? 0 : parsed;
    }
  }

  return normalized;
}

/** Observer allowlist from the editor: a list, or text with one key per line / comma. */
export function parseObserverKeys(value: unknown): string[] {
  const parts = Array.isArray(value) ? value.map(String) : String(value ?? '').split(/[\s,]+/);
  return [...new Set(parts.map((p) => p.trim().toLowerCase()).filter(Boolean))];
}

export function isDraftType(
  value: string,
  defs: Record<DraftType, CreateIntegrationDefinition>
): value is DraftType {
  return value in defs;
}

export function getCreateIntegrationDefinition(
  draftType: DraftType,
  defs: Record<DraftType, CreateIntegrationDefinition>
) {
  return defs[draftType];
}

export function normalizeDraftName(
  draftType: DraftType,
  name: string,
  configs: FanoutConfig[],
  defs: Record<DraftType, CreateIntegrationDefinition>,
  typeLabels: Record<string, string>
) {
  const definition = getCreateIntegrationDefinition(draftType, defs);
  if (name) return name;
  if (definition.nameMode === 'fixed') return definition.defaultName;
  return getDefaultIntegrationName(definition.savedType, configs, typeLabels);
}

export function normalizeDraftConfig(
  draftType: DraftType,
  config: Record<string, unknown>,
  defs: Record<DraftType, CreateIntegrationDefinition>
) {
  return normalizeIntegrationConfigForSave(
    getCreateIntegrationDefinition(draftType, defs).savedType,
    config
  );
}

export function normalizeDraftScope(
  draftType: DraftType,
  scope: Record<string, unknown>,
  defs: Record<DraftType, CreateIntegrationDefinition>
) {
  if (getCreateIntegrationDefinition(draftType, defs).savedType === 'mqtt_community') {
    return { messages: 'none', raw_packets: 'all' };
  }
  return scope;
}

export function cloneDraftDefaults(
  draftType: DraftType,
  defs: Record<DraftType, CreateIntegrationDefinition>
) {
  const recipe = getCreateIntegrationDefinition(draftType, defs);
  return {
    config: structuredClone(recipe.defaults.config),
    scope: structuredClone(recipe.defaults.scope),
  };
}

export function getDetailTypeLabel(
  detailType: string,
  defs: Record<DraftType, CreateIntegrationDefinition>,
  typeLabels: Record<string, string>
) {
  if (isDraftType(detailType, defs)) return getCreateIntegrationDefinition(detailType, defs).label;
  return typeLabels[detailType] || detailType;
}

export function fanoutDraftHasUnsavedChanges(
  original: FanoutConfig | null,
  current: {
    name: string;
    config: Record<string, unknown>;
    scope: Record<string, unknown>;
  }
) {
  if (!original) return false;
  return (
    current.name !== original.name ||
    JSON.stringify(current.config) !== JSON.stringify(original.config) ||
    JSON.stringify(current.scope) !== JSON.stringify(original.scope)
  );
}

export function getDefaultIntegrationName(
  type: string,
  configs: FanoutConfig[],
  typeLabels: Record<string, string>
) {
  const label = typeLabels[type] || type;
  const nextIndex = configs.filter((cfg) => cfg.type === type).length + 1;
  return `${label} #${nextIndex}`;
}
