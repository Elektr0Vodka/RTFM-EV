// Reach forecast calibration: the "How good is this forecast here" section of
// the panel, the noise floor option, and the measured line under a known node.
// Read-only: it shows how far the forecast is from what was measured and never
// changes the forecast except through the noise floor option it names.

import { useMemo } from 'react';
import { Checkbox } from '../../components/ui/checkbox';
import { useLocale, useT } from '../../i18n';
import { formatNumber } from '../../utils/localeFormat';
import type { PowerParams } from '../linkBudget';
import type { ReachMeasuredLink } from '../../types';
import {
  compareLinks,
  compareWardrive,
  MIN_CALIBRATION_SAMPLES,
  summarize,
  type CalibrationSummary,
  type ForecastGrid,
} from './calibration';
import {
  CALIBRATION_DAYS,
  type NoiseFloorOption,
  type ReachCalibrationData,
} from './useReachCalibration';

/** A mean error within this many dB reads as "about right". */
export const CLOSE_ENOUGH_DB = 3;

function useNum() {
  const { locale } = useLocale();
  return (v: number, digits = 1, signed = false) =>
    formatNumber(locale, v, {
      maximumFractionDigits: digits,
      minimumFractionDigits: 0,
      ...(signed ? { signDisplay: 'exceptZero' as const } : {}),
    });
}

/** "Measured RSSI -98 dBm · SNR 4.5 dB (12 packets)" under a node in the known-nodes list. */
export function MeasuredLinkLine({
  link,
  forecastDbm,
}: {
  link: ReachMeasuredLink | undefined;
  /** The forecast's received level at the node, dBm. */
  forecastDbm: number;
}) {
  const t = useT();
  const num = useNum();
  if (!link) return null;
  const parts: string[] = [];
  if (link.rssi_mean !== null && link.rssi_samples > 0)
    parts.push(t('reach_cal_row_rssi', { dbm: num(link.rssi_mean, 0) }));
  if (link.snr_mean !== null && link.snr_samples > 0)
    parts.push(t('reach_cal_row_snr', { db: num(link.snr_mean) }));
  else if (link.neighbour_snr_mean !== null && link.neighbour_snr_samples > 0)
    parts.push(t('reach_cal_row_neighbour_snr', { db: num(link.neighbour_snr_mean) }));
  if (parts.length === 0) return null;
  const packets = Math.max(link.rssi_samples, link.snr_samples, link.neighbour_snr_samples);
  return (
    <p className="text-tiny text-muted-foreground" data-testid="reach-node-measured">
      {t('reach_cal_row', { values: parts.join(' · '), count: packets })}
      {link.rssi_mean !== null && link.rssi_samples > 0 && Number.isFinite(forecastDbm)
        ? ` · ${t('reach_cal_row_forecast', { dbm: num(forecastDbm, 0) })}`
        : ''}
    </p>
  );
}

function SummaryLines({
  summary,
  countKey,
  testId,
}: {
  summary: CalibrationSummary;
  countKey: 'reach_cal_links_count' | 'reach_cal_wardrive_count';
  testId: string;
}) {
  const t = useT();
  const num = useNum();
  const verdict =
    summary.meanErrorDb > CLOSE_ENOUGH_DB
      ? t('reach_cal_optimistic')
      : summary.meanErrorDb < -CLOSE_ENOUGH_DB
        ? t('reach_cal_cautious')
        : t('reach_cal_close');
  return (
    <div className="space-y-0.5 text-xs" data-testid={testId}>
      <p>{t(countKey, { count: summary.count, packets: summary.packets })}</p>
      {summary.enough ? (
        <>
          <p>
            {t('reach_cal_error', {
              mean: num(summary.meanErrorDb, 1, true),
              spread: num(summary.spreadDb),
            })}
          </p>
          <p className="text-muted-foreground">{verdict}</p>
        </>
      ) : (
        <p className="text-muted-foreground" data-testid={`${testId}-too-few`}>
          {t('reach_cal_too_few', { count: summary.count, min: MIN_CALIBRATION_SAMPLES })}
        </p>
      )}
      {summary.count > 0 && (
        <p className={summary.outOfReach > 0 ? '' : 'text-muted-foreground'}>
          {t('reach_cal_out_of_reach', { out: summary.outOfReach, count: summary.count })}
        </p>
      )}
    </div>
  );
}

export interface ReachCalibrationSectionProps {
  calibration: ReachCalibrationData;
  noise: NoiseFloorOption;
  /** The drawn forecast, or null while there is none. */
  grid: ForecastGrid | null;
  power: PowerParams;
}

export function ReachCalibrationSection({
  calibration,
  noise,
  grid,
  power,
}: ReachCalibrationSectionProps) {
  const t = useT();
  const num = useNum();
  const { node, links, byNode, wardrive, positions } = calibration;
  const sensitivity = noise.sensitivityDbm;

  const linkSummary = useMemo(
    () =>
      grid && links.status === 'ready' && Number.isFinite(sensitivity)
        ? summarize(compareLinks(grid, power, sensitivity, byNode, positions))
        : null,
    [grid, links.status, power, sensitivity, byNode, positions]
  );
  const wardriveSummary = useMemo(
    () =>
      grid && node && wardrive.status === 'ready' && Number.isFinite(sensitivity)
        ? summarize(compareWardrive(grid, power, sensitivity, wardrive.data.receptions, node.id))
        : null,
    [grid, node, wardrive, power, sensitivity]
  );

  const floor = noise.floorDbm;
  return (
    <section
      className="space-y-2"
      aria-label={t('reach_cal_title')}
      data-testid="reach-calibration"
    >
      <h3 className="text-xs font-semibold">{t('reach_cal_title')}</h3>
      <p className="text-tiny text-muted-foreground">{t('reach_cal_note')}</p>

      <div className="space-y-0.5">
        <label className="flex items-start gap-2 text-xs" htmlFor="reach-noise-floor">
          <Checkbox
            id="reach-noise-floor"
            size="sm"
            className="mt-0.5"
            checked={noise.on}
            disabled={typeof floor !== 'number'}
            onCheckedChange={(checked) => noise.setOn(checked === true)}
          />
          <span>{t('reach_cal_noise_label')}</span>
        </label>
        <p className="text-tiny text-muted-foreground" data-testid="reach-noise-floor-text">
          {floor === undefined
            ? t('reach_cal_loading')
            : floor === null
              ? t('reach_cal_noise_none')
              : t('reach_cal_noise_values', {
                  measured: num(floor),
                  thermal: num(noise.thermalDbm),
                })}
          {noise.on && typeof floor === 'number'
            ? ` ${
                noise.measuredApplied
                  ? t('reach_cal_noise_applied', { dbm: num(sensitivity) })
                  : t('reach_cal_noise_below')
              }`
            : ''}
        </p>
        <p className="text-tiny text-muted-foreground">{t('reach_cal_noise_note')}</p>
      </div>

      {!node ? (
        <p className="text-xs text-muted-foreground" data-testid="reach-calibration-no-node">
          {t('reach_cal_no_node')}
        </p>
      ) : (
        <>
          <p className="text-xs">
            {t('reach_cal_node', { name: node.name, days: CALIBRATION_DAYS })}
          </p>
          <div className="space-y-0.5">
            <h4 className="text-xs font-medium">{t('reach_cal_links')}</h4>
            {links.status === 'unavailable' ? (
              <p className="text-xs text-muted-foreground">{t('reach_cal_links_unavailable')}</p>
            ) : !linkSummary ? (
              <p className="text-xs text-muted-foreground">{t('reach_cal_loading')}</p>
            ) : linkSummary.count === 0 ? (
              <p className="text-xs text-muted-foreground" data-testid="reach-cal-links-none">
                {t('reach_cal_links_none')}
              </p>
            ) : (
              <SummaryLines
                summary={linkSummary}
                countKey="reach_cal_links_count"
                testId="reach-cal-links"
              />
            )}
          </div>
          <div className="space-y-0.5">
            <h4 className="text-xs font-medium">{t('reach_cal_wardrive')}</h4>
            {wardrive.status === 'unavailable' ? (
              <p className="text-xs text-muted-foreground">{t('reach_cal_wardrive_unavailable')}</p>
            ) : !wardriveSummary ? (
              <p className="text-xs text-muted-foreground">{t('reach_cal_loading')}</p>
            ) : wardriveSummary.count === 0 ? (
              <p className="text-xs text-muted-foreground">{t('reach_cal_wardrive_none')}</p>
            ) : (
              <SummaryLines
                summary={wardriveSummary}
                countKey="reach_cal_wardrive_count"
                testId="reach-cal-wardrive"
              />
            )}
            {wardrive.status === 'ready' && wardrive.data.truncated && (
              <p className="text-tiny text-muted-foreground">{t('reach_cal_wardrive_cut')}</p>
            )}
          </div>
        </>
      )}
      <p className="text-tiny text-muted-foreground">{t('reach_cal_method')}</p>
    </section>
  );
}
