/**
 * The broker RTFM-EV reads LAN observers from. The password is never returned by
 * the server: the field starts empty, and leaving it empty keeps the stored one.
 */
import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { api } from '../../api';
import { useT } from '../../i18n';
import { setSnmpViewpoints, useViewpoint } from '../../stores/viewpointStore';
import type { LanObserverOverview, LanObserverSettings } from '../../types';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
import { Switch } from '../ui/switch';
import { lanObserverErrorText } from './lanObserverShared';

// Protocol names, the same in every language.
const TRANSPORT_LABELS = { tcp: 'MQTT (TCP)', websockets: 'WebSocket' };

type NumberField = 'broker_port' | 'history_days' | 'packet_days' | 'packet_max_rows';

type Draft = Omit<LanObserverSettings, 'password_set' | NumberField> & {
  [Key in NumberField]: string;
} & {
  /** null = not touched, keep what is stored. */
  password: string | null;
};

function toDraft(settings: LanObserverSettings): Draft {
  const { password_set: _passwordSet, ...rest } = settings;
  return {
    ...rest,
    broker_port: String(settings.broker_port),
    history_days: String(settings.history_days),
    packet_days: String(settings.packet_days),
    packet_max_rows: String(settings.packet_max_rows),
    password: null,
  };
}

/** The server drops a stored password for these changes (`_same_broker`). */
export function needsPasswordAgain(before: LanObserverSettings, draft: Draft): boolean {
  if (!before.password_set || draft.password !== null) return false;
  return (
    before.broker_host !== draft.broker_host.trim() ||
    before.broker_port !== Number(draft.broker_port) ||
    (before.use_tls && !draft.use_tls) ||
    (!before.tls_insecure && draft.tls_insecure)
  );
}

export function LanBrokerForm({
  settings,
  onSaved,
  onCancel,
}: {
  settings: LanObserverSettings;
  onSaved: (overview: LanObserverOverview) => void;
  onCancel?: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<Draft>(() => toDraft(settings));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const websockets = draft.transport === 'websockets';
  const hostMissing = draft.enabled && draft.broker_host.trim() === '';

  const save = async () => {
    setSaving(true);
    setError(null);
    const { password, ...rest } = draft;
    try {
      onSaved(
        await api.saveLanObserverSettings({
          ...rest,
          broker_port: Number(draft.broker_port),
          history_days: Number(draft.history_days),
          packet_days: Number(draft.packet_days),
          packet_max_rows: Number(draft.packet_max_rows),
          ...(password === null ? {} : { password }),
        })
      );
    } catch (err) {
      setError(lanObserverErrorText(err, t));
      setSaving(false);
    }
  };

  return (
    <form
      className="space-y-4 rounded-lg border border-border bg-card p-4"
      data-testid="lan-obs-broker-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!hostMissing) void save();
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{t('lan_obs_broker_title')}</h3>
          <p className="text-xs text-muted-foreground">{t('lan_obs_broker_help')}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Label htmlFor="lan-obs-enabled">{t('lan_obs_enabled')}</Label>
          <Switch
            id="lan-obs-enabled"
            checked={draft.enabled}
            onCheckedChange={(value) => set('enabled', value)}
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_7rem_10rem]">
        <div className="space-y-1.5">
          <Label htmlFor="lan-obs-host">{t('lan_obs_host')}</Label>
          <Input
            id="lan-obs-host"
            value={draft.broker_host}
            onChange={(e) => set('broker_host', e.target.value)}
            placeholder="192.168.1.50"
            autoComplete="off"
            aria-invalid={hostMissing}
            className="font-mono"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lan-obs-port">{t('lan_obs_port')}</Label>
          <Input
            id="lan-obs-port"
            inputMode="numeric"
            value={draft.broker_port}
            onChange={(e) => set('broker_port', e.target.value.replace(/\D/g, ''))}
            className="font-mono"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lan-obs-transport">{t('lan_obs_transport')}</Label>
          <Select
            id="lan-obs-transport"
            value={draft.transport}
            onChange={(e) => set('transport', e.target.value as Draft['transport'])}
          >
            <option value="tcp">{TRANSPORT_LABELS.tcp}</option>
            <option value="websockets">{TRANSPORT_LABELS.websockets}</option>
          </Select>
        </div>
      </div>
      {hostMissing && (
        <p className="text-xs text-destructive" role="alert">
          {t('lan_obs_host_missing')}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="lan-obs-user">{t('lan_obs_username')}</Label>
          <Input
            id="lan-obs-user"
            value={draft.username}
            onChange={(e) => set('username', e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lan-obs-password">{t('lan_obs_password')}</Label>
          <Input
            id="lan-obs-password"
            type="password"
            value={draft.password ?? ''}
            onChange={(e) => set('password', e.target.value)}
            autoComplete="new-password"
            placeholder={
              settings.password_set && draft.password === null
                ? t('lan_obs_password_saved')
                : undefined
            }
          />
          {settings.password_set && draft.password === null && (
            <Button type="button" variant="link" size="xs" onClick={() => set('password', '')}>
              {t('lan_obs_password_remove')}
            </Button>
          )}
          {settings.password_set && draft.password === '' && (
            <p className="text-xs text-muted-foreground">{t('lan_obs_password_removed')}</p>
          )}
          {needsPasswordAgain(settings, draft) && (
            <p className="text-xs text-warning-text" role="status">
              {t('lan_obs_password_again')}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex items-center gap-2">
            <Checkbox
              id="lan-obs-tls"
              checked={draft.use_tls}
              onCheckedChange={(value) => set('use_tls', value === true)}
            />
            <Label htmlFor="lan-obs-tls">{t('lan_obs_tls')}</Label>
          </div>
          {draft.use_tls && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="lan-obs-tls-insecure"
                checked={draft.tls_insecure}
                onCheckedChange={(value) => set('tls_insecure', value === true)}
              />
              <Label htmlFor="lan-obs-tls-insecure">{t('lan_obs_tls_insecure')}</Label>
            </div>
          )}
        </div>
        {!draft.use_tls && (
          <p className="text-xs text-muted-foreground">{t('lan_obs_tls_off_note')}</p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="lan-obs-prefix">{t('lan_obs_prefix')}</Label>
          <Input
            id="lan-obs-prefix"
            value={draft.topic_prefix}
            onChange={(e) => set('topic_prefix', e.target.value)}
            className="font-mono"
          />
        </div>
        {websockets && (
          <div className="space-y-1.5">
            <Label htmlFor="lan-obs-path">{t('lan_obs_ws_path')}</Label>
            <Input
              id="lan-obs-path"
              value={draft.websocket_path}
              onChange={(e) => set('websocket_path', e.target.value)}
              className="font-mono"
            />
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="lan-obs-days">{t('lan_obs_history_days')}</Label>
          <Input
            id="lan-obs-days"
            inputMode="numeric"
            value={draft.history_days}
            onChange={(e) => set('history_days', e.target.value.replace(/\D/g, ''))}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {t('lan_obs_prefix_help', { prefix: draft.topic_prefix || 'meshcore' })}
      </p>

      <div className="space-y-3 border-t border-border pt-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="lan-obs-read-packets">{t('lan_obs_read_packets')}</Label>
            <p className="text-xs text-muted-foreground">{t('lan_obs_read_packets_help')}</p>
          </div>
          <Switch
            id="lan-obs-read-packets"
            checked={draft.read_packets}
            onCheckedChange={(value) => set('read_packets', value)}
          />
        </div>
        {draft.read_packets && (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="lan-obs-packet-days">{t('lan_obs_packet_days')}</Label>
                <Input
                  id="lan-obs-packet-days"
                  inputMode="numeric"
                  value={draft.packet_days}
                  onChange={(e) => set('packet_days', e.target.value.replace(/\D/g, ''))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lan-obs-packet-rows">{t('lan_obs_packet_max_rows')}</Label>
                <Input
                  id="lan-obs-packet-rows"
                  inputMode="numeric"
                  value={draft.packet_max_rows}
                  onChange={(e) => set('packet_max_rows', e.target.value.replace(/\D/g, ''))}
                />
              </div>
            </div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <Label htmlFor="lan-obs-viewpoints">{t('lan_obs_viewpoints')}</Label>
                <p className="text-xs text-muted-foreground">{t('lan_obs_viewpoints_help')}</p>
              </div>
              <Switch
                id="lan-obs-viewpoints"
                checked={draft.viewpoints}
                onCheckedChange={(value) => set('viewpoints', value)}
              />
            </div>
            {draft.viewpoints && <SnmpNodesSwitch />}
            {draft.viewpoints && (
              <fieldset className="space-y-3 rounded-md border border-border p-3">
                <legend className="px-1 text-sm font-medium">{t('lan_obs_actions')}</legend>
                <p className="!mt-0 text-xs text-muted-foreground">{t('lan_obs_actions_help')}</p>
                {(['add_contacts', 'reply'] as const).map((action) => (
                  <div key={action} className="flex items-start justify-between gap-4">
                    <div>
                      <Label htmlFor={`lan-obs-${action}`}>{t(`lan_obs_${action}`)}</Label>
                      <p className="text-xs text-muted-foreground">{t(`lan_obs_${action}_help`)}</p>
                    </div>
                    <Switch
                      id={`lan-obs-${action}`}
                      checked={draft[action]}
                      onCheckedChange={(value) => set(action, value)}
                    />
                  </div>
                ))}
              </fieldset>
            )}
          </>
        )}
      </div>

      <div className="flex items-start justify-between gap-4 border-t border-border pt-4">
        <div>
          <Label htmlFor="lan-obs-read-filter">{t('lan_obs_read_filter')}</Label>
          <p className="text-xs text-muted-foreground">{t('lan_obs_read_filter_help')}</p>
        </div>
        <Switch
          id="lan-obs-read-filter"
          checked={draft.read_filter}
          onCheckedChange={(value) => set('read_filter', value)}
        />
      </div>

      <p className="flex gap-1.5 text-xs text-warning-text" data-testid="lan-obs-bridge-warning">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>{t('lan_obs_bridge_warning')}</span>
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={saving || hostMissing}>
          {t('common_save')}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            {t('common_cancel')}
          </Button>
        )}
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {t('lan_obs_save_failed', { error })}
        </p>
      )}
    </form>
  );
}

/** Kept in this browser, not on the server: it applies at once, not with Save. */
function SnmpNodesSwitch() {
  const t = useT();
  const { snmpOption } = useViewpoint();
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <Label htmlFor="lan-obs-snmp-nodes">{t('lan_obs_snmp_nodes')}</Label>
        <p className="text-xs text-muted-foreground">{t('lan_obs_snmp_nodes_help')}</p>
      </div>
      <Switch id="lan-obs-snmp-nodes" checked={snmpOption} onCheckedChange={setSnmpViewpoints} />
    </div>
  );
}
