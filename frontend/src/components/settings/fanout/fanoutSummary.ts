import { type TFn } from '../../../i18n';

export function formatBrokerSummary(
  config: Record<string, unknown>,
  defaults: { host: string; port: number }
) {
  const host = (config.broker_host as string) || defaults.host;
  const port = typeof config.broker_port === 'number' ? config.broker_port : defaults.port;
  return `${host}:${port}`;
}

export function formatPrivateTopicSummary(config: Record<string, unknown>) {
  const prefix = (config.topic_prefix as string) || 'meshcore';
  return `${prefix}/dm:<pubkey>, ${prefix}/gm:<channel>, ${prefix}/raw/...`;
}

export function censorAppriseUrl(url: string): string {
  const protoMatch = url.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//);
  if (protoMatch) return `${protoMatch[0]}********`;
  return '********';
}

export function formatAppriseTargets(urls: string | undefined, t: TFn) {
  const targets = (urls || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (targets.length === 0) return t('settings_fanout_no_targets_configured');

  return targets.map(censorAppriseUrl).join(', ');
}

export function formatSqsQueueSummary(config: Record<string, unknown>, t: TFn) {
  const queueUrl = ((config.queue_url as string) || '').trim();
  if (!queueUrl) return t('settings_fanout_no_queue_configured');
  return queueUrl;
}

export function getStatusLabel(status: string | undefined, type: string | undefined, t: TFn) {
  if (status === 'connected')
    return type === 'webhook' || type === 'apprise' || type === 'map_upload'
      ? t('settings_fanout_status_active')
      : t('settings_fanout_status_connected');
  if (status === 'error') return t('settings_fanout_status_error');
  if (status === 'disconnected') return t('settings_fanout_status_disconnected');
  return t('settings_fanout_status_inactive');
}

export function getStatusColor(status: string | undefined, enabled?: boolean) {
  if (enabled === false) return 'bg-muted-foreground';
  if (status === 'connected')
    return 'bg-status-connected shadow-[0_0_6px_hsl(var(--status-connected)/0.5)]';
  if (status === 'error' || status === 'disconnected')
    return 'bg-destructive shadow-[0_0_6px_hsl(var(--destructive)/0.5)]';
  return 'bg-muted-foreground';
}

export function formatObserverPollTopics(config: Record<string, unknown>) {
  const prefix = String(config.topic_prefix ?? '').trim() || 'meshcore';
  const iata =
    String(config.iata ?? '')
      .trim()
      .toUpperCase() || '+';
  return `${prefix}/${iata}/+/telemetry, ${prefix}/${iata}/+/pollkey`;
}
