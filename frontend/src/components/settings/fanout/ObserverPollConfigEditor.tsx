import { useState, useEffect } from 'react';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Separator } from '../../ui/separator';
import { api } from '../../../api';
import { formatDateTime } from '../../../utils/dateTimeFormat';
import { useT } from '../../../i18n';
import type { ObserverPollObserver } from '../../../types';
import { Select } from '../../ui/select';
import { Textarea } from '../../ui/textarea';
import { Checkbox } from '../../ui/checkbox';
import { getNumberInputValue, parseIntegerInputValue } from './fanoutConfig';
import { formatObserverPollTopics } from './fanoutSummary';

export function ObserverPollConfigEditor({
  config,
  onChange,
}: {
  config: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
}) {
  const t = useT();
  const [observers, setObservers] = useState<ObserverPollObserver[] | null>(null);
  const observersText = Array.isArray(config.observers)
    ? (config.observers as string[]).join('\n')
    : String(config.observers ?? '');

  useEffect(() => {
    let cancelled = false;
    api
      .getObserverPollObservers()
      .then((rows) => {
        if (!cancelled) setObservers(rows);
      })
      .catch(() => {
        if (!cancelled) setObservers([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-3">
      <p className="text-compact text-muted-foreground">
        {t('settings_fanout_observer_poll_desc')}
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="fanout-obs-host">{t('settings_fanout_broker_host_label')}</Label>
          <Input
            id="fanout-obs-host"
            type="text"
            placeholder={t('settings_fanout_broker_host_placeholder')}
            value={(config.broker_host as string) || ''}
            onChange={(e) => onChange({ ...config, broker_host: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="fanout-obs-port">{t('settings_fanout_broker_port_label')}</Label>
          <Input
            id="fanout-obs-port"
            type="number"
            min="1"
            max="65535"
            value={getNumberInputValue(config.broker_port, 1883)}
            onChange={(e) =>
              onChange({ ...config, broker_port: parseIntegerInputValue(e.target.value) })
            }
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="fanout-obs-transport">{t('settings_fanout_transport_label')}</Label>
          <Select
            id="fanout-obs-transport"
            value={(config.transport as string) || 'tcp'}
            onChange={(e) => onChange({ ...config, transport: e.target.value })}
          >
            <option value="tcp">{t('settings_fanout_transport_tcp')}</option>
            <option value="websockets">{t('settings_fanout_transport_websockets')}</option>
          </Select>
        </div>
        {config.transport === 'websockets' && (
          <div className="space-y-2">
            <Label htmlFor="fanout-obs-ws-path">{t('settings_fanout_websocket_path_label')}</Label>
            <Input
              id="fanout-obs-ws-path"
              type="text"
              placeholder="/"
              value={(config.websocket_path as string | undefined) ?? ''}
              onChange={(e) => onChange({ ...config, websocket_path: e.target.value })}
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="fanout-obs-user">{t('settings_fanout_username_label')}</Label>
          <Input
            id="fanout-obs-user"
            type="text"
            placeholder={t('settings_fanout_optional_placeholder')}
            value={(config.username as string) || ''}
            onChange={(e) => onChange({ ...config, username: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="fanout-obs-pass">{t('settings_fanout_password_label')}</Label>
          <Input
            id="fanout-obs-pass"
            type="password"
            placeholder={t('settings_fanout_optional_placeholder')}
            value={(config.password as string) || ''}
            onChange={(e) => onChange({ ...config, password: e.target.value })}
          />
        </div>
      </div>

      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={!!config.use_tls}
          onCheckedChange={(checked) => onChange({ ...config, use_tls: checked === true })}
        />
        <span className="text-sm">{t('settings_fanout_use_tls_label')}</span>
      </label>

      {!!config.use_tls && (
        <label className="flex items-center gap-3 cursor-pointer ml-7">
          <Checkbox
            checked={!!config.tls_insecure}
            onCheckedChange={(checked) => onChange({ ...config, tls_insecure: checked === true })}
          />
          <span className="text-sm">{t('settings_fanout_skip_cert_verification_label')}</span>
        </label>
      )}

      <Separator />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="fanout-obs-prefix">{t('settings_fanout_topic_prefix_label')}</Label>
          <Input
            id="fanout-obs-prefix"
            type="text"
            placeholder="meshcore"
            value={(config.topic_prefix as string | undefined) ?? ''}
            onChange={(e) => onChange({ ...config, topic_prefix: e.target.value })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="fanout-obs-iata">{t('settings_fanout_observer_poll_iata_label')}</Label>
          <Input
            id="fanout-obs-iata"
            type="text"
            maxLength={3}
            placeholder={t('settings_fanout_observer_poll_iata_placeholder')}
            value={(config.iata as string | undefined) ?? ''}
            onChange={(e) => onChange({ ...config, iata: e.target.value.toUpperCase() })}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground break-all">
        {t('settings_fanout_topics_label')} <code>{formatObserverPollTopics(config)}</code>
      </p>

      <div className="space-y-2">
        <Label htmlFor="fanout-obs-allow">
          {t('settings_fanout_observer_poll_allowlist_label')}
        </Label>
        <Textarea
          id="fanout-obs-allow"
          rows={3}
          spellCheck={false}
          value={observersText}
          onChange={(e) => onChange({ ...config, observers: e.target.value })}
          className="font-mono text-xs"
        />
        <p className="text-xs text-muted-foreground">
          {t('settings_fanout_observer_poll_allowlist_hint')}
        </p>
      </div>

      <Separator />

      <div className="space-y-2">
        <div className="text-sm font-medium">{t('settings_fanout_observer_poll_seen_title')}</div>
        {observers === null ? null : observers.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t('settings_fanout_observer_poll_seen_empty')}
          </p>
        ) : (
          <ul className="space-y-1 text-xs">
            {observers.map((o) => (
              <li key={o.origin_id} className="rounded border border-input px-2 py-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{o.name || o.origin_id.slice(0, 12)}</span>
                  <code className="text-muted-foreground">{o.origin_id.slice(0, 12)}</code>
                  <span className={o.poll_key ? 'text-status-connected' : 'text-muted-foreground'}>
                    {o.poll_key
                      ? t('settings_fanout_observer_poll_binding_verified')
                      : t('settings_fanout_observer_poll_binding_missing')}
                  </span>
                </div>
                <div className="text-muted-foreground">
                  {t('settings_fanout_observer_poll_seen_counts', {
                    readings: o.readings_accepted,
                    targets: o.target_count,
                  })}
                  {o.last_reading_at !== null &&
                    ` · ${formatDateTime(o.last_reading_at * 1000, {
                      year: 'numeric',
                      month: 'numeric',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
