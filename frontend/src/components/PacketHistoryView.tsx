import { downloadBlob } from '../utils/download';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Download, History, Logs, RefreshCw, Search, X } from 'lucide-react';

import { RawPacketList } from './RawPacketList';
import { PacketSourceSelect } from './lanPackets/PacketSourceSelect';
import { useLanPacketList } from './lanPackets/useLanPacketList';
import type { PacketSource } from '../utils/lanPackets';
import { RawPacketInspectorDialog } from './RawPacketDetailModal';
import { PacketFilterModal } from './PacketFilterModal';
import { TimeRangeSelector } from './TimeRangeSelector';
import { Button } from './ui/button';
import { PageHeader, PageShell } from './ui/page';
import { usePacketFilters } from '../hooks/usePacketFilters';
import { usePacketHistory } from '../hooks/usePacketHistory';
import { ALL_TIME_RANGE, CUSTOM_RANGE_ID, resolveRange } from '../utils/timeRanges';
import { loadStoredTimeRange, saveStoredTimeRange } from '../utils/timeRangePreference';
import { formatDateTime } from '../utils/dateTimeFormat';
import { getRawPacketObservationKey } from '../utils/rawPacketIdentity';
import {
  PACKET_CSV_COLUMN_KEYS,
  buildPacketCsv,
  packetCsvFilename,
  type PacketCsvColumnKey,
} from '../utils/packetCsv';
import { buildPacketPcapng } from '../utils/packetPcapng';
import type { AppSettingsUpdate, Channel, Contact, RawPacket } from '../types';
import { useT } from '../i18n';
import { Select } from './ui/select';
import { Checkbox } from './ui/checkbox';

const WINDOW_KEY = 'rtfm-packet-history-window';
const DEFAULT_WINDOW_ID = '24h';
const LOADED_BACK = {
  day: 'numeric',
  month: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
} as const;
// "All time" is offered here (next to Custom) so search can reach the whole
// database, not just a rolling window.
const HISTORY_EXTRA_RANGES = [ALL_TIME_RANGE];

interface PacketHistoryViewProps {
  contacts: Contact[];
  channels: Channel[];
  /** Persisted history-view time-sort direction; defaults to oldest-first. */
  packetHistorySort?: 'oldest' | 'newest';
  /** Persisted 'Group repeats by content' toggle; defaults to off. */
  packetGroupByContent?: boolean;
  /** Persist a settings change (used for the sort direction and group toggle). */
  onSaveAppSettings?: (update: AppSettingsUpdate) => Promise<void> | void;
  /** The Packets page's tab strip; with it the header is the Packets page's. */
  tabs?: ReactNode;
  /** Whose packets show; without it only those of our own radio, and no choice. */
  source?: PacketSource;
  onSource?: (source: PacketSource) => void;
  /** Of the LAN observers only these; without it all of them. */
  observers?: string[];
  /** Another viewpoint than our own radio: no selection, export, copy or lookup. */
  viewOnly?: boolean;
}

export function PacketHistoryView({
  contacts,
  channels,
  packetHistorySort = 'oldest',
  packetGroupByContent = false,
  onSaveAppSettings,
  tabs,
  source = 'radio',
  onSource,
  observers,
  viewOnly = false,
}: PacketHistoryViewProps) {
  const t = useT();
  const filters = usePacketFilters({
    initialGroupByHash: packetGroupByContent,
    onGroupByHashChange: (value) => onSaveAppSettings?.({ packet_group_by_content: value }),
  });

  const [selectedPacket, setSelectedPacket] = useState<RawPacket | null>(null);
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  // Manual refresh: bumping this re-anchors presets to "now" and re-queries,
  // mirroring the Mesh Health refresh model (no live streaming, no pause).
  const [refreshKey, setRefreshKey] = useState(0);
  // Observation keys of packets checked for CSV and pcapng export.
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());

  // Persisted time-range selection (window id + custom range), per page.
  const stored = useMemo(() => loadStoredTimeRange(WINDOW_KEY, DEFAULT_WINDOW_ID), []);
  const [windowId, setWindowId] = useState(stored.id);
  const [customStart, setCustomStart] = useState(stored.customStart);
  const [customEnd, setCustomEnd] = useState(stored.customEnd);

  useEffect(() => {
    saveStoredTimeRange(WINDOW_KEY, { id: windowId, customStart, customEnd });
  }, [windowId, customStart, customEnd]);

  // Presets are rolling windows relative to "now" (re-anchored on refresh); a
  // custom range is a fixed historical window.
  const isLive = windowId !== CUSTOM_RANGE_ID;

  const range = useMemo(() => {
    const nowSec = Math.floor(Date.now() / 1000);
    const cs = customStart ? Math.floor(new Date(customStart).getTime() / 1000) : null;
    const ce = customEnd ? Math.floor(new Date(customEnd).getTime() / 1000) : null;
    return resolveRange(windowId, {
      nowSec,
      customStartSec: cs,
      customEndSec: ce,
      extras: HISTORY_EXTRA_RANGES,
    });
    // refreshKey re-anchors preset windows to the current time on manual refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowId, customStart, customEnd, refreshKey]);

  const enabled = range !== null;
  const startTs = range?.startTs ?? 0;
  const endTs = range?.endTs ?? 0;

  const { rows, loading, error, nextCursor, loadOlder } = usePacketHistory({
    startTs,
    endTs,
    filters,
    enabled: enabled && source !== 'lan',
    refreshToken: refreshKey,
  });
  const canExport = source !== 'lan' && !viewOnly;
  // Never part of `rows`: what is selected and exported comes from there alone.
  const lan = useLanPacketList({
    source: enabled ? source : 'radio',
    observers,
    ownPackets: viewOnly ? rows : undefined,
    filters,
    contacts,
    startTs,
    endTs,
    refreshToken: refreshKey,
  });
  const { rowsOf, groups: lanGroups } = lan;
  const lanRows = useMemo(() => rowsOf(lanGroups), [rowsOf, lanGroups]);
  const busy = loading || lan.loading;
  // Both lists come in pages, so one may reach further back than the other.
  const loadedBack =
    source === 'both' && (nextCursor !== null || lan.nextCursor !== null)
      ? { own: rows[0]?.timestamp, lan: lan.rows[0]?.received_at }
      : null;
  const loadOlderBoth = () => {
    const own = loadedBack?.own ?? 0;
    const theirs = loadedBack?.lan ?? 0;
    const lanOnly = nextCursor === null || (lan.nextCursor !== null && theirs > own);
    void (lanOnly ? lan.loadOlder() : loadOlder());
  };

  // Selection is over currently-visible rows; stale keys (from an earlier fetch)
  // simply match nothing here.
  const selectedPackets = useMemo(
    () => rows.filter((p) => selectedKeys.has(getRawPacketObservationKey(p))),
    [rows, selectedKeys]
  );
  const selectedCount = selectedPackets.length;
  const allSelected = rows.length > 0 && selectedCount === rows.length;

  const toggleSelect = useCallback((packet: RawPacket) => {
    const key = getRawPacketObservationKey(packet);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelectedKeys((prev) =>
      rows.length > 0 && prev.size >= rows.length
        ? new Set()
        : new Set(rows.map(getRawPacketObservationKey))
    );
  }, [rows]);

  const exportCsv = useCallback(() => {
    if (selectedPackets.length === 0) return;
    const headers = Object.fromEntries(
      PACKET_CSV_COLUMN_KEYS.map((k) => [k, t(`packet_csv_${k}`)])
    ) as Record<PacketCsvColumnKey, string>;
    const csv = buildPacketCsv(selectedPackets, headers, { channels, contacts });
    const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, packetCsvFilename(new Date()));
  }, [selectedPackets, channels, contacts, t]);

  const exportPcapng = useCallback(() => {
    if (selectedPackets.length === 0) return;
    const bytes = buildPacketPcapng(selectedPackets);
    const blob = new Blob([bytes], { type: 'application/vnd.tcpdump.pcap' });
    downloadBlob(blob, packetCsvFilename(new Date(), 'pcapng'));
  }, [selectedPackets]);

  const renderBody = () => {
    if (!enabled) {
      return (
        <div className="h-full overflow-y-auto p-5 text-center text-muted-foreground">
          {t('packet_history_pick_range')}
        </div>
      );
    }
    if (error) {
      return (
        <div className="h-full overflow-y-auto p-5 text-center text-destructive">
          {t('packet_history_error')}
        </div>
      );
    }
    if (busy && rows.length === 0 && lanRows.length === 0) {
      return (
        <div className="h-full overflow-y-auto p-5 text-center text-muted-foreground">
          {t('packet_history_loading')}
        </div>
      );
    }
    if (rows.length === 0 && lanRows.length === 0) {
      return (
        <div className="h-full overflow-y-auto p-5 text-center text-muted-foreground">
          {lan.error
            ? t('lan_pkt_load_failed', { error: lan.error })
            : t(source === 'lan' ? 'lan_pkt_empty' : 'packet_history_empty')}
        </div>
      );
    }
    return (
      <div data-slot="packet-area" className="flex min-h-0 flex-1 flex-col">
        <div
          data-slot="packet-list-head"
          className="touch-controls flex flex-wrap items-center justify-between gap-2 border-b border-border p-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <>
                <Button type="button" variant="outline" size="sm" onClick={toggleSelectAll}>
                  {allSelected ? t('packet_deselect_all') : t('packet_select_all')}
                </Button>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t('packet_selected_count', { count: selectedCount })}
                </span>
              </>
            )}
            {source !== 'radio' && (
              <span className="text-xs text-muted-foreground">{t('lan_pkt_no_export')}</span>
            )}
            {loadedBack?.own !== undefined && loadedBack.lan !== undefined && (
              <span className="text-xs text-muted-foreground" data-testid="lan-pkt-loaded-back">
                {t('lan_pkt_loaded_back', {
                  own: formatDateTime(loadedBack.own * 1000, LOADED_BACK),
                  lan: formatDateTime(loadedBack.lan * 1000, LOADED_BACK),
                })}
              </span>
            )}
            {lan.error && (
              <span className="text-xs text-destructive" role="alert">
                {t('lan_pkt_load_failed', { error: lan.error })}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {(nextCursor !== null || lan.nextCursor !== null) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={loadOlderBoth}
                disabled={busy}
              >
                {t('packet_history_load_older')}
              </Button>
            )}
            {canExport && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={exportCsv}
                  disabled={selectedCount === 0}
                >
                  <Download className="h-3.5 w-3.5" />
                  {t('packet_export_csv')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={exportPcapng}
                  disabled={selectedCount === 0}
                  title={t('packet_export_pcapng_title')}
                >
                  <Download className="h-3.5 w-3.5" />
                  {t('packet_export_pcapng')}
                </Button>
              </>
            )}
          </div>
        </div>
        <div className="min-h-0 min-w-0 flex-1">
          <RawPacketList
            packets={rows}
            extraRows={lanRows}
            channels={channels}
            contacts={contacts}
            onPacketClick={setSelectedPacket}
            selectable={!viewOnly}
            selectedKeys={selectedKeys}
            onToggleSelect={toggleSelect}
            autoScroll={autoScroll}
            newestFirst={packetHistorySort === 'newest'}
            groupByContent={filters.groupByHash || viewOnly}
            showScrollToEnds
            showDate
          />
        </div>
      </div>
    );
  };

  return (
    <PageShell>
      <PageHeader
        icon={tabs ? Logs : History}
        title={t(tabs ? 'nav_packets' : 'nav_packet_history')}
        tabs={tabs}
        titleAddon={
          <span
            className={
              isLive
                ? 'shrink-0 text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-status-connected/15 text-status-connected'
                : 'shrink-0 text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground'
            }
          >
            {isLive ? t('packet_history_live') : t('packet_history_historical')}
          </span>
        }
      >
        <div>
          <TimeRangeSelector
            value={windowId}
            onChange={setWindowId}
            extrasSpecial={HISTORY_EXTRA_RANGES}
            showCustom
            customStart={customStart}
            customEnd={customEnd}
            onCustomStartChange={setCustomStart}
            onCustomEndChange={setCustomEnd}
            onApplyCustom={() => {
              /* range recomputes from customStart/customEnd state */
            }}
          />
        </div>

        <div
          data-slot="filter-bar"
          className="touch-controls mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1"
        >
          {onSource && <PacketSourceSelect value={source} onChange={onSource} />}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={filters.searchQuery}
              onChange={(event) => filters.setSearchQuery(event.target.value)}
              placeholder={t('packet_search_placeholder')}
              aria-label={t('packet_search_aria')}
              className="w-48 rounded border border-input bg-background py-0.5 pl-7 pr-6 text-xs"
            />
            {filters.searchQuery !== '' && (
              <button
                type="button"
                onClick={() => filters.setSearchQuery('')}
                aria-label={t('packet_clear_search_aria')}
                className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <div className="relative">
            <input
              type="text"
              value={filters.hexFilter}
              onChange={(event) => filters.setHexFilter(event.target.value)}
              placeholder={t('packet_filter_hex_placeholder')}
              aria-label={t('packet_filter_hex_aria')}
              className="w-44 rounded border border-input bg-background px-2 py-0.5 pr-6 text-xs"
            />
            {filters.hexFilter !== '' && (
              <button
                type="button"
                onClick={() => filters.setHexFilter('')}
                aria-label={t('packet_clear_hex_filter_aria')}
                className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {filters.hexFilter.trim() !== '' && filters.hexInvalid && (
            <span className="text-tiny text-warning">{t('packet_hex_filter_invalid')}</span>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setFilterModalOpen(true)}
            aria-expanded={filterModalOpen}
          >
            {t('packet_filters_button')}
            {filters.activeFilterCount > 0 && (
              <span className="ml-1 rounded-full bg-primary px-1.5 text-micro font-semibold text-primary-foreground tabular-nums">
                {filters.activeFilterCount}
              </span>
            )}
          </Button>
          <Select
            fieldSize="xs"
            value={packetHistorySort}
            onChange={(event) =>
              onSaveAppSettings?.({
                packet_history_sort: event.target.value as 'oldest' | 'newest',
              })
            }
            aria-label={t('packet_sort_label')}
            className="ml-auto text-foreground w-auto"
          >
            <option value="oldest">{t('packet_sort_oldest')}</option>
            <option value="newest">{t('packet_sort_newest')}</option>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRefreshKey((k) => k + 1)}
            disabled={busy}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            {t('repeater_refresh')}
          </Button>
          <label className="flex items-center gap-1 text-xs text-foreground cursor-pointer">
            <Checkbox
              size="sm"
              checked={autoScroll}
              onChange={(event) => setAutoScroll(event.target.checked)}
            />
            {t('packet_autoscroll_label')}
          </label>
        </div>
      </PageHeader>

      {renderBody()}

      <RawPacketInspectorDialog
        open={selectedPacket !== null}
        onOpenChange={(isOpen) => !isOpen && setSelectedPacket(null)}
        channels={channels}
        contacts={contacts}
        viewOnly={viewOnly}
        source={
          selectedPacket
            ? { kind: 'packet', packet: selectedPacket }
            : { kind: 'loading', message: t('packet_loading_message') }
        }
        title={t('packet_details_title')}
        description={t('packet_details_description')}
      />

      {lan.dialog}

      <PacketFilterModal
        open={filterModalOpen}
        onOpenChange={setFilterModalOpen}
        enabledTypes={filters.enabledTypes}
        enabledHopWidths={filters.enabledHopWidths}
        allTypesEnabled={filters.allTypesEnabled}
        allHopWidthsEnabled={filters.allHopWidthsEnabled}
        groupByHash={filters.groupByHash}
        onToggleAll={filters.toggleAll}
        onToggleType={filters.toggleType}
        onOnlyType={filters.onlyType}
        onToggleAllHopWidths={filters.toggleAllHopWidths}
        onToggleHopWidth={filters.toggleHopWidth}
        onOnlyHopWidth={filters.onlyHopWidth}
        enabledSfs={filters.enabledSfs}
        allSfsEnabled={filters.allSfsEnabled}
        onToggleAllSfs={filters.toggleAllSfs}
        onToggleSf={filters.toggleSf}
        onOnlySf={filters.onlySf}
        enabledRoutes={filters.enabledRoutes}
        allRoutesEnabled={filters.allRoutesEnabled}
        onToggleAllRoutes={filters.toggleAllRoutes}
        onToggleRoute={filters.toggleRoute}
        onOnlyRoute={filters.onlyRoute}
        onGroupByHashChange={filters.setGroupByHash}
        policyOnly={filters.policyOnly}
        onPolicyOnlyChange={filters.setPolicyOnly}
        onReset={filters.reset}
        matchCount={rows.length + lanGroups.length}
        totalCount={rows.length + lanGroups.length}
      />
    </PageShell>
  );
}
