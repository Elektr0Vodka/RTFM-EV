import { Antenna } from 'lucide-react';

import type { LanObserverName } from '../../hooks/useLanObserverNames';

/** The mark of a LAN observer: every row and view with its data carries it. */
export function LanObserverChip({ observer }: { observer: LanObserverName }) {
  return (
    <span className="inline-flex min-w-0 max-w-48 items-center gap-1 rounded border border-dashed border-info/60 bg-info/10 px-1.5 py-0.5 text-micro text-foreground">
      <Antenna className="h-3 w-3 shrink-0" aria-hidden />
      {observer.color && (
        <span
          aria-hidden="true"
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: observer.color }}
        />
      )}
      <span className="truncate">{observer.name}</span>
    </span>
  );
}
