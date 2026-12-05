// Line of sight panel: antenna heights, frequency, the verdict and the
// elevation profile between two points. Used by the map tool and by the
// dialog that contact info and the path modal open.

import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceDot,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ResponsiveContainer } from '../components/charts/ResponsiveContainer';
import { useLocale, useT } from '../i18n';
import { useDistanceUnit } from '../contexts/DistanceUnitContext';
import { formatDistance } from '../utils/pathUtils';
import { formatNumber } from '../utils/localeFormat';
import { formatCoordinates, useCoordinateFormat } from '../utils/coordinateFormat';
import { DEM_ATTRIBUTION } from '../map/engine/demTiles';
import {
  DEFAULT_ANTENNA_HEIGHT_M,
  FALLBACK_FREQ_MHZ,
  FRESNEL_CLEAR_FRACTION,
  analyzeProfile,
  type LatLon,
  type LosVerdict,
  type ProfileAnalysis,
} from './geometry';
import { useElevationProfile } from './useElevationProfile';

export interface LosEndpoint extends LatLon {
  /** Node name, when the end is a node. */
  label?: string;
}

export interface LosWorstPoint extends LatLon {
  verdict: LosVerdict;
}

interface LineOfSightPanelProps {
  a: LosEndpoint | null;
  b: LosEndpoint | null;
  /** The connected radio's frequency in MHz; the starting value of the frequency field. */
  radioFreqMhz?: number | null;
  /** Called with the worst point on the path (null while there is none), for the map. */
  onWorstPoint?: (p: LosWorstPoint | null) => void;
  /** Smaller chart for the floating map panel. */
  compact?: boolean;
}

const MAX_HEIGHT_M = 1000;

/** A number typed with a dot or a comma; null when it is not a number in range. */
function parseInput(raw: string, min: number, max: number): number | null {
  const v = Number(raw.trim().replace(',', '.'));
  if (raw.trim() === '' || !Number.isFinite(v) || v < min || v > max) return null;
  return v;
}

const TOOLTIP_STYLE = {
  contentStyle: {
    backgroundColor: 'hsl(var(--popover))',
    border: '1px solid hsl(var(--border))',
    borderRadius: '6px',
    fontSize: '11px',
    color: 'hsl(var(--popover-foreground))',
  },
  itemStyle: { color: 'hsl(var(--popover-foreground))' },
  labelStyle: { color: 'hsl(var(--muted-foreground))' },
} as const;

const COLORS = {
  ground: 'hsl(var(--muted-foreground))',
  bulge: 'hsl(var(--muted-foreground))',
  los: 'hsl(var(--primary))',
  fresnel: 'hsl(var(--primary))',
  fresnel60: 'hsl(var(--warning))',
};

const VERDICT_CLASS: Record<LosVerdict, string> = {
  clear: 'border-success/50 bg-success/10 text-success',
  fresnel: 'border-warning/50 bg-warning/10 text-warning',
  blocked: 'border-destructive/50 bg-destructive/10 text-destructive',
};

const VERDICT_FILL: Record<LosVerdict, string> = {
  clear: 'hsl(var(--success))',
  fresnel: 'hsl(var(--warning))',
  blocked: 'hsl(var(--destructive))',
};

export function LineOfSightPanel({
  a,
  b,
  radioFreqMhz,
  onWorstPoint,
  compact = false,
}: LineOfSightPanelProps) {
  const t = useT();
  const { locale } = useLocale();
  const { distanceUnit } = useDistanceUnit();
  const coordinateFormat = useCoordinateFormat();
  const startFreq = radioFreqMhz && radioFreqMhz > 0 ? radioFreqMhz : FALLBACK_FREQ_MHZ;

  const [heightA, setHeightA] = useState(String(DEFAULT_ANTENNA_HEIGHT_M));
  const [heightB, setHeightB] = useState(String(DEFAULT_ANTENNA_HEIGHT_M));
  const [freq, setFreq] = useState(String(startFreq));
  const [freqEdited, setFreqEdited] = useState(false);
  // The radio config may arrive after the panel opened: follow it until the user types.
  useEffect(() => {
    if (!freqEdited) setFreq(String(startFreq));
  }, [startFreq, freqEdited]);

  const { state, retry } = useElevationProfile(a, b);

  const hA = parseInput(heightA, 0, MAX_HEIGHT_M);
  const hB = parseInput(heightB, 0, MAX_HEIGHT_M);
  const fMhz = parseInput(freq, 1, 100_000);

  const analysis: ProfileAnalysis | null = useMemo(() => {
    if (state.status !== 'ready' || hA === null || hB === null || fMhz === null) return null;
    return analyzeProfile({
      distanceM: state.profile.distanceM,
      elevationsM: state.profile.elevationsM,
      heightAM: hA,
      heightBM: hB,
      freqMhz: fMhz,
    });
  }, [state, hA, hB, fMhz]);

  const worstLatLon =
    analysis?.worst && state.status === 'ready' ? state.profile.points[analysis.worst.index] : null;
  const worstKey = worstLatLon
    ? `${worstLatLon.lat},${worstLatLon.lon},${analysis?.verdict}`
    : 'none';
  useEffect(() => {
    if (!onWorstPoint) return;
    onWorstPoint(
      worstLatLon && analysis
        ? { lat: worstLatLon.lat, lon: worstLatLon.lon, verdict: analysis.verdict }
        : null
    );
    // worstKey stands for the point and verdict.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worstKey, onWorstPoint]);

  const m = (v: number, digits = 0) =>
    t('los_value_m', {
      value: formatNumber(locale, v, { maximumFractionDigits: digits, minimumFractionDigits: 0 }),
    });
  const dist = (metres: number) => formatDistance(metres / 1000, distanceUnit);

  const endLabel = (p: LosEndpoint) =>
    p.label
      ? `${p.label} (${formatCoordinates(p.lat, p.lon, coordinateFormat, 5)})`
      : formatCoordinates(p.lat, p.lon, coordinateFormat, 5);

  // The earth bulge is drawn from the lowest ground on the path, so its curve
  // sits under the profile instead of at sea level far below high terrain.
  const chartData = useMemo(() => {
    if (!analysis) return [];
    const floor = Math.min(...analysis.points.map((p) => p.terrain));
    return analysis.points.map((p) => ({
      d: p.d,
      ground: p.ground,
      bulge: floor + p.bulge,
      bulgeM: p.bulge,
      los: p.los,
      f100Low: p.los - p.fresnel,
      f100High: p.los + p.fresnel,
      f60Low: p.los - FRESNEL_CLEAR_FRACTION * p.fresnel,
    }));
  }, [analysis]);
  const yDomain = useMemo((): [number, number] => {
    if (chartData.length === 0) return [0, 1];
    let lo = Infinity;
    let hi = -Infinity;
    for (const r of chartData) {
      lo = Math.min(lo, r.ground, r.bulge, r.f100Low);
      hi = Math.max(hi, r.ground, r.f100High);
    }
    const pad = Math.max(2, (hi - lo) * 0.05);
    return [Math.floor(lo - pad), Math.ceil(hi + pad)];
  }, [chartData]);

  const seriesLabel: Record<string, string> = {
    ground: t('los_series_ground'),
    bulge: t('los_series_bulge'),
    los: t('los_series_line'),
    f100Low: t('los_series_fresnel'),
    f100High: t('los_series_fresnel'),
    f60Low: t('los_series_fresnel60'),
  };

  const heightInput = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    invalid: boolean
  ) => (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground" htmlFor={id}>
      <span className="font-medium">{label}</span>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        value={value}
        aria-invalid={invalid}
        onChange={(e) => onChange(e.target.value)}
        className={
          'w-full rounded border bg-background px-2 py-1.5 text-sm text-foreground ' +
          (invalid ? 'border-destructive' : 'border-border')
        }
      />
    </label>
  );

  return (
    <div className="flex flex-col gap-3 text-sm" data-testid="los-panel">
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-xs">
        <dt className="font-semibold text-primary">{t('los_point_a')}</dt>
        <dd className="min-w-0 truncate" data-testid="los-end-a">
          {a ? endLabel(a) : <span className="text-muted-foreground">{t('los_point_unset')}</span>}
        </dd>
        <dt className="font-semibold text-primary">{t('los_point_b')}</dt>
        <dd className="min-w-0 truncate" data-testid="los-end-b">
          {b ? endLabel(b) : <span className="text-muted-foreground">{t('los_point_unset')}</span>}
        </dd>
      </dl>

      <div className="grid grid-cols-3 gap-2">
        {heightInput('los-height-a', t('los_height_a'), heightA, setHeightA, hA === null)}
        {heightInput('los-height-b', t('los_height_b'), heightB, setHeightB, hB === null)}
        {heightInput(
          'los-freq',
          t('los_frequency'),
          freq,
          (v) => {
            setFreq(v);
            setFreqEdited(true);
          },
          fMhz === null
        )}
      </div>

      {(!a || !b) && <p className="text-xs text-muted-foreground">{t('los_need_two_points')}</p>}
      {state.status === 'loading' && (
        <p className="text-xs text-muted-foreground" role="status">
          {t('los_loading')}
        </p>
      )}
      {state.status === 'error' && (
        <div className="flex flex-col gap-1 text-xs" role="alert">
          <span className="text-destructive">{t('los_error')}</span>
          <button type="button" className="self-start text-primary hover:underline" onClick={retry}>
            {t('los_retry')}
          </button>
        </div>
      )}
      {state.status === 'ready' && !analysis && (
        <p className="text-xs text-muted-foreground">{t('los_check_inputs')}</p>
      )}

      {state.status === 'ready' && analysis && (
        <>
          <div
            className={'rounded-md border px-3 py-2 ' + VERDICT_CLASS[analysis.verdict]}
            data-testid="los-verdict"
          >
            <div className="font-semibold">
              {t(
                analysis.verdict === 'clear'
                  ? 'los_verdict_clear'
                  : analysis.verdict === 'fresnel'
                    ? 'los_verdict_fresnel'
                    : 'los_verdict_blocked'
              )}
            </div>
            {analysis.worst && (
              <div className="text-xs text-foreground">
                {t(
                  analysis.worst.clearanceM < 0 ? 'los_worst_above_line' : 'los_worst_below_line',
                  {
                    distance: dist(analysis.worst.d),
                    height: m(Math.abs(analysis.worst.clearanceM), 1),
                    percent: formatNumber(locale, Math.round(analysis.worst.ratio * 100)),
                  }
                )}
              </div>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
            <div>
              <dt className="text-muted-foreground">{t('los_distance')}</dt>
              <dd className="font-medium">{dist(state.profile.distanceM)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('los_fspl')}</dt>
              <dd className="font-medium">
                {t('los_value_db', {
                  value: formatNumber(locale, analysis.fsplDb, { maximumFractionDigits: 1 }),
                })}
              </dd>
            </div>
          </dl>

          <div data-testid="los-chart">
            <ResponsiveContainer width="100%" height={compact ? 170 : 240}>
              <ComposedChart data={chartData} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis
                  dataKey="d"
                  type="number"
                  domain={[0, state.profile.distanceM]}
                  tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v: number) => dist(v)}
                />
                <YAxis
                  domain={yDomain}
                  allowDataOverflow
                  tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }}
                  tickLine={false}
                  axisLine={false}
                  width={56}
                  tickFormatter={(v: number) => m(v)}
                />
                <RechartsTooltip
                  {...TOOLTIP_STYLE}
                  labelFormatter={(v) => dist(Number(v))}
                  formatter={(value, name, item) => [
                    // The bulge line is offset; its tooltip gives the bulge itself.
                    m(name === 'bulge' ? Number(item.payload.bulgeM) : Number(value), 1),
                    seriesLabel[String(name)],
                  ]}
                />
                <Area
                  dataKey="ground"
                  type="linear"
                  baseValue={yDomain[0]}
                  stroke={COLORS.ground}
                  fill={COLORS.ground}
                  fillOpacity={0.35}
                  strokeWidth={1}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="bulge"
                  type="monotone"
                  stroke={COLORS.bulge}
                  strokeDasharray="2 3"
                  strokeWidth={1}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="f100High"
                  type="monotone"
                  stroke={COLORS.fresnel}
                  strokeOpacity={0.5}
                  strokeDasharray="1 3"
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="f100Low"
                  type="monotone"
                  stroke={COLORS.fresnel}
                  strokeOpacity={0.5}
                  strokeDasharray="1 3"
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="f60Low"
                  type="monotone"
                  stroke={COLORS.fresnel60}
                  strokeDasharray="5 3"
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="los"
                  type="linear"
                  stroke={COLORS.los}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
                {analysis.worst && (
                  <ReferenceDot
                    x={analysis.worst.d}
                    y={analysis.points[analysis.worst.index].ground}
                    r={5}
                    fill={VERDICT_FILL[analysis.verdict]}
                    stroke="hsl(var(--background))"
                    strokeWidth={1.5}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
            <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[0.6875rem] text-muted-foreground">
              <LegendItem color={COLORS.ground} label={t('los_series_ground')} swatch="area" />
              <LegendItem color={COLORS.los} label={t('los_series_line')} />
              <LegendItem color={COLORS.fresnel} label={t('los_series_fresnel')} dash="1 3" />
              <LegendItem color={COLORS.fresnel60} label={t('los_series_fresnel60')} dash="5 3" />
              <LegendItem color={COLORS.bulge} label={t('los_series_bulge')} dash="2 3" />
            </ul>
          </div>

          <p className="text-[0.6875rem] text-muted-foreground">
            {t('los_assumptions', {
              k: '4/3',
              percent: formatNumber(locale, FRESNEL_CLEAR_FRACTION * 100),
              spacing: m(state.profile.distanceM / (state.profile.points.length - 1)),
            })}
          </p>
        </>
      )}

      <p className="text-[0.6875rem] text-muted-foreground">
        {t('los_limits', { source: DEM_ATTRIBUTION })}
      </p>
    </div>
  );
}

function LegendItem({
  color,
  label,
  dash,
  swatch = 'line',
}: {
  color: string;
  label: string;
  dash?: string;
  swatch?: 'line' | 'area';
}) {
  return (
    <li className="flex items-center gap-1">
      <svg width="16" height="8" aria-hidden>
        {swatch === 'area' ? (
          <rect x="0" y="0" width="16" height="8" fill={color} fillOpacity={0.35} />
        ) : (
          <line
            x1="0"
            y1="4"
            x2="16"
            y2="4"
            stroke={color}
            strokeWidth="2"
            strokeDasharray={dash}
          />
        )}
      </svg>
      {label}
    </li>
  );
}
