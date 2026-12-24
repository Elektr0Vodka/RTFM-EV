import { Check, ChevronDown } from 'lucide-react';

import { useT } from '../../i18n';

export interface MapChipItem {
  id: string;
  label: string;
  on: boolean;
  onToggle: () => void;
  /** Active filters that belong to this chip. */
  filterCount?: number;
  /** The chip has a card: it gets an arrow part that opens it. */
  hasCard: boolean;
}

/** One layer on the map's chip row: a toggle, and an arrow part that opens the
 *  layer's card. Its look is in themes-mceu-map.css (`data-slot="map-chip"`). */
export function MapChip({
  chip,
  open,
  cardId,
  onOpen,
}: {
  chip: MapChipItem;
  open: boolean;
  cardId: string;
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const count = chip.filterCount ?? 0;
  return (
    <div
      data-slot="map-chip"
      data-testid={`map-chip-${chip.id}`}
      data-state={chip.on ? 'on' : 'off'}
      data-open={open ? '' : undefined}
      className="flex h-9 shrink-0 items-stretch rounded-full border border-border bg-card text-sm font-medium text-card-foreground"
    >
      <button
        type="button"
        aria-pressed={chip.on}
        className={chip.hasCard ? 'pl-3.5 pr-0.5' : 'px-3.5'}
        onClick={chip.onToggle}
      >
        {chip.on && <Check size={16} aria-hidden />}
        <span>{chip.label}</span>
        {count > 0 && (
          <>
            <span aria-hidden data-slot="map-chip-count">
              {count}
            </span>
            <span className="sr-only">, {t('map_filters_on', { count })}</span>
          </>
        )}
      </button>
      {chip.hasCard && (
        <button
          type="button"
          data-chip-options={chip.id}
          aria-label={t('map_chip_options', { layer: chip.label })}
          title={t('map_chip_options', { layer: chip.label })}
          aria-expanded={open}
          aria-controls={open ? cardId : undefined}
          className="w-8 justify-center"
          onClick={() => onOpen(chip.id)}
        >
          <ChevronDown size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}
