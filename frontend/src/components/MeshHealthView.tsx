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
 *  - LinkWalkView: Link walk, the observed links of one node, stepped through.
 *  - MeshClocksPanel: Clocks, how far each node's clock is from the server.
 *  - MeshTrendsPanel: Trends (the former Mesh Trends page), loaded on first open.
 *
 * The open tab is the conversation id (`tab`), so it is in the address
 * (#mesh-health/<tab>); bare #mesh-health opens the tab used last.
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ChevronsUp, RefreshCw, Share2 } from 'lucide-react';
import type { Channel, Contact, RadioConfig } from '../types';
import { useT } from '../i18n';
import { PageBody, PageHeader, PageShell } from './ui/page';
import { PageTabs, type PageTabItem } from './ui/tabs';
import { type TimeWindow } from './meshHealthShared';
import { TimeRangeSelector } from './TimeRangeSelector';
import { BASE_TIME_RANGES, type TimeRange } from '../utils/timeRanges';
import { loadStoredTimeRange, saveStoredTimeRange } from '../utils/timeRangePreference';
import type { AppSettingsUpdate } from '../types';
import { MeshAdvertsPanel } from './MeshAdvertsPanel';
import { MeshRequestsPanel } from './MeshRequestsPanel';
import { MeshClocksPanel } from './MeshClocksPanel';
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
import { LinkWalkView } from './linkWalk/LinkWalkView';
import { ViewpointMeshHealth } from './viewpoint/ViewpointMeshHealth';
import { useViewpoint } from '../stores/viewpointStore';
import { isMeshHealthTab, meshHealthRoute, type MeshHealthTab } from '../navigation/pageTabs';
import { Button } from './ui/button';

// The Trends tab carries its own charts; keep them out of the Mesh Health chunk.
const MeshTrendsPanel = lazy(() =>
  import('./MeshTrendsView').then((m) => ({ default: m.MeshTrendsPanel }))
);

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
    return v && isMeshHealthTab(v) ? v : 'adverts';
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
  /**
   * The conversation id: a tab id (Link walk also with a node, see
   * meshHealthRoute), or the page id for the tab used last.
   */
  tab?: string;
  /** Opens another conversation id of this page, and so changes the address. */
  onTab?: (tab: string) => void;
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
  tab,
  onTab,
}: Props) {
  const t = useT();
  const [selectedWindowId, setSelectedWindowId] = useState<string>(
    () => loadStoredTimeRange(MESH_HEALTH_WINDOW_KEY, DEFAULT_MESH_HEALTH_ID).id
  );
  const selectedWindow = useMemo(() => windowFromId(selectedWindowId), [selectedWindowId]);
  // A tab in the address wins. Otherwise a focus target belongs to the
  // Adverts panel; otherwise restore the last-used tab. Without `onTab` (a
  // test, an embed) the tab is local state.
  const [localTab, setLocalTab] = useState<string>(() => (focusKey ? 'adverts' : loadStoredTab()));
  const { tab: activeTab, walkNode } = meshHealthRoute(tab ?? '') ??
    meshHealthRoute(localTab) ?? { tab: 'adverts' as const, walkNode: null };
  const setActiveTab = useCallback(
    (next: string) => {
      setLocalTab(next);
      onTab?.(next);
    },
    [onTab]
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

  const tabs: PageTabItem<MeshHealthTab>[] = [
    { value: 'adverts', label: t('mesh_health_tab_adverts') },
    { value: 'requests', label: t('mesh_health_tab_requests') },
    { value: 'relay-reception', label: t('mesh_health_tab_relay_reception') },
    { value: 'prefix-collisions', label: t('mesh_health_tab_prefix_collisions') },
    { value: 'power-outage', label: t('mesh_health_tab_power_outage') },
    { value: 'spam-bots', label: t('mesh_health_tab_spam_bots') },
    { value: 'packet-types', label: t('mesh_health_tab_packet_types') },
    { value: 'trends', label: t('mesh_health_tab_trends') },
    { value: 'fuota', label: t('mesh_health_tab_fuota') },
    { value: 'loops', label: t('mesh_health_tab_loops') },
    { value: 'scope-audit', label: t('mesh_health_tab_scope_audit') },
    { value: 'route-watch', label: t('mesh_health_tab_route_watch') },
    { value: 'link-walk', label: t('mesh_health_tab_link_walk') },
    { value: 'clocks', label: t('mesh_health_tab_clocks') },
  ];

  // Share card 4 (mesh summary): on the tabs that have a time window. The
  // Spam & bots tab has its own card.
  const [summaryShareOpen, setSummaryShareOpen] = useState(false);
  const summaryBuild = useMeshSummaryBuild(
    { hours: selectedWindow.hours, label: selectedWindow.label },
    config?.name ?? ''
  );
  const { isOwn } = useViewpoint();
  const canShareSummary =
    isOwn &&
    activeTab !== 'trends' &&
    activeTab !== 'prefix-collisions' &&
    activeTab !== 'power-outage' &&
    activeTab !== 'spam-bots' &&
    activeTab !== 'route-watch' &&
    activeTab !== 'link-walk' &&
    activeTab !== 'clocks';

  // These tabs have their own time controls (or none), so the shared time-range
  // selector and its refresh note do not apply to them.
  const usesTimeWindow =
    isOwn &&
    activeTab !== 'trends' &&
    activeTab !== 'prefix-collisions' &&
    activeTab !== 'power-outage' &&
    activeTab !== 'route-watch' &&
    activeTab !== 'link-walk' &&
    activeTab !== 'clocks';

  return (
    <PageShell className="mesh-health">
      {/* Title and actions on one row, the tabs on their own row below. On a phone
          the tabs are one strip that scrolls sideways. */}
      <PageHeader
        icon={Activity}
        title={t('nav_mesh_health')}
        actions={
          <>
            {usesTimeWindow && (
              <span className="whitespace-nowrap text-micro text-muted-foreground hidden sm:inline">
                {t(
                  selectedWindow.autoRefresh
                    ? 'mesh_health_auto_refresh_label'
                    : 'mesh_health_manual_refresh_label'
                )}
              </span>
            )}
            {canShareSummary ? (
              <Button
                variant="ghost"
                size="2xs"
                type="button"
                onClick={() => setSummaryShareOpen(true)}
                title={t('share_summary_button_title')}
                className="flex gap-1.5 pointer-coarse:min-h-10 text-muted-foreground hover:text-foreground"
              >
                <Share2 className="h-3 w-3" aria-hidden="true" />
                {t('share_action')}
              </Button>
            ) : null}
            {/* Trends refreshes itself (live) or through its own range picker. */}
            {activeTab !== 'trends' && (
              <Button
                variant="ghost"
                size="2xs"
                onClick={() => setRefreshKey((k) => k + 1)}
                disabled={loading}
                className="flex gap-1.5 pointer-coarse:min-h-10 text-muted-foreground hover:text-foreground disabled:opacity-40"
              >
                <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                {t('repeater_refresh')}
              </Button>
            )}
          </>
        }
        tabs={
          <PageTabs
            value={activeTab}
            onValueChange={setActiveTab}
            items={tabs}
            aria-label={t('mesh_health_page_title')}
            data-testid="mesh-health-tabs"
          />
        }
      />

      {!isOwn ? (
        <ViewpointMeshHealth
          tab={activeTab}
          windowId={selectedWindowId}
          onWindow={setSelectedWindowId}
          refreshKey={refreshKey}
          onLoadingChange={handleLoadingChange}
          walkNode={walkNode}
          onWalk={(key) => setActiveTab(`link-walk/${key}`)}
          contacts={contacts}
          config={config}
        />
      ) : activeTab === 'trends' ? (
        <PageBody padded={false} scroll={false}>
          <Suspense
            fallback={
              <p className="p-4 text-sm text-muted-foreground">{t('common_loading_mesh_trends')}</p>
            }
          >
            <MeshTrendsPanel contacts={contacts} onOpenNode={onOpenNode} />
          </Suspense>
        </PageBody>
      ) : (
        <div className="relative min-h-0 flex-1">
          <PageBody ref={scrollRef} onScroll={handleScroll} className="h-full space-y-4">
            {/* Unified time-range selector (shared by the window-scoped tabs). The
              prefix-collisions tab is point-in-time, power-outage has its
              own heard-within selector and each watched route has its own
              window, and Clocks always reads the last 7 days, so it is hidden there. */}
            {usesTimeWindow && (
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
            {activeTab === 'link-walk' && (
              <LinkWalkView
                node={walkNode}
                onNode={(key) => setActiveTab(`link-walk/${key}`)}
                config={config}
                contacts={contacts}
                refreshKey={refreshKey}
                onLoadingChange={handleLoadingChange}
              />
            )}
            {activeTab === 'clocks' && (
              <MeshClocksPanel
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
          </PageBody>
          {showScrollTop && (
            <button
              type="button"
              onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
              title={t('mesh_health_scroll_top')}
              aria-label={t('mesh_health_scroll_top')}
              className="absolute bottom-4 right-4 rounded-full border border-border bg-card/90 p-2 text-muted-foreground shadow-xs backdrop-blur-sm transition-colors hover:bg-accent/60 hover:text-foreground"
            >
              <ChevronsUp className="h-4 w-4" />
            </button>
          )}
        </div>
      )}
      {summaryShareOpen && canShareSummary ? (
        <ShareCardDialog
          open
          onClose={() => setSummaryShareOpen(false)}
          title={t('share_dialog_title')}
          supportsHidePosition={false}
          build={summaryBuild}
        />
      ) : null}
    </PageShell>
  );
}
