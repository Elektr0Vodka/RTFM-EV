import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { moveMenuFocus } from '../components/ui/overlay';
import { useDismiss } from '../hooks/useDismiss';
import { useT } from '../i18n';
import { formatDateTime } from '../utils/dateTimeFormat';
import type { BuddyTarget } from './buddyCatalog';
import { getBuddyHistory } from './buddyHistory';
import { getBuddyMute, muteBuddyFor, muteBuddyUntilReload, unmuteBuddy } from './buddyPrefs';
import {
  getBuddyTourState,
  isBuddyTourAvailable,
  resumeBuddyTour,
  startBuddyTour,
} from './buddyTour';
import { placeMenu } from './buddyTourPlacement';
import { BUDDY_TOUR_IDS } from './buddyTourSteps';
import { Button } from '../components/ui/button';

export type BuddyMenuView = 'menu' | 'recap';

export interface BuddyMenuProps {
  /** The buddy on screen; the menu is placed next to it. */
  anchor: HTMLElement;
  initialView: BuddyMenuView;
  /** Manual section for the page on screen, or null when it has none. */
  helpTarget: BuddyTarget | null;
  zIndex: string;
  onOpenTarget: (target: BuddyTarget) => void;
  onHide: () => void;
  onClose: () => void;
}

const MUTE_15_MINUTES_MS = 15 * 60 * 1000;
const MUTE_1_HOUR_MS = 60 * 60 * 1000;
const ITEM_CLASS =
  'w-full rounded px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground';

/** Width of the screen edges a phone keeps for itself (the variables of styles.css). */
function safeAreaInsets() {
  const style = getComputedStyle(document.documentElement);
  const inset = (side: string) => parseFloat(style.getPropertyValue(`--safe-area-${side}`)) || 0;
  return { top: inset('top'), right: inset('right'), bottom: inset('bottom'), left: inset('left') };
}

/** Put the menu by the buddy, as large as it is now and where the buddy is now. */
function placeBy(menu: HTMLElement, anchor: HTMLElement) {
  const spot = placeMenu(
    anchor.getBoundingClientRect(),
    // The whole height, also the part that scrolls.
    {
      width: menu.offsetWidth,
      height: menu.scrollHeight + menu.offsetHeight - menu.clientHeight,
    },
    { width: window.innerWidth, height: window.innerHeight },
    safeAreaInsets()
  );
  menu.style.left = `${spot.left}px`;
  menu.style.top = `${spot.top}px`;
  menu.style.maxWidth = `${spot.maxWidth}px`;
  menu.style.maxHeight = `${spot.maxHeight}px`;
}

/**
 * What a single click on the desktop buddy opens: a recap of what it said or
 * kept back, help for the page on screen, the guided walkthrough, the mute,
 * and the way to another buddy or to none. Nothing here sends anything; every item navigates or
 * changes a browser-local setting.
 */
export function BuddyMenu({
  anchor,
  initialView,
  helpTarget,
  zIndex,
  onOpenTarget,
  onHide,
  onClose,
}: BuddyMenuProps) {
  const t = useT();
  const [view, setView] = useState<BuddyMenuView>(initialView);
  // Snapshots of the moment the menu opened: it closes as soon as the buddy speaks.
  const [entries] = useState(() => [...getBuddyHistory()].reverse());
  const [muted] = useState(() => getBuddyMute() !== null);
  // The tours that can be given with this radio, and whether each is paused.
  const [tours] = useState(() =>
    BUDDY_TOUR_IDS.filter((tour) => isBuddyTourAvailable(tour)).map((tour) => ({
      tour,
      paused: getBuddyTourState(tour).phase === 'paused',
    }))
  );
  const rootRef = useRef<HTMLDivElement>(null);

  // A press on the buddy itself is its own business (drag, or close and reopen).
  useDismiss({ enabled: true, inside: [rootRef, anchor], onDismiss: onClose });

  // The buddy walks and the window changes while the menu is open, so it is
  // placed again every frame. Before the first paint too.
  useLayoutEffect(() => {
    let frame = 0;
    const follow = () => {
      if (rootRef.current) placeBy(rootRef.current, anchor);
      frame = window.requestAnimationFrame(follow);
    };
    follow();
    return () => window.cancelAnimationFrame(frame);
  }, [anchor]);

  // Keyboard focus lands in the menu, so Escape and Tab work from the start.
  useEffect(() => {
    rootRef.current?.querySelector<HTMLElement>('button')?.focus();
  }, [view]);

  const run = (action: () => void) => () => {
    onClose();
    action();
  };

  return (
    <div
      ref={rootRef}
      role="menu"
      aria-label={t('buddy_menu_label')}
      data-buddy-menu={view}
      className="fixed w-64 overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
      style={{ zIndex }}
      onKeyDown={(event) => {
        if (moveMenuFocus(rootRef.current, event.key)) event.preventDefault();
      }}
    >
      {view === 'menu' ? (
        <>
          <button
            type="button"
            role="menuitem"
            className={ITEM_CLASS}
            onClick={() => setView('recap')}
          >
            {t('buddy_menu_recap')}
          </button>
          {helpTarget && (
            <button
              type="button"
              role="menuitem"
              className={ITEM_CLASS}
              onClick={run(() => onOpenTarget(helpTarget))}
            >
              {t('buddy_menu_help')}
            </button>
          )}
          {tours.map(({ tour, paused }) => {
            const key = tour === 'main' ? 'buddy_menu_tour' : `buddy_menu_tour_${tour}`;
            return (
              <button
                key={tour}
                type="button"
                role="menuitem"
                className={ITEM_CLASS}
                onClick={run(() => (paused ? resumeBuddyTour(tour) : startBuddyTour(tour)))}
              >
                {t(paused ? `${key}_resume` : key)}
              </button>
            );
          })}
          {muted ? (
            <button type="button" role="menuitem" className={ITEM_CLASS} onClick={run(unmuteBuddy)}>
              {t('buddy_menu_unmute')}
            </button>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                className={ITEM_CLASS}
                onClick={run(() => muteBuddyFor(MUTE_15_MINUTES_MS))}
              >
                {t('buddy_menu_mute_15m')}
              </button>
              <button
                type="button"
                role="menuitem"
                className={ITEM_CLASS}
                onClick={run(() => muteBuddyFor(MUTE_1_HOUR_MS))}
              >
                {t('buddy_menu_mute_1h')}
              </button>
              <button
                type="button"
                role="menuitem"
                className={ITEM_CLASS}
                onClick={run(muteBuddyUntilReload)}
              >
                {t('buddy_menu_mute_reload')}
              </button>
            </>
          )}
          <button
            type="button"
            role="menuitem"
            className={ITEM_CLASS}
            onClick={run(() => onOpenTarget({ kind: 'settings', section: 'appearance' }))}
          >
            {t('buddy_menu_switch')}
          </button>
          <button type="button" role="menuitem" className={ITEM_CLASS} onClick={run(onHide)}>
            {t('buddy_menu_hide')}
          </button>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2 border-b border-border px-1 pb-1 mb-1">
            <Button
              variant="ghost"
              size="2xs"
              type="button"
              className="hover:text-accent-foreground"
              onClick={() => setView('menu')}
            >
              {t('common_back')}
            </Button>
            <span className="text-sm font-medium">{t('buddy_recap_title')}</span>
          </div>
          {entries.length === 0 ? (
            <p className="px-2 py-2 text-sm text-muted-foreground">{t('buddy_recap_empty')}</p>
          ) : (
            <ul className="space-y-0.5">
              {entries.map((entry, index) => {
                const target = entry.target;
                const body = (
                  <>
                    <span className="block text-tiny text-muted-foreground">
                      {formatDateTime(entry.at, { hour: '2-digit', minute: '2-digit' })}
                      {!entry.shown && ` · ${t('buddy_recap_kept_back')}`}
                    </span>
                    <span className="block">{entry.text}</span>
                  </>
                );
                return (
                  <li key={`${entry.at}-${index}`} data-testid="buddy-recap-entry">
                    {target && target.kind !== 'recap' ? (
                      <button
                        type="button"
                        className={ITEM_CLASS}
                        onClick={run(() => onOpenTarget(target))}
                      >
                        {body}
                      </button>
                    ) : (
                      <div className="px-2 py-1.5 text-sm">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
