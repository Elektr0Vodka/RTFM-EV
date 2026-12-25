import { useMemo, useState, useCallback, useEffect, lazy, Suspense } from 'react';
import { cn } from '@/lib/utils';
import { RepeaterPane, NotFetched, formatDuration } from './repeaterPaneShared';
import { NeighborSnrSparkline } from './NeighborSnrSparkline';
import { NeighborSignalDetailChart } from './NeighborSignalDetailChart';
import { buildNeighborsFromHistory } from './neighborsFallback';
import { isValidLocation, calculateDistance, formatDistance } from '../../utils/pathUtils';
import { useDistanceUnit } from '../../contexts/DistanceUnitContext';
import { useT } from '../../i18n';
import { api } from '../../api';
import type {
  Contact,
  RepeaterNeighborsResponse,
  RepeaterNeighborHistoryResponse,
  PaneState,
  NeighborInfo,
  RepeaterNodeInfoResponse,
} from '../../types';
import { handleRowKeyboardActivate } from '../../utils/a11y';
import {
  SortableTableHead,
  Table,
  TableBody,
  TableHeader,
  TableRow,
  TableScroll,
} from '../ui/table';

const NeighborsMiniMap = lazy(() =>
  import('../NeighborsMiniMap').then((m) => ({ default: m.NeighborsMiniMap }))
);

type SortField = 'name' | 'snr' | 'distance' | 'last_heard';
type SortDir = 'asc' | 'desc';

// Direction applied when a column is first selected. Name reads naturally A→Z
// and nearest-first/most-recent-first are the intuitive starting points; SNR
// leads with the strongest signal to preserve the previous default ordering.
const DEFAULT_DIR: Record<SortField, SortDir> = {
  name: 'asc',
  snr: 'desc',
  distance: 'asc',
  last_heard: 'asc',
};

function SortableHeader({
  label,
  field,
  sortField,
  sortDir,
  onSort,
  className,
}: {
  label: string;
  field: SortField;
  sortField: SortField;
  sortDir: SortDir;
  onSort: (field: SortField) => void;
  className?: string;
}) {
  const active = sortField === field;
  return (
    <SortableTableHead
      className={cn(
        'px-0 py-0 pb-1 font-medium hover:text-foreground transition-colors',
        className
      )}
      sort={active ? sortDir : null}
      onSort={() => onSort(field)}
    >
      {label} {active ? (sortDir === 'asc' ? '▲' : '▼') : ''}
    </SortableTableHead>
  );
}

export function NeighborsPane({
  data,
  state,
  onRefresh,
  disabled,
  repeaterContact,
  contacts,
  nodeInfo,
  nodeInfoState,
  repeaterName,
}: {
  data: RepeaterNeighborsResponse | null;
  state: PaneState;
  onRefresh: () => void;
  disabled?: boolean;
  repeaterContact: Contact | null;
  contacts: Contact[];
  nodeInfo: RepeaterNodeInfoResponse | null;
  nodeInfoState: PaneState;
  repeaterName: string | null;
}) {
  const t = useT();
  const { distanceUnit } = useDistanceUnit();

  const repeaterKey = repeaterContact?.public_key ?? null;
  const [history, setHistory] = useState<RepeaterNeighborHistoryResponse | null>(null);
  const [selectedNeighbor, setSelectedNeighbor] = useState<string | null>(null);

  // Load per-neighbor signal history alongside the neighbors data. Re-runs when
  // `data` changes so a fresh opportunistic snapshot is picked up after a refresh.
  useEffect(() => {
    if (!repeaterKey) return;
    let cancelled = false;
    api
      .repeaterNeighborHistory(repeaterKey)
      .then((h) => {
        if (!cancelled) setHistory(h);
      })
      .catch(() => {
        if (!cancelled) setHistory(null);
      });
    return () => {
      cancelled = true;
    };
  }, [repeaterKey, data]);

  const advertLat = repeaterContact?.lat ?? null;
  const advertLon = repeaterContact?.lon ?? null;

  const radioLat = useMemo(() => {
    const parsed = nodeInfo?.lat != null ? parseFloat(nodeInfo.lat) : null;
    return Number.isFinite(parsed) ? parsed : null;
  }, [nodeInfo?.lat]);

  const radioLon = useMemo(() => {
    const parsed = nodeInfo?.lon != null ? parseFloat(nodeInfo.lon) : null;
    return Number.isFinite(parsed) ? parsed : null;
  }, [nodeInfo?.lon]);

  // Set only while the hand-set location goes first (withManualLocation).
  const handSet = repeaterContact?.advert_lat !== undefined;
  const positionSource = useMemo(() => {
    if (handSet) return { lat: advertLat, lon: advertLon, source: 'manual' as const };
    if (isValidLocation(radioLat, radioLon)) {
      return { lat: radioLat, lon: radioLon, source: 'reported' as const };
    }
    if (isValidLocation(advertLat, advertLon)) {
      return { lat: advertLat, lon: advertLon, source: 'advert' as const };
    }
    return { lat: null, lon: null, source: null };
  }, [handSet, advertLat, advertLon, radioLat, radioLon]);

  const radioName = nodeInfo?.name || repeaterContact?.name || repeaterName;
  const hasValidRepeaterGps = positionSource.source !== null;
  const headerNote =
    positionSource.source === 'manual'
      ? t('repeater_neighbors_using_manual_position')
      : positionSource.source === 'reported'
        ? t('repeater_neighbors_using_reported_position')
        : positionSource.source === 'advert'
          ? t('repeater_neighbors_using_advert_position')
          : nodeInfoState.loading
            ? t('repeater_neighbors_waiting_position')
            : t('repeater_neighbors_no_position');

  const [sortField, setSortField] = useState<SortField>('snr');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const handleSort = useCallback(
    (field: SortField) => {
      if (sortField === field) {
        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortField(field);
        setSortDir(DEFAULT_DIR[field]);
      }
    },
    [sortField]
  );

  // Live radio queries frequently return no neighbours over RF even when the
  // repeater has a known neighbour set; the SNR history is already persisted, so
  // fall back to it once a live fetch has completed but returned nothing. This
  // keeps the list and mini-map populated instead of showing "none reported".
  const fallbackNeighbors = useMemo(
    () => (history ? buildNeighborsFromHistory(history, Math.floor(Date.now() / 1000)) : []),
    [history]
  );
  const usingStoredNeighbors =
    !!data && data.neighbors.length === 0 && fallbackNeighbors.length > 0;
  const effectiveNeighbors = useMemo(
    () => (usingStoredNeighbors ? fallbackNeighbors : (data?.neighbors ?? [])),
    [usingStoredNeighbors, fallbackNeighbors, data]
  );

  // Resolve contact data for each neighbor in a single pass - used for coords
  // (mini-map) and distances (table column + distance sort). The formatted
  // string drives display; the raw km drives numeric distance sorting.
  const { neighborsWithCoords, enriched, hasDistances } = useMemo(() => {
    if (effectiveNeighbors.length === 0) {
      return {
        neighborsWithCoords: [] as Array<NeighborInfo & { lat: number | null; lon: number | null }>,
        enriched: [] as Array<
          NeighborInfo & { distance: string | null; distanceKm: number | null }
        >,
        hasDistances: false,
      };
    }

    const withCoords: Array<NeighborInfo & { lat: number | null; lon: number | null }> = [];
    const list: Array<NeighborInfo & { distance: string | null; distanceKm: number | null }> = [];
    let anyDist = false;

    for (const n of effectiveNeighbors) {
      const contact = contacts.find((c) => c.public_key.startsWith(n.pubkey_prefix));
      const nLat = contact?.lat ?? null;
      const nLon = contact?.lon ?? null;
      // Stored-history neighbours carry no firmware name; fall back to the
      // matching contact so both the table and mini-map show a friendly label.
      const resolvedName = n.name ?? contact?.name ?? null;

      let dist: string | null = null;
      let distKm: number | null = null;
      if (hasValidRepeaterGps && isValidLocation(nLat, nLon)) {
        const km = calculateDistance(positionSource.lat, positionSource.lon, nLat, nLon);
        if (km != null) {
          distKm = km;
          dist = formatDistance(km, distanceUnit);
          anyDist = true;
        }
      }
      list.push({ ...n, name: resolvedName, distance: dist, distanceKm: distKm });

      if (isValidLocation(nLat, nLon)) {
        withCoords.push({ ...n, name: resolvedName, lat: nLat, lon: nLon });
      }
    }

    return {
      neighborsWithCoords: withCoords,
      enriched: list,
      hasDistances: anyDist,
    };
  }, [
    contacts,
    effectiveNeighbors,
    distanceUnit,
    hasValidRepeaterGps,
    positionSource.lat,
    positionSource.lon,
  ]);

  const sorted = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...enriched].sort((a, b) => {
      switch (sortField) {
        case 'name': {
          const an = (a.name || a.pubkey_prefix).toLowerCase();
          const bn = (b.name || b.pubkey_prefix).toLowerCase();
          return an.localeCompare(bn) * dir;
        }
        case 'distance': {
          // Neighbors without a known distance always sort last, regardless of direction.
          if (a.distanceKm == null && b.distanceKm == null) return 0;
          if (a.distanceKm == null) return 1;
          if (b.distanceKm == null) return -1;
          return (a.distanceKm - b.distanceKm) * dir;
        }
        case 'last_heard':
          return (a.last_heard_seconds - b.last_heard_seconds) * dir;
        case 'snr':
        default:
          return (a.snr - b.snr) * dir;
      }
    });
  }, [enriched, sortField, sortDir]);

  const historyByPrefix = useMemo(() => {
    const map = new Map<
      string,
      {
        repeater: { observed_at: number; snr: number }[];
        self: { observed_at: number; snr: number }[];
      }
    >();
    for (const entry of history?.neighbors ?? []) {
      map.set(entry.neighbor_pubkey, {
        repeater: entry.repeater_samples.map((s) => ({ observed_at: s.observed_at, snr: s.snr })),
        self: entry.self_samples.map((s) => ({ observed_at: s.observed_at, snr: s.snr })),
      });
    }
    return map;
  }, [history]);

  return (
    <RepeaterPane
      title={
        !data
          ? t('repeater_neighbors_title')
          : usingStoredNeighbors
            ? t('repeater_neighbors_title_count', { count: effectiveNeighbors.length })
            : data.reported_count != null && data.reported_count !== data.neighbors.length
              ? t('repeater_neighbors_title_partial', {
                  shown: data.neighbors.length,
                  total: data.reported_count,
                })
              : t('repeater_neighbors_title_count', {
                  count: data.reported_count ?? data.neighbors.length,
                })
      }
      headerNote={headerNote}
      state={state}
      onRefresh={onRefresh}
      disabled={disabled}
      className="flex min-h-0 flex-1 flex-col"
      contentClassName="flex min-h-0 flex-1 flex-col"
    >
      {!data ? (
        <NotFetched />
      ) : sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('repeater_neighbors_none_reported')}</p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {usingStoredNeighbors && (
            <p className="shrink-0 text-xs text-muted-foreground">
              {t('repeater_neighbors_from_stored')}
            </p>
          )}
          <TableScroll outerClassName="shrink-0">
            <Table className="w-full text-sm">
              <TableHeader>
                <TableRow className="text-left text-muted-foreground text-xs">
                  <SortableHeader
                    label={t('common_name')}
                    field="name"
                    sortField={sortField}
                    sortDir={sortDir}
                    onSort={handleSort}
                  />
                  <SortableHeader
                    label="SNR"
                    field="snr"
                    sortField={sortField}
                    sortDir={sortDir}
                    onSort={handleSort}
                    className="text-right"
                  />
                  <th className="pb-1 font-medium text-right">
                    {t('repeater_neighbors_trend_header')}
                  </th>
                  {hasDistances && (
                    <SortableHeader
                      label={t('repeater_dist_header')}
                      field="distance"
                      sortField={sortField}
                      sortDir={sortDir}
                      onSort={handleSort}
                      className="text-right"
                    />
                  )}
                  <SortableHeader
                    label={t('repeater_last_heard_header')}
                    field="last_heard"
                    sortField={sortField}
                    sortDir={sortDir}
                    onSort={handleSort}
                    className="text-right"
                  />
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((n, i) => {
                  const dist = n.distance;
                  const snrStr = n.snr >= 0 ? `+${n.snr.toFixed(1)}` : n.snr.toFixed(1);
                  const snrColor =
                    n.snr >= 6 ? 'text-success' : n.snr >= 0 ? 'text-warning' : 'text-destructive';
                  return (
                    <TableRow
                      key={i}
                      className="border-t border-border/50 cursor-pointer hover:bg-accent/40"
                      tabIndex={0}
                      onKeyDown={handleRowKeyboardActivate}
                      onClick={() =>
                        setSelectedNeighbor((cur) =>
                          cur === n.pubkey_prefix ? null : n.pubkey_prefix
                        )
                      }
                    >
                      <td className="py-1">
                        {n.name || n.pubkey_prefix}
                        {n.name && (
                          <span className="ml-1 text-muted-foreground font-mono text-tiny">
                            {n.pubkey_prefix.substring(0, 6)}
                          </span>
                        )}
                      </td>
                      {/* eslint-disable-next-line i18next/no-literal-string */}
                      <td className={cn('py-1 text-right font-mono', snrColor)}>{snrStr} dB</td>
                      <td className="py-1 text-right">
                        <div className="flex justify-end">
                          <NeighborSnrSparkline
                            samples={historyByPrefix.get(n.pubkey_prefix)?.repeater ?? []}
                            ariaLabel={t('repeater_neighbors_trend_header')}
                          />
                        </div>
                      </td>
                      {hasDistances && (
                        <td className="py-1 text-right text-muted-foreground font-mono">
                          {dist ?? '-'}
                        </td>
                      )}
                      <td className="py-1 text-right text-muted-foreground">
                        {t('repeater_time_ago', { duration: formatDuration(n.last_heard_seconds) })}
                      </td>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableScroll>
          {selectedNeighbor &&
            (() => {
              const h = historyByPrefix.get(selectedNeighbor);
              const nb = sorted.find((x) => x.pubkey_prefix === selectedNeighbor);
              // Several contacts can share the prefix; then no contact's events are shown.
              const matches = contacts.filter((c) => c.public_key.startsWith(selectedNeighbor));
              return (
                <NeighborSignalDetailChart
                  name={nb?.name || selectedNeighbor}
                  publicKeys={[
                    repeaterKey,
                    matches.length === 1 ? matches[0].public_key : undefined,
                  ].filter((key): key is string => !!key)}
                  repeaterSamples={h?.repeater ?? []}
                  selfSamples={h?.self ?? []}
                />
              );
            })()}
          {hasValidRepeaterGps && (neighborsWithCoords.length > 0 || hasValidRepeaterGps) ? (
            <Suspense
              fallback={
                <div className="flex min-h-48 flex-1 items-center justify-center text-xs text-muted-foreground">
                  {t('common_loading_map')}
                </div>
              }
            >
              <NeighborsMiniMap
                key={neighborsWithCoords.map((n) => n.pubkey_prefix).join(',')}
                neighbors={neighborsWithCoords}
                radioLat={positionSource.lat}
                radioLon={positionSource.lon}
                radioName={radioName}
              />
            </Suspense>
          ) : (
            <div className="rounded border border-border/70 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
              {t('repeater_neighbors_map_unavailable')}
            </div>
          )}
        </div>
      )}
    </RepeaterPane>
  );
}
