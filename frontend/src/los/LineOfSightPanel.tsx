// Line of sight panel: antenna heights, frequency, the verdict and the
// elevation profile between two points. Used by the map tool and by the
// dialog that contact info and the path modal open.

import { useEffect, useMemo, useRef, useState } from 'react';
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
import { Share2 } from 'lucide-react';
import { ResponsiveContainer } from '../components/charts/ResponsiveContainer';
import { Button } from '../components/ui/button';
import { toast } from '../components/ui/sonner';
import { useLocale, useT } from '../i18n';
import { useDistanceUnit } from '../contexts/DistanceUnitContext';
import { formatNumber } from '../utils/localeFormat';
import { formatCoordinates, useCoordinateFormat } from '../utils/coordinateFormat';
import { DEM_ATTRIBUTION } from '../map/engine/demTiles';
import { ShareCardDialog } from '../share/ShareCardDialog';
import { captureChart } from '../share/cards/chartCapture';
import {
  resolveCssColor,
  useLosShareBuild,
  type LosShareInput,
} from '../share/cards/useLineOfSightShare';
import {
  DEFAULT_ANTENNA_HEIGHT_M,
  FALLBACK_FREQ_MHZ,
  FRESNEL_CLEAR_FRACTION,
  analyzeProfile,
  minCheckDistanceM,
  type LatLon,
  type LosVerdict,
  type ProfileAnalysis,
} from './geometry';
import { BAG3D_MAX_FEATURES } from './bag3d';
import { formatLosDistance, shortDigits } from './format';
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
  /** Offer Share: the result as a picture (the dialog; not the map panel). */
  shareable?: boolean;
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

const TOO_SHORT_CLASS = 'border-border bg-muted/40 text-foreground';
const TOO_SHORT_FILL = 'hsl(var(--muted-foreground))';

// Dash patterns of the chart lines; the legend and the share card use the same.
const DASH = { bulge: '2 3', fresnel: '1 3', fresnel60: '5 3' } as const;
const dashArray = (d: string) => d.split(' ').map(Number);

export function LineOfSightPanel({
  a,
  b,
  radioFreqMhz,
  onWorstPoint,
  compact = false,
  shareable = false,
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
  const chartRef = useRef<HTMLDivElement>(null);
  const [share, setShare] = useState<LosShareInput | null>(null);
  const shareBuild = useLosShareBuild(share);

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

  // Below the shortest path this source and frequency can say anything about,
  // there is no verdict, no worst point and no Fresnel percentage.
  const minCheckM =
    state.status === 'ready' && fMhz !== null
      ? minCheckDistanceM(state.profile.metresPerPixel, fMhz)
      : 0;
  const tooShort =
    state.status === 'ready' && analysis !== null && state.profile.distanceM < minCheckM;
  const shownWorst = tooShort ? null : (analysis?.worst ?? null);

  const worstLatLon =
    shownWorst && state.status === 'ready' ? state.profile.points[shownWorst.index] : null;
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
  const dist = (metres: number) => formatLosDistance(metres, distanceUnit, locale);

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

  const verdictLabel = !analysis
    ? ''
    : tooShort
      ? t('los_too_short')
      : t(
          analysis.verdict === 'clear'
            ? 'los_verdict_clear'
            : analysis.verdict === 'fresnel'
              ? 'los_verdict_fresnel'
              : 'los_verdict_blocked'
        );
  const pixelM = state.status === 'ready' ? state.profile.metresPerPixel : 0;
  const worstText =
    tooShort && state.status === 'ready'
      ? t('los_too_short_detail', {
          distance: dist(state.profile.distanceM),
          min: dist(minCheckM),
          pixel: m(pixelM, shortDigits(pixelM)),
          source: state.profile.source?.name ?? DEM_ATTRIBUTION,
        })
      : shownWorst
        ? t(shownWorst.clearanceM < 0 ? 'los_worst_above_line' : 'los_worst_below_line', {
            distance: dist(shownWorst.d),
            height: m(Math.abs(shownWorst.clearanceM), 1),
            percent: formatNumber(locale, Math.round(shownWorst.ratio * 100)),
          })
        : null;
  const fsplText = analysis
    ? t('los_value_db', {
        value: formatNumber(locale, analysis.fsplDb, { maximumFractionDigits: 1 }),
      })
    : '';
  const spacingM =
    state.status === 'ready' ? state.profile.distanceM / (state.profile.points.length - 1) : 0;
  const assumptionsText =
    state.status === 'ready'
      ? t('los_assumptions', {
          k: '4/3',
          percent: formatNumber(locale, FRESNEL_CLEAR_FRACTION * 100),
          spacing: m(spacingM, shortDigits(spacingM)),
        })
      : '';
  // What the heights include follows the source the profile came from.
  const source = state.status === 'ready' ? state.profile.source : null;
  const groundLabel = t(
    source?.surface === 'surface'
      ? 'los_series_surface'
      : source?.surface === 'buildings'
        ? 'los_series_buildings'
        : 'los_series_ground'
  );
  const limitsText = !source
    ? t('los_limits', { source: DEM_ATTRIBUTION })
    : t(
        source.surface === 'surface'
          ? 'los_limits_surface'
          : source.surface === 'buildings'
            ? 'los_limits_buildings'
            : source.surface === 'unknown'
              ? 'los_limits_custom'
              : 'los_limits',
        { source: source.name }
      );
  const sourceNotes: string[] = [];
  if (source && state.status === 'ready') {
    if (source.fallbackPoints > 0) {
      sourceNotes.push(
        t('los_fallback_note', {
          count: formatNumber(locale, source.fallbackPoints),
          total: formatNumber(locale, state.profile.points.length),
          source: DEM_ATTRIBUTION,
        })
      );
    }
    if (source.surface === 'buildings') {
      sourceNotes.push(t('los_buildings_note', { count: formatNumber(locale, source.buildings) }));
      if (source.buildingsCapped) {
        sourceNotes.push(
          t('los_buildings_capped', { count: formatNumber(locale, BAG3D_MAX_FEATURES) })
        );
      }
    }
  }

  const onShare = () => {
    const el = chartRef.current;
    const snap = el ? captureChart(el) : null;
    if (!el || !snap || !analysis || !a || !b || state.status !== 'ready') {
      toast.error(t('share_error'));
      return;
    }
    const color = (c: string) => resolveCssColor(el, c);
    const coords = (p: LosEndpoint) => formatCoordinates(p.lat, p.lon, coordinateFormat, 5);
    setShare({
      snap,
      from: a.label || t('los_point_a'),
      to: b.label || t('los_point_b'),
      ends: [
        { tag: t('los_point_a'), name: a.label ?? '', coords: coords(a) },
        { tag: t('los_point_b'), name: b.label ?? '', coords: coords(b) },
      ],
      card: {
        verdict: {
          label: verdictLabel,
          detail: worstText,
          color: color(tooShort ? TOO_SHORT_FILL : VERDICT_FILL[analysis.verdict]),
        },
        figures: [
          { value: dist(state.profile.distanceM), label: t('los_distance') },
          { value: fsplText, label: t('los_fspl') },
          { value: formatNumber(locale, hA ?? 0), label: t('los_height_a') },
          { value: formatNumber(locale, hB ?? 0), label: t('los_height_b') },
          {
            value: formatNumber(locale, fMhz ?? 0, { maximumFractionDigits: 3 }),
            label: t('los_frequency'),
          },
        ],
        legend: [
          { label: groundLabel, color: color(COLORS.ground), area: true },
          { label: t('los_series_line'), color: color(COLORS.los) },
          {
            label: t('los_series_fresnel'),
            color: color(COLORS.fresnel),
            dash: dashArray(DASH.fresnel),
          },
          {
            label: t('los_series_fresnel60'),
            color: color(COLORS.fresnel60),
            dash: dashArray(DASH.fresnel60),
          },
          { label: t('los_series_bulge'), color: color(COLORS.bulge), dash: dashArray(DASH.bulge) },
        ],
        // The source credit comes before the extra notes, so it is never the line cut off.
        notes: [
          assumptionsText,
          limitsText,
          ...(sourceNotes.length ? [sourceNotes.join(' ')] : []),
        ],
      },
    });
  };

  const seriesLabel: Record<string, string> = {
    ground: groundLabel,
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
            className={
              'rounded-md border px-3 py-2 ' +
              (tooShort ? TOO_SHORT_CLASS : VERDICT_CLASS[analysis.verdict])
            }
            data-testid="los-verdict"
          >
            <div className="font-semibold">{verdictLabel}</div>
            {worstText && <div className="text-xs text-foreground">{worstText}</div>}
          </div>

          <div className="flex items-start gap-2">
            <dl className="grid min-w-0 flex-1 grid-cols-2 gap-x-4 gap-y-1 text-xs">
              <div>
                <dt className="text-muted-foreground">{t('los_distance')}</dt>
                <dd className="font-medium">{dist(state.profile.distanceM)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('los_fspl')}</dt>
                <dd className="font-medium">{fsplText}</dd>
              </div>
            </dl>
            {shareable && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="shrink-0 gap-1.5 text-muted-foreground"
                title={t('los_share_button_title')}
                onClick={onShare}
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                {t('share_action')}
              </Button>
            )}
          </div>

          <div data-testid="los-chart" ref={chartRef}>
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
                  strokeDasharray={DASH.bulge}
                  strokeWidth={1}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="f100High"
                  type="monotone"
                  stroke={COLORS.fresnel}
                  strokeOpacity={0.5}
                  strokeDasharray={DASH.fresnel}
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="f100Low"
                  type="monotone"
                  stroke={COLORS.fresnel}
                  strokeOpacity={0.5}
                  strokeDasharray={DASH.fresnel}
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  dataKey="f60Low"
                  type="monotone"
                  stroke={COLORS.fresnel60}
                  strokeDasharray={DASH.fresnel60}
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
                {shownWorst && (
                  <ReferenceDot
                    x={shownWorst.d}
                    y={analysis.points[shownWorst.index].ground}
                    r={5}
                    fill={VERDICT_FILL[analysis.verdict]}
                    stroke="hsl(var(--background))"
                    strokeWidth={1.5}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
            <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[0.6875rem] text-muted-foreground">
              <LegendItem color={COLORS.ground} label={groundLabel} swatch="area" />
              <LegendItem color={COLORS.los} label={t('los_series_line')} />
              <LegendItem
                color={COLORS.fresnel}
                label={t('los_series_fresnel')}
                dash={DASH.fresnel}
              />
              <LegendItem
                color={COLORS.fresnel60}
                label={t('los_series_fresnel60')}
                dash={DASH.fresnel60}
              />
              <LegendItem color={COLORS.bulge} label={t('los_series_bulge')} dash={DASH.bulge} />
            </ul>
          </div>

          <p className="text-[0.6875rem] text-muted-foreground">{assumptionsText}</p>
          {sourceNotes.map((note) => (
            <p key={note} className="text-[0.6875rem] text-muted-foreground">
              {note}
            </p>
          ))}
        </>
      )}

      <p className="text-[0.6875rem] text-muted-foreground">{limitsText}</p>
      {share && (
        <ShareCardDialog
          open
          onClose={() => setShare(null)}
          title={t('share_dialog_title')}
          supportsHidePosition
          build={shareBuild}
        />
      )}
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
