import { useEffect, useState } from 'react';

import { api } from '../../api';
import type { SpamGuardController } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import { cn } from '../../lib/utils';
import type {
  SpamGuardMetrics,
  SpamGuardSensitivity,
  SpamGuardState,
  SpamPoint,
  SpamTotals,
} from '../../types';
import { Button } from '../ui/button';
import { formatAirtime, formatDuration } from './spamGuardText';
import { TAB_TUNABLES } from './spamGuardTunables';
import { SpamLockdownSection } from './SpamLockdownSection';
import { SpamTunableList } from './SpamTunableList';
import type { SpamSettingsForm } from './useSpamSettingsForm';
import { Select } from '../ui/select';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { formatTime } from '../../utils/messageParser';

const SENSITIVITIES: SpamGuardSensitivity[] = ['relaxed', 'balanced', 'strict'];
/** The channel the graphs show, remembered per browser. */
const CHART_CHANNEL_STORAGE = 'spamGuardChartChannel';

function readChartChannel(): string {
  try {
    return localStorage.getItem(CHART_CHANNEL_STORAGE) ?? '';
  } catch {
    return '';
  }
}

function storeChartChannel(key: string): void {
  try {
    if (key) localStorage.setItem(CHART_CHANNEL_STORAGE, key);
    else localStorage.removeItem(CHART_CHANNEL_STORAGE);
  } catch {
    // Storage blocked: the choice lasts until the page reloads.
  }
}

const HEALTH_CLASS: Record<SpamGuardState['health']['state'], string> = {
  off: 'bg-muted text-muted-foreground',
  ok: 'bg-status-connected/15 text-status-connected',
  warn: 'bg-warning/15 text-warning',
  bad: 'bg-destructive/15 text-destructive',
};

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-md border border-border/60 p-3" title={hint}>
      <div className="text-[0.625rem] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className="mt-1 text-xl font-semibold text-foreground">{value}</div>
    </div>
  );
}

/** Stacked bars: spam stopped over spam let through, one bar per point. */
function StackedBars({
  points,
  labelFor,
  ariaLabel,
  single = false,
}: {
  points: { stopped: number; let_through: number; key: string }[];
  labelFor: (index: number) => string;
  ariaLabel: string;
  /** One series only (all spam): the tooltip gives a single count. */
  single?: boolean;
}) {
  const t = useT();
  const max = Math.max(1, ...points.map((p) => p.stopped + p.let_through));
  return (
    <div role="img" aria-label={ariaLabel} className="flex h-24 items-end gap-px">
      {points.map((point, index) => {
        const total = point.stopped + point.let_through;
        return (
          <div
            key={point.key}
            className="flex h-full min-w-0 flex-1 flex-col justify-end"
            title={
              single
                ? t('spam_chart_single_title', { label: labelFor(index), count: total })
                : t('spam_chart_bar_title', {
                    label: labelFor(index),
                    stopped: point.stopped,
                    through: point.let_through,
                  })
            }
          >
            {total === 0 ? (
              <div className="h-px bg-border" />
            ) : (
              <>
                <div
                  className="bg-warning/70"
                  style={{ height: `${(point.let_through / max) * 100}%` }}
                />
                <div
                  className="bg-status-connected/80"
                  style={{ height: `${(point.stopped / max) * 100}%` }}
                />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

function percent(value: number | null): string {
  return value === null ? '-' : `${value}%`;
}

function Totals({ title, totals }: { title: string; totals: SpamTotals }) {
  const t = useT();
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        <Stat label={t('spam_stat_stopped')} value={String(totals.stopped)} />
        <Stat label={t('spam_stat_let_through')} value={String(totals.let_through)} />
        <Stat
          label={t('spam_stat_spam_share')}
          value={percent(totals.spam_share)}
          hint={t('spam_stat_spam_share_hint', { messages: totals.messages })}
        />
        <Stat label={t('spam_stat_stop_rate')} value={percent(totals.stop_rate)} />
        <Stat label={t('spam_stat_airtime')} value={formatAirtime(totals.airtime_ms, t)} />
        <Stat
          label={t('spam_stat_held_genuine')}
          value={String(totals.held_genuine)}
          hint={t('spam_stat_held_genuine_hint')}
        />
      </div>
    </section>
  );
}

export function SpamOverviewTab({
  state,
  guard,
  form,
}: {
  state: SpamGuardState;
  guard: SpamGuardController;
  form: SpamSettingsForm;
}) {
  const t = useT();
  const { settings, health, metrics } = state;
  const [chartChannel, setChartChannel] = useState(readChartChannel);
  const [channelMetrics, setChannelMetrics] = useState<SpamGuardMetrics | null>(null);
  const picked = settings.channels.some((c) => c.key === chartChannel) ? chartChannel : '';
  useEffect(() => {
    if (!picked) return;
    let current = true;
    api
      .getSpamGuardMetrics(picked)
      .then((result) => {
        if (current) setChannelMetrics(result);
      })
      .catch(() => {
        if (current) setChannelMetrics(null);
      });
    return () => {
      current = false;
    };
  }, [picked, metrics]);
  // The graphs follow the picked channel; the number tiles stay "all channels".
  const charts =
    picked && channelMetrics && channelMetrics.channel === picked.toUpperCase()
      ? channelMetrics
      : metrics;
  const disabled = guard.busy || !state.enabled;
  const update = (patch: Partial<typeof settings>) => void guard.save({ ...settings, ...patch });
  const hourKey = (point: SpamPoint) => String(point.t);
  const hourLabel = (ts: number) =>
    formatDateTime(ts * 1000, { hour: '2-digit', minute: '2-digit' });
  const dayLabel = (ts: number) => formatDateTime(ts * 1000, { weekday: 'short', day: 'numeric' });
  const nowSeconds = Date.now() / 1000;
  // The server counts hour of day in UTC; show it in the viewer's time.
  const utcOffsetHours = Math.round(-new Date().getTimezoneOffset() / 60);
  const byLocalHour = charts.by_hour.map(
    (_, hour) => charts.by_hour[(((hour - utcOffsetHours) % 24) + 24) % 24]
  );

  return (
    <div className="space-y-5">
      <section className="space-y-3 rounded-md border border-border/60 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-foreground">{t('spam_mode_label')}</span>
          {(['monitor', 'protect'] as const).map((mode) => (
            <Button
              key={mode}
              size="sm"
              variant={settings.mode === mode ? 'default' : 'outline'}
              aria-pressed={settings.mode === mode}
              disabled={disabled}
              onClick={() => update({ mode })}
            >
              {t(mode === 'monitor' ? 'spam_mode_monitor' : 'spam_mode_protect')}
            </Button>
          ))}
          <Button
            size="sm"
            variant={settings.paused ? 'default' : 'outline'}
            aria-pressed={settings.paused}
            disabled={disabled}
            onClick={() => update({ paused: !settings.paused })}
          >
            {t(settings.paused ? 'spam_resume' : 'spam_pause')}
          </Button>
        </div>
        <p className="text-[0.8125rem] text-muted-foreground">
          {settings.paused
            ? t('spam_mode_paused_desc')
            : t(settings.mode === 'monitor' ? 'spam_mode_monitor_desc' : 'spam_mode_protect_desc')}
        </p>
        {state.auto_protect && (
          <div
            className="flex flex-wrap items-center gap-2 text-[0.8125rem]"
            data-testid="spam-auto-protect"
          >
            <span className="text-foreground">
              {state.auto_protect.waiting
                ? t(`spam_auto_protect_waiting_${state.auto_protect.waiting}`)
                : t('spam_auto_protect_due', {
                    date: formatTime(state.auto_protect.due),
                    count: state.auto_protect.spam,
                  })}
            </span>
            {state.auto_protect.waiting && state.auto_protect.waiting !== 'paused' && (
              <Button
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={() => void guard.action('watch_again')}
              >
                {t('spam_auto_protect_watch_again')}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => void guard.action('stay_in_monitor')}
            >
              {t('spam_auto_protect_stay')}
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="spam-sensitivity" className="text-sm font-medium text-foreground">
            {t('spam_sensitivity_label')}
          </label>
          <Select
            fieldSize="sm"
            id="spam-sensitivity"
            className="w-auto"
            value={settings.sensitivity}
            disabled={disabled}
            onChange={(e) => update({ sensitivity: e.target.value as SpamGuardSensitivity })}
          >
            {SENSITIVITIES.map((name) => (
              <option key={name} value={name}>
                {t(`spam_sensitivity_${name}`)}
              </option>
            ))}
          </Select>
          <span className="text-[0.8125rem] text-muted-foreground">
            {t(`spam_sensitivity_${settings.sensitivity}_desc`)}
          </span>
        </div>
        <SpamTunableList
          specs={TAB_TUNABLES.overview}
          tab="overview"
          form={form}
          backend={state.backend}
        />
      </section>

      <SpamLockdownSection state={state} guard={guard} />

      <section className="space-y-2 rounded-md border border-border/60 p-3" aria-live="polite">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-foreground">{t('spam_health_title')}</h3>
          <span
            className={cn('rounded px-2 py-0.5 text-xs font-semibold', HEALTH_CLASS[health.state])}
          >
            {t(`spam_health_${health.state}`)}
          </span>
        </div>
        <ul className="space-y-1 text-[0.8125rem] text-muted-foreground">
          <li>
            {state.backend === 'openhop'
              ? t('spam_backend_openhop', {
                  state: t(`spam_sync_state_${health.sync_state ?? 'idle'}`),
                })
              : t('spam_backend_host', {
                  state: t(`spam_host_state_${state.backend_state ?? 'off'}`),
                })}
          </li>
          <li>
            {t('spam_health_rules', {
              present: health.rules_present,
              expected: health.rules_expected,
            })}
          </li>
          {state.backend === 'openhop' && health.last_sync_at !== null && (
            <li>
              {t('spam_health_last_sync', {
                time: formatDuration(nowSeconds - health.last_sync_at, t),
              })}
            </li>
          )}
          {state.backend === 'openhop' && health.repairs > 0 && (
            <li>{t('spam_health_repairs', { count: health.repairs })}</li>
          )}
          <li>
            {health.last_message_at
              ? t('spam_health_last_message', {
                  time: formatDuration(nowSeconds - health.last_message_at, t),
                })
              : t('spam_health_no_message')}
          </li>
          <li>{t('spam_health_known', { count: state.known_names.length })}</li>
          {[...health.problems, ...health.warnings].map((code) => (
            <li
              key={code}
              className={health.problems.includes(code) ? 'text-destructive' : 'text-warning'}
            >
              {t(`spam_health_issue_${code}`)}
            </li>
          ))}
        </ul>
      </section>

      <Totals title={t('spam_last_24h')} totals={metrics.d1} />
      <Totals title={t('spam_last_7d')} totals={metrics.d7} />

      <section className="space-y-3">
        {settings.channels.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label htmlFor="spam-chart-channel" className="text-foreground">
              {t('spam_chart_channel')}
            </label>
            <Select
              fieldSize="sm"
              id="spam-chart-channel"
              className="w-auto"
              value={picked}
              onChange={(e) => {
                setChartChannel(e.target.value);
                storeChartChannel(e.target.value);
              }}
            >
              <option value="">{t('spam_chart_all_channels')}</option>
              {settings.channels.map((channel) => (
                <option key={channel.key} value={channel.key}>
                  {channel.name || channel.key.slice(0, 8)}
                </option>
              ))}
            </Select>
            {picked && charts.channel_since && (
              <span className="text-[0.75rem] text-muted-foreground">
                {t('spam_chart_channel_since', {
                  date: formatTime(charts.channel_since),
                })}
              </span>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3 text-[0.75rem] text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 bg-status-connected/80" aria-hidden="true" />
            {t('spam_stat_stopped')}
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 bg-warning/70" aria-hidden="true" />
            {t('spam_stat_let_through')}
          </span>
        </div>
        <div>
          <h3 className="mb-1 text-sm font-semibold text-foreground">{t('spam_chart_hourly')}</h3>
          <StackedBars
            ariaLabel={t('spam_chart_hourly')}
            points={charts.hourly.map((p) => ({ ...p, key: hourKey(p) }))}
            labelFor={(i) => hourLabel(charts.hourly[i].t)}
          />
        </div>
        <div>
          <h3 className="mb-1 text-sm font-semibold text-foreground">{t('spam_chart_daily')}</h3>
          <StackedBars
            ariaLabel={t('spam_chart_daily')}
            points={charts.daily.map((p) => ({ ...p, key: hourKey(p) }))}
            labelFor={(i) => dayLabel(charts.daily[i].t)}
          />
        </div>
        <div>
          <h3 className="mb-1 text-sm font-semibold text-foreground">{t('spam_chart_by_hour')}</h3>
          <StackedBars
            ariaLabel={t('spam_chart_by_hour')}
            single
            points={byLocalHour.map((count, hour) => ({
              stopped: count,
              let_through: 0,
              key: String(hour),
            }))}
            labelFor={(i) => `${String(i).padStart(2, '0')}:00`}
          />
        </div>
      </section>
    </div>
  );
}
