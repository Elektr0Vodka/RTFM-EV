import { useEffect, useRef, useState } from 'react';

import { useT } from '../../i18n';
import { usePlotBox, type PlotPads, type PlotStore } from './markPlot';
import type { MarkScale } from './markScale';

/** A press that moves less than this is one moment, not a period. */
const DRAG_PX = 5;

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/**
 * "Mark this moment": the plot of a chart while it waits for a press (a moment)
 * or a drag (a period). Escape gives it up.
 */
export function MarkPick({
  container,
  scale,
  plot,
  strip,
  plotLeft = 0,
  pads,
  onPick,
  onCancel,
}: {
  container: HTMLElement | null;
  scale: MarkScale;
  plot: PlotStore;
  strip: number;
  plotLeft?: number;
  pads?: PlotPads;
  onPick: (start: number, end: number | null) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const box = usePlotBox(container, plot, strip, plotLeft, pads);
  const area = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  useEffect(() => area.current?.focus({ preventScroll: true }), []);

  /** Pixels from the left of the plot. */
  const at = (e: React.PointerEvent): number => {
    const rect = area.current!.getBoundingClientRect();
    const scaled = rect.width ? box.width / rect.width : 1;
    return Math.max(0, Math.min(box.width, (e.clientX - rect.left) * scaled));
  };

  const release = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (!drag) return;
    const to = at(e);
    setDrag(null);
    const [a, b] = [drag.from, to].sort((x, y) => x - y);
    if (b - a < DRAG_PX) {
      onPick(Math.round(scale.pick(drag.from / box.width).start), null);
      return;
    }
    const start = Math.round(scale.pick(a / box.width).start);
    const end = Math.round(scale.pick(b / box.width).end);
    onPick(start, end > start ? end : null);
  };

  return (
    <div
      ref={area}
      role="application"
      tabIndex={-1}
      aria-label={t('event_marks_pick_hint')}
      data-testid="event-mark-pick"
      className="absolute z-20 cursor-crosshair touch-none rounded border border-dashed border-primary bg-primary/5 outline-none"
      style={{ left: box.left, width: box.width, top: strip, height: box.bottom - strip }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        const from = at(e);
        setDrag({ from, to: from });
      }}
      onPointerMove={(e) => {
        e.stopPropagation();
        if (drag) setDrag({ from: drag.from, to: at(e) });
      }}
      onPointerUp={release}
      onPointerCancel={() => setDrag(null)}
      onMouseDown={stop}
      onClick={stop}
      onDoubleClick={stop}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        e.preventDefault();
        onCancel();
      }}
    >
      {drag && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 border-x border-primary bg-primary/20"
          style={{ left: Math.min(drag.from, drag.to), width: Math.abs(drag.to - drag.from) }}
        />
      )}
      <span className="pointer-events-none absolute left-1 right-1 top-1 text-center text-micro text-foreground">
        <span className="rounded bg-background/90 px-1.5 py-0.5">{t('event_marks_pick_hint')}</span>
      </span>
    </div>
  );
}
