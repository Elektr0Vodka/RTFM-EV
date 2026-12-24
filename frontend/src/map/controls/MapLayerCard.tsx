import { forwardRef, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { Button } from '../../components/ui/button';

export interface MapLayerCardProps {
  id: string;
  title: string;
  hint?: ReactNode;
  /** Active filters set in this card; the footer shows while there are any. */
  filterCount?: number;
  onClearFilters?: () => void;
  /** Distance from the left edge of the row, desktop. Ignored on a phone. */
  left?: number;
  phone?: boolean;
  children: ReactNode;
}

/**
 * The one card under the chip row: a layer's options and legend, or the map
 * settings. The parent gives it the height to fill and closes it.
 */
export const MapLayerCard = forwardRef<HTMLElement, MapLayerCardProps>(
  ({ id, title, hint, filterCount = 0, onClearFilters, left = 0, phone, children }, ref) => {
    const t = useT();
    return (
      <section
        ref={ref}
        id={id}
        aria-labelledby={`${id}-title`}
        tabIndex={-1}
        data-slot="map-card"
        data-testid="map-card"
        className={cn(
          'pointer-events-auto absolute flex flex-col rounded-lg bg-card text-card-foreground outline-hidden',
          phone
            ? 'inset-x-0 top-12 max-h-[60%]'
            : // Ends above the playback bar.
              'top-[2.875rem] max-h-[calc(100%-6.5rem)] w-[340px] max-w-full'
        )}
        style={phone ? undefined : { left }}
      >
        <header className="shrink-0 px-3.5 pb-2 pt-3">
          <h3 id={`${id}-title`} className="text-base font-semibold leading-tight">
            {title}
          </h3>
          {hint != null && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
        </header>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain px-3.5 pb-3.5">
          {children}
        </div>
        {filterCount > 0 && (
          <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-3.5 py-1.5 text-xs">
            <span role="status">{t('map_filters_on', { count: filterCount })}</span>
            <Button
              variant="link"
              size="2xs"
              className="pointer-coarse:min-h-10"
              onClick={onClearFilters}
            >
              {t('map_filters_clear')}
            </Button>
          </footer>
        )}
      </section>
    );
  }
);
MapLayerCard.displayName = 'MapLayerCard';
