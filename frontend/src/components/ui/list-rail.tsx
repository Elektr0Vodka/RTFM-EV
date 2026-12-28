import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
  type WheelEvent,
} from 'react';

import { useRailIdle } from '../../hooks/useRailIdle';
import { cn } from '@/lib/utils';

/** A place in the list the rail can jump to. */
export interface RailMark {
  id: string;
  /** Index of the group's first row. */
  start: number;
  count: number;
  label: string;
  /** The count in words, "66 contacts". */
  countLabel: string;
}

export interface ListRailProps {
  /** Accessible name of the rail. */
  label: string;
  /** The element that scrolls the list. */
  scrollRef: RefObject<HTMLElement | null>;
  /** Rows without a filter: decides whether the strip is kept free. */
  totalRows: number;
  /** Rows shown. */
  rowCount: number;
  /** The height of a row, or about that when `rowTop` knows better. */
  rowHeight: number;
  /** Where a row starts, for a list whose rows differ in height. */
  rowTop?: (row: number) => number;
  /**
   * The row at the top and whether the end is in view, for a list that has only
   * part of its rows loaded: its scroll position says nothing about the whole.
   */
  position?: () => { row: number; atEnd: boolean };
  /** Room to leave above and below a slim rail, in pixels, for buttons over the list. */
  inset?: { top: number; bottom: number };
  /**
   * Over the list's right padding, beside its scrollbar, for a narrow list: takes
   * no width and leaves out the name of the group, which a tick shows when pointed at.
   */
  slim?: boolean;
  /** The marks for the rows shown, at most `max`. Stable while its input is. */
  buildMarks: (max: number) => RailMark[];
  onJump: (row: number) => void;
}

const TICK_SPACE = 24;
/** What the group's name (7rem), the gap and the padding take of the height. */
const NAME_SPACE = 144;
/** The same without the name. */
const SLIM_SPACE = 24;
const MAX_MARKS = 24;
const NO_MARKS: RailMark[] = [];
const NO_INSET = { top: 0, bottom: 0 };
/** A list at least this wide has room for a tick's full label. */
const WIDE_LIST = 480;

/** The list's visible height (0 until it is laid out), the width of its scrollbar, and if it is wide. */
function useListSize(ref: RefObject<HTMLElement | null>): {
  height: number;
  scrollbar: number;
  wide: boolean;
} {
  const [height, setHeight] = useState(0);
  const [scrollbar, setScrollbar] = useState(0);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const read = () => {
      setHeight(element.clientHeight);
      setScrollbar(element.offsetWidth - element.clientWidth);
      setWide(element.clientWidth >= WIDE_LIST);
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return { height, scrollbar, wide };
}

/**
 * A rail beside a long list: a tick per group, a fill for
 * how far the list is scrolled and the name of the group on top. It fades when
 * the list is left alone (`useRailIdle`). It knows nothing about the rows: the
 * marks come from the list's own order, not from the page, because a windowed
 * list has only the visible rows in the page.
 */
export const ListRail = memo(function ListRail({
  label,
  scrollRef,
  totalRows,
  rowCount,
  rowHeight,
  rowTop,
  slim = false,
  position,
  inset = NO_INSET,
  buildMarks,
  onJump,
}: ListRailProps) {
  const { height, scrollbar, wide } = useListSize(scrollRef);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const tickRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Kept free for the whole list, so a filter never moves the columns.
  const reserved = height > 0 && totalRows * rowHeight > 2 * height;
  const long = reserved && rowCount * rowHeight > 2 * height;
  const space = height - inset.top - inset.bottom - (slim ? SLIM_SPACE : NAME_SPACE);
  const max = Math.max(2, Math.min(MAX_MARKS, Math.floor(space / TICK_SPACE)));
  const marks = useMemo(() => {
    if (!long) return NO_MARKS;
    const built = buildMarks(max);
    return built.length < 2 ? NO_MARKS : built;
  }, [long, max, buildMarks]);

  const [current, setCurrent] = useState(0);
  // The tick clicked for a group at the end of the list, which cannot reach the top.
  const clickedRef = useRef<{ id: string; atEnd: boolean } | null>(null);

  const topOf = useCallback((row: number) => rowTop?.(row) ?? row * rowHeight, [rowTop, rowHeight]);
  const paint = useCallback(() => {
    const list = scrollRef.current;
    if (!list || marks.length === 0) return;
    const count = marks.length;
    const lastTop = Math.max(0, list.scrollHeight - list.clientHeight);
    const place = position?.();
    const atEnd = place ? place.atEnd : list.scrollTop >= lastTop - 1;
    // The header sticks inside the list, so row 0 is on top at scrollTop 0. The
    // small addition covers a scroll position rounded down to a device pixel.
    const top = place ? place.row : list.scrollTop + 1;
    const startOf = (mark: RailMark) => (place ? mark.start : topOf(mark.start));
    const last = place ? marks[count - 1].start + marks[count - 1].count : lastTop;
    let index = 0;
    while (index + 1 < count && startOf(marks[index + 1]) <= top) index++;

    // Ticks are evenly spaced: the fill runs from one group's start to the next.
    const from = Math.min(last, startOf(marks[index]));
    const to = index + 1 < count ? Math.min(last, startOf(marks[index + 1])) : last;
    const part = to > from ? Math.min(1, Math.max(0, (top - from) / (to - from))) : 1;
    const end = index + 1 < count ? (index + 1.5) / count : 1;
    const begin = (index + 0.5) / count;
    const fill = atEnd ? 1 : begin + (end - begin) * part;
    if (fillRef.current) fillRef.current.style.transform = `scaleY(${fill.toFixed(4)})`;

    const clicked = clickedRef.current;
    if (atEnd) {
      const chosen = clicked ? marks.findIndex((mark) => mark.id === clicked.id) : -1;
      if (clicked) clicked.atEnd = true;
      index = chosen > index ? chosen : count - 1;
    } else if (clicked?.atEnd) {
      clickedRef.current = null;
    }
    setCurrent(index);
  }, [scrollRef, marks, topOf, position]);

  useLayoutEffect(paint, [paint, height]);
  useEffect(() => {
    const list = scrollRef.current;
    if (!list || marks.length === 0) return;
    let frame = 0;
    const queue = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        paint();
      });
    };
    // Scrolling by hand takes over from the jump that was clicked. Chrome goes on
    // with a smooth scroll after a turn of the wheel, so it is stopped here.
    const forget = () => {
      if (!clickedRef.current) return;
      clickedRef.current = null;
      list.scrollTo({ top: list.scrollTop, behavior: 'instant' });
    };
    list.addEventListener('scroll', queue, { passive: true });
    list.addEventListener('wheel', forget, { passive: true });
    // A windowed list can set its height after the rail has painted, for example
    // when a theme with other rows is chosen. No scroll event follows then.
    const observer = new ResizeObserver(queue);
    for (const child of list.children) observer.observe(child);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      list.removeEventListener('scroll', queue);
      list.removeEventListener('wheel', forget);
    };
  }, [scrollRef, marks, paint]);

  const [hovered, setHovered] = useState(false);
  // Focus that came from a click does not count: it stays on the tick, and the
  // rail would never fade again.
  const [keyboard, setKeyboard] = useState(false);
  const pressedRef = useRef(false);
  const idle = useRailIdle(scrollRef, stripRef, marks.length > 0, hovered || keyboard);
  // A tick or the whole rail can go away under the pointer or the focus, and
  // then no leave or blur event comes.
  useEffect(() => {
    if (!stripRef.current?.contains(document.activeElement)) setKeyboard(false);
    if (!reserved) setHovered(false);
  }, [marks, reserved]);

  // By id: a group that appears or goes moves the other ticks.
  const [focused, setFocused] = useState<string | null>(null);
  const focusedIndex = marks.findIndex((mark) => mark.id === focused);
  const tabStop = focusedIndex >= 0 ? focusedIndex : Math.min(current, marks.length - 1);

  const onKeyDown = (event: KeyboardEvent) => {
    const last = marks.length - 1;
    const next = {
      ArrowDown: Math.min(last, tabStop + 1),
      ArrowUp: Math.max(0, tabStop - 1),
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    setKeyboard(true);
    event.preventDefault();
    tickRefs.current[next]?.focus();
  };

  // The strip stands beside the list, so the browser has nothing to scroll here.
  // Without this the wheel would be dead right after a click on a tick.
  const onWheel = (event: WheelEvent) => {
    const list = scrollRef.current;
    if (!list || event.ctrlKey) return;
    clickedRef.current = null;
    const unit = [1, rowHeight, list.clientHeight][event.deltaMode] ?? 1;
    list.scrollBy({ top: event.deltaY * unit, behavior: 'instant' });
  };

  if (!reserved) return null;
  return (
    <div
      ref={stripRef}
      data-slot="list-rail-strip"
      data-idle={idle}
      className={cn(slim ? 'pointer-events-none absolute z-10 w-3' : 'relative w-7 shrink-0')}
      style={slim ? { right: scrollbar, ...inset } : undefined}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onWheel={onWheel}
    >
      {marks.length > 0 && (
        <nav
          aria-label={label}
          data-slot="list-rail"
          className={cn(
            'absolute inset-0 z-20 flex flex-col gap-2 py-3 transition-opacity duration-300',
            idle === 'faded' && 'opacity-30',
            idle === 'gone' ? 'pointer-events-none opacity-0' : 'pointer-events-auto'
          )}
        >
          {/* A fixed length: with the length of the name the ticks would move
              under the pointer whenever the group changes. */}
          {!slim && (
            <p
              aria-hidden="true"
              data-slot="list-rail-current"
              className="m-0 min-h-0 shrink basis-28 self-center truncate text-end text-xs font-semibold leading-7 text-muted-foreground [writing-mode:vertical-rl]"
            >
              {marks[Math.min(current, marks.length - 1)].label}
            </p>
          )}
          <div className="relative min-h-0 flex-1">
            <span
              aria-hidden="true"
              className={cn(
                'absolute inset-y-0 w-0.5 bg-border',
                slim ? 'left-[5px]' : 'left-[13px]'
              )}
            >
              {/* `paint` writes the transform. Tailwind's scale classes set another
                  property, which would multiply with it. */}
              <span
                ref={fillRef}
                data-slot="list-rail-fill"
                className="block h-full origin-top bg-primary"
              />
            </span>
            <div className="relative flex h-full flex-col" onKeyDown={onKeyDown}>
              {marks.map((mark, index) => {
                const active = index === current;
                return (
                  <button
                    key={mark.id}
                    ref={(element) => {
                      tickRefs.current[index] = element;
                    }}
                    type="button"
                    data-slot="list-rail-tick"
                    aria-label={`${mark.label}, ${mark.countLabel}`}
                    aria-current={active ? 'location' : undefined}
                    tabIndex={index === tabStop ? 0 : -1}
                    className="group relative flex min-h-0 flex-1 items-center justify-center rounded-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    onPointerDown={() => {
                      pressedRef.current = true;
                    }}
                    onFocus={() => {
                      setFocused(mark.id);
                      setKeyboard(!pressedRef.current);
                      pressedRef.current = false;
                    }}
                    onBlur={() => {
                      setFocused(null);
                      setKeyboard(false);
                    }}
                    onClick={() => {
                      pressedRef.current = false;
                      clickedRef.current = { id: mark.id, atEnd: false };
                      onJump(mark.start);
                      // At the end of the list nothing moves, so no scroll event
                      // follows for a group that is in view already.
                      const list = scrollRef.current;
                      if (!list) return;
                      const lastTop = list.scrollHeight - list.clientHeight;
                      if (position || topOf(mark.start) >= lastTop - 1) paint();
                    }}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'rounded-full',
                        slim ? 'ring-1 ring-card' : 'ring-2 ring-background',
                        active
                          ? cn('h-1.5 bg-primary', slim ? 'w-2.5' : 'w-5')
                          : cn(
                              'h-1 bg-muted-foreground group-hover:bg-foreground',
                              slim ? 'w-1.5' : 'w-3'
                            )
                      )}
                    />
                    <span
                      aria-hidden="true"
                      data-slot="list-rail-label"
                      className={cn(
                        'pointer-events-none absolute right-full top-1/2 mr-1.5 hidden w-max -translate-y-1/2 truncate rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md group-hover:block group-focus-visible:block',
                        // A narrow list has less room for it than the longest name takes.
                        slim && !wide ? 'max-w-52' : 'max-w-80'
                      )}
                    >
                      <span className="font-medium">{mark.label}</span>
                      <span className="text-muted-foreground"> · {mark.countLabel}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </nav>
      )}
    </div>
  );
});
