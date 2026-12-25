// The node sheet of the chip arrangement (MCEU themes): what the other themes
// show in a popup at the node stands here in one sheet at the bottom left of the
// map, or along the bottom on a phone. Folded it is one row; opened, the facts
// and actions of `NodeMapPopup` are under that row.
//
// It publishes its place on the map's root, so that what floats on the map can
// keep clear of it (themes-mceu-map.css):
//   --node-sheet-bottom  its lower edge, from the bottom of the map
//   --node-sheet-top     its upper edge, from the bottom of the map

import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { ChevronUp, Star, X } from 'lucide-react';

import { cn } from '../lib/utils';
import { Button } from '../components/ui/button';
import { useDismiss } from '../hooks/useDismiss';
import { useIsMobile } from './controls/breakpoints';
import {
  NodeActions,
  NodeFacts,
  NodeStatusLine,
  nodeDisplayName,
  type NodeMapPopupProps,
} from './NodeMapPopup';
import { isBool, usePersistedMapSetting } from './usePersistedMapSetting';

const BODY_ID = 'map-node-sheet-body';
const NAME_ID = 'map-node-sheet-name';
/** Room under the sheet: the map's own margin, and the gap to the playback bar. */
const MARGIN_PX = 12;
const BAR_GAP_PX = 8;

export interface NodeSheetProps extends NodeMapPopupProps {
  onClose: () => void;
  /** The playback bar while it is shown; the sheet stands above it. */
  playbackBar: HTMLElement | null;
  /** True while an Escape is meant for something else (it woke the screensaver). */
  ignoreEscape?: () => boolean;
}

export function NodeSheet({ onClose, playbackBar, ignoreEscape, ...node }: NodeSheetProps) {
  const { t, contact, roleColor, onOpenDetails } = node;
  const [open, setOpen] = usePersistedMapSetting('node-sheet-open', false, isBool);
  const phone = useIsMobile();
  const sheetRef = useRef<HTMLElement>(null);

  // --- Place ------------------------------------------------------------------
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    const map = sheet?.parentElement;
    if (!sheet || !map) return;
    const publish = () => {
      const mapBottom = map.getBoundingClientRect().bottom;
      const bottom = playbackBar
        ? mapBottom - playbackBar.getBoundingClientRect().top + BAR_GAP_PX
        : phone
          ? 0
          : MARGIN_PX;
      map.style.setProperty('--node-sheet-bottom', `${Math.round(bottom)}px`);
      map.style.setProperty('--node-sheet-top', `${Math.round(bottom + sheet.offsetHeight)}px`);
    };
    publish();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(publish);
    for (const el of [sheet, map, playbackBar]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [playbackBar, phone]);
  useLayoutEffect(() => {
    const map = sheetRef.current?.parentElement;
    return () => {
      map?.style.removeProperty('--node-sheet-bottom');
      map?.style.removeProperty('--node-sheet-top');
    };
  }, []);

  // --- Focus --------------------------------------------------------------------
  // Into the sheet for every node that is picked, so its name is read out and Tab
  // goes on inside. Back to where it came from when the sheet closes around it.
  const returnRef = useRef<Element | null>(null);
  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    if (!sheet.contains(document.activeElement)) returnRef.current = document.activeElement;
    sheet.focus({ preventScroll: true });
  }, [contact.public_key]);
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    return () => {
      if (!sheet?.contains(document.activeElement)) return;
      const back = returnRef.current;
      const target =
        back instanceof HTMLElement && back.isConnected && back !== document.body
          ? back
          : sheet.parentElement?.querySelector<HTMLElement>('canvas.maplibregl-canvas');
      target?.focus({ preventScroll: true });
    };
  }, []);

  // --- Escape -------------------------------------------------------------------
  // One layer at a time: the open menu, then the sheet or the card, whichever has
  // the focus.
  const menuOpen = () => !!sheetRef.current?.querySelector('[aria-haspopup][aria-expanded="true"]');
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented || menuOpen() || ignoreEscape?.()) return;
    e.preventDefault();
    onClose();
  };
  useDismiss({
    enabled: true,
    inside: [sheetRef],
    outside: false,
    skipHandledEscape: true,
    onDismiss: () => {
      const card = sheetRef.current?.parentElement?.querySelector('[data-slot="map-card"]');
      if (!card && !menuOpen() && !ignoreEscape?.()) onClose();
    },
  });

  const name = nodeDisplayName(contact);
  return (
    <section
      ref={sheetRef}
      aria-labelledby={NAME_ID}
      tabIndex={-1}
      data-slot="node-sheet"
      data-state={open ? 'open' : 'folded'}
      data-flush={phone && !playbackBar ? '' : undefined}
      data-testid="node-sheet"
      className="pointer-events-auto absolute z-map-chrome flex flex-col text-sm text-card-foreground outline-hidden"
      onKeyDown={onKeyDown}
    >
      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="ghost"
          data-slot="node-sheet-toggle"
          aria-expanded={open}
          aria-controls={open ? BODY_ID : undefined}
          className="h-auto min-h-11 min-w-0 flex-1 justify-start gap-2.5 whitespace-normal px-1 py-0 text-left font-normal"
          onClick={() => setOpen(!open)}
        >
          <span
            data-slot="node-sheet-role"
            className="ml-0.5 h-3 w-3 flex-none rounded-full"
            style={{ backgroundColor: roleColor }}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span id={NAME_ID} data-slot="node-sheet-name" className="truncate font-semibold">
                {name}
              </span>
              {contact.favorite && (
                <Star
                  className="h-3.5 w-3.5 flex-none text-favorite"
                  aria-label={t('map_popup_favorite')}
                />
              )}
            </span>
            <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
              <NodeStatusLine {...node} />
            </span>
          </span>
          <ChevronUp
            className={cn('h-4 w-4 flex-none text-muted-foreground', open && 'rotate-180')}
            aria-hidden="true"
          />
        </Button>
        {onOpenDetails && (
          <Button size="sm" className="pointer-coarse:h-11" onClick={onOpenDetails}>
            {t('map_node_details')}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="flex-none pointer-coarse:h-11 pointer-coarse:w-11"
          aria-label={t('common_close')}
          title={t('common_close')}
          onClick={onClose}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
      {open && (
        // Keyed by node: the next node starts at the top with nothing of this one.
        <div
          key={contact.public_key}
          id={BODY_ID}
          data-slot="node-sheet-body"
          className="mt-2 flex min-h-0 flex-col border-t border-border"
        >
          <div className="min-h-0 overflow-y-auto overscroll-contain">
            <NodeFacts {...node} />
          </div>
          <div data-slot="node-sheet-actions" className="shrink-0">
            <NodeActions {...node} inSheet />
          </div>
        </div>
      )}
    </section>
  );
}
