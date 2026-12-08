import type { TFn } from '../../../../i18n';

/** "just now", "5 min ago", "3 h ago", "2 d ago" for a unix-seconds time. */
export function ageText(unixSec: number, t: TFn, nowSec = Date.now() / 1000): string {
  const sec = Math.max(0, Math.round(nowSec - unixSec));
  if (sec < 90) return t('dashboards_age_now');
  if (sec < 3600) return t('dashboards_age_minutes', { count: Math.round(sec / 60) });
  if (sec < 86400) return t('dashboards_age_hours', { count: Math.round(sec / 3600) });
  return t('dashboards_age_days', { count: Math.round(sec / 86400) });
}
