/**
 * One dashboard: a grid of cards with a view mode and an edit mode. The built-in
 * My Node dashboard shows its default document until it is edited, and can be reset.
 * Local only: loading and saving go to /api/dashboards, nothing is sent over RF.
 */
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Check,
  Gauge,
  LayoutDashboard,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { GridLayout, useContainerWidth, type Layout, type LayoutItem } from 'react-grid-layout';
import { verticalCompactor } from 'react-grid-layout/core';
import 'react-grid-layout/css/styles.css';
import './dashboards.css';
import { ApiError, api } from '../../api';
import { useT } from '../../i18n';
import { useConfirm } from '../ui/confirm-dialog';
import { notifyDashboardsChanged } from '../../lib/dashboards/events';
import {
  applyGridLayout,
  collapseHidden,
  compactCards,
  fitHeights,
  moveCard,
  moveInStack,
  placeNewCard,
  resizeCard,
  rowsFor,
  stackOrder,
  tabletLayout,
  toGridLayout,
  type MoveDirection,
} from '../../lib/dashboards/layout';
import {
  DASHBOARD_NAME_MAX,
  buildExport,
  downloadExport,
  emptyDoc,
  encodeTextCode,
} from '../../lib/dashboards/shareFormat';
import {
  DASHBOARD_RANGE_EXTRAS,
  rangeToStored,
  storedToRange,
  toLocalInput,
} from '../../lib/dashboards/timeRange';
import { loadStoredTimeRange, saveStoredTimeRange } from '../../utils/timeRangePreference';
import type {
  Contact,
  Dashboard,
  DashboardCard,
  DashboardDoc,
  DashboardTimeRange,
  RadioStatFilter,
} from '../../types';
import { CUSTOM_RANGE_ID } from '../../utils/timeRanges';
import { TimeRangeSelector } from '../TimeRangeSelector';
import { RadioStatPicker } from '../mynode/RadioStatPicker';
import { relTime } from '../mynode/parts';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { PageBody, PageHeader, PageShell } from '../ui/page';
import { toast } from '../ui/sonner';
import { CARD_DRAG_HANDLE, CardFrame } from './CardFrame';
import { MarksOverrideContext } from '../charts/marksContext';
import { cardMarks } from './cardTypes';
import { CardCatalogDialog } from './CardCatalogDialog';
import { exportCardConfig, getCardDefinition } from './cardRegistry';
import { cardUsesRadioFilter, type CardDefinition } from './cardTypes';
import { useRadioList } from './cards/mynode/data/queries';
import { MY_NODE_DEFAULT_RANGE, myNodeDefaultDoc } from './cards/mynode/defaultDoc';
import { DashboardContext, type DashboardContextValue } from './data/dashboardContext';
import { refetchAllSharedQueries } from './data/sharedQuery';
import { CardSettingsDialog } from './CardSettingsDialog';
import { DashboardNameDialog } from './DashboardNameDialog';
import { ShareCodeDialog } from './ShareCodeDialog';
import { UnknownCard } from './UnknownCard';
import { Loading } from '../ui/loading';
import { EmptyState } from '../ui/empty-state';

const BREAKPOINTS = { lg: 1024, md: 640, sm: 0 };
const COLS = { lg: 12, md: 6, sm: 1 };
const ROW_HEIGHT = 56;
const MARGIN: [number, number] = [12, 12];

type Breakpoint = keyof typeof BREAKPOINTS;

function breakpointFor(width: number): Breakpoint {
  if (width >= BREAKPOINTS.lg) return 'lg';
  if (width >= BREAKPOINTS.md) return 'md';
  return 'sm';
}

/** Phone: one column in stack order. */
function phoneLayout(cards: DashboardCard[]): LayoutItem[] {
  return stackOrder(cards).map((card, index) => ({ i: card.id, x: 0, y: index, w: 1, h: card.h }));
}

const fitsContent = (card: DashboardCard) => !!getCardDefinition(card.type)?.fitContent;

/** Fit-content cards at their measured height. */
function withFitHeights(cards: DashboardCard[], measuredRows: ReadonlyMap<string, number>) {
  return fitHeights(cards, measuredRows, fitsContent);
}

/** The old My Node page's time range key; the built-in dashboard keeps using it. */
const MY_NODE_WINDOW_KEY = 'rtfm-mynode-window';

const UNSET_CUSTOM: DashboardTimeRange = { window: CUSTOM_RANGE_ID, start: null, end: null };

/** Runs a card's `useHidden` hook outside the grid, so a hidden card can come back. */
function HiddenProbe({
  def,
  card,
  timeRange,
  onChange,
}: {
  def: CardDefinition;
  card: DashboardCard;
  timeRange: DashboardTimeRange;
  onChange: (id: string, hidden: boolean) => void;
}) {
  const hidden = def.useHidden!({ card, timeRange, editing: false });
  useEffect(() => {
    onChange(card.id, hidden);
  }, [card.id, hidden, onChange]);
  useEffect(() => () => onChange(card.id, false), [card.id, onChange]);
  return null;
}

function samePositions(cards: DashboardCard[], layout: Layout): boolean {
  const byId = new Map(layout.map((item) => [item.i, item]));
  return cards.every((card) => {
    const item = byId.get(card.id);
    return (
      !item || (item.x === card.x && item.y === card.y && item.w === card.w && item.h === card.h)
    );
  });
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** One failing card shows a message instead of taking the dashboard down. */
class CardErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function CardFailed() {
  const t = useT();
  return <p className="text-sm text-destructive">{t('dashboards_card_failed')}</p>;
}

interface DashboardViewProps {
  dashboardId: string;
  /** The dashboard was deleted, or no longer exists: leave the page. */
  onDeleted: () => void;
  /** Open another dashboard (after Duplicate). */
  onOpen?: (id: string, name: string) => void;
  /** The app's contacts, for cards that name nodes. */
  contacts?: Contact[];
  /** Show a position on the map. */
  onCoordinateClick?: (lat: number, lon: number, label: string) => void;
}

const NO_CONTACTS: Contact[] = [];

export function DashboardView({
  dashboardId,
  onDeleted,
  onOpen,
  contacts = NO_CONTACTS,
  onCoordinateClick,
}: DashboardViewProps) {
  const t = useT();
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const onDeletedRef = useRef(onDeleted);
  useEffect(() => {
    onDeletedRef.current = onDeleted;
  });

  useEffect(() => {
    let cancelled = false;
    setDashboard(null);
    setLoadError(null);
    api.getDashboard(dashboardId).then(
      (loaded) => {
        if (!cancelled) setDashboard(loaded);
      },
      (err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) {
          toast.error(t('dashboards_not_found'));
          onDeletedRef.current();
          return;
        }
        setLoadError(errorText(err));
      }
    );
    return () => {
      cancelled = true;
    };
  }, [dashboardId, t]);

  if (loadError) {
    return (
      <div className="p-6 text-sm text-destructive" role="alert">
        {t('dashboards_load_failed', { error: loadError })}
      </div>
    );
  }
  if (!dashboard || dashboard.id !== dashboardId) {
    return <Loading className="p-6" />;
  }
  return (
    <DashboardBody
      key={dashboard.id}
      dashboard={dashboard}
      onChange={setDashboard}
      onDeleted={() => onDeletedRef.current()}
      onOpen={onOpen}
      contacts={contacts}
      onCoordinateClick={onCoordinateClick}
    />
  );
}

interface DashboardBodyProps {
  dashboard: Dashboard;
  /** The stored dashboard changed (saved, renamed). */
  onChange: (dashboard: Dashboard) => void;
  onDeleted: () => void;
  onOpen?: (id: string, name: string) => void;
  contacts: Contact[];
  onCoordinateClick?: (lat: number, lon: number, label: string) => void;
}

/** The loaded dashboard. Mounted once loaded, so the grid container exists to measure. */
function DashboardBody({
  dashboard,
  onChange,
  onDeleted,
  onOpen,
  contacts,
  onCoordinateClick,
}: DashboardBodyProps) {
  const t = useT();
  const confirm = useConfirm();
  const setDashboard = onChange;
  const [draft, setDraft] = useState<DashboardDoc | null>(null);
  const [saving, setSaving] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [settingsCardId, setSettingsCardId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [shareCode, setShareCode] = useState<string | null>(null);
  const [pendingCustom, setPendingCustom] = useState(false);
  const isMyNode = dashboard.builtin === 'my_node';
  // Time range of the built-in dashboard while it shows its default layout: kept in
  // this browser under the old My Node key, never stored on the server.
  const [localTimeRange, setLocalTimeRange] = useState<DashboardTimeRange>(() =>
    isMyNode
      ? storedToRange(loadStoredTimeRange(MY_NODE_WINDOW_KEY, MY_NODE_DEFAULT_RANGE.window))
      : MY_NODE_DEFAULT_RANGE
  );
  const initialRange = dashboard.doc?.time_range ?? localTimeRange;
  const [customStart, setCustomStart] = useState(() => toLocalInput(initialRange.start));
  const [customEnd, setCustomEnd] = useState(() => toLocalInput(initialRange.end));
  const [radioFilter, setRadioFilter] = useState<RadioStatFilter>(null);
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<string>>(() => new Set());
  const [measuredRows, setMeasuredRows] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [refreshedAt, setRefreshedAt] = useState(() => Math.floor(Date.now() / 1000));

  const setHidden = useCallback((id: string, hidden: boolean) => {
    setHiddenIds((prev) => {
      if (prev.has(id) === hidden) return prev;
      const next = new Set(prev);
      if (hidden) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const setContentHeight = useCallback((id: string, px: number) => {
    const rows = rowsFor(px, ROW_HEIGHT, MARGIN[1]);
    setMeasuredRows((prev) => {
      if (prev.get(id) === rows) return prev;
      const next = new Map(prev);
      next.set(id, rows);
      return next;
    });
  }, []);

  const { width, containerRef, mounted } = useContainerWidth();
  const breakpoint = breakpointFor(width);
  const narrow = breakpoint !== 'lg';
  const editing = draft !== null;

  const name = dashboard.name;
  const isBuiltin = dashboard.builtin !== null;
  // doc null on the built-in dashboard means "use the default layout" (My Node today).
  const usesDefaultLayout = isBuiltin && dashboard.doc === null;
  const baseDoc = useMemo(
    () => dashboard.doc ?? (dashboard.builtin === 'my_node' ? myNodeDefaultDoc() : emptyDoc()),
    [dashboard]
  );
  // What is stored, or for the built-in default what it shows (used by Edit, Duplicate, Export).
  const storedDoc = useMemo(
    () => (usesDefaultLayout ? { ...baseDoc, time_range: localTimeRange } : baseDoc),
    [usesDefaultLayout, baseDoc, localTimeRange]
  );
  const doc = draft ?? storedDoc;
  const cards = doc.cards;
  // View mode: cards with nothing to show leave, fit-content cards take their height.
  const shownCards = useMemo(
    () => (editing ? cards : withFitHeights(collapseHidden(cards, hiddenIds), measuredRows)),
    [editing, cards, hiddenIds, measuredRows]
  );
  const ordered = useMemo(() => stackOrder(shownCards), [shownCards]);

  // The plain grid with the layout of the current breakpoint, not the library's
  // Responsive wrapper: that one keeps layouts of its own and trades them with
  // the grid inside it, which never settled when the cards and the width (or the
  // edit mode) changed in the same step.
  const layout = useMemo(() => {
    if (breakpoint === 'lg') return toGridLayout(shownCards, getCardDefinition);
    return breakpoint === 'md' ? tabletLayout(shownCards) : phoneLayout(shownCards);
  }, [breakpoint, shownCards]);
  const gridConfig = useMemo(
    () => ({
      cols: COLS[breakpoint],
      rowHeight: ROW_HEIGHT,
      margin: MARGIN,
      containerPadding: [0, 0] as [number, number],
    }),
    [breakpoint]
  );

  const usesRadio = cards.some((c) => cardUsesRadioFilter(getCardDefinition(c.type), c.config));
  const radioList = useRadioList(usesRadio);
  const showRadioPicker =
    usesRadio &&
    radioList !== null &&
    (radioList.radios.length > 1 || radioList.has_unassigned_history);
  const effectiveRadio = showRadioPicker ? radioFilter : null;
  const context = useMemo<DashboardContextValue>(
    () => ({ radioFilter: effectiveRadio, contacts, onCoordinateClick }),
    [effectiveRadio, contacts, onCoordinateClick]
  );

  const updateCards = useCallback((fn: (cards: DashboardCard[]) => DashboardCard[]) => {
    setDraft((prev) => (prev ? { ...prev, cards: fn(prev.cards) } : prev));
  }, []);

  // Only a finished drag or resize changes the draft. The grid's onLayoutChange
  // also fires for layouts it was given and can be one behind; written back to
  // the draft, the two swap for ever.
  const onGestureStop = useCallback(
    (layout: Layout) => {
      if (!editing || narrow) return;
      setDraft((prev) =>
        prev && !samePositions(prev.cards, layout)
          ? { ...prev, cards: applyGridLayout(prev.cards, layout) }
          : prev
      );
    },
    [editing, narrow]
  );

  const shownTimeRange = doc.time_range;
  // While the custom fields are open but not applied, cards show no range at all.
  const cardTimeRange = pendingCustom ? UNSET_CUSTOM : shownTimeRange;

  const saveStored = async (nextName: string, nextDoc: DashboardDoc): Promise<boolean> => {
    try {
      const saved = await api.saveDashboard(dashboard.id, nextName, nextDoc);
      setDashboard(saved);
      return true;
    } catch (err) {
      toast.error(t('dashboards_save_failed'), { description: errorText(err) });
      return false;
    }
  };

  const applyTimeRange = (timeRange: DashboardTimeRange) => {
    setPendingCustom(false);
    if (draft) {
      setDraft({ ...draft, time_range: timeRange });
      return;
    }
    if (usesDefaultLayout) {
      setLocalTimeRange(timeRange);
      if (isMyNode) saveStoredTimeRange(MY_NODE_WINDOW_KEY, rangeToStored(timeRange));
      return;
    }
    const nextDoc = { ...storedDoc, time_range: timeRange };
    setDashboard({ ...dashboard, doc: nextDoc });
    void saveStored(name, nextDoc);
  };

  // The editor opens at the sizes the cards show at, fit-content heights included.
  const startEdit = () => {
    const next = structuredClone(storedDoc);
    setDraft({ ...next, cards: withFitHeights(next.cards, measuredRows) });
  };

  const refresh = () => {
    refetchAllSharedQueries();
    setRefreshedAt(Math.floor(Date.now() / 1000));
  };
  const cancelEdit = () => setDraft(null);

  const finishEdit = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const saved = await api.saveDashboard(dashboard.id, name, draft);
      setDashboard(saved);
      setDraft(null);
      notifyDashboardsChanged();
    } catch (err) {
      toast.error(t('dashboards_save_failed'), { description: errorText(err) });
    } finally {
      setSaving(false);
    }
  };

  const addCard = (def: CardDefinition) => {
    updateCards((prev) => [...prev, placeNewCard(prev, def)]);
    setCatalogOpen(false);
  };

  const onMove = (id: string, dir: MoveDirection) =>
    updateCards((prev) =>
      narrow && (dir === 'up' || dir === 'down')
        ? moveInStack(prev, id, dir)
        : moveCard(prev, id, dir)
    );

  const onResize = (id: string, dw: number, dh: number) =>
    updateCards((prev) => resizeCard(prev, id, narrow ? 0 : dw, dh, getCardDefinition));

  // On the desktop grid the cards below move up, as the grid shows them.
  const onRemove = (id: string) =>
    updateCards((prev) => {
      const rest = prev.filter((c) => c.id !== id);
      return narrow ? rest : compactCards(rest);
    });

  const rename = () => {
    setMenuOpen(false);
    setRenameOpen(true);
  };

  const applyRename = async (next: string) => {
    setRenameOpen(false);
    if (next === name) return;
    if (await saveStored(next, storedDoc)) notifyDashboardsChanged();
  };

  const duplicate = async () => {
    setMenuOpen(false);
    const copyName = t('dashboards_copy_name', { name }).slice(0, DASHBOARD_NAME_MAX);
    try {
      const created = await api.createDashboard(copyName, storedDoc);
      notifyDashboardsChanged();
      onOpen?.(created.id, created.name);
    } catch (err) {
      toast.error(t('dashboards_create_failed'), { description: errorText(err) });
    }
  };

  const exportFile = () => {
    setMenuOpen(false);
    downloadExport(buildExport(name, storedDoc, exportCardConfig));
  };

  const copyCode = async () => {
    setMenuOpen(false);
    try {
      setShareCode(await encodeTextCode(buildExport(name, storedDoc, exportCardConfig)));
    } catch (err) {
      toast.error(t('dashboards_code_failed'), { description: errorText(err) });
    }
  };

  const remove = async () => {
    setMenuOpen(false);
    // The menu item is gone; focus goes back to the menu button after the answer.
    menuButtonRef.current?.focus();
    const ok = await confirm({
      description: t('dashboards_delete_confirm', { name }),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.deleteDashboard(dashboard.id);
      notifyDashboardsChanged();
      onDeleted();
    } catch (err) {
      toast.error(t('dashboards_delete_failed'), { description: errorText(err) });
    }
  };

  const reset = async () => {
    setMenuOpen(false);
    menuButtonRef.current?.focus();
    const ok = await confirm({
      description: t('dashboards_reset_confirm', { name }),
      destructive: true,
    });
    if (!ok) return;
    try {
      setDashboard(await api.resetDashboard(dashboard.id));
      notifyDashboardsChanged();
    } catch (err) {
      toast.error(t('dashboards_reset_failed'), { description: errorText(err) });
    }
  };

  const menuItems: { key: string; label: string; onClick: () => void; danger?: boolean }[] = [
    ...(isBuiltin ? [] : [{ key: 'rename', label: t('dashboards_rename'), onClick: rename }]),
    { key: 'duplicate', label: t('dashboards_duplicate'), onClick: duplicate },
    { key: 'export', label: t('dashboards_export_file'), onClick: exportFile },
    { key: 'code', label: t('dashboards_copy_code'), onClick: copyCode },
    ...(isBuiltin
      ? [{ key: 'reset', label: t('dashboards_reset'), onClick: reset }]
      : [{ key: 'delete', label: t('dashboards_delete'), onClick: remove, danger: true }]),
  ];

  const settingsCard = settingsCardId ? cards.find((c) => c.id === settingsCardId) : undefined;
  const settingsDef = settingsCard ? getCardDefinition(settingsCard.type) : undefined;
  const timeWindow = pendingCustom ? CUSTOM_RANGE_ID : shownTimeRange.window;

  return (
    <PageShell data-testid="dashboard-page">
      <PageHeader
        icon={isMyNode ? Gauge : LayoutDashboard}
        title={name}
        actions={
          <>
            {editing ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setCatalogOpen(true)}
                >
                  <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
                  {t('dashboards_add_card')}
                </Button>
                <Button
                  ref={menuButtonRef}
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={cancelEdit}
                  disabled={saving}
                >
                  <X className="mr-1 h-4 w-4" aria-hidden="true" />
                  {t('common_cancel')}
                </Button>
                <Button type="button" size="sm" onClick={finishEdit} disabled={saving}>
                  <Check className="mr-1 h-4 w-4" aria-hidden="true" />
                  {t('dashboards_done')}
                </Button>
              </>
            ) : (
              <>
                <span className="hidden text-micro text-muted-foreground sm:inline">
                  {t('node_refreshed_suffix', { time: relTime(refreshedAt, t) })}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={refresh}
                  aria-label={t('repeater_refresh')}
                  title={t('repeater_refresh')}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={startEdit}>
                  <Pencil className="mr-1 h-4 w-4" aria-hidden="true" />
                  {t('dashboards_edit')}
                </Button>
                <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={t('dashboards_more_actions')}
                      title={t('dashboards_more_actions')}
                    >
                      <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    aria-label={t('dashboards_more_actions')}
                    className="right-0 top-9 z-30 w-48 p-0 py-1 text-sm"
                  >
                    {menuItems.map((item) => (
                      <DropdownMenuItem
                        key={item.key}
                        className={`block rounded-none px-3 py-1.5 text-sm hover:bg-accent ${item.danger ? 'text-destructive' : ''}`}
                        onClick={() => void item.onClick()}
                      >
                        {item.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <TimeRangeSelector
            className="w-full"
            value={timeWindow}
            onChange={(id) => {
              if (id === CUSTOM_RANGE_ID) setPendingCustom(true);
              else applyTimeRange({ window: id, start: null, end: null });
            }}
            customStart={customStart}
            customEnd={customEnd}
            onCustomStartChange={setCustomStart}
            onCustomEndChange={setCustomEnd}
            onApplyCustom={(start, end) => applyTimeRange({ window: CUSTOM_RANGE_ID, start, end })}
            extrasAfter={DASHBOARD_RANGE_EXTRAS}
          />
          {showRadioPicker && radioList && (
            <RadioStatPicker list={radioList} value={radioFilter} onChange={setRadioFilter} />
          )}
        </div>
      </PageHeader>

      <PageBody>
        {editing && (
          <p className="mb-2 text-xs text-muted-foreground">
            {narrow ? t('dashboards_edit_hint_narrow') : t('dashboards_edit_hint')}
          </p>
        )}
        {cards.length === 0 && (
          <EmptyState
            title={editing ? t('dashboards_empty_editing') : t('dashboards_empty')}
            className="rounded-lg border border-dashed border-border p-6"
          />
        )}
        <DashboardContext.Provider value={context}>
          {cards.map((card) => {
            const def = getCardDefinition(card.type);
            return def?.useHidden ? (
              <HiddenProbe
                key={`${card.id}:${card.type}`}
                def={def}
                card={card}
                timeRange={cardTimeRange}
                onChange={setHidden}
              />
            ) : null;
          })}
          <div ref={containerRef} className="dashboard-grid">
            {mounted && cards.length > 0 && (
              <GridLayout
                width={width}
                gridConfig={gridConfig}
                layout={layout}
                compactor={verticalCompactor}
                dragConfig={{
                  enabled: editing && !narrow,
                  handle: `.${CARD_DRAG_HANDLE}`,
                  enableUserSelectHack: false,
                }}
                resizeConfig={{ enabled: editing && !narrow }}
                onDragStop={onGestureStop}
                onResizeStop={onGestureStop}
              >
                {ordered.map((card) => {
                  const def = getCardDefinition(card.type);
                  const title = def ? t(def.titleKey) : t('dashboards_unknown_card_title');
                  const Render = def?.Render;
                  return (
                    <div key={card.id}>
                      <CardFrame
                        title={title}
                        label={def?.cardLabel?.(card.config, t) ?? undefined}
                        editing={editing}
                        narrow={narrow}
                        hasSettings={!!(def?.Settings || def?.marks)}
                        chrome={def?.chrome}
                        onContentHeight={
                          def?.fitContent && !editing
                            ? (px) => setContentHeight(card.id, px)
                            : undefined
                        }
                        onSettings={() => setSettingsCardId(card.id)}
                        onRemove={() => onRemove(card.id)}
                        onMove={(dir) => onMove(card.id, dir)}
                        onResize={(dw, dh) => onResize(card.id, dw, dh)}
                      >
                        {Render ? (
                          <CardErrorBoundary fallback={<CardFailed />}>
                            <MarksOverrideContext.Provider value={cardMarks(card.config)}>
                              <Render card={card} timeRange={cardTimeRange} editing={editing} />
                            </MarksOverrideContext.Provider>
                          </CardErrorBoundary>
                        ) : (
                          <UnknownCard type={card.type} />
                        )}
                      </CardFrame>
                    </div>
                  );
                })}
              </GridLayout>
            )}
          </div>
        </DashboardContext.Provider>
      </PageBody>

      <CardCatalogDialog open={catalogOpen} onOpenChange={setCatalogOpen} onAdd={addCard} />
      {settingsCard && (settingsDef?.Settings || settingsDef?.marks) && (
        <CardSettingsDialog
          def={settingsDef}
          config={settingsCard.config}
          onClose={() => setSettingsCardId(null)}
          onApply={(config) => {
            updateCards((prev) =>
              prev.map((c) => (c.id === settingsCard.id ? { ...c, config } : c))
            );
            setSettingsCardId(null);
          }}
        />
      )}
      {shareCode !== null && (
        <ShareCodeDialog code={shareCode} onClose={() => setShareCode(null)} />
      )}
      <DashboardNameDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        title={t('dashboards_rename_title')}
        label={t('dashboards_rename_prompt')}
        confirmLabel={t('common_save')}
        initialName={name}
        onSubmit={(next) => void applyRename(next)}
      />
    </PageShell>
  );
}
