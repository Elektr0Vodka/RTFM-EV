import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Settings2, X } from 'lucide-react';

import { Button } from '../components/ui/button';
import { useT } from '../i18n';
import { isWebglAvailable } from '../map/engine/webgl';
import { prefersReducedMotion } from '../utils/a11y';
import { cn } from '@/lib/utils';
import { setCockpitChatLog } from './chatLog';
import type { CockpitAppData } from './cockpitAppData';
import { canIdleStart, useCockpitPrefs, useIdleMinutes } from './cockpitSettings';
import { CockpitSettingsPanel } from './CockpitSettingsPanel';
import { IdleTracker } from './idleTracker';
import './cockpit.css';

// The scene and everything it draws with: its own chunk, loaded on first use.
const CockpitStage = lazy(() => import('./CockpitStage'));

const IDLE_CHECK_MS = 1000;
/** After a wake the layer stays, empty, this long: the click that woke it must land on it. */
const SHIELD_MS = 350;
/** The Cockpit page's buttons fade after this long without a pointer move. */
const BAR_HIDE_MS = 3500;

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
 * It is a sibling layer on top of the app. Nothing under it is moved, hidden
 * or remounted, and as a screensaver it never takes the focus, so on wake the
 * open chat, its scroll position and a half-written message are exactly where
 * they were.
 */
export function CockpitHost({ data, pageOpen, onClosePage }: CockpitHostProps) {
  const t = useT();
  const prefs = useCockpitPrefs();
  const idleMinutes = useIdleMinutes();
  /** null until it is first needed: the probe takes a WebGL context for a moment. */
  const [webgl, setWebgl] = useState<boolean | null>(null);
  const [saver, setSaver] = useState<'off' | 'on' | 'shield'>('off');
  const [lost, setLost] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [barShown, setBarShown] = useState(true);
  const layerRef = useRef<HTMLDivElement>(null);
  const saverRef = useRef(saver);
  saverRef.current = saver;

  const wanted = prefs.screensaver || pageOpen;
  useEffect(() => {
    if (wanted && webgl === null) setWebgl(isWebglAvailable());
  }, [wanted, webgl]);

  // Lines for the chat instrument are only kept at the level that shows them.
  useEffect(() => {
    setCockpitChatLog(prefs.chat === 'text');
  }, [prefs.chat]);
  useEffect(() => () => setCockpitChatLog(false), []);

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
      if (tracker.isIdle(Date.now())) {
        setLost(false);
        setSaver('on');
      }
    }, IDLE_CHECK_MS);
    return () => {
      for (const name of inputs) window.removeEventListener(name, onInput, true);
      window.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [armed, idleMinutes, prefs]);

  // ---- the screensaver: any input ends it ------------------------------------
  const wake = useCallback(() => {
    if (saverRef.current !== 'on') return;
    saverRef.current = 'shield';
    setSaver('shield');
  }, []);
  useEffect(() => {
    if (saver !== 'on') return;
    // Measured from where the pointer is when the first move arrives: a browser
    // sends one for a mouse that did not move when a layer appears under it.
    const tracker = new IdleTracker({ idleMs: Infinity, now: Date.now() });
    const onMove = (event: PointerEvent) => {
      if (tracker.pointerMove(event.clientX, event.clientY, Date.now(), { anchorOnly: true })) {
        wake();
      }
    };
    const swallow = (event: Event) => {
      // The input that wakes the app is not also an action in it.
      event.preventDefault();
      event.stopPropagation();
      wake();
    };
    const onPointer = () => wake();
    window.addEventListener('keydown', swallow, true);
    window.addEventListener('wheel', onPointer, { capture: true, passive: true });
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('touchstart', onPointer, { capture: true, passive: true });
    window.addEventListener('pointermove', onMove, true);
    return () => {
      window.removeEventListener('keydown', swallow, true);
      window.removeEventListener('wheel', onPointer, true);
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('touchstart', onPointer, true);
      window.removeEventListener('pointermove', onMove, true);
    };
  }, [saver, wake]);
  useEffect(() => {
    if (saver !== 'shield') return;
    // The key that woke it is let go a moment later: that is not for the page either.
    const swallowKeyUp = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keyup', swallowKeyUp, true);
    const timer = window.setTimeout(() => setSaver('off'), SHIELD_MS);
    return () => {
      window.removeEventListener('keyup', swallowKeyUp, true);
      window.clearTimeout(timer);
    };
  }, [saver]);
  // Switched off, or the page opened, while it runs.
  useEffect(() => {
    if (saver === 'on' && (!prefs.screensaver || pageOpen)) setSaver('off');
  }, [saver, prefs.screensaver, pageOpen]);

  // ---- the Cockpit page --------------------------------------------------------
  const pageShown = pageOpen && webgl === true && !lost;
  useEffect(() => {
    if (!pageOpen) {
      setLost(false);
      setSettingsOpen(false);
    }
  }, [pageOpen]);
  // The page takes the focus (Escape, Tab to its buttons) and gives it back.
  useEffect(() => {
    if (!pageShown) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    layerRef.current?.focus({ preventScroll: true });
    return () => before?.focus({ preventScroll: true });
  }, [pageShown]);
  useEffect(() => {
    if (!pageShown) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (settingsOpen) setSettingsOpen(false);
      else onClosePage();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [pageShown, settingsOpen, onClosePage]);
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

  if (!pageShown) {
    return (
      <div
        data-testid="cockpit-screensaver"
        data-state={saver}
        role={saver === 'on' ? 'img' : undefined}
        aria-label={saver === 'on' ? t('cockpit_overlay_label') : undefined}
        aria-hidden={saver === 'on' ? undefined : true}
        className={cn(
          'fixed inset-0 z-screensaver',
          saver === 'on' ? 'cockpit-layer cursor-none' : 'bg-transparent'
        )}
      >
        {saver === 'on' && (
          <Suspense fallback={null}>
            <CockpitStage data={data} onLost={onLost} />
          </Suspense>
        )}
      </div>
    );
  }

  const barVisible = barShown || settingsOpen;
  return (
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
        <CockpitStage data={data} onLost={onLost} />
      </Suspense>
      <div
        className={cn(
          'absolute right-3 top-3 flex gap-2 transition-opacity duration-300 focus-within:opacity-100',
          barVisible ? 'opacity-100' : 'opacity-0'
        )}
      >
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen((open) => !open)}
          data-testid="cockpit-settings-button"
        >
          <Settings2 className="h-4 w-4" aria-hidden="true" />
          {t('cockpit_settings')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onClosePage}
          data-testid="cockpit-close"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          {t('cockpit_close')}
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
    </div>
  );
}
