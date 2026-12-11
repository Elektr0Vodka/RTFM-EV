import { X } from 'lucide-react';
import { useT } from '../i18n';
import { LineOfSightPanel, type LosEndpoint, type LosWorstPoint } from './LineOfSightPanel';
import { Button } from '../components/ui/button';

/** Points of the map tool: a click fills A, then B; a third click starts over at A. */
export function nextLosPoints(
  cur: { a: LosEndpoint | null; b: LosEndpoint | null },
  p: LosEndpoint
): { a: LosEndpoint | null; b: LosEndpoint | null } {
  if (!cur.a) return { a: p, b: cur.b };
  if (!cur.b) return { a: cur.a, b: p };
  return { a: p, b: null };
}

interface LineOfSightMapPanelProps {
  a: LosEndpoint | null;
  b: LosEndpoint | null;
  radioFreqMhz?: number | null;
  onWorstPoint: (p: LosWorstPoint | null) => void;
  onClear: () => void;
  onClose: () => void;
}

/** The map tool's floating panel (top right of the map). */
export function LineOfSightMapPanel({
  a,
  b,
  radioFreqMhz,
  onWorstPoint,
  onClear,
  onClose,
}: LineOfSightMapPanelProps) {
  const t = useT();
  return (
    <div
      className="pointer-events-auto absolute right-14 top-3 z-map-panel flex max-h-[calc(100%-1.5rem)] w-[min(26rem,calc(100%-7.5rem))] flex-col rounded-md border border-border bg-popover text-popover-foreground shadow-lg"
      data-testid="los-map-panel"
      role="region"
      aria-label={t('los_title')}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <span className="text-sm font-semibold">{t('los_title')}</span>
        <div className="flex items-center gap-2">
          {(a || b) && (
            <Button
              variant="link"
              size="inline"
              type="button"
              className="text-xs"
              onClick={onClear}
            >
              {t('los_map_clear')}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            type="button"
            aria-label={t('los_map_close')}
            title={t('los_map_close')}
            className="text-muted-foreground hover:bg-accent/50 hover:text-foreground"
            onClick={onClose}
          >
            <X size={16} aria-hidden />
          </Button>
        </div>
      </div>
      <div className="overflow-y-auto p-3">
        {!(a && b) && <p className="mb-2 text-xs text-muted-foreground">{t('los_map_hint')}</p>}
        <LineOfSightPanel
          a={a}
          b={b}
          radioFreqMhz={radioFreqMhz}
          onWorstPoint={onWorstPoint}
          compact
          shareable
        />
      </div>
    </div>
  );
}
