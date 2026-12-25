import { createContext, useCallback, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { usePlotArea } from 'recharts';

// Where the plot of a chart is, for what is drawn over it (EventMarksLayer).
// A recharts chart tells it itself: ResponsiveContainer adds <PlotProbe/> to the
// chart while a wrapper asks for it. It draws nothing and changes no scale.

export interface PlotArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlotStore {
  get: () => PlotArea | null;
  set: (area: PlotArea) => void;
  subscribe: (listener: () => void) => () => void;
}

function createPlotStore(): PlotStore {
  let area: PlotArea | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => area,
    set: (next) => {
      if (
        area &&
        area.x === next.x &&
        area.y === next.y &&
        area.width === next.width &&
        area.height === next.height
      ) {
        return;
      }
      area = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** One per chart. Kept outside React state so the chart does not render again for it. */
export function usePlotStore(): PlotStore {
  return useState(createPlotStore)[0];
}

export const PlotStoreContext = createContext<PlotStore | null>(null);

/** Goes inside a recharts chart. */
export function PlotProbe({ store }: { store: PlotStore }) {
  const area = usePlotArea();
  const x = area?.x;
  const y = area?.y;
  const width = area?.width;
  const height = area?.height;
  useLayoutEffect(() => {
    if (x === undefined || y === undefined || !width || !height) return;
    store.set({ x, y, width, height });
  }, [store, x, y, width, height]);
  return null;
}

export interface PlotBox {
  left: number;
  width: number;
  /** Bottom of the plot. */
  bottom: number;
}

/** Room around the plot of a hand-drawn chart, in the units of its viewBox. */
export interface PlotPads {
  right?: number;
  bottom?: number;
  /** The numbers are fractions of the chart instead. */
  relative?: boolean;
}

/** Used until the chart is measured (and in jsdom, which has no layout). */
const FALLBACK = { width: 360, height: 200 };

const isChartSvg = (svg: Element) => !svg.closest('button');

/**
 * The plot in pixels inside `container`, below a strip of `strip` pixels. Follows
 * resizes. `left` is the fraction of the chart's width its Y axis takes; it and
 * `pads` are only used for a chart that does not report its plot itself.
 */
export function usePlotBox(
  container: HTMLElement | null,
  store: PlotStore,
  strip: number,
  left: number,
  pads?: PlotPads
): PlotBox {
  const area = useSyncExternalStore(store.subscribe, store.get);
  const padRight = pads?.right ?? 0;
  const padBottom = pads?.bottom ?? 0;
  const relative = pads?.relative ?? false;
  const measure = useCallback((): PlotBox => {
    const surface =
      container?.querySelector('.recharts-wrapper') ??
      [...(container?.querySelectorAll('svg') ?? [])].find(isChartSvg);
    const outer = container?.getBoundingClientRect();
    const inner = surface?.getBoundingClientRect();
    if (!container || !surface || !outer || !inner || inner.width === 0) {
      return {
        left: area?.x ?? left * FALLBACK.width,
        width: area?.width ?? (1 - left) * FALLBACK.width,
        bottom: strip + (area ? area.y + area.height : FALLBACK.height),
      };
    }
    // A dialog that is opening is scaled down; its layout is not.
    const scale = outer.width / container.offsetWidth || 1;
    const x = (inner.left - outer.left) / scale;
    const y = (inner.top - outer.top) / scale;
    const width = inner.width / scale;
    const height = inner.height / scale;
    if (area) return { left: x + area.x, width: area.width, bottom: y + area.y + area.height };
    const [, , vbWidth, vbHeight] = relative
      ? [0, 0, 1, 1]
      : (surface.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
    const right = vbWidth ? (padRight / vbWidth) * width : padRight;
    const bottom = vbHeight ? (padBottom / vbHeight) * height : padBottom;
    return {
      left: x + left * width,
      width: Math.max(1, width - left * width - right),
      bottom: y + height - bottom,
    };
  }, [container, area, strip, left, padRight, padBottom, relative]);

  const [box, setBox] = useState<PlotBox>(measure);
  useLayoutEffect(() => {
    const read = () => {
      const next = measure();
      setBox((prev) =>
        Math.abs(prev.left - next.left) < 0.5 &&
        Math.abs(prev.width - next.width) < 0.5 &&
        Math.abs(prev.bottom - next.bottom) < 0.5
          ? prev
          : next
      );
    };
    read();
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    // The padding counts: the strip above the chart may arrive in a transition.
    observer.observe(container, { box: 'border-box' });
    return () => observer.disconnect();
  }, [container, measure]);
  return box;
}
