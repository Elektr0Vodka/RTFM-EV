// Reach forecast map tool: the floating panel, the run and the map layer.
// Loaded lazily by MapView when the tool is switched on. Everything happens
// in this browser: DEM tiles are fetched, nothing is sent to the backend and
// nothing is ever transmitted over the radio.

import { useEffect, useMemo, useState, type RefObject } from 'react';
import type { Map as MlMap } from 'maplibre-gl';
import { ChevronDown, ChevronUp, Share2, X } from 'lucide-react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Select } from '../components/ui/select';
import { SegmentedControl } from '../components/ui/segmented';
import { useConfirm } from '../components/ui/confirm-dialog';
import { toast } from '../components/ui/sonner';
import { useLocale, useT } from '../i18n';
import { useDistanceUnit } from '../contexts/DistanceUnitContext';
import { formatNumber } from '../utils/localeFormat';
import { formatCoordinates, useCoordinateFormat } from '../utils/coordinateFormat';
import { useRadioPresetList, matchPreset } from '../hooks/useRadioPresetList';
import { formatLosDistance } from '../los/format';
import type { LatLon } from '../los/geometry';
import type { RadioConfig } from '../types';
import { ShareCardDialog } from '../share/ShareCardDialog';
import type { ReachCardInput } from '../share/cards/reachForecast';
import { useReachForecastShareBuild } from '../share/cards/useReachForecastShare';
import { buildingEntryLossDb } from './buildingEntry';
import { budgetDb, MAX_SF, MIN_SF, REACH_BANDS } from './linkBudget';
import {
  BAND_ALPHA,
  bandColorsFromSignal,
  nodesInReach,
  paintBands,
  reachStats,
  type DrawnBand,
} from './paint';
import {
  defaultInputs,
  deleteStudy,
  loadStudies,
  RADIUS_CHOICES_KM,
  saveStudy,
  type ReachInputs,
  type ReachSite,
  type ReachStudy,
} from './studies';
import { gridCorners } from './terrainGrid';
import { useReachForecast, type ReachRunState } from './useReachForecast';
import { MeasuredLinkLine, ReachCalibrationSection } from './calibration/ReachCalibrationSection';
import { useNoiseFloorOption, useReachCalibration } from './calibration/useReachCalibration';
import { useReachMapLayer, type ReachRaster } from './useReachMapLayer';
import { AHN_MAX_RADIUS_KM, AHN_RADIUS_CHOICES_KM, inNetherlandsBox } from './ahnGrid';
import { bandCategoriesFromLoss } from './compare';
import { ReachCompareSection } from './ReachCompareSection';
import { ReachExportSection, type ReachExportData } from './ReachExportSection';
import { ReachRooftop } from './ReachRooftop';
import type { SiteCover } from './siteCover';
import { bandLayers, useReachCompare } from './useReachCompare';

/** Room for the panel: on the right on a wide screen, over the top half on a phone. */
function discPadding(el: HTMLElement) {
  const w = el.clientWidth;
  const h = el.clientHeight;
  if (w <= 640) return { top: Math.round(h * 0.55) + 8, bottom: 16, left: 56, right: 16 };
  return { top: 32, bottom: 32, left: 72, right: Math.min(420, Math.round(w * 0.45)) };
}

export interface ReachNode {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export interface ReachForecastToolProps {
  mapRef: RefObject<MlMap | null>;
  config: RadioConfig | null | undefined;
  nodes: ReachNode[];
  signalColors: { bad: string; mid: string; good: string };
  /** MapView calls this when a node is clicked while the tool is on. */
  pickRef: RefObject<((site: ReachSite) => void) | null>;
  onClose: () => void;
  /** Inputs to start with (a share link, pasted parameters); else the defaults. */
  initialInputs?: ReachInputs | null;
}

const BAND_KEYS: Record<DrawnBand, string> = {
  good: 'reach_band_good',
  fair: 'reach_band_fair',
  weak: 'reach_band_weak',
};
const SITE_COVER_KEYS: Record<SiteCover, string> = {
  building: 'reach_site_indoors',
  trees: 'reach_site_trees',
  unchecked: 'reach_site_unchecked',
};
const SF_CHOICES = Array.from({ length: MAX_SF - MIN_SF + 1 }, (_, i) => MIN_SF + i);
const CR_CHOICES = [5, 6, 7, 8];
const MAX_NODE_ROWS = 15;

/** A number input that keeps what is typed and reports only valid values. */
function NumberField({
  id,
  label,
  value,
  onChange,
  min,
  max,
  step = 'any',
}: {
  id: string;
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number | 'any';
}) {
  const [draft, setDraft] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(String(value));
  }
  const n = Number(draft);
  const valid = draft.trim() !== '' && Number.isFinite(n) && n >= min && n <= max;
  return (
    <label htmlFor={id} className="flex flex-col gap-0.5 text-xs text-muted-foreground">
      <span>{label}</span>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        fieldSize="xs"
        min={min}
        max={max}
        step={step}
        value={draft}
        aria-invalid={!valid}
        onChange={(e) => {
          setDraft(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(v) && v >= min && v <= max) {
            setShown(v);
            onChange(v);
          }
        }}
      />
    </label>
  );
}

/** "52.1, 5.2" or "52.1 5.2" to a position. */
export function parseLatLon(text: string): LatLon | null {
  const parts = text
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);
  if (parts.length !== 2 || parts.some((v) => !Number.isFinite(v))) return null;
  const [lat, lon] = parts;
  if (Math.abs(lat) > 85 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

function useBlobUrl(rgba: Uint8ClampedArray | null, width: number, height: number): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!rgba || width === 0) {
      setUrl(null);
      return;
    }
    let cancelled = false;
    let made: string | null = null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
    canvas.toBlob((blob) => {
      if (cancelled || !blob) return;
      made = URL.createObjectURL(blob);
      setUrl(made);
    }, 'image/png');
    return () => {
      cancelled = true;
      // Give the map time to finish loading the previous image before it goes.
      if (made) {
        const old = made;
        setTimeout(() => URL.revokeObjectURL(old), 10_000);
      }
    };
  }, [rgba, width, height]);
  return url;
}

function statusLine(run: ReachRunState, t: ReturnType<typeof useT>, ahn: boolean): string | null {
  switch (run.phase) {
    case 'terrain':
      return t(ahn ? 'reach_status_ahn' : 'reach_status_terrain', {
        done: run.done,
        total: run.total,
      });
    case 'preview':
      return t('reach_status_preview', { pct: Math.round(run.fraction * 100) });
    case 'full':
      return t('reach_status_full', { pct: Math.round(run.fraction * 100) });
    case 'canceled':
      return t('reach_status_canceled');
    default:
      return null;
  }
}

export default function ReachForecastTool({
  mapRef,
  config,
  nodes,
  signalColors,
  pickRef,
  onClose,
  initialInputs,
}: ReachForecastToolProps) {
  const t = useT();
  const { locale } = useLocale();
  const confirm = useConfirm();
  const { distanceUnit } = useDistanceUnit();
  const coordinateFormat = useCoordinateFormat();
  const presets = useRadioPresetList();
  const [inputs, setInputs] = useState<ReachInputs>(() => initialInputs ?? defaultInputs(config));
  const [collapsed, setCollapsed] = useState(false);
  const [coordText, setCoordText] = useState('');
  const [nodeQuery, setNodeQuery] = useState('');
  const [studies, setStudies] = useState<ReachStudy[]>(() => loadStudies());
  const [studyName, setStudyName] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const set = <K extends keyof ReachInputs>(k: K, v: ReachInputs[K]) =>
    setInputs((cur) => ({ ...cur, [k]: v }));
  const setSite = (site: ReachSite) => setInputs((cur) => ({ ...cur, site }));
  /** A site set from the panel (not a map click): bring the disc into view. */
  const showDisc = (site: ReachSite | null, radiusKm: number) => {
    const map = mapRef.current;
    if (!map || !site) return;
    const dLat = radiusKm / 111.32;
    const dLon = dLat / Math.max(0.01, Math.cos((site.lat * Math.PI) / 180));
    map.fitBounds(
      [
        [site.lon - dLon, site.lat - dLat],
        [site.lon + dLon, site.lat + dLat],
      ],
      { padding: discPadding(map.getContainer()), duration: 0 }
    );
  };
  const setSiteAndShow = (site: ReachSite) => {
    setSite(site);
    showDisc(site, inputs.radiusKm);
  };
  /** New inputs as a whole (a study, pasted parameters): show their disc. */
  const applyInputs = (next: ReachInputs) => {
    setInputs(next);
    showDisc(next.site, next.radiusKm);
  };

  // Opened with inputs (a share link, "Reach forecast from here"): show the disc once.
  useEffect(() => {
    if (initialInputs?.site) showDisc(initialInputs.site, initialInputs.radiusKm);
    // Only on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Node clicks from MapView.
  useEffect(() => {
    const ref = pickRef as { current: ((site: ReachSite) => void) | null };
    ref.current = (site) => setInputs((cur) => ({ ...cur, site }));
    return () => {
      ref.current = null;
    };
  }, [pickRef]);

  const { result, run, timings, cancel, retry } = useReachForecast(inputs);
  // Thermal floor, or the measured noise floor when that option is on (calibration/).
  const noise = useNoiseFloorOption(inputs.sf, inputs.bwKhz);
  const sensitivity = noise.sensitivityDbm;
  const calibration = useReachCalibration({
    site: inputs.site,
    nodes,
    config,
    radiusKm: inputs.radiusKm,
  });
  const budget = budgetDb(inputs, sensitivity);
  const calibrationGrid = useMemo(
    () =>
      result && inputs.site
        ? {
            plan: result.plan,
            pathLoss: result.pathLoss,
            site: inputs.site,
            radiusM: result.params.radiusM,
          }
        : null,
    [result, inputs.site]
  );
  const colors = useMemo(() => bandColorsFromSignal(signalColors), [signalColors]);
  const rgba = useMemo(
    () => (result && Number.isFinite(budget) ? paintBands(result.pathLoss, budget, colors) : null),
    [result, budget, colors]
  );
  const compare = useReachCompare(colors, t);
  // A kept study, the difference or the best of: the map shows that instead.
  const shown = compare.shown;
  const shownPlan = shown ? shown.plan : (result?.plan ?? null);
  const url = useBlobUrl(shown ? shown.rgba : rgba, shownPlan?.width ?? 0, shownPlan?.height ?? 0);
  const raster: ReachRaster | null = useMemo(
    () => (shownPlan && url ? { url, corners: gridCorners(shownPlan) } : null),
    [shownPlan, url]
  );
  const stats = useMemo(
    () =>
      result && Number.isFinite(budget) ? reachStats(result.plan, result.pathLoss, budget) : null,
    [result, budget]
  );
  const inside = useMemo(
    () =>
      result && inputs.site && Number.isFinite(budget)
        ? nodesInReach(
            result.plan,
            result.pathLoss,
            budget,
            inputs.site,
            result.params.radiusM,
            nodes
          )
        : [],
    [result, budget, inputs.site, nodes]
  );

  useReachMapLayer(mapRef, {
    site: inputs.site,
    raster,
    opacity: 1,
    onPick: (p) => setSite(p),
  });

  const num = (v: number, digits = 0) =>
    formatNumber(locale, v, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
  const dist = (m: number) => formatLosDistance(m, distanceUnit, locale);
  const pct = (v: number) => `${num(v * 100)}%`;
  const preset = matchPreset(presets, {
    freq: inputs.freqMhz,
    bw: inputs.bwKhz,
    sf: inputs.sf,
    cr: inputs.cr,
  });
  const nodeMatches = useMemo(() => {
    const q = nodeQuery.trim().toLowerCase();
    if (!q) return [];
    return nodes.filter((n) => n.name.toLowerCase().includes(q)).slice(0, 6);
  }, [nodeQuery, nodes]);
  const bandCounts = useMemo(() => {
    const c: Record<DrawnBand, number> = { good: 0, fair: 0, weak: 0 };
    for (const n of inside) if (n.band !== 'out') c[n.band]++;
    return c;
  }, [inside]);
  const busy = run.phase === 'terrain' || run.phase === 'preview' || run.phase === 'full';
  const progress =
    run.phase === 'terrain'
      ? run.total > 0
        ? (run.done / run.total) * 0.3
        : 0
      : run.phase === 'preview'
        ? 0.3 + run.fraction * 0.2
        : run.phase === 'full'
          ? 0.5 + run.fraction * 0.5
          : 1;
  const sourceCredit = result?.source.credit ?? '';
  const siteText = inputs.site
    ? inputs.site.label
      ? `${inputs.site.label} (${formatCoordinates(inputs.site.lat, inputs.site.lon, coordinateFormat, 5)})`
      : formatCoordinates(inputs.site.lat, inputs.site.lon, coordinateFormat, 5)
    : null;

  const cardInput: ReachCardInput | null = useMemo(() => {
    if (!result || !rgba || !stats || !inputs.site) return null;
    const { plan } = result;
    return {
      rgba,
      width: plan.width,
      height: plan.height,
      corners: gridCorners(plan),
      siteFrac: { x: (plan.siteX - plan.x0) / plan.width, y: (plan.siteY - plan.y0) / plan.height },
      site: { lat: inputs.site.lat, lon: inputs.site.lon },
      siteLabel: inputs.site.label,
      siteCoords: formatCoordinates(inputs.site.lat, inputs.site.lon, coordinateFormat, 4),
      bands: REACH_BANDS.map(({ band, minDb }, i) => ({
        label: `${t(BAND_KEYS[band])} ${
          i === 0
            ? t('reach_range_from', { db: minDb })
            : t('reach_range_between', { from: minDb, to: REACH_BANDS[i - 1].minDb })
        }`,
        color: colors[band],
        alpha: BAND_ALPHA[band],
      })),
      settingsLine: t('reach_card_settings', {
        sf: inputs.sf,
        bw: num(inputs.bwKhz, 1),
        power: num(inputs.txPowerDbm, 1),
        tx: num(inputs.txHeightM, 1),
        rx: num(inputs.rxHeightM, 1),
      }),
      figures: [
        { value: pct(stats.reachable), label: t('reach_stat_reachable') },
        { value: dist(stats.farthestM), label: t('reach_stat_farthest') },
        { value: dist(inputs.radiusKm * 1000), label: t('reach_radius') },
        { value: `${num(sensitivity, 1)} dBm`, label: t('reach_sensitivity') },
      ],
      note: result.source.kind === 'ahn' ? t('reach_card_note_ahn') : t('reach_card_note'),
      terrainCredit: result.source.credit,
    };
    // num, pct and dist depend only on locale and unit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, rgba, stats, inputs, colors, coordinateFormat, t, locale, distanceUnit, sensitivity]);
  const shareBuild = useReachForecastShareBuild(cardInput);

  const status = statusLine(run, t, inputs.terrain === 'ahn');
  const ahnResult = result?.source.kind === 'ahn';
  const inNl = !!inputs.site && inNetherlandsBox(inputs.site);
  const radiusChoices: readonly number[] =
    inputs.terrain === 'ahn' ? AHN_RADIUS_CHOICES_KM : RADIUS_CHOICES_KM;

  /** What the map shows, for the GeoJSON / KML export. */
  const exportData = (): ReachExportData | null => {
    const settings: Record<string, string | number> = {
      site_lat: inputs.site ? Math.round(inputs.site.lat * 1e6) / 1e6 : '',
      site_lon: inputs.site ? Math.round(inputs.site.lon * 1e6) / 1e6 : '',
      radius_km: inputs.radiusKm,
      antenna_m: inputs.txHeightM,
      receiver_m: inputs.rxHeightM,
      freq_mhz: inputs.freqMhz,
      bw_khz: inputs.bwKhz,
      sf: inputs.sf,
      tx_power_dbm: inputs.txPowerDbm,
      sensitivity_dbm: Math.round(sensitivity * 10) / 10,
    };
    const meta = {
      title: t('reach_title'),
      note: ahnResult ? t('reach_disclaimer_ahn') : t('reach_disclaimer'),
      credit: result?.source.credit ?? '',
      settings,
    };
    if (shown) {
      return {
        plan: shown.plan,
        cats: shown.cats,
        layers: shown.layers,
        meta: { ...meta, note: t('reach_export_compare_note'), settings: {} },
      };
    }
    if (!result || !Number.isFinite(budget)) return null;
    return {
      plan: result.plan,
      cats: bandCategoriesFromLoss(result.pathLoss, budget),
      layers: bandLayers(colors, t),
      meta,
    };
  };
  const addToCompare =
    result && result.mode === 'full' && Number.isFinite(budget) && inputs.site
      ? () =>
          compare.add({
            id: `${Date.now().toString(36)}-${compare.entries.length}`,
            label: [
              inputs.site!.label ??
                formatCoordinates(inputs.site!.lat, inputs.site!.lon, coordinateFormat, 4),
              ahnResult ? t('reach_terrain_ahn_short') : t('reach_terrain_tiles_short'),
              t('reach_compare_antenna', { metres: num(inputs.txHeightM, 1) }),
            ].join(' · '),
            plan: result.plan,
            pathLoss: result.pathLoss,
            budgetDb: budget,
            sourceKind: ahnResult ? 'ahn' : 'tiles',
          })
      : null;

  return (
    <div
      className="pointer-events-auto absolute right-14 top-3 z-map-panel flex max-h-[calc(100%-1.5rem)] w-[min(24rem,calc(100%-7rem))] flex-col rounded-md border border-border bg-popover text-popover-foreground shadow-lg max-sm:max-h-[55%] max-sm:overflow-y-auto"
      data-testid="reach-map-panel"
      role="region"
      aria-label={t('reach_title')}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <span className="text-sm font-semibold">{t('reach_title')}</span>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={collapsed ? t('reach_expand') : t('reach_collapse')}
            title={collapsed ? t('reach_expand') : t('reach_collapse')}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((c) => !c)}
          >
            {collapsed ? (
              <ChevronDown size={16} aria-hidden />
            ) : (
              <ChevronUp size={16} aria-hidden />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('reach_close')}
            title={t('reach_close')}
            onClick={onClose}
          >
            <X size={16} aria-hidden />
          </Button>
        </div>
      </div>

      <div className="space-y-1.5 border-b border-border px-3 py-2" data-testid="reach-legend">
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {REACH_BANDS.map(({ band, minDb }, i) => (
            <li key={band} className="flex items-center gap-1.5">
              <span
                aria-hidden
                className="inline-block h-3 w-4 rounded-sm border border-border"
                style={{ backgroundColor: colors[band], opacity: Math.max(0.5, BAND_ALPHA[band]) }}
              />
              <span>
                {t(BAND_KEYS[band])}{' '}
                <span className="text-muted-foreground">
                  {i === 0
                    ? t('reach_range_from', { db: minDb })
                    : t('reach_range_between', { from: minDb, to: REACH_BANDS[i - 1].minDb })}
                </span>
              </span>
            </li>
          ))}
          <li className="text-muted-foreground">{t('reach_band_out')}</li>
        </ul>
        <p className="text-tiny text-muted-foreground">
          {Number.isFinite(sensitivity)
            ? t('reach_sensitivity_line', {
                dbm: num(sensitivity, 1),
                sf: inputs.sf,
                bw: num(inputs.bwKhz, 1),
              })
            : t('reach_sensitivity_unknown')}
        </p>
        <p className="text-tiny text-muted-foreground">
          {ahnResult ? t('reach_disclaimer_ahn') : t('reach_disclaimer')}
        </p>
        {sourceCredit && (
          <p className="text-tiny text-muted-foreground">
            {t('reach_terrain_credit', {
              source: sourceCredit,
              metres: num(result!.plan.metresPerPixel),
            })}
          </p>
        )}
      </div>

      <div className="space-y-1 px-3 pt-2" aria-live="polite">
        {!inputs.site && <p className="text-xs text-muted-foreground">{t('reach_hint')}</p>}
        {busy && (
          <div className="space-y-1">
            <div
              className="h-1.5 w-full overflow-hidden rounded bg-muted"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
              aria-label={t('reach_progress')}
            >
              <div
                className="h-full bg-primary"
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">{status}</span>
              <Button size="xs" variant="outline" onClick={cancel}>
                {t('common_cancel')}
              </Button>
            </div>
          </div>
        )}
        {run.phase === 'canceled' && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{status}</span>
            <Button size="xs" variant="outline" onClick={retry}>
              {t('reach_run_again')}
            </Button>
          </div>
        )}
        {run.phase === 'error' && (
          <div
            className="rounded-md border border-destructive/50 bg-destructive/10 p-2 text-xs text-destructive"
            role="alert"
          >
            <p>
              {run.kind === 'terrain'
                ? t('reach_error_terrain')
                : run.kind === 'ahn_load'
                  ? t('reach_error_ahn_load')
                  : run.kind === 'ahn_coverage'
                    ? t('reach_error_ahn_coverage')
                    : t('reach_error_other')}
            </p>
            <Button size="xs" variant="outline" className="mt-1" onClick={retry}>
              {t('reach_retry')}
            </Button>
          </div>
        )}
        {run.phase === 'done' && timings?.totalMs !== undefined && (
          <p className="text-tiny text-muted-foreground" data-testid="reach-timing">
            {ahnResult
              ? t('reach_status_done_ahn', {
                  seconds: num(timings.totalMs / 1000, 1),
                  requests: timings.tiles,
                  coverage: pct(timings.ahnCoverage ?? 0),
                })
              : t('reach_status_done', {
                  seconds: num(timings.totalMs / 1000, 1),
                  tiles: timings.tiles,
                  zoom: timings.zoom,
                })}
          </p>
        )}
        {result?.source.ahnSkipped && inputs.terrain !== 'ahn' && (
          <p className="text-tiny text-muted-foreground">{t('reach_ahn_note')}</p>
        )}
      </div>

      {!collapsed && (
        <div className="space-y-3 overflow-y-auto p-3 text-sm max-sm:overflow-visible">
          <section className="space-y-1.5" aria-label={t('reach_site')}>
            <h3 className="text-xs font-semibold">{t('reach_site')}</h3>
            <p className="text-xs" data-testid="reach-site-text">
              {siteText ?? t('reach_site_none')}
            </p>
            {result && (
              <p className="text-tiny text-muted-foreground">
                {t('reach_site_ground_from', {
                  metres: num(result.siteGroundM, 1),
                  source: ahnResult ? t('reach_ground_ahn') : t('reach_ground_tiles'),
                })}
              </p>
            )}
            {result?.siteCover && (
              <p className="text-tiny text-muted-foreground" data-testid="reach-site-cover">
                {t(SITE_COVER_KEYS[result.siteCover], {
                  entry: num(buildingEntryLossDb(result.params.freqMhz), 0),
                })}
              </p>
            )}
            {result?.siteCover === 'unchecked' && !busy && (
              <Button size="xs" variant="outline" onClick={retry}>
                {t('reach_retry')}
              </Button>
            )}
            <form
              className="flex gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                const p = parseLatLon(coordText);
                if (!p) {
                  toast.error(t('reach_coords_invalid'));
                  return;
                }
                setSiteAndShow(p);
              }}
            >
              <Input
                fieldSize="xs"
                value={coordText}
                onChange={(e) => setCoordText(e.target.value)}
                placeholder={t('reach_coords_placeholder')}
                aria-label={t('reach_coords_label')}
              />
              <Button type="submit" size="xs" variant="outline">
                {t('reach_coords_apply')}
              </Button>
            </form>
            <div className="flex gap-1">
              <Input
                fieldSize="xs"
                value={nodeQuery}
                onChange={(e) => setNodeQuery(e.target.value)}
                placeholder={t('reach_node_search')}
                aria-label={t('reach_node_search')}
              />
              {config && (config.lat !== 0 || config.lon !== 0) && (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    setSiteAndShow({ lat: config.lat, lon: config.lon, label: config.name })
                  }
                >
                  {t('reach_my_radio')}
                </Button>
              )}
            </div>
            {nodeMatches.length > 0 && (
              <ul className="space-y-0.5">
                {nodeMatches.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      className="w-full truncate rounded px-1 py-0.5 text-left text-xs hover:bg-accent"
                      onClick={() => {
                        setSiteAndShow({ lat: n.lat, lon: n.lon, label: n.name });
                        setNodeQuery('');
                      }}
                    >
                      {n.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-1" aria-label={t('reach_terrain')}>
            <h3 className="text-xs font-semibold">{t('reach_terrain')}</h3>
            <SegmentedControl
              aria-label={t('reach_terrain')}
              size="xs"
              value={inputs.terrain ?? 'tiles'}
              onValueChange={(v) =>
                setInputs((cur) => ({
                  ...cur,
                  terrain: v,
                  radiusKm: v === 'ahn' ? Math.min(AHN_MAX_RADIUS_KM, cur.radiusKm) : cur.radiusKm,
                }))
              }
              options={[
                { value: 'tiles', label: t('reach_terrain_tiles') },
                {
                  value: 'ahn',
                  label: t('reach_terrain_ahn'),
                  disabled: !inNl && inputs.terrain !== 'ahn',
                },
              ]}
              data-testid="reach-terrain"
            />
            <p className="text-tiny text-muted-foreground">
              {inputs.terrain === 'ahn'
                ? inputs.site && !inNl
                  ? t('reach_terrain_ahn_outside')
                  : t('reach_terrain_ahn_note')
                : t('reach_terrain_tiles_note')}
            </p>
          </section>

          <section className="grid grid-cols-2 gap-2" aria-label={t('reach_heights')}>
            <NumberField
              id="reach-tx-height"
              label={t('reach_tx_height')}
              value={inputs.txHeightM}
              min={0}
              max={1000}
              onChange={(v) => set('txHeightM', v)}
            />
            <NumberField
              id="reach-rx-height"
              label={t('reach_rx_height')}
              value={inputs.rxHeightM}
              min={0}
              max={1000}
              onChange={(v) => set('rxHeightM', v)}
            />
          </section>
          <ReachRooftop
            site={inputs.site}
            txHeightM={inputs.txHeightM}
            onHeight={(v) => set('txHeightM', v)}
          />

          <section className="space-y-2" aria-label={t('reach_radio')}>
            <h3 className="text-xs font-semibold">{t('reach_radio')}</h3>
            <label className="flex flex-col gap-0.5 text-xs text-muted-foreground">
              <span>{t('reach_preset')}</span>
              <Select
                fieldSize="xs"
                value={preset}
                onChange={(e) => {
                  const p = presets.find((x) => x.name === e.target.value);
                  if (p)
                    setInputs((cur) => ({
                      ...cur,
                      freqMhz: p.freq,
                      bwKhz: p.bw,
                      sf: p.sf,
                      cr: p.cr,
                    }));
                }}
              >
                <option value="custom">{t('settings_radio_preset_custom')}</option>
                {presets.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <NumberField
                id="reach-freq"
                label={t('reach_freq')}
                value={inputs.freqMhz}
                min={100}
                max={6000}
                onChange={(v) => set('freqMhz', v)}
              />
              <NumberField
                id="reach-bw"
                label={t('reach_bw')}
                value={inputs.bwKhz}
                min={7.8}
                max={500}
                onChange={(v) => set('bwKhz', v)}
              />
              <label className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                <span>{t('reach_sf')}</span>
                <Select
                  fieldSize="xs"
                  value={String(inputs.sf)}
                  onChange={(e) => set('sf', Number(e.target.value))}
                >
                  {SF_CHOICES.map((sf) => (
                    <option key={sf} value={sf}>
                      {sf}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                <span>{t('reach_cr')}</span>
                <Select
                  fieldSize="xs"
                  value={String(inputs.cr)}
                  onChange={(e) => set('cr', Number(e.target.value))}
                >
                  {CR_CHOICES.map((cr) => (
                    <option key={cr} value={cr}>
                      {`4/${cr}`}
                    </option>
                  ))}
                </Select>
              </label>
              <NumberField
                id="reach-power"
                label={t('reach_tx_power')}
                value={inputs.txPowerDbm}
                min={-10}
                max={40}
                onChange={(v) => set('txPowerDbm', v)}
              />
            </div>
            <p className="text-tiny text-muted-foreground">{t('reach_cr_note')}</p>
          </section>

          <section className="space-y-2" aria-label={t('reach_antennas')}>
            <h3 className="text-xs font-semibold">{t('reach_antennas')}</h3>
            <div className="grid grid-cols-2 gap-2">
              <NumberField
                id="reach-tx-gain"
                label={t('reach_tx_gain')}
                value={inputs.txGainDbi}
                min={-20}
                max={30}
                onChange={(v) => set('txGainDbi', v)}
              />
              <NumberField
                id="reach-tx-cable"
                label={t('reach_tx_cable')}
                value={inputs.txCableLossDb}
                min={0}
                max={30}
                onChange={(v) => set('txCableLossDb', v)}
              />
              <NumberField
                id="reach-rx-gain"
                label={t('reach_rx_gain')}
                value={inputs.rxGainDbi}
                min={-20}
                max={30}
                onChange={(v) => set('rxGainDbi', v)}
              />
              <NumberField
                id="reach-rx-cable"
                label={t('reach_rx_cable')}
                value={inputs.rxCableLossDb}
                min={0}
                max={30}
                onChange={(v) => set('rxCableLossDb', v)}
              />
            </div>
            <p className="text-tiny text-muted-foreground">{t('reach_gain_note')}</p>
          </section>

          <section className="space-y-1" aria-label={t('reach_radius')}>
            <h3 className="text-xs font-semibold">{t('reach_radius')}</h3>
            <SegmentedControl
              aria-label={t('reach_radius')}
              size="xs"
              value={String(inputs.radiusKm)}
              onValueChange={(v) => set('radiusKm', Number(v))}
              options={radiusChoices.map((km) => ({
                value: String(km),
                label: dist(km * 1000),
              }))}
            />
          </section>

          {stats && (
            <section
              className="space-y-1"
              aria-label={t('reach_results')}
              data-testid="reach-results"
            >
              <h3 className="text-xs font-semibold">{t('reach_results')}</h3>
              <p className="text-xs">
                {t('reach_stats_line', {
                  reachable: pct(stats.reachable),
                  farthest: dist(stats.farthestM),
                })}
              </p>
              <p className="text-tiny text-muted-foreground">
                {REACH_BANDS.map(
                  ({ band }) => `${t(BAND_KEYS[band])} ${pct(stats.share[band])}`
                ).join(' · ')}
                {result?.mode === 'preview' ? ` · ${t('reach_preview_note')}` : ''}
              </p>
            </section>
          )}

          {result && (
            <section className="space-y-1" aria-label={t('reach_nodes')} data-testid="reach-nodes">
              <h3 className="text-xs font-semibold">{t('reach_nodes')}</h3>
              <p className="text-xs text-muted-foreground">
                {REACH_BANDS.map(({ band }) => `${t(BAND_KEYS[band])} ${bandCounts[band]}`).join(
                  ' · '
                )}
                {` · ${t('reach_band_out')} ${inside.length - bandCounts.good - bandCounts.fair - bandCounts.weak}`}
              </p>
              {inside.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('reach_nodes_none')}</p>
              ) : (
                <ul className="space-y-0.5">
                  {inside.slice(0, MAX_NODE_ROWS).map((n) => (
                    <li key={n.id} className="text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span
                            aria-hidden
                            className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-border"
                            style={{
                              backgroundColor: n.band === 'out' ? 'transparent' : colors[n.band],
                            }}
                          />
                          <span className="truncate">{n.name}</span>
                        </span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">
                          {t('reach_node_row', {
                            distance: dist(n.distanceM),
                            margin: num(n.marginDb),
                          })}
                        </span>
                      </div>
                      <MeasuredLinkLine
                        link={calibration.byNode.get(n.id.toLowerCase())}
                        forecastDbm={n.marginDb + sensitivity}
                      />
                    </li>
                  ))}
                  {inside.length > MAX_NODE_ROWS && (
                    <li className="text-tiny text-muted-foreground">
                      {t('reach_nodes_more', { count: inside.length - MAX_NODE_ROWS })}
                    </li>
                  )}
                </ul>
              )}
              <p className="text-tiny text-muted-foreground">{t('reach_nodes_note')}</p>
            </section>
          )}

          {result && inputs.site && (
            <ReachCalibrationSection
              calibration={calibration}
              noise={noise}
              grid={calibrationGrid}
              power={inputs}
            />
          )}

          <ReachCompareSection compare={compare} onAdd={addToCompare} />

          <ReachExportSection
            inputs={inputs}
            exportData={exportData}
            canExport={shown ? true : !!result && result.mode === 'full'}
            onPaste={applyInputs}
          />

          <section className="space-y-1.5" aria-label={t('reach_studies')}>
            <h3 className="text-xs font-semibold">{t('reach_studies')}</h3>
            <form
              className="flex gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                const next = saveStudy(studyName, inputs);
                if (!next) {
                  toast.error(t('reach_study_save_failed'));
                  return;
                }
                setStudies(next);
                setStudyName('');
                toast.success(t('reach_study_saved'));
              }}
            >
              <Input
                fieldSize="xs"
                value={studyName}
                onChange={(e) => setStudyName(e.target.value)}
                placeholder={t('reach_study_name')}
                aria-label={t('reach_study_name')}
              />
              <Button type="submit" size="xs" variant="outline" disabled={!studyName.trim()}>
                {t('common_save')}
              </Button>
            </form>
            {studies.length === 0 ? (
              <p className="text-tiny text-muted-foreground">{t('reach_studies_none')}</p>
            ) : (
              <ul className="space-y-0.5">
                {studies.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-1 text-xs">
                    <span className="truncate">{s.name}</span>
                    <span className="flex shrink-0 gap-1">
                      <Button size="xs" variant="ghost" onClick={() => applyInputs(s.inputs)}>
                        {t('reach_study_load')}
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={async () => {
                          const ok = await confirm({
                            description: t('reach_study_delete_confirm', { name: s.name }),
                            confirmLabel: t('common_delete'),
                            destructive: true,
                          });
                          if (ok) setStudies(deleteStudy(s.id));
                        }}
                      >
                        {t('common_delete')}
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-tiny text-muted-foreground">{t('reach_studies_note')}</p>
          </section>

          <Button
            size="sm"
            variant="outline"
            className="w-full"
            disabled={!cardInput || result?.mode !== 'full'}
            onClick={() => setShareOpen(true)}
          >
            <Share2 size={14} aria-hidden className="mr-1.5" />
            {t('reach_share')}
          </Button>
        </div>
      )}
      {shareOpen && cardInput && (
        <ShareCardDialog
          open
          onClose={() => setShareOpen(false)}
          title={t('share_dialog_title')}
          supportsHidePosition
          build={shareBuild}
        />
      )}
    </div>
  );
}
