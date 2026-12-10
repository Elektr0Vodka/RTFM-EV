/**
 * MeshHealthView.tsx
 *
 * Mesh Health page shell. Owns the page header, the Adverts/Requests pill, the
 * shared time-window selector, and the refresh control, and renders the active
 * panel:
 *  - MeshAdvertsPanel: advert-frequency health (the original page).
 *  - MeshRequestsPanel: single-node REQUEST/RESPONSE traffic view.
 *  - MeshPowerOutagePanel: which nodes stay online in a power outage. Also gets
 *    a floating go-to-top button over the scroll area, since its table is long.
 *  - MeshFilterStatsPanel: spam, malformed, duplicate and bot statistics.
 *  - MeshPacketTypesPanel: received packets over time by payload type, route
 *    and path hash size.
 *  - MeshLoopsPanel: Loop finder, stored paths that pass the same relay twice.
 *  - MeshScopeAuditPanel: Scope audit, declared regions per repeater versus regions heard.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ChevronsUp, RefreshCw, Share2 } from 'lucide-react';
import type { Channel, Contact, RadioConfig } from '../types';
import { useT } from '../i18n';
import { type TimeWindow } from './meshHealthShared';
import { TimeRangeSelector } from './TimeRangeSelector';
import { BASE_TIME_RANGES, type TimeRange } from '../utils/timeRanges';
import { loadStoredTimeRange, saveStoredTimeRange } from '../utils/timeRangePreference';
import type { AppSettingsUpdate } from '../types';
import { MeshAdvertsPanel } from './MeshAdvertsPanel';
import { MeshRequestsPanel } from './MeshRequestsPanel';
import { MeshPrefixCollisionsPanel } from './MeshPrefixCollisionsPanel';
import { MeshRelayReceptionPanel } from './MeshRelayReceptionPanel';
import { MeshPowerOutagePanel } from './MeshPowerOutagePanel';
import { MeshFilterStatsPanel } from './MeshFilterStatsPanel';
import { MeshPacketTypesPanel } from './MeshPacketTypesPanel';
import { MeshFuotaPanel } from './MeshFuotaPanel';
import { MeshLoopsPanel } from './MeshLoopsPanel';
import { MeshScopeAuditPanel } from './MeshScopeAuditPanel';
import { RouteWatchPanel } from './routeWatch/RouteWatchPanel';
import { ShareCardDialog } from '../share/ShareCardDialog';
import { useMeshSummaryBuild } from '../share/cards/useMeshSummaryShare';

type MeshHealthTab =
  | 'adverts'
  | 'requests'
  | 'relay-reception'
  | 'prefix-collisions'
  | 'power-outage'
  | 'spam-bots'
  | 'packet-types'
  | 'fuota'
  | 'loops'
  | 'scope-audit'
  | 'route-watch';

// Mesh Health keeps 30m as a shorter extra and adopts the shared base set. The
// panels fetch now-relative ranges from selectedWindow.hours, so a From/To
// custom range is not offered here (showCustom disabled). 30m/1h auto-refresh.
const MESH_HEALTH_EXTRAS_BEFORE: TimeRange[] = [
  { id: '30m', labelKey: 'time_range_30m', seconds: 30 * 60 },
];
const MESH_HEALTH_RANGES: TimeRange[] = [...MESH_HEALTH_EXTRAS_BEFORE, ...BASE_TIME_RANGES];
const AUTO_REFRESH_IDS = new Set(['30m', '1h']);
const DEFAULT_MESH_HEALTH_ID = '30m';
const MESH_HEALTH_WINDOW_KEY = 'rtfm-meshhealth-window';
const MESH_HEALTH_TAB_KEY = 'rtfm-meshhealth-tab';
/** Scroll distance (px) after which the go-to-top button appears. */
const SCROLL_TOP_THRESHOLD = 300;

// Persist the Adverts/Requests sub-tab so a page refresh stays on the same panel
// instead of snapping back to Adverts.
function loadStoredTab(): MeshHealthTab {
  try {
    const v = localStorage.getItem(MESH_HEALTH_TAB_KEY);
    if (
      v === 'requests' ||
      v === 'relay-reception' ||
      v === 'prefix-collisions' ||
      v === 'power-outage' ||
      v === 'spam-bots' ||
      v === 'packet-types' ||
      v === 'fuota' ||
      v === 'loops' ||
      v === 'scope-audit' ||
      v === 'route-watch'
    )
      return v;
    return 'adverts';
  } catch {
    return 'adverts';
  }
}

// Build the shared TimeWindow shape (consumed by the panels) from a range id.
function windowFromId(id: string): TimeWindow {
  const r = MESH_HEALTH_RANGES.find((x) => x.id === id) ?? MESH_HEALTH_RANGES[0];
  return {
    key: r.id,
    label: r.id,
    hours: (r.seconds ?? 0) / 3600,
    autoRefresh: AUTO_REFRESH_IDS.has(r.id),
  };
}

interface Props {
  config: RadioConfig | null;
  /** All known contacts (the Power Outage tab classifies them by name). */
  contacts?: Contact[];
  /** Channels, so the Loops tab's packet inspector can decrypt channel messages. */
  channels?: Channel[];
  onNavigateToMap?: (focusKey?: string) => void;
  /** Opens a node's detail page (contact conversation) by public key. */
  onOpenNode?: (publicKey: string, name: string | null) => void;
  /** Public key to scroll to and highlight when the Adverts view loads */
  focusKey?: string;
  /** Server-persisted page size for the Adverts contacts table; 0 = show all. */
  pageSize?: number;
  onSaveAppSettings?: (update: AppSettingsUpdate) => Promise<void> | void;
}

export function MeshHealthView({
  config,
  contacts = [],
  channels = [],
  onNavigateToMap,
  onOpenNode,
  focusKey,
  pageSize = 50,
  onSaveAppSettings,
}: Props) {
  const t = useT();
  const [selectedWindowId, setSelectedWindowId] = useState<string>(
    () => loadStoredTimeRange(MESH_HEALTH_WINDOW_KEY, DEFAULT_MESH_HEALTH_ID).id
  );
  const selectedWindow = useMemo(() => windowFromId(selectedWindowId), [selectedWindowId]);
  // A focus target always belongs to the Adverts panel, so honor it over the
  // stored tab; otherwise restore the last-used tab.
  const [activeTab, setActiveTab] = useState<MeshHealthTab>(() =>
    focusKey ? 'adverts' : loadStoredTab()
  );
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    saveStoredTimeRange(MESH_HEALTH_WINDOW_KEY, {
      id: selectedWindowId,
      customStart: '',
      customEnd: '',
    });
  }, [selectedWindowId]);

  useEffect(() => {
    try {
      localStorage.setItem(MESH_HEALTH_TAB_KEY, activeTab);
    } catch {
      /* ignore unavailable storage */
    }
  }, [activeTab]);

  // Scroll the tab strip sideways so the active tab is never off screen.
  const tabStripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = tabStripRef.current;
    const tab = strip?.querySelector<HTMLElement>('[data-active]');
    if (!strip || !tab) return;
    const margin = 24; // leaves a bit of the neighbouring tab in view
    if (tab.offsetLeft - margin < strip.scrollLeft) {
      strip.scrollLeft = tab.offsetLeft - margin;
    } else if (tab.offsetLeft + tab.offsetWidth + margin > strip.scrollLeft + strip.clientWidth) {
      strip.scrollLeft = tab.offsetLeft + tab.offsetWidth + margin - strip.clientWidth;
    }
  }, [activeTab]);
  const [loading, setLoading] = useState(false);

  // Panels report their own loading so the shared refresh spinner reflects it.
  const handleLoadingChange = useCallback((l: boolean) => setLoading(l), []);

  // Go-to-top button for the Power Outage tab: shown once the scroll area has
  // moved past the threshold.
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrolledDown, setScrolledDown] = useState(false);
  const showScrollTop = activeTab === 'power-outage' && scrolledDown;
  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (el) setScrolledDown(el.scrollTop > SCROLL_TOP_THRESHOLD);
  }, []);

  const tabs: { key: MeshHealthTab; label: string }[] = [
    { key: 'adverts', label: t('mesh_health_tab_adverts') },
    { key: 'requests', label: t('mesh_health_tab_requests') },
    { key: 'relay-reception', label: t('mesh_health_tab_relay_reception') },
    { key: 'prefix-collisions', label: t('mesh_health_tab_prefix_collisions') },
    { key: 'power-outage', label: t('mesh_health_tab_power_outage') },
    { key: 'spam-bots', label: t('mesh_health_tab_spam_bots') },
    { key: 'packet-types', label: t('mesh_health_tab_packet_types') },
    { key: 'fuota', label: t('mesh_health_tab_fuota') },
    { key: 'loops', label: t('mesh_health_tab_loops') },
    { key: 'scope-audit', label: t('mesh_health_tab_scope_audit') },
    { key: 'route-watch', label: t('mesh_health_tab_route_watch') },
  ];

  // Share card 4 (mesh summary): on the tabs that have a time window. The
  // Spam & bots tab has its own card.
  const [summaryShareOpen, setSummaryShareOpen] = useState(false);
  const summaryBuild = useMeshSummaryBuild(
    { hours: selectedWindow.hours, label: selectedWindow.label },
    config?.name ?? ''
  );
  const canShareSummary =
    activeTab !== 'prefix-collisions' &&
    activeTab !== 'power-outage' &&
    activeTab !== 'spam-bots' &&
    activeTab !== 'route-watch';

  return (
    <div className="flex h-full flex-col overflow-hidden mesh-health">
      {/* Page header: title and actions on one row, the tabs on their own row below.
          On a phone the tabs are one strip that scrolls sideways. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-muted-foreground" />
          <h2 className="whitespace-nowrap font-semibold text-base">
            {t('mesh_health_page_title')}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          {selectedWindow.autoRefresh ? (
            <span className="whitespace-nowrap text-[10px] text-muted-foreground hidden sm:inline">
              {t('mesh_health_auto_refresh_label')}
            </span>
          ) : (
            <span className="whitespace-nowrap text-[10px] text-muted-foreground hidden sm:inline">
              {t('mesh_health_manual_refresh_label')}
            </span>
          )}
          {canShareSummary ? (
            <button
              type="button"
              onClick={() => setSummaryShareOpen(true)}
              title={t('share_summary_button_title')}
              className="flex items-center gap-1.5 rounded px-2 py-1 pointer-coarse:min-h-10 text-xs text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
            >
              <Share2 className="h-3 w-3" aria-hidden="true" />
              {t('share_action')}
            </button>
          ) : null}
          <button
            onClick={() => setRefreshKey((k) => k + 1)}
            disabled={loading}
            className="flex items-center gap-1.5 rounded px-2 py-1 pointer-coarse:min-h-10 text-xs text-muted-foreground hover:bg-accent hover:text-foreground transition-colors disabled:opacity-40"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            {t('repeater_refresh')}
          </button>
        </div>
        {/* Adverts / Requests pill */}
        <div className="w-full">
          <div
            ref={tabStripRef}
            data-testid="mesh-health-tabs"
            className="relative flex gap-1 overflow-x-auto rounded-md bg-muted p-0.5 md:w-fit md:flex-wrap md:overflow-x-visible"
          >
            {tabs.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                data-active={activeTab === tab.key || undefined}
                className={`shrink-0 whitespace-nowrap rounded px-2.5 py-1 pointer-coarse:min-h-10 pointer-coarse:px-3 text-xs font-medium transition-colors ${
                  activeTab === tab.key
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <div ref={scrollRef} onScroll={handleScroll} className="h-full overflow-y-auto">
          <div className="space-y-4 p-4">
            {/* Unified time-range selector (shared by the window-scoped tabs). The
              prefix-collisions tab is point-in-time, power-outage has its
              own heard-within selector and each watched route has its own
              window, so it is hidden there. */}
            {activeTab !== 'prefix-collisions' &&
              activeTab !== 'power-outage' &&
              activeTab !== 'route-watch' && (
                <TimeRangeSelector
                  value={selectedWindowId}
                  onChange={setSelectedWindowId}
                  extrasBefore={MESH_HEALTH_EXTRAS_BEFORE}
                  showCustom={false}
                  customStart=""
                  customEnd=""
                  onCustomStartChange={() => {}}
                  onCustomEndChange={() => {}}
                  onApplyCustom={() => {}}
                />
              )}

            {activeTab === 'adverts' && (
              <MeshAdvertsPanel
                config={config}
                selectedWindow={selectedWindow}
                refreshKey={refreshKey}
                onNavigateToMap={onNavigateToMap}
                onOpenNode={onOpenNode}
                focusKey={focusKey}
                onLoadingChange={handleLoadingChange}
                pageSize={pageSize}
                onSaveAppSettings={onSaveAppSettings}
              />
            )}
            {activeTab === 'requests' && (
              <MeshRequestsPanel
                selectedWindow={selectedWindow}
                refreshKey={refreshKey}
                onLoadingChange={handleLoadingChange}
              />
            )}
            {activeTab === 'relay-reception' && (
              <MeshRelayReceptionPanel
                selectedWindow={selectedWindow}
                refreshKey={refreshKey}
                onLoadingChange={handleLoadingChange}
                onOpenNode={onOpenNode}
              />
            )}
            {activeTab === 'prefix-collisions' && (
              <MeshPrefixCollisionsPanel
                refreshKey={refreshKey}
                onLoadingChange={handleLoadingChange}
                onOpenNode={onOpenNode}
              />
            )}
            {activeTab === 'power-outage' && (
              <MeshPowerOutagePanel
                contacts={contacts}
                refreshKey={refreshKey}
                onLoadingChange={handleLoadingChange}
                onOpenNode={onOpenNode}
                onNavigateToMap={onNavigateToMap}
                pageSize={pageSize}
                onSaveAppSettings={onSaveAppSettings}
              />
            )}
            {activeTab === 'spam-bots' && (
              <MeshFilterStatsPanel
                selectedWindow={selectedWindow}
                refreshKey={refreshKey}
                onLoadingChange={handleLoadingChange}
                contacts={contacts}
                onOpenNode={onOpenNode}
                onNavigateToMap={onNavigateToMap}
                pageSize={pageSize}
                onSaveAppSettings={onSaveAppSettings}
              />
            )}
            {activeTab === 'packet-types' && (
              <MeshPacketTypesPanel
                selectedWindow={selectedWindow}
                refreshKey={refreshKey}
                onLoadingChange={handleLoadingChange}
              />
            )}
            {activeTab === 'fuota' && (
              <MeshFuotaPanel
                selectedWindow={selectedWindow}
                refreshKey={refreshKey}
                onLoadingChange={handleLoadingChange}
                contacts={contacts}
                onOpenNode={onOpenNode}
              />
            )}
            {activeTab === 'loops' && (
              <MeshLoopsPanel
                selectedWindow={selectedWindow}
                refreshKey={refreshKey}
                onLoadingChange={handleLoadingChange}
                onOpenNode={onOpenNode}
                channels={channels}
              />
            )}
            {activeTab === 'route-watch' && (
              <RouteWatchPanel
                contacts={contacts}
                channels={channels}
                refreshKey={refreshKey}
                onLoadingChange={handleLoadingChange}
                onOpenNode={onOpenNode}
              />
            )}
            {activeTab === 'scope-audit' && (
              <MeshScopeAuditPanel
                selectedWindow={selectedWindow}
                refreshKey={refreshKey}
                onLoadingChange={handleLoadingChange}
                onOpenNode={onOpenNode}
              />
            )}
          </div>
        </div>
        {showScrollTop && (
          <button
            type="button"
            onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
            title={t('mesh_health_scroll_top')}
            aria-label={t('mesh_health_scroll_top')}
            className="absolute bottom-4 right-4 rounded-full border border-border bg-card/90 p-2 text-muted-foreground shadow-xs backdrop-blur-sm transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronsUp className="h-4 w-4" />
          </button>
        )}
      </div>
      {summaryShareOpen && canShareSummary ? (
        <ShareCardDialog
          open
          onClose={() => setSummaryShareOpen(false)}
          title={t('share_dialog_title')}
          supportsHidePosition={false}
          build={summaryBuild}
        />
      ) : null}
    </div>
  );
}
