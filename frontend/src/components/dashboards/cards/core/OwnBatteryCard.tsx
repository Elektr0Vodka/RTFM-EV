import { api } from '../../../../api';
import { useT, type TFn } from '../../../../i18n';
import type { CardRenderProps } from '../../cardTypes';
import { useSharedQuery } from '../../data/sharedQuery';

const fetchBattery = () => api.getBatteryHistory();

function ageText(ageSec: number, t: TFn): string {
  const sec = Math.max(0, Math.round(ageSec));
  if (sec < 90) return t('dashboards_age_now');
  if (sec < 3600) return t('dashboards_age_minutes', { count: Math.round(sec / 60) });
  if (sec < 86400) return t('dashboards_age_hours', { count: Math.round(sec / 3600) });
  return t('dashboards_age_days', { count: Math.round(sec / 86400) });
}

/** Latest battery voltage of the connected radio. Read-only, nothing is sent. */
export function OwnBatteryCard(_props: CardRenderProps<Record<string, never>>) {
  const t = useT();
  const { data, error, loading } = useSharedQuery('own-battery', fetchBattery, {
    refreshMs: 60000,
  });

  if (loading) return <p className="text-sm text-muted-foreground">{t('common_loading')}</p>;
  if (error && !data) {
    return <p className="text-sm text-destructive">{t('dashboards_card_error')}</p>;
  }
  if (!data || data.latest_battery_mv === null) {
    return <p className="text-sm text-muted-foreground">{t('dashboards_card_no_data')}</p>;
  }
  return (
    <div className="flex h-full flex-col justify-center">
      <div className="text-2xl font-semibold tabular-nums">
        {`${(data.latest_battery_mv / 1000).toFixed(2)} V`}
      </div>
      {data.latest_timestamp !== null && (
        <div className="text-xs text-muted-foreground">
          {ageText(Date.now() / 1000 - data.latest_timestamp, t)}
        </div>
      )}
    </div>
  );
}
