/**
 * One user-built dashboard: a grid of cards with a view mode and an edit mode.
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
import { Check, LayoutDashboard, MoreHorizontal, Pencil, Plus, X } from 'lucide-react';
import { Responsive, useContainerWidth, type Layout, type LayoutItem } from 'react-grid-layout';
import { verticalCompactor } from 'react-grid-layout/core';
import 'react-grid-layout/css/styles.css';
import './dashboards.css';
import { ApiError, api } from '../../api';
import { useT } from '../../i18n';
import { notifyDashboardsChanged } from '../../lib/dashboards/events';
import {
  applyGridLayout,
  moveCard,
  moveInStack,
  placeNewCard,
  resizeCard,
  stackOrder,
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
import type { Dashboard, DashboardCard, DashboardDoc, DashboardTimeRange } from '../../types';
import { CUSTOM_RANGE_ID } from '../../utils/timeRanges';
import { TimeRangeSelector } from '../TimeRangeSelector';
import { Button } from '../ui/button';
import { toast } from '../ui/sonner';
import { CARD_DRAG_HANDLE, CardFrame } from './CardFrame';
import { CardCatalogDialog } from './CardCatalogDialog';
import { exportCardConfig, getCardDefinition } from './cardRegistry';
import type { CardDefinition } from './cardTypes';
import { CardSettingsDialog } from './CardSettingsDialog';
import { ShareCodeDialog } from './ShareCodeDialog';
import { UnknownCard } from './UnknownCard';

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

/** Tablet: two cards of half width per row; phone: one column. Both in stack order. */
function stackedLayout(cards: DashboardCard[], perRow: 1 | 2): LayoutItem[] {
  return stackOrder(cards).map((card, index) => ({
    i: card.id,
    x: perRow === 2 ? (index % 2) * 3 : 0,
    y: index,
    w: perRow === 2 ? 3 : 1,
    h: card.h,
  }));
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

function toLocalInput(sec: number | null): string {
  if (sec === null) return '';
  const d = new Date(sec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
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
}

export function DashboardView({ dashboardId, onDeleted, onOpen }: DashboardViewProps) {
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
    return <div className="p-6 text-sm text-muted-foreground">{t('common_loading')}</div>;
  }
  return (
    <DashboardBody
      key={dashboard.id}
      dashboard={dashboard}
      onChange={setDashboard}
      onDeleted={() => onDeletedRef.current()}
      onOpen={onOpen}
    />
  );
}

interface DashboardBodyProps {
  dashboard: Dashboard;
  /** The stored dashboard changed (saved, renamed). */
  onChange: (dashboard: Dashboard) => void;
  onDeleted: () => void;
  onOpen?: (id: string, name: string) => void;
}

/** The loaded dashboard. Mounted once loaded, so the grid container exists to measure. */
function DashboardBody({ dashboard, onChange, onDeleted, onOpen }: DashboardBodyProps) {
  const t = useT();
  const setDashboard = onChange;
  const [draft, setDraft] = useState<DashboardDoc | null>(null);
  const [saving, setSaving] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [settingsCardId, setSettingsCardId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareCode, setShareCode] = useState<string | null>(null);
  const [pendingCustom, setPendingCustom] = useState(false);
  // Time range picked on the built-in dashboard while it shows its default layout (not stored).
  const [localTimeRange, setLocalTimeRange] = useState<DashboardTimeRange | null>(null);
  const [customStart, setCustomStart] = useState(() =>
    toLocalInput(dashboard.doc?.time_range.start ?? null)
  );
  const [customEnd, setCustomEnd] = useState(() =>
    toLocalInput(dashboard.doc?.time_range.end ?? null)
  );
  const menuRef = useRef<HTMLDivElement>(null);

  const { width, containerRef, mounted } = useContainerWidth();
  const narrow = breakpointFor(width) !== 'lg';
  const editing = draft !== null;

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const storedDoc = useMemo(() => dashboard.doc ?? emptyDoc(), [dashboard]);
  const doc = draft ?? storedDoc;
  const cards = doc.cards;
  const ordered = useMemo(() => stackOrder(cards), [cards]);

  const layouts = useMemo(
    () => ({
      lg: toGridLayout(cards, getCardDefinition),
      md: stackedLayout(cards, 2),
      sm: stackedLayout(cards, 1),
    }),
    [cards]
  );

  const updateCards = useCallback((fn: (cards: DashboardCard[]) => DashboardCard[]) => {
    setDraft((prev) => (prev ? { ...prev, cards: fn(prev.cards) } : prev));
  }, []);

  const onLayoutChange = useCallback(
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

  const name = dashboard.name;
  const isBuiltin = dashboard.builtin !== null;
  // doc null on the built-in dashboard means "use the default layout": never store a doc over it here.
  const usesDefaultLayout = isBuiltin && dashboard.doc === null;
  const shownTimeRange = localTimeRange ?? doc.time_range;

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
      return;
    }
    const nextDoc = { ...storedDoc, time_range: timeRange };
    setDashboard({ ...dashboard, doc: nextDoc });
    void saveStored(name, nextDoc);
  };

  const startEdit = () => setDraft(structuredClone(storedDoc));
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

  const rename = async () => {
    setMenuOpen(false);
    const next = window.prompt(t('dashboards_rename_prompt'), name)?.trim();
    if (!next || next === name) return;
    if (next.length > DASHBOARD_NAME_MAX) {
      toast.error(t('dashboards_name_too_long', { max: DASHBOARD_NAME_MAX }));
      return;
    }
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
    if (!window.confirm(t('dashboards_delete_confirm', { name }))) return;
    try {
      await api.deleteDashboard(dashboard.id);
      notifyDashboardsChanged();
      onDeleted();
    } catch (err) {
      toast.error(t('dashboards_delete_failed'), { description: errorText(err) });
    }
  };

  const menuItems: { key: string; label: string; onClick: () => void; danger?: boolean }[] = [
    ...(isBuiltin ? [] : [{ key: 'rename', label: t('dashboards_rename'), onClick: rename }]),
    { key: 'duplicate', label: t('dashboards_duplicate'), onClick: duplicate },
    { key: 'export', label: t('dashboards_export_file'), onClick: exportFile },
    { key: 'code', label: t('dashboards_copy_code'), onClick: copyCode },
    ...(isBuiltin
      ? []
      : [{ key: 'delete', label: t('dashboards_delete'), onClick: remove, danger: true }]),
  ];

  const settingsCard = settingsCardId ? cards.find((c) => c.id === settingsCardId) : undefined;
  const settingsDef = settingsCard ? getCardDefinition(settingsCard.type) : undefined;
  const timeWindow = pendingCustom ? CUSTOM_RANGE_ID : shownTimeRange.window;

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="dashboard-page">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
        <LayoutDashboard className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        <h2 className="min-w-0 truncate text-base font-semibold">{name}</h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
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
                type="button"
                size="sm"
                variant="ghost"
                onClick={cancelEdit}
                disabled={saving}
              >
                <X className="mr-1 h-4 w-4" aria-hidden="true" />
                {t('dashboards_cancel')}
              </Button>
              <Button type="button" size="sm" onClick={finishEdit} disabled={saving}>
                <Check className="mr-1 h-4 w-4" aria-hidden="true" />
                {t('dashboards_done')}
              </Button>
            </>
          ) : (
            <>
              {!usesDefaultLayout && (
                <Button type="button" size="sm" variant="outline" onClick={startEdit}>
                  <Pencil className="mr-1 h-4 w-4" aria-hidden="true" />
                  {t('dashboards_edit')}
                </Button>
              )}
              <div className="relative" ref={menuRef}>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label={t('dashboards_more_actions')}
                  title={t('dashboards_more_actions')}
                  onClick={() => setMenuOpen((open) => !open)}
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </Button>
                {menuOpen && (
                  <div
                    role="menu"
                    aria-label={t('dashboards_more_actions')}
                    className="absolute right-0 top-9 z-30 w-48 rounded-md border border-border bg-popover py-1 text-sm shadow-lg"
                  >
                    {menuItems.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        role="menuitem"
                        className={`block w-full px-3 py-1.5 text-left hover:bg-accent ${item.danger ? 'text-destructive' : ''}`}
                        onClick={() => void item.onClick()}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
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
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {editing && (
          <p className="mb-2 text-xs text-muted-foreground">
            {narrow ? t('dashboards_edit_hint_narrow') : t('dashboards_edit_hint')}
          </p>
        )}
        {cards.length === 0 && (
          <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            {editing ? t('dashboards_empty_editing') : t('dashboards_empty')}
          </div>
        )}
        <div ref={containerRef} className="dashboard-grid">
          {mounted && cards.length > 0 && (
            <Responsive
              width={width}
              breakpoints={BREAKPOINTS}
              cols={COLS}
              layouts={layouts}
              rowHeight={ROW_HEIGHT}
              margin={MARGIN}
              containerPadding={[0, 0]}
              compactor={verticalCompactor}
              dragConfig={{
                enabled: editing && !narrow,
                handle: `.${CARD_DRAG_HANDLE}`,
                enableUserSelectHack: false,
              }}
              resizeConfig={{ enabled: editing && !narrow }}
              onLayoutChange={onLayoutChange}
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
                      hasSettings={!!def?.Settings}
                      onSettings={() => setSettingsCardId(card.id)}
                      onRemove={() => updateCards((prev) => prev.filter((c) => c.id !== card.id))}
                      onMove={(dir) => onMove(card.id, dir)}
                      onResize={(dw, dh) => onResize(card.id, dw, dh)}
                    >
                      {Render ? (
                        <CardErrorBoundary fallback={<CardFailed />}>
                          <Render card={card} timeRange={shownTimeRange} editing={editing} />
                        </CardErrorBoundary>
                      ) : (
                        <UnknownCard type={card.type} />
                      )}
                    </CardFrame>
                  </div>
                );
              })}
            </Responsive>
          )}
        </div>
      </div>

      <CardCatalogDialog open={catalogOpen} onOpenChange={setCatalogOpen} onAdd={addCard} />
      {settingsCard && settingsDef?.Settings && (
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
    </div>
  );
}
