import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Map as MlMap } from 'maplibre-gl';
import { Settings } from 'lucide-react';
import { useT } from '../../i18n';
import { BUDDY_ANCHORS } from '../../buddy/buddyAnchors';
import type { MapChipItem } from '../../components/ui/map-chip';
import { MapControlButton } from '../../components/ui/map-control';
import { SettingRow } from '../../components/ui/setting-row';
import { useDismiss } from '../../hooks/useDismiss';
import { ROLE_FILTER_TYPES } from '../roleFilter';
import { isBool, usePersistedMapSetting } from '../usePersistedMapSetting';
import { useIsMobile } from './breakpoints';
import { MapButtons, type MapButtonsProps } from './MapButtons';
import { MapChipRow } from './MapChipRow';
import { MapLayerCard } from './MapLayerCard';
import { MapSearchBox, type MapSearchBoxProps } from './MapSearchBox';
import { chipsForLayers, type MapChipDef } from './mapChips';
import type { MapToolItem } from './MapToolsMenu';
import type {
  MapFilterSection,
  MapLayerRow,
  MapNodeRoles,
  MapSettingsSection,
} from './mapPanelTypes';

/** The parts MapControls builds for both arrangements, handed over as data. */
export interface MapChipControlsProps extends Omit<MapButtonsProps, 'shareItems'> {
  map: MlMap | null;
  layers: MapLayerRow[];
  filters: MapFilterSection[];
  settings: MapSettingsSection[];
  /** Base map and labels, at the top of the gear's card. */
  mapFields: ReactNode;
  /** Line of sight, Reach forecast (chips) and plain actions (share menu). */
  tools: MapToolItem[];
  nodeRoles?: MapNodeRoles;
  /** The whole legend, one entry in the gear's card. */
  legend?: ReactNode;
  /** The legend of some layers, for their card. */
  layerLegend?: (layers: string[]) => ReactNode;
  onSearch?: MapSearchBoxProps['onSearch'];
  onSearchPick?: MapSearchBoxProps['onSearchPick'];
}

const CARD_ID = 'map-chip-card';
const GEAR = 'gear';
/** Room the card leaves at the right for the square buttons (40 px and a gap). */
const BUTTONS_PX = 52;
const NO_ROLES: MapNodeRoles = { hidden: new Set(), onChange: () => {} };

const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string');
const isRoles = (v: unknown): v is number[] =>
  Array.isArray(v) && v.every((n) => ROLE_FILTER_TYPES.includes(n as number));

function CardHeading({ children }: { children: ReactNode }) {
  return (
    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      {children}
    </h4>
  );
}

/**
 * The Node Map's controls as chips: a row with the layers, one card under it,
 * a gear for what holds for the whole map and square buttons at the bottom
 * right. The same rows, filters and settings as the panels of MapControls.
 */
export function MapChipControls({
  map,
  layers,
  filters,
  settings,
  mapFields,
  tools,
  nodeRoles = NO_ROLES,
  legend,
  layerLegend,
  onSearch,
  onSearchPick,
  ...buttons
}: MapChipControlsProps) {
  const t = useT();
  const phone = useIsMobile();
  const [openId, setOpenId] = useState<string | null>(null);
  const [folded, setFolded] = usePersistedMapSetting<string[]>('chip-folded', [], isStrings);
  const [legendOpen, setLegendOpen] = usePersistedMapSetting('chip-legend', false, isBool);
  // What to bring back when a chip that stands for several things goes on again.
  const [rolesBefore, setRolesBefore] = usePersistedMapSetting<number[]>(
    'chip-nodes-hidden',
    [],
    isRoles
  );
  const [positionsBefore, setPositionsBefore] = usePersistedMapSetting<string[]>(
    'chip-positions',
    [],
    isStrings
  );

  const fold = (id: string) => ({
    open: !folded.includes(id),
    onOpenChange: (open: boolean) =>
      setFolded((cur) => (open ? cur.filter((f) => f !== id) : [...cur, id].sort())),
  });

  // --- Chips -------------------------------------------------------------------
  const nodesOn = ROLE_FILTER_TYPES.some((r) => !nodeRoles.hidden.has(r));
  const toggleNodes = () => {
    if (nodesOn) {
      setRolesBefore([...nodeRoles.hidden]);
      nodeRoles.onChange(new Set(ROLE_FILTER_TYPES));
    } else {
      const before = ROLE_FILTER_TYPES.every((r) => rolesBefore.includes(r)) ? [] : rolesBefore;
      nodeRoles.onChange(new Set(before));
    }
  };
  /** Off puts all of them off; on brings back what was on, or all of them. */
  const togglePositions = (rows: MapLayerRow[]) => {
    const on = rows.filter((r) => r.on);
    if (on.length > 0) {
      setPositionsBefore(on.map((r) => r.id));
      on.forEach((r) => r.onToggle(false));
      return;
    }
    const before = rows.filter((r) => positionsBefore.includes(r.id));
    (before.length > 0 ? before : rows).forEach((r) => r.onToggle(true));
  };
  // A filter that names a layer belongs to that layer's chip, the others are
  // about nodes.
  const filtersOf = (chipId: string) => filters.filter((f) => (f.layer ?? 'nodes') === chipId);

  const { main, rest } = chipsForLayers(layers);
  const chipLabel = (def: MapChipDef) =>
    def.id === 'nodes'
      ? t('map_chip_nodes')
      : def.id === 'positions'
        ? t('map_chip_positions')
        : (def.layers[0].chipLabel ?? def.layers[0].label);
  const toItem = (def: MapChipDef): MapChipItem => ({
    id: def.id,
    label: chipLabel(def),
    on: def.id === 'nodes' ? nodesOn : def.layers.some((l) => l.on),
    onToggle: () => {
      if (def.id === 'nodes') toggleNodes();
      else if (def.id === 'positions') togglePositions(def.layers);
      else def.layers[0].onToggle(!def.layers[0].on);
    },
    filterCount: filtersOf(def.id).filter((f) => f.active).length,
    hasCard: true,
  });
  const toolChips: MapChipItem[] = tools
    .filter((tool) => tool.active !== undefined)
    .map((tool) => ({
      id: tool.id,
      label: tool.label,
      on: tool.active === true,
      onToggle: tool.onSelect,
      hasCard: false,
    }));

  // --- The card ------------------------------------------------------------------
  const layerSwitch = (row: MapLayerRow) => (
    <SettingRow
      key={row.id}
      data-testid={`map-layer-${row.id}`}
      label={row.label}
      checked={row.on}
      onCheckedChange={row.onToggle}
      hint={row.hint}
      status={row.on ? row.status : undefined}
      {...fold(row.id)}
    >
      {row.on ? row.settings : undefined}
    </SettingRow>
  );
  const filterRow = (f: MapFilterSection) =>
    f.toggle ? (
      <SettingRow
        key={f.id}
        data-testid={`map-filter-${f.id}`}
        label={f.title}
        checked={f.toggle.checked}
        onCheckedChange={f.toggle.onChange}
        hint={f.hint}
        status={f.toggle.note}
      />
    ) : (
      <SettingRow
        key={f.id}
        data-testid={`map-filter-${f.id}`}
        label={f.title}
        hint={f.hint}
        {...fold(f.id)}
      >
        {f.body}
      </SettingRow>
    );

  const openDef = [...main, ...rest].find((d) => d.id === openId) ?? null;
  const gearOpen = openId === GEAR;
  let card: { title: string; hint?: ReactNode; body: ReactNode } | null = null;
  if (gearOpen) {
    card = {
      title: t('map_group_settings'),
      body: (
        <>
          {mapFields}
          {settings.map((s) => (
            <section
              key={s.id}
              aria-labelledby={`map-settings-${s.id}`}
              className="flex flex-col gap-2"
            >
              <h4
                id={`map-settings-${s.id}`}
                className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
              >
                {s.title}
              </h4>
              {s.body}
            </section>
          ))}
          {legend != null && (
            <SettingRow
              data-testid="map-gear-legend"
              label={t('map_legend')}
              open={legendOpen}
              onOpenChange={setLegendOpen}
              className="border-t border-border pt-2"
            >
              {legend}
            </SettingRow>
          )}
        </>
      ),
    };
  } else if (openDef) {
    const own = filtersOf(openDef.id).filter((f) => !f.layer);
    const single = openDef.id !== 'nodes' && openDef.id !== 'positions' ? openDef.layers[0] : null;
    const legendFor = single
      ? [single.id]
      : [
          ...(openDef.id === 'nodes' ? ['nodes'] : []),
          ...openDef.layers.filter((l) => l.on).map((l) => l.id),
        ];
    card = {
      title: chipLabel(openDef),
      hint: single
        ? single.hint
        : openDef.id === 'nodes'
          ? filters.find((f) => f.id === 'since')?.chipLabel
          : t('map_chip_positions_hint'),
      body: (
        <>
          {/* The chip is the switch of a layer that has a card of its own; its
              options stay in reach while it is off. */}
          {single?.on && single.status != null && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {single.status}
            </p>
          )}
          {single?.settings}
          {!single && openDef.layers.length > 0 && (
            <div className="flex flex-col divide-y divide-border">
              {openDef.layers.map(layerSwitch)}
            </div>
          )}
          {own.length > 0 && (
            <section className="flex flex-col gap-1" aria-label={t('map_group_filters')}>
              <CardHeading>{t('map_group_filters')}</CardHeading>
              <div className="flex flex-col divide-y divide-border">{own.map(filterRow)}</div>
            </section>
          )}
          {legendFor.length > 0 && layerLegend?.(legendFor)}
        </>
      ),
    };
  }
  const cardFilters = openDef ? filtersOf(openDef.id).filter((f) => f.active) : [];

  // --- Opening, closing and placing the card -----------------------------------------
  const areaRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const [left, setLeft] = useState(0);
  const shown = card !== null;

  const trigger = useCallback(
    (id: string | null) =>
      id
        ? (rowRef.current?.querySelector<HTMLElement>(`[data-chip-options="${id}"]`) ?? null)
        : null,
    []
  );
  const toggleCard = (id: string) => setOpenId((cur) => (cur === id ? null : id));

  useDismiss({
    enabled: shown,
    inside: [cardRef, rowRef],
    onDismiss: () => {
      trigger(openId)?.focus();
      setOpenId(null);
    },
    // A press on a popup, the playback bar or a tool's panel leaves it open; a
    // click on the map closes it (below).
    outside: false,
    skipHandledEscape: true,
  });
  useEffect(() => {
    if (!shown || !map) return;
    const onMapClick = () => setOpenId(null);
    map.on('click', onMapClick);
    return () => {
      map.off('click', onMapClick);
    };
  }, [shown, map]);

  // Under its chip, but never over the square buttons.
  const place = useCallback(() => {
    const area = areaRef.current;
    const at = trigger(openId)?.closest<HTMLElement>('[data-slot="map-chip"]') ?? trigger(openId);
    const box = cardRef.current;
    if (!area || !at || !box) return;
    const from = at.getBoundingClientRect().left - area.getBoundingClientRect().left;
    const max = area.clientWidth - BUTTONS_PX - box.offsetWidth;
    setLeft(Math.max(0, Math.min(max, from)));
  }, [openId, trigger]);
  useLayoutEffect(() => {
    if (!shown) return;
    trigger(openId)
      ?.closest('[data-slot="map-chip"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    place();
    // Tab goes on inside the card.
    cardRef.current?.focus({ preventScroll: true });
    if (typeof ResizeObserver === 'undefined' || !areaRef.current) return;
    const ro = new ResizeObserver(place);
    ro.observe(areaRef.current);
    return () => ro.disconnect();
  }, [shown, openId, place, trigger]);

  return (
    <>
      <div
        ref={areaRef}
        data-testid="map-chip-area"
        data-slot="map-chip-area"
        className="pointer-events-none absolute inset-x-2.5 bottom-3 top-3 z-map-popover md:inset-x-3"
      >
        <div
          ref={rowRef}
          data-slot="map-chip-row"
          data-buddy-anchor={BUDDY_ANCHORS.mapControls}
          className="flex items-center gap-2"
        >
          {onSearch && <MapSearchBox collapsible onSearch={onSearch} onSearchPick={onSearchPick} />}
          <MapChipRow
            main={main.map(toItem)}
            rest={[...rest.map(toItem), ...toolChips]}
            openId={openId}
            cardId={CARD_ID}
            onOpen={toggleCard}
          />
          <MapControlButton
            label={t('map_group_settings')}
            data-chip-options={GEAR}
            data-testid="map-gear"
            expanded={gearOpen}
            controls={CARD_ID}
            onClick={() => toggleCard(GEAR)}
          >
            <Settings size={18} aria-hidden />
          </MapControlButton>
        </div>
        {card && (
          <MapLayerCard
            ref={cardRef}
            id={CARD_ID}
            title={card.title}
            hint={card.hint}
            filterCount={cardFilters.length}
            onClearFilters={() => cardFilters.forEach((f) => f.onReset())}
            left={left}
            phone={phone}
          >
            {card.body}
          </MapLayerCard>
        )}
      </div>
      {/* Between the chip row and the attribution button. */}
      <div
        data-slot="map-buttons-area"
        className="pointer-events-none absolute bottom-11 right-2.5 top-16 z-map-chrome md:right-3"
      >
        <MapButtons
          {...buttons}
          map={map}
          shareItems={tools.filter((tool) => tool.active === undefined)}
        />
      </div>
    </>
  );
}
