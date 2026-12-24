import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useT } from '../../i18n';
import { Button } from '../../components/ui/button';
import { MapChip, type MapChipItem } from '../../components/ui/map-chip';
import { prefersReducedMotion } from '../../utils/a11y';

export interface MapChipRowProps {
  /** The map's main layers, before the divider. */
  main: MapChipItem[];
  rest: MapChipItem[];
  /** Id of the chip whose card is open. */
  openId: string | null;
  /** DOM id of the card, for `aria-controls`. */
  cardId: string;
  onOpen: (id: string) => void;
}

/** A mouse drag shorter than this is a click on a chip. */
const DRAG_START_PX = 6;
const EDGE_PX = 4;

/**
 * The layer chips: a tap on a chip switches its layer, its arrow part opens the
 * layer's card. The row scrolls sideways by touch, wheel, mouse drag and arrow
 * buttons (mouse only), and fades at an end where more chips follow.
 */
export function MapChipRow({ main, rest, openId, cardId, onOpen }: MapChipRowProps) {
  const t = useT();
  const rowRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  const sync = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    const left = row.scrollLeft > EDGE_PX;
    const right = row.scrollLeft + row.clientWidth < row.scrollWidth - EDGE_PX;
    setMore((cur) => (cur.left === left && cur.right === right ? cur : { left, right }));
  }, []);

  // A chip grows with its tick and count, so look again after every render.
  useEffect(sync);
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    // React listens to wheel events passively; this one must stop the map's zoom
    // and the page's scroll.
    const onWheel = (e: WheelEvent) => {
      if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (row.scrollWidth <= row.clientWidth) return;
      e.preventDefault();
      row.scrollLeft += e.deltaY;
    };
    row.addEventListener('wheel', onWheel, { passive: false });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync);
    ro?.observe(row);
    return () => {
      row.removeEventListener('wheel', onWheel);
      ro?.disconnect();
    };
  }, [sync]);

  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null);
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !(e.buttons & 1)) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < DRAG_START_PX) return;
    if (!d.moved) {
      d.moved = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    e.currentTarget.scrollLeft = d.from - dx;
  };

  const arrow = (dir: 'left' | 'right', icon: ReactNode) =>
    more[dir] && (
      // The keyboard moves the row with the focus, so this is for the mouse only.
      <Button
        variant="ghost"
        size="icon-sm"
        tabIndex={-1}
        aria-hidden
        data-slot="map-chip-arrow"
        data-dir={dir}
        onClick={() => {
          const row = rowRef.current;
          row?.scrollBy({
            left: (dir === 'left' ? -0.7 : 0.7) * row.clientWidth,
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          });
        }}
      >
        {icon}
      </Button>
    );

  const chip = (item: MapChipItem) => (
    <MapChip key={item.id} chip={item} open={openId === item.id} cardId={cardId} onOpen={onOpen} />
  );
  return (
    <div className="pointer-events-auto relative min-w-0">
      <div
        ref={rowRef}
        role="group"
        aria-label={t('map_group_layers')}
        data-slot="map-chips"
        data-more-left={more.left ? '' : undefined}
        data-more-right={more.right ? '' : undefined}
        // The padding keeps the chips' shadow and focus ring inside the scroller.
        className="-m-1.5 flex items-center gap-2 overflow-x-auto overscroll-x-contain p-1.5 scroll-px-16 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onScroll={sync}
        onPointerDown={(e) => {
          drag.current =
            e.pointerType === 'mouse' && e.button === 0
              ? { x: e.clientX, from: e.currentTarget.scrollLeft, moved: false }
              : null;
        }}
        onPointerMove={onPointerMove}
        // The click that ends a drag does not switch the chip under the pointer.
        onClickCapture={(e) => {
          if (drag.current?.moved && e.detail > 0) {
            e.preventDefault();
            e.stopPropagation();
          }
          drag.current = null;
        }}
        // A chip that is clicked under the faded end comes out of it.
        onClick={(e) =>
          (e.target as Element)
            .closest('[data-slot="map-chip"]')
            ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
        }
      >
        {main.map(chip)}
        {main.length > 0 && rest.length > 0 && <span aria-hidden data-slot="map-chip-divider" />}
        {rest.map(chip)}
      </div>
      {arrow('left', <ChevronLeft size={16} aria-hidden />)}
      {arrow('right', <ChevronRight size={16} aria-hidden />)}
    </div>
  );
}
