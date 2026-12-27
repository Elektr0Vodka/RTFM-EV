import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize, PencilRuler, Play, Settings2, X } from 'lucide-react';

import { Button } from '../components/ui/button';
import { useT } from '../i18n';
import { isWebglAvailable } from '../map/engine/webgl';
import { isMapScreensaverRunning } from '../map/screensaverRunning';
import { subscribeDistressArrivals, useOpenDistressAlarms } from '../stores/distressStore';
import { prefersReducedMotion } from '../utils/a11y';
import { cn } from '@/lib/utils';
import { setCockpitChatLog } from './chatLog';
import type { CockpitAppData } from './cockpitAppData';
import { canIdleStart, effectiveLayout, useCockpitPrefs, useIdleMinutes } from './cockpitSettings';
import { CockpitSettingsPanel } from './CockpitSettingsPanel';
import { boundText, CHAT_NAME_MAX } from './data/chatModel';
import { IdleTracker } from './idleTracker';
import {
  canStartFullScreen,
  cockpitScreensaverEnded,
  registerCockpitStarter,
  startCockpitScreensaver,
  type StartResult,
} from './startNow';
import { noStartOnKeyRepeat, tellStartRefusal } from './startNowNotice';
import { idleStartBlocked, installWakeGuard, type WakeGuard } from './wakeGuard';
import './cockpit.css';

// The scene and everything it draws with: its own chunk, loaded on first use.
const CockpitStage = lazy(() => import('./CockpitStage'));
const CockpitEditor = lazy(() => import('./CockpitEditor'));

const IDLE_CHECK_MS = 1000;
/** Under this width a drawer on the right would cover most of the scene. */
const EDITOR_SHEET_BELOW = 640;
/** The Cockpit page's buttons fade after this long without a pointer move. */
const BAR_HIDE_MS = 3500;

/** Whether two nodes are in the same layer on the body (the app, or one dialog). */
function sameLayer(a: Node, b: Node): boolean {
  const top = (node: Node) => {
    let at: Node = node;
    while (at.parentNode && at.parentNode !== document.body) at = at.parentNode;
    return at;
  };
  return top(a) === top(b);
}

export interface CockpitHostProps {
  data: CockpitAppData;
  /** The Cockpit page is the open page. */
  pageOpen: boolean;
  /** Leave the Cockpit page (Escape, the close button). */
  onClosePage: () => void;
}

/**
 * The cockpit over the app: as the Cockpit page (a full-window scene that
 * stays until the user leaves it) and as the screensaver that starts when
 * nobody touches the app for the set time.
 *
 * It is a layer on top of the app. Nothing under it is moved, hidden or
 * remounted, so on wake the open chat, its scroll position and a half-written
 * message are exactly where they were. As a screensaver it holds the focus
 * itself and switches the app under it off (`inert`) until the waking input
 * has settled (`wakeGuard.ts`): no text field has the keyboard in that time,
 * so neither a key nor an input method can write into the draft, and nothing
 * has to be put back afterwards. Then the focus and the selection return to
 * where they were. It does not start over an open dialog, behind a part of
 * the page that is in full screen, or on top of the map's own screensaver.
 */
export function CockpitHost({ data, pageOpen, onClosePage }: CockpitHostProps) {
  const t = useT();
  const prefs = useCockpitPrefs();
  const idleMinutes = useIdleMinutes();
  /** null until it is first needed: the probe takes a WebGL context for a moment. */
  const [webgl, setWebgl] = useState<boolean | null>(null);
  const [saver, setSaver] = useState<'off' | 'on' | 'shield'>('off');
  /** This run was started by hand: it does not follow the screensaver setting or the open page. */
  const [byHand, setByHand] = useState(false);
  const byHandRef = useRef(false);
  const [lost, setLost] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  /** On a narrow window: the editor's sheet has stepped aside to show the scene. */
  const [editorFolded, setEditorFolded] = useState(false);
  // The editor is a sheet along the bottom where a drawer on the right would cover
  // the screens: a narrow window, and any window that has the compact layout.
  const [windowSize, setWindowSize] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  useEffect(() => {
    if (!editorOpen) return;
    const measure = () => setWindowSize({ width: window.innerWidth, height: window.innerHeight });
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [editorOpen]);
  const editorSheet =
    windowSize.width < EDITOR_SHEET_BELOW ||
    effectiveLayout(prefs.layout, windowSize) === 'compact';
  const [barShown, setBarShown] = useState(true);
  const layerRef = useRef<HTMLDivElement>(null);
  const saverLayerRef = useRef<HTMLDivElement>(null);
  const announceRef = useRef<HTMLDivElement>(null);
  const saverRef = useRef(saver);
  saverRef.current = saver;
  /** What had the focus when the screensaver started, and the selection in it. */
  const focusedRef = useRef<HTMLElement | null>(null);
  const selectionRef = useRef<{ start: number; end: number } | null>(null);
  /** Where the focus goes when the page closes, when the screensaver had it before the page. */
  const pageReturnRef = useRef<HTMLElement | null>(null);
  const guardRef = useRef<WakeGuard | null>(null);
  // A distress call nobody acknowledged: its banner must be seen and read out,
  // and the app is inert under the screensaver.
  const alarms = useOpenDistressAlarms();
  const alarmOpen = alarms.length > 0;
  const alarmFrom = alarmOpen ? boundText(alarms[0].sender_name, CHAT_NAME_MAX) : '';
  const alarmOpenRef = useRef(alarmOpen);
  alarmOpenRef.current = alarmOpen;

  const wanted = prefs.screensaver || pageOpen;
  useEffect(() => {
    if (wanted && webgl === null) setWebgl(isWebglAvailable());
  }, [wanted, webgl]);

  // Lines for the chat instrument are only kept at the level that shows them.
  useEffect(() => {
    setCockpitChatLog(prefs.chat === 'text');
  }, [prefs.chat]);
  useEffect(() => () => setCockpitChatLog(false), []);

  /** What has the focus now, and the selection in it: where the keyboard goes back to. */
  const rememberFocus = useCallback(() => {
    const active = document.activeElement;
    focusedRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    selectionRef.current = null;
    if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) {
      try {
        const { selectionStart: start, selectionEnd: end } = active;
        if (start !== null && end !== null) selectionRef.current = { start, end };
      } catch {
        /* an input type without a selection */
      }
    }
  }, []);

  // ---- the screensaver: start when idle -------------------------------------
  const armed =
    !pageOpen &&
    saver === 'off' &&
    webgl === true &&
    canIdleStart(prefs, { reducedMotion: prefersReducedMotion(), webgl: true });
  useEffect(() => {
    if (!armed) return;
    const tracker = new IdleTracker({ idleMs: idleMinutes * 60_000, now: Date.now() });
    tracker.visibility(document.visibilityState === 'visible', Date.now());
    const onInput = () => tracker.activity(Date.now());
    const onMove = (event: PointerEvent) => {
      tracker.pointerMove(event.clientX, event.clientY, Date.now());
    };
    const onVisibility = () => {
      tracker.visibility(document.visibilityState === 'visible', Date.now());
    };
    const inputs = ['pointerdown', 'wheel', 'keydown', 'touchstart'] as const;
    for (const name of inputs) window.addEventListener(name, onInput, true);
    window.addEventListener('pointermove', onMove, true);
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      // The system's motion wish may have changed since the page loaded.
      if (!canIdleStart(prefs, { reducedMotion: prefersReducedMotion(), webgl: true })) return;
      if (!tracker.isIdle(Date.now())) return;
      // Not over a question that waits for an answer, not unseen, not as a second one.
      if (idleStartBlocked(isMapScreensaverRunning())) return;
      if (alarmOpenRef.current) return;
      rememberFocus();
      setLost(false);
      setSaver('on');
    }, IDLE_CHECK_MS);
    return () => {
      for (const name of inputs) window.removeEventListener(name, onInput, true);
      window.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [armed, idleMinutes, prefs, rememberFocus]);

  // ---- the screensaver: started by hand ----------------------------------------
  // The same layer, once, whatever the screensaver setting says. Three of the
  // reasons not to start by itself hold here too, and each is told to the user:
  // without WebGL there is nothing to draw; behind a part of the page that is
  // in full screen it would run unseen; and an open distress call would end it
  // at once. The map's own camera screensaver is another one already running:
  // one at a time. An open dialog and a cursor in a field do not stop it: the
  // user asked for it, from that dialog or by leaving that field.
  const startByHand = useCallback((): StartResult => {
    if (saverRef.current !== 'off') return 'started';
    const drawable = isWebglAvailable();
    setWebgl(drawable);
    if (!drawable) return 'no-webgl';
    if (alarmOpenRef.current) return 'distress';
    if (isMapScreensaverRunning()) return 'map-screensaver';
    const full = document.fullscreenElement;
    if (full && full !== document.documentElement && full !== document.body) return 'full-screen';
    rememberFocus();
    byHandRef.current = true;
    setByHand(true);
    setLost(false);
    saverRef.current = 'on';
    setSaver('on');
    return 'started';
  }, [rememberFocus]);
  /** Ends a run at once, with no waking input to wait out: the user left full screen. */
  const endByHand = useCallback(() => {
    if (saverRef.current !== 'on') return;
    saverRef.current = 'off';
    setSaver('off');
  }, []);
  useEffect(
    () => registerCockpitStarter({ start: startByHand, end: endByHand }),
    [startByHand, endByHand]
  );
  // Over: the next run is the idle clock's again, and a full screen it asked for is left.
  useEffect(() => {
    if (saver !== 'off' || !byHandRef.current) return;
    byHandRef.current = false;
    setByHand(false);
    cockpitScreensaverEnded();
  }, [saver]);

  // ---- the screensaver: any input ends it ------------------------------------
  // From its start until the waking input has settled, the layer has the focus,
  // the app under it is inert and the guard swallows every key and press.
  const guarding = saver !== 'off';
  useEffect(() => {
    if (!guarding) return;
    const layer = saverLayerRef.current;
    layer?.focus({ preventScroll: true });
    // Everything beside the layer: the app, and what it has put on the body.
    const switchedOff: Element[] = [];
    for (const element of Array.from(document.body.children)) {
      if (element === layer || element === announceRef.current) continue;
      if (element.hasAttribute('inert')) continue;
      element.setAttribute('inert', '');
      switchedOff.push(element);
    }
    const guard = installWakeGuard({
      // The click, tap or key that started it is not the one that ends it.
      byHand: byHandRef.current,
      onWake: () => {
        if (saverRef.current !== 'on') return;
        saverRef.current = 'shield';
        setSaver('shield');
      },
      onClear: () => {
        saverRef.current = 'off';
        setSaver('off');
      },
    });
    guardRef.current = guard;
    return () => {
      guardRef.current = null;
      guard.stop();
      for (const element of switchedOff) element.removeAttribute('inert');
      // Back to where the keyboard was, unless something else has taken it since.
      const before = focusedRef.current;
      const selection = selectionRef.current;
      focusedRef.current = null;
      selectionRef.current = null;
      const active = document.activeElement;
      // Read now on purpose: the page layer may have come up since the effect ran.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const page = layerRef.current;
      const free = active === null || active === document.body || active === layer;
      if (page && (free || active === page)) {
        // The Cockpit page opened meanwhile (it cannot take the focus while
        // the app is inert): it gets it now, and hands it back when it closes.
        pageReturnRef.current = before?.isConnected ? before : null;
        page.focus({ preventScroll: true });
        return;
      }
      if (!before?.isConnected) return;
      const giveBack = () => {
        before.focus({ preventScroll: true });
        if (
          selection &&
          (before instanceof HTMLTextAreaElement || before instanceof HTMLInputElement)
        ) {
          try {
            before.setSelectionRange(selection.start, selection.end);
          } catch {
            /* an input type without a selection */
          }
        }
      };
      if (free) {
        giveBack();
        return;
      }
      // Something that came up while the screensaver ran has the focus (a
      // dialog). What it took the focus from was the layer, which is gone, so
      // when it closes the focus would be left on nothing: it goes back then.
      const taker = active;
      const watch = new MutationObserver(() => {
        if (taker.isConnected) return;
        stopWatching();
        if (document.activeElement === document.body && before.isConnected) giveBack();
      });
      const onFocus = (event: FocusEvent) => {
        // The focus went somewhere else by itself: nothing to put right.
        if (event.target instanceof Node && !sameLayer(taker, event.target)) stopWatching();
      };
      function stopWatching() {
        watch.disconnect();
        document.removeEventListener('focusin', onFocus, true);
      }
      watch.observe(document.body, { childList: true, subtree: true });
      document.addEventListener('focusin', onFocus, true);
    };
  }, [guarding]);
  // An alarm ends the screensaver: the guard stays until the first input after
  // it has settled. Also for an alarm that opened just as the layer came up.
  useEffect(() => {
    if (alarmOpen && guarding) guardRef.current?.wake();
  }, [alarmOpen, guarding]);
  // Switched off, or the page opened, while it runs.
  useEffect(() => {
    if (byHand) return;
    if (saver === 'on' && (!prefs.screensaver || pageOpen)) setSaver('off');
  }, [saver, byHand, prefs.screensaver, pageOpen]);

  // A distress call that comes in while the Cockpit page is open (or under a
  // run started from it): the page lies over the whole window, the banner
  // included, so it is left. Only a call that arrives now does that. Calls
  // that were already open, that are read from the server after the page came
  // up, or that change (one of two is acknowledged) leave the page alone.
  const pageOpenRef = useRef(pageOpen);
  pageOpenRef.current = pageOpen;
  const onClosePageRef = useRef(onClosePage);
  onClosePageRef.current = onClosePage;
  useEffect(
    () =>
      subscribeDistressArrivals(() => {
        if (pageOpenRef.current) onClosePageRef.current();
      }),
    []
  );

  // ---- the Cockpit page --------------------------------------------------------
  const pageShown = pageOpen && webgl === true && !lost;
  useEffect(() => {
    if (!pageOpen) {
      setLost(false);
      setSettingsOpen(false);
      setEditorOpen(false);
    }
  }, [pageOpen]);
  // The page takes the focus (Escape, Tab to its buttons) and gives it back.
  useEffect(() => {
    if (!pageShown) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    layerRef.current?.focus({ preventScroll: true });
    return () => {
      const back = pageReturnRef.current ?? before;
      pageReturnRef.current = null;
      if (back?.isConnected) back.focus({ preventScroll: true });
    };
  }, [pageShown]);
  // The page as it is on screen: not while a screensaver started from it covers it.
  const pageUp = pageShown && saver === 'off';
  useEffect(() => {
    if (!pageUp) return;
    const onKey = (event: KeyboardEvent) => {
      // A repeat is a key still held from before (Escape that left full screen): not a press.
      if (event.key !== 'Escape' || event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      if (settingsOpen) setSettingsOpen(false);
      else if (editorOpen) setEditorOpen(false);
      else onClosePage();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [pageUp, settingsOpen, editorOpen, onClosePage]);
  // The buttons step back when the pointer rests, so a wall screen shows the scene alone.
  useEffect(() => {
    if (!pageShown) return;
    let timer = 0;
    const show = () => {
      setBarShown(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setBarShown(false), BAR_HIDE_MS);
    };
    show();
    window.addEventListener('pointermove', show);
    window.addEventListener('pointerdown', show);
    window.addEventListener('keydown', show);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', show);
      window.removeEventListener('pointerdown', show);
      window.removeEventListener('keydown', show);
    };
  }, [pageShown]);

  // While the cockpit covers the app the corner buddy is put away (cockpit.css):
  // an own buddy then stops drawing and gives its WebGL context back.
  const covering = pageShown || saver === 'on';
  useEffect(() => {
    if (!covering) return;
    document.documentElement.dataset.cockpitOn = '1';
    return () => {
      delete document.documentElement.dataset.cockpitOn;
    };
  }, [covering]);

  const onLost = useCallback(() => {
    // The browser took the WebGL context back: end the screensaver, or say so on the page.
    if (saverRef.current === 'on') {
      saverRef.current = 'off';
      setSaver('off');
    } else {
      setLost(true);
    }
  }, []);

  if (saver === 'off' && !pageShown) return null;

  // A run started by hand also covers the Cockpit page it was started from.
  // The app, and the distress banner in it, is inert until the wake has
  // settled. A call that comes in meanwhile is said from here, at once. It is
  // there for as long as a run or its guard lasts, whichever layer is on
  // screen: also when a run started from the Cockpit page hands back to it.
  const announcer =
    saver === 'off'
      ? null
      : createPortal(
          <div
            ref={announceRef}
            role="alert"
            className="sr-only"
            data-testid="cockpit-alarm-announce"
          >
            {alarmOpen &&
              (alarmFrom
                ? t('cockpit_alarm_announce', { name: alarmFrom })
                : t('cockpit_alarm_announce_unknown'))}
          </div>,
          document.body,
          'cockpit-alarm-announce'
        );

  if (!pageShown || (saver === 'on' && byHand)) {
    // On the body, beside the app: the app can then be switched off as a whole
    // while this layer keeps the focus. It is named for as long as it has it.
    return (
      <>
        {announcer}
        {createPortal(
          <div
            ref={saverLayerRef}
            tabIndex={-1}
            data-testid="cockpit-screensaver"
            data-state={saver}
            role="img"
            aria-label={t('cockpit_overlay_label')}
            className={cn(
              // Presses land on the layer, also while a modal layer has switched the page off.
              'pointer-events-auto fixed inset-0 z-screensaver outline-hidden',
              saver === 'on' ? 'cockpit-layer cursor-none' : 'bg-transparent'
            )}
          >
            {saver === 'on' && (
              <Suspense fallback={null}>
                <CockpitStage data={data} onLost={onLost} />
              </Suspense>
            )}
          </div>,
          document.body
        )}
      </>
    );
  }

  const barVisible = barShown || settingsOpen || editorOpen;
  // Not every browser can show a page full screen (an iPhone cannot).
  const canFullScreen = canStartFullScreen();
  return (
    <>
      {announcer}
      <div
        ref={layerRef}
        tabIndex={-1}
        role="region"
        aria-label={t('nav_cockpit')}
        data-testid="cockpit-page-layer"
        className={cn(
          'cockpit-layer fixed inset-0 z-screensaver outline-hidden',
          !barVisible && 'cursor-none'
        )}
      >
        <Suspense fallback={null}>
          <CockpitStage data={data} onLost={onLost} editing={editorOpen} />
        </Suspense>
        <div
          className={cn(
            'absolute left-3 right-3 top-3 flex flex-wrap justify-end gap-2 transition-opacity duration-300 focus-within:opacity-100',
            barVisible ? 'opacity-100' : 'opacity-0'
          )}
        >
          <div className="flex">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className={cn(canFullScreen && 'rounded-r-none')}
              title={t('cockpit_start_now')}
              onKeyDown={noStartOnKeyRepeat}
              onClick={() => tellStartRefusal(startCockpitScreensaver(), t)}
              data-testid="cockpit-start-now"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span className="max-lg:sr-only">{t('cockpit_start_now')}</span>
            </Button>
            {canFullScreen && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="rounded-l-none border-l border-border px-2"
                aria-label={t('cockpit_start_now_full_screen')}
                title={t('cockpit_start_now_full_screen')}
                onKeyDown={noStartOnKeyRepeat}
                onClick={() => tellStartRefusal(startCockpitScreensaver({ fullScreen: true }), t)}
                data-testid="cockpit-start-now-full"
              >
                <Maximize className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-expanded={editorOpen}
            title={t('cockpit_customise')}
            onClick={() => {
              setSettingsOpen(false);
              setEditorFolded(false);
              setEditorOpen((open) => !open);
            }}
            data-testid="cockpit-editor-button"
          >
            <PencilRuler className="h-4 w-4" aria-hidden="true" />
            <span className="max-lg:sr-only">{t('cockpit_customise')}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-expanded={settingsOpen}
            title={t('cockpit_settings')}
            onClick={() => {
              setEditorOpen(false);
              setSettingsOpen((open) => !open);
            }}
            data-testid="cockpit-settings-button"
          >
            <Settings2 className="h-4 w-4" aria-hidden="true" />
            <span className="max-lg:sr-only">{t('cockpit_settings')}</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onClosePage}
            title={t('cockpit_close')}
            data-testid="cockpit-close"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span className="max-lg:sr-only">{t('cockpit_close')}</span>
          </Button>
        </div>
        {settingsOpen && (
          <aside
            aria-label={t('cockpit_settings')}
            className="absolute bottom-3 right-3 top-14 w-[min(22rem,calc(100vw-1.5rem))] overflow-y-auto rounded-md border border-border bg-card p-4 text-card-foreground shadow-lg"
            data-testid="cockpit-settings-drawer"
          >
            <CockpitSettingsPanel />
          </aside>
        )}
        {editorOpen && (
          <aside
            aria-label={t('cockpit_customise')}
            data-folded={editorFolded ? '1' : undefined}
            data-shape={editorSheet ? 'sheet' : 'drawer'}
            className={cn(
              'absolute border border-border bg-card text-card-foreground shadow-lg',
              editorFolded ? 'overflow-hidden' : 'overflow-y-auto',
              // A wide window: a drawer on the right. A narrow one, and every window
              // with the compact layout: a sheet over the lower part, so the scope and
              // the screen that takes turns stay in view above it while they change.
              editorSheet
                ? cn('inset-x-0 bottom-0 rounded-t-md', !editorFolded && 'h-[40dvh]')
                : cn(
                    'right-3 top-14 rounded-md',
                    !editorFolded && 'bottom-3 w-[min(24rem,calc(100vw-1.5rem))]'
                  )
            )}
            data-testid="cockpit-editor-drawer"
          >
            {/* The editor can step aside in every window, to see the whole cockpit. */}
            <div
              className={cn(
                'sticky top-0 z-10 flex justify-end bg-card p-2',
                !editorFolded && 'border-b border-border'
              )}
            >
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-expanded={!editorFolded}
                onClick={() => setEditorFolded((folded) => !folded)}
                data-testid="cockpit-editor-fold"
              >
                {t(editorFolded ? 'cockpit_editor_show_editor' : 'cockpit_editor_show_scene')}
              </Button>
            </div>
            <div className={cn('p-4', editorFolded && 'hidden')}>
              <Suspense fallback={null}>
                <CockpitEditor />
              </Suspense>
            </div>
          </aside>
        )}
      </div>
    </>
  );
}
