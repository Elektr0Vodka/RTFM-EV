import { useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { Button } from '../../components/ui/button';
import { MapControlButton } from '../../components/ui/map-control';
import { useDismiss } from '../../hooks/useDismiss';
import type { MapSearchResult } from './MapControls';

/** Search results listed at most; the rest is counted. */
export const SEARCH_LIST_MAX = 8;

export interface MapSearchBoxProps {
  onSearch: (query: string) => MapSearchResult | undefined;
  onSearchPick?: (key: string, hidden: boolean) => void;
  /** Phone: a button that opens the field over the top of the map. */
  collapsible?: boolean;
  className?: string;
}

/**
 * The map's search field: always visible on a desktop, behind a button on a
 * phone. Enter searches every node with a location; one clear hit flies there,
 * several are listed (up to 8), a node a filter hides can be shown anyway.
 */
export function MapSearchBox({
  onSearch,
  onSearchPick,
  collapsible = false,
  className,
}: MapSearchBoxProps) {
  const t = useT();
  const [value, setValue] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [result, setResult] = useState<{ query: string; result: MapSearchResult } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const open = !collapsible || expanded;

  const close = () => {
    setResult(null);
    if (collapsible) setExpanded(false);
  };
  useDismiss({
    enabled: result != null || (collapsible && expanded),
    inside: [rootRef],
    onDismiss: close,
    skipHandledEscape: true,
    outsideEvents: ['mousedown', 'touchstart'],
  });

  if (!open) {
    return (
      <MapControlButton
        label={t('map_search_placeholder')}
        className={className}
        onClick={() => {
          setExpanded(true);
          requestAnimationFrame(() => inputRef.current?.focus());
        }}
      >
        <Search size={18} aria-hidden />
      </MapControlButton>
    );
  }

  const matches = result?.result.matches ?? [];
  return (
    <div ref={rootRef} className={cn('pointer-events-auto relative w-72 max-w-full', className)}>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const found = onSearch(value);
          setResult(found ? { query: value.trim(), result: found } : null);
          if (found?.flown && collapsible) setExpanded(false);
        }}
      >
        <Search
          size={16}
          aria-hidden
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
        />
        <input
          ref={inputRef}
          type="search"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setResult(null);
          }}
          aria-label={t('map_search')}
          placeholder={t('map_search_placeholder')}
          className="h-10 w-full rounded-full border border-border bg-card pl-8 pr-9 text-sm text-card-foreground shadow-lg placeholder:text-muted-foreground pointer-coarse:h-11"
        />
        {collapsible && (
          <Button
            // Not the form's default button: Enter must search, not close.
            type="button"
            variant="ghost"
            size="icon-sm"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full"
            aria-label={t('common_close')}
            title={t('common_close')}
            onClick={close}
          >
            <X size={14} aria-hidden />
          </Button>
        )}
      </form>
      {result && !result.result.flown && (
        <div className="absolute inset-x-0 top-full z-10 mt-1 flex max-h-80 flex-col gap-1 overflow-y-auto rounded-md border border-border bg-popover p-2 text-xs text-muted-foreground shadow-lg">
          {matches.length === 0 ? (
            <p role="status">{t('map_search_no_match', { query: result.query })}</p>
          ) : (
            <>
              <p role="status">{t('map_search_count', { count: matches.length })}</p>
              <ul className="flex flex-col gap-0.5" aria-label={t('map_search_results')}>
                {matches.slice(0, SEARCH_LIST_MAX).map((m) => (
                  <li key={m.key}>
                    <Button
                      variant="ghost"
                      className="flex h-auto w-full flex-col items-start whitespace-normal px-2 py-1.5 text-left text-sm font-normal text-foreground pointer-coarse:min-h-11"
                      onClick={() => {
                        onSearchPick?.(m.key, m.hidden);
                        close();
                      }}
                    >
                      <span className="truncate">{m.name}</span>
                      {m.hidden && (
                        <span className="text-xs text-muted-foreground">
                          {t('map_search_hidden_show')}
                        </span>
                      )}
                    </Button>
                  </li>
                ))}
              </ul>
              {matches.length > SEARCH_LIST_MAX && (
                <p>{t('map_search_more', { count: matches.length - SEARCH_LIST_MAX })}</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
