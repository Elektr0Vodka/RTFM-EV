import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '../components/ui/button';
import { ToggleChip } from '../components/ui/toggle-chip';
import { useLocale, useT } from '../i18n';
import {
  inHand,
  mountWinter,
  openWinterDialog,
  setGentle,
  setToolbarOpen,
  setWinterLanguage,
  setWinterTool,
  startNodeHunt,
  stopNodeHunt,
  useWinter,
  type InHand,
} from './controller';

const SnowmanEditor = lazy(() =>
  import('./SnowmanEditor').then((m) => ({ default: m.SnowmanEditor }))
);
const WinterGameDialog = lazy(() =>
  import('./WinterGameDialog').then((m) => ({ default: m.WinterGameDialog }))
);

/** Left alone this long the tool buttons fade out and take no clicks. */
const FADE_MS = 6000;
/** How near the right edge, halfway down, the pointer brings them back. */
const NEAR_X = 72;
const NEAR_Y = 140;

/**
 * Snow, the snowman and the game around him, over the whole app. Mounted once by
 * main.tsx, outside App: the engine draws on a canvas of its own that takes no
 * clicks. What is on is decided in Settings; without that nothing is loaded.
 */
export function WinterLayer() {
  const t = useT();
  const { locale } = useLocale();
  const { winter, dialog, said } = useWinter();
  const start = useRef({ t, locale });

  useEffect(() => mountWinter(start.current.t, start.current.locale), []);
  useEffect(() => setWinterLanguage(t, locale), [t, locale]);

  if (!winter) return null;
  return (
    <>
      <WinterToolbar />
      {/* What the snowman says of the game: the canvas means nothing to a screen reader. */}
      <div role="status" className="sr-only">
        {said}
      </div>
      <Suspense fallback={null}>
        {dialog === 'editor' && <SnowmanEditor />}
        {dialog === 'game' && <WinterGameDialog />}
      </Suspense>
    </>
  );
}

/** The quick buttons at the right edge: what is in hand, the hunt and the game. */
function WinterToolbar() {
  const t = useT();
  const s = useWinter();
  const box = useRef<HTMLDivElement>(null);
  const [faded, setFaded] = useState(false);
  const holding = inHand(s);

  const tools: [InHand, string][] = [];
  if (s.shovel && s.pile) tools.push(['shovel', t('winter_shovel')]);
  if (s.ball) tools.push(['ball', t('winter_ball')]);
  if (s.blower) tools.push(['blower', t('winter_blower')]);
  if (s.snowman || tools.length > 0) tools.push(['unarmed', t('winter_unarmed')]);
  const shown = s.hunting || tools.length > 1;

  useEffect(() => {
    if (!shown) return;
    let timer: ReturnType<typeof setTimeout>;
    const wake = () => {
      setFaded(false);
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (s.hunting || box.current?.matches(':hover, :focus-within')) wake();
        else setFaded(true);
      }, FADE_MS);
    };
    const near = (e: PointerEvent) => {
      if (
        e.clientX > window.innerWidth - NEAR_X &&
        Math.abs(e.clientY - window.innerHeight / 2) < NEAR_Y
      )
        wake();
    };
    wake();
    document.addEventListener('pointermove', near, { capture: true, passive: true });
    document.addEventListener('pointerdown', near, { capture: true, passive: true });
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointermove', near, { capture: true });
      document.removeEventListener('pointerdown', near, { capture: true });
    };
  }, [shown, s.hunting, s.toolbarOpen, holding]);

  if (!shown) return null;

  const take = (what: InHand) => {
    if (what === 'unarmed') setGentle(holding !== 'unarmed');
    else setWinterTool(what === 'ball' || what === 'blower' ? what : null);
  };
  const now = tools.find(([what]) => what === holding);

  return (
    <div
      ref={box}
      role="group"
      aria-label={t('winter_tool')}
      data-testid="winter-toolbar"
      className={cn(
        'winter-toolbar fixed right-2 top-1/2 z-40 flex -translate-y-1/2 flex-col items-stretch gap-1 rounded-md border border-border bg-card p-1 shadow-lg transition-opacity duration-500 print:hidden',
        faded && 'not-focus-within:pointer-events-none not-focus-within:opacity-0'
      )}
    >
      {s.hunting ? (
        <Button variant="secondary" size="sm" onClick={stopNodeHunt}>
          {t('winter_hunt_stop')}
        </Button>
      ) : !s.toolbarOpen ? (
        <Button
          variant="ghost"
          size="xs"
          aria-expanded={false}
          onClick={() => setToolbarOpen(true)}
        >
          {now ? t('winter_tool_now', { tool: now[1] }) : t('winter_tool')}
        </Button>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 pl-1">
            <span className="text-xs text-muted-foreground">{t('winter_tool')}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-expanded
              aria-label={t('winter_toolbar_fold')}
              title={t('winter_toolbar_fold')}
              onClick={() => setToolbarOpen(false)}
            >
              <X size={14} aria-hidden="true" />
            </Button>
          </div>
          {tools.map(([what, label]) => (
            <ToggleChip key={what} pressed={holding === what} onClick={() => take(what)}>
              {label}
            </ToggleChip>
          ))}
          {s.ball && (
            <Button variant="outline" size="xs" onClick={() => void startNodeHunt()}>
              {t('winter_hunt')}
            </Button>
          )}
          <Button variant="outline" size="xs" onClick={() => openWinterDialog('game')}>
            {t('winter_game')}
          </Button>
        </>
      )}
    </div>
  );
}
