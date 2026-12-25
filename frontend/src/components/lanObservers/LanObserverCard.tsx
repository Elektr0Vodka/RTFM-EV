/** One LAN observer: state, newest status, reported settings and setup hints. */
import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Lightbulb, Pencil, Trash2 } from 'lucide-react';
import { api } from '../../api';
import { useT, type TFn } from '../../i18n';
import type { LanObserver } from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { formatDuration } from '../repeater/repeaterPaneShared';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { StatTile } from '../ui/stat-tile';
import { Switch } from '../ui/switch';
import { LanObserverEditor } from './LanObserverEditor';
import { LanObserverHistory } from './LanObserverHistory';
import {
  lanObserverErrorText,
  observerState,
  reasonCounts,
  setupHints,
  type ObserverState,
} from './lanObserverShared';

const STATE_TONE: Record<ObserverState, string> = {
  ok: 'bg-success/15 text-success-text',
  waiting: 'bg-muted text-muted-foreground',
  off: 'bg-muted text-muted-foreground',
  silent: 'bg-warning/15 text-warning-text',
  offline: 'bg-destructive/15 text-destructive',
  own: 'bg-destructive/15 text-destructive',
};

const TX_KEYS = ['lan_obs_off', 'lan_obs_on', 'lan_obs_tx_advert'];

export function ago(t: TFn, seenSec: number, nowSec: number): string {
  return t('repeater_time_ago', { duration: formatDuration(Math.max(0, nowSec - seenSec)) });
}

function airtimeShare(seconds: number | null, uptime: number | null): string | undefined {
  if (seconds === null || !uptime) return undefined;
  return `${((seconds / uptime) * 100).toFixed(1)}%`;
}

export function LanObserverCard({
  observer,
  nowSec,
  historyDays,
  onChanged,
  onDelete,
}: {
  observer: LanObserver;
  nowSec: number;
  historyDays: number;
  onChanged: (observer: LanObserver) => void;
  onDelete: (observer: LanObserver) => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = observerState(observer, nowSec);
  const status = observer.status?.data;
  const hints = setupHints(observer);
  const rejected = reasonCounts(observer.rejected, t);

  if (editing) {
    return (
      <LanObserverEditor
        observer={observer}
        onSaved={(saved) => {
          onChanged(saved);
          setEditing(false);
        }}
        onCancel={() => setEditing(false)}
      />
    );
  }

  const toggle = async (enabled: boolean) => {
    setError(null);
    try {
      onChanged(await api.updateLanObserver(observer.public_key, { enabled }));
    } catch (err) {
      setError(lanObserverErrorText(err, t));
    }
  };

  const tiles: { label: string; value: string | number; sub?: string }[] = [];
  if (status) {
    const { battery_mv, noise_floor, uptime_secs, tx_air_secs, rx_air_secs } = status;
    if (battery_mv) {
      tiles.push({ label: t('lan_obs_battery'), value: `${(battery_mv / 1000).toFixed(2)} V` });
    }
    if (noise_floor !== null) {
      tiles.push({ label: t('lan_obs_noise_floor'), value: `${noise_floor} dBm` });
    }
    if (uptime_secs !== null) {
      tiles.push({ label: t('lan_obs_uptime'), value: formatDuration(uptime_secs) });
    }
    if (tx_air_secs !== null) {
      tiles.push({
        label: t('lan_obs_tx_air'),
        value: formatDuration(tx_air_secs),
        sub: airtimeShare(tx_air_secs, uptime_secs),
      });
    }
    if (rx_air_secs !== null) {
      tiles.push({
        label: t('lan_obs_rx_air'),
        value: formatDuration(rx_air_secs),
        sub: airtimeShare(rx_air_secs, uptime_secs),
      });
    }
    if (status.packets_received !== null) {
      tiles.push({
        label: t('lan_obs_packets'),
        value: status.packets_received,
        sub:
          status.packets_sent === null
            ? undefined
            : t('lan_obs_packets_sent', { count: status.packets_sent }),
      });
    }
    if (status.mqtt_slots_up !== null && status.mqtt_slots_total !== null) {
      tiles.push({
        label: t('lan_obs_brokers'),
        value: `${status.mqtt_slots_up} / ${status.mqtt_slots_total}`,
      });
    }
  }
  const about = [observer.reported_name, status?.model, status?.firmware_version].filter(Boolean);

  return (
    <section
      className="space-y-3 rounded-lg border border-border bg-card p-4"
      data-testid={`lan-obs-${observer.public_key}`}
      aria-label={observer.name}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {observer.color && (
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: observer.color }}
              />
            )}
            <h3 className="min-w-0 break-words text-sm font-semibold text-foreground">
              {observer.name}
            </h3>
            <Badge className={STATE_TONE[state]}>{t(`lan_obs_state_${state}`)}</Badge>
          </div>
          <p className="break-all font-mono text-micro text-muted-foreground">
            {observer.public_key}
          </p>
          {about.length > 0 && (
            <p className="break-words text-xs text-muted-foreground">{about.join(' · ')}</p>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Switch
            checked={observer.enabled}
            onCheckedChange={(value) => void toggle(value)}
            aria-label={t('lan_obs_read_this', { name: observer.name })}
          />
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setEditing(true)}
            aria-label={t('lan_obs_edit', { name: observer.name })}
            title={t('lan_obs_edit', { name: observer.name })}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => onDelete(observer)}
            aria-label={t('lan_obs_delete', { name: observer.name })}
            title={t('lan_obs_delete', { name: observer.name })}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          </Button>
        </div>
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {t('lan_obs_save_failed', { error })}
        </p>
      )}
      {state === 'own' && <p className="text-sm text-destructive">{t('lan_obs_own_note')}</p>}

      <p className="text-xs text-muted-foreground">
        {observer.last_seen === null
          ? t('lan_obs_never_seen')
          : t('lan_obs_last_message', { ago: ago(t, observer.last_seen, nowSec) })}
        {observer.packets > 0 && ` ${t('lan_obs_packets_read', { count: observer.packets })}`}
      </p>

      {tiles.length > 0 && (
        <div
          data-slot="stat-strip"
          className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4"
        >
          {tiles.map((tile) => (
            <StatTile key={tile.label} {...tile} />
          ))}
        </div>
      )}
      {observer.status && (
        <p className="text-micro text-muted-foreground">
          {observer.status.reported_at === null
            ? t('lan_obs_no_clock')
            : t('lan_obs_reported_at', {
                time: formatDateTime(observer.status.reported_at * 1000, {
                  day: 'numeric',
                  month: 'numeric',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              })}
        </p>
      )}

      {hints.length > 0 && (
        <ul className="space-y-1.5 rounded-md bg-muted/50 p-3 text-xs" data-testid="lan-obs-hints">
          {hints.map((hint) => (
            <li key={`${hint.id}-${hint.slot ?? ''}`} className="flex gap-1.5">
              <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-text" aria-hidden />
              <span>
                {t(`lan_obs_hint_${hint.id}`, { slot: hint.slot ?? 0 })}{' '}
                <code className="whitespace-nowrap font-mono">{hint.command}</code>
              </span>
            </li>
          ))}
        </ul>
      )}

      <Fold
        open={showSettings}
        onToggle={() => setShowSettings((open) => !open)}
        label={t('lan_obs_settings')}
      >
        <ObserverSettings observer={observer} />
      </Fold>
      <Fold
        open={showHistory}
        onToggle={() => setShowHistory((open) => !open)}
        label={t('lan_obs_history')}
      >
        <LanObserverHistory publicKey={observer.public_key} days={historyDays} />
      </Fold>

      {rejected && (
        <p className="text-xs text-warning-text" data-testid="lan-obs-rejected">
          {t('lan_obs_rejected', { counts: rejected })}
        </p>
      )}
    </section>
  );
}

function Fold({
  open,
  onToggle,
  label,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
  children: ReactNode;
}) {
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <div>
      <Button type="button" variant="ghost" size="xs" aria-expanded={open} onClick={onToggle}>
        <Icon className="mr-1 h-3.5 w-3.5" aria-hidden />
        {label}
      </Button>
      {open && <div className="mt-2">{children}</div>}
    </div>
  );
}

function ObserverSettings({ observer }: { observer: LanObserver }) {
  const t = useT();
  const config = observer.config?.data;
  if (!config) {
    const role = observer.status?.data.role;
    return (
      <p className="text-xs text-muted-foreground">
        {role && role !== 'repeater' ? t('lan_obs_no_settings_role') : t('lan_obs_no_settings')}
      </p>
    );
  }
  const { radio, repeat, mqtt } = config;
  const onOff = (value: number | null) =>
    value === null ? null : t(value ? 'lan_obs_on' : 'lan_obs_off');
  const rows: [string, string | null][] = [
    [
      t('lan_obs_set_radio'),
      radio.freq === null
        ? null
        : `${Number(radio.freq.toFixed(3))} MHz, ${radio.bw ?? '?'} kHz, SF${radio.sf ?? '?'}, CR${radio.cr ?? '?'}`,
    ],
    [t('lan_obs_set_power'), radio.tx_power === null ? null : `${radio.tx_power} dBm`],
    [
      t('lan_obs_set_repeat'),
      repeat.disable_fwd === null
        ? null
        : t(repeat.disable_fwd === 0 ? 'lan_obs_on' : 'lan_obs_off'),
    ],
    ['mqtt.status', onOff(mqtt.status)],
    ['mqtt.packets', onOff(mqtt.packets)],
    ['mqtt.rx', onOff(mqtt.rx)],
    ['mqtt.tx', mqtt.tx === null ? null : TX_KEYS[mqtt.tx] ? t(TX_KEYS[mqtt.tx]) : `${mqtt.tx}`],
    ['mqtt.iata', mqtt.iata],
    [
      t('lan_obs_set_slots'),
      mqtt.slot_presets
        .flatMap((preset, i) => (preset && preset !== 'none' ? [`${i + 1}: ${preset}`] : []))
        .join(', ') || null,
    ],
  ];
  return (
    <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        {rows.map(([label, value]) =>
          value === null ? null : (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-words text-foreground">{value}</dd>
            </div>
          )
        )}
      </dl>
      <p className="mt-2 text-micro text-muted-foreground">{t('lan_obs_settings_note')}</p>
    </>
  );
}
