/**
 * One LAN observer (`#lan-observers/<public key>`): what it reported about itself and,
 * while packets are read, what it heard. Shown only, like everything of an observer: no
 * share, export or copy control here (`test/viewpointPages.test.tsx`).
 */
import { useState, type ReactNode } from 'react';
import { Antenna, Lightbulb, Pencil, Trash2 } from 'lucide-react';
import { useT } from '../../i18n';
import type { Contact, LanObserver, LanObserverSettings } from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { periodsFor, radioFaults } from '../../utils/lanObserverStats';
import { formatDuration } from '../repeater/repeaterPaneShared';
import { Button } from '../ui/button';
import { PageBody, PageHeader, PageShell } from '../ui/page';
import { SegmentedControl } from '../ui/segmented';
import { StatTile } from '../ui/stat-tile';
import { LanFilterStats } from './LanFilterStats';
import { LanFrequency } from './LanFrequency';
import { LanHeardPackets } from './LanHeardPackets';
import { LanObserverEditor } from './LanObserverEditor';
import { LanColorDot, LanObserverSwitch, LanStateBadge, ago } from './LanObserverTitle';
import { LanSignal } from './LanSignal';
import { LanStatusPanel } from './LanStatusPanel';
import { observerState, reasonCounts, setupHints } from './lanObserverShared';

const TX_KEYS = ['lan_obs_off', 'lan_obs_on', 'lan_obs_tx_advert'];

function airtimeShare(seconds: number | null, uptime: number | null): string | undefined {
  if (seconds === null || !uptime) return undefined;
  return `${((seconds / uptime) * 100).toFixed(1)}%`;
}

export function LanObserverPage({
  observer,
  settings,
  contacts,
  nowSec,
  notice,
  onBack,
  onChanged,
  onDelete,
}: {
  observer: LanObserver;
  settings: LanObserverSettings;
  /** For the names of relays. */
  contacts: Contact[];
  nowSec: number;
  /** What is wrong with the connection, if anything. */
  notice: ReactNode;
  onBack: () => void;
  onChanged: (observer: LanObserver) => void;
  onDelete: (observer: LanObserver) => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [days, setDays] = useState(1);
  const status = observer.status?.data;
  const hints = setupHints(observer);
  const rejected = reasonCounts(observer.rejected, t);
  const periods = periodsFor(settings.history_days);
  const hours = (periods.includes(days) ? days : periods[0]) * 24;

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
    if (status.recv_errors !== null) {
      tiles.push({ label: t('lan_obs_recv_errors'), value: status.recv_errors });
    }
    if (status.errors !== null) {
      const { known, unknown, count } = radioFaults(status.errors);
      const faults = known.map((fault) => t(`lan_obs_fault_${fault}`));
      if (unknown > 0) {
        faults.push(t('lan_obs_fault_unknown', { bits: `0x${unknown.toString(16)}` }));
      }
      tiles.push({
        label: t('lan_obs_faults'),
        value: count,
        sub: faults.join(', ') || t('lan_obs_faults_none'),
      });
    }
    if (status.queue_len !== null) {
      tiles.push({ label: t('lan_obs_mqtt_queue'), value: status.queue_len });
    }
    if (status.mqtt_slots_up !== null && status.mqtt_slots_total !== null) {
      tiles.push({
        label: t('lan_obs_brokers'),
        value: `${status.mqtt_slots_up} / ${status.mqtt_slots_total}`,
      });
    }
  }
  const reportedName = observer.reported_name === observer.name ? null : observer.reported_name;
  const about = [reportedName, status?.model, status?.firmware_version].filter(Boolean);

  return (
    <PageShell data-testid={`lan-obs-${observer.public_key}`}>
      <PageHeader
        icon={Antenna}
        title={
          <span className="flex min-w-0 items-center gap-2">
            <LanColorDot color={observer.color} />
            <span className="min-w-0 truncate">{observer.name}</span>
          </span>
        }
        subtitle={
          about.length > 0 ? <span className="break-words">{about.join(' · ')}</span> : undefined
        }
        titleAddon={<LanStateBadge state={observerState(observer, nowSec)} />}
        onBack={onBack}
        backLabel={t('lan_obs_back')}
        actions={
          <>
            <LanObserverSwitch observer={observer} onChanged={onChanged} />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setEditing(true)}
              aria-label={t('lan_obs_edit', { name: observer.name })}
              title={t('lan_obs_edit', { name: observer.name })}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onDelete(observer)}
              aria-label={t('lan_obs_delete', { name: observer.name })}
              title={t('lan_obs_delete', { name: observer.name })}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </>
        }
      />
      <PageBody className="space-y-4">
        {notice}
        {editing && (
          <LanObserverEditor
            observer={observer}
            onSaved={(saved) => {
              onChanged(saved);
              setEditing(false);
            }}
            onCancel={() => setEditing(false)}
          />
        )}
        {observer.own_radio && <p className="text-sm text-destructive">{t('lan_obs_own_note')}</p>}

        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0 text-xs text-muted-foreground">
            <p>
              {observer.last_seen === null
                ? t('lan_obs_never_seen')
                : t('lan_obs_last_message', { ago: ago(t, observer.last_seen, nowSec) })}
              {observer.packets > 0 &&
                ` · ${t('lan_obs_packets_read', { count: observer.packets })}`}
            </p>
            {observer.status && (
              <p>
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
            <p className="break-all font-mono text-micro">{observer.public_key}</p>
          </div>
          <SegmentedControl
            size="xs"
            aria-label={t('lan_obs_period')}
            value={String(hours / 24)}
            onValueChange={(value) => setDays(Number(value))}
            options={periods.map((period) => ({
              value: String(period),
              label: period === 1 ? '24h' : `${period}d`,
            }))}
          />
        </div>

        {tiles.length > 0 && (
          <div
            data-slot="stat-strip"
            className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5"
          >
            {tiles.map((tile) => (
              <StatTile key={tile.label} {...tile} />
            ))}
          </div>
        )}

        {hints.length > 0 && (
          <ul
            className="space-y-1.5 rounded-md bg-muted/50 p-3 text-xs"
            data-testid="lan-obs-hints"
          >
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

        <Section title={t('lan_obs_heard')}>
          {!settings.enabled ? (
            <Note>{t('lan_obs_need_enabled')}</Note>
          ) : !settings.read_packets ? (
            <Note>{t('lan_obs_need_read')}</Note>
          ) : settings.viewpoints ? (
            <LanHeardPackets publicKey={observer.public_key} hours={hours} />
          ) : (
            <Note>{t('lan_obs_need_counts')}</Note>
          )}
        </Section>
        {settings.enabled && settings.read_packets && (
          <Section title={t('lan_obs_signal')}>
            <LanSignal publicKey={observer.public_key} />
          </Section>
        )}
        {settings.enabled && settings.read_packets && (
          <Section title={t('lan_obs_freq')}>
            <LanFrequency observer={observer} hours={hours} contacts={contacts} />
          </Section>
        )}
        <Section title={t('lan_obs_filter')}>
          {!settings.enabled ? (
            <Note>{t('lan_obs_need_enabled')}</Note>
          ) : settings.read_filter ? (
            <LanFilterStats
              observer={observer}
              hours={hours}
              historyDays={settings.history_days}
              nowSec={nowSec}
            />
          ) : (
            <Note>{t('lan_obs_need_filter')}</Note>
          )}
        </Section>
        <Section title={t('lan_obs_history')}>
          <LanStatusPanel publicKey={observer.public_key} hours={hours} noiseByHour />
        </Section>
        <Section title={t('lan_obs_settings')}>
          <ObserverSettings observer={observer} />
        </Section>

        {rejected && (
          <p className="text-xs text-warning-text" data-testid="lan-obs-rejected">
            {t('lan_obs_rejected', { counts: rejected })}
          </p>
        )}
      </PageBody>
    </PageShell>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-lg border border-border bg-card p-4">
      <h3 className="mb-3 text-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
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
