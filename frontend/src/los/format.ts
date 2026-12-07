// Distances in the Line of sight panel and card. The app-wide formatDistance
// rounds below 1 km (or 0.1 mi) to whole metres (or feet), which turns the
// axis of a few metres into "0m, 1m, 1m, 2m, 2m". Short distances get
// decimals here; longer ones use formatDistance unchanged.

import type { Locale } from '../i18n';
import type { DistanceUnit } from '../utils/distanceUnits';
import { formatNumber } from '../utils/localeFormat';
import { formatDistance } from '../utils/pathUtils';

const FEET_PER_M = 3.280839895;

/** Fraction digits for a short length: 2 below 1, 1 below 10, else none. */
export function shortDigits(value: number): number {
  const v = Math.abs(value);
  if (v === 0 || v >= 10) return 0;
  return v < 1 ? 2 : 1;
}

export function formatLosDistance(metres: number, unit: DistanceUnit, locale: Locale): string {
  const fmt = (v: number) =>
    formatNumber(locale, v, { maximumFractionDigits: shortDigits(v), minimumFractionDigits: 0 });
  if (unit === 'metric' && metres < 100) return `${fmt(metres)}m`;
  if (unit === 'imperial' && metres * FEET_PER_M < 100) return `${fmt(metres * FEET_PER_M)}ft`;
  return formatDistance(metres / 1000, unit);
}
