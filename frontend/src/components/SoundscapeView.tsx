import { useEffect, useRef, useState } from 'react';
import { AudioLines, Maximize2 } from 'lucide-react';

import { useT } from '../i18n';
import { cn } from '@/lib/utils';
import { VOICES, VOICE_KEYS, type VoiceKey } from '../soundscape/rules';
import type { SoundLight } from '../soundscape/engine';
import {
  getSoundscapeState,
  onSoundscapeLight,
  preloadSoundscape,
  setSoundscapeOn,
  soundscapeCounts,
  useSoundscape,
} from '../soundscape/controller';
import { SoundscapeBedToggle, SoundscapeMoodPicker, SoundscapeVolume } from './SoundscapeMenu';
import { usePaintedColors } from '../hooks/usePaintedColors';
import { contrastRatio } from '../utils/cvd/colorMath';
import { ownPacketColor, paintedPacketColor } from '../utils/dataPalette';
import { PageBody, PageHeader, PageShell } from './ui/page';

const MAX_LIGHTS = 300;
const IDLE_MS = 4000; // the bar of a full-screen stage fades after this long without a move
const HUD_MS = 1000;

interface Light extends SoundLight {
  born: number;
  drift: number;
}

/** An `hsl(...)` colour with an alpha. */
const STAGE = '#000000';

/** `color` is `hsl(...)`, or `#rrggbb` when it comes from a made theme. A light that is
 *  born after the frame began asks for an alpha just below 0. */
export function withAlpha(color: string, alpha: number): string {
  const a = Math.min(1, Math.max(0, alpha));
  if (color.startsWith('#')) {
    return `${color}${Math.round(a * 255)
      .toString(16)
      .padStart(2, '0')}`;
  }
  return color.replace('hsl(', 'hsla(').replace(/\)\s*$/, `, ${a.toFixed(3)})`);
}

/** The colour of each voice: its packet type's. The stage is black under every theme,
 *  so a colour of a made theme that would not show there does not count. */
function voiceColors(): Record<VoiceKey, string> {
  const colorOf = (type: string) => {
    const color = paintedPacketColor(type);
    return color.startsWith('#') && contrastRatio(color, STAGE) < 3 ? ownPacketColor(type) : color;
  };
  return Object.fromEntries(VOICE_KEYS.map((k) => [k, colorOf(VOICES[k].colorOf)])) as Record<
    VoiceKey,
    string
  >;
}

/**
 * The Soundscape page (#soundscape): every voice together, with a light field where every sound is
 * a light of its packet type's colour, placed where its sender is (when we know the sender's
 * position). Made for a wall screen: the stage goes full screen and its bar fades while nobody
 * touches it. The sound itself is the app's one soundscape, so it keeps playing on other pages.
 */
export function SoundscapeView() {
  const t = useT();
  const { on } = useSoundscape();
  const colors = usePaintedColors(voiceColors);
  const colorsRef = useRef(colors);
  colorsRef.current = colors;
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [counts, setCounts] = useState<Record<VoiceKey, number>>(soundscapeCounts);
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    preloadSoundscape().catch(() => {
      /* tried again on the click */
    });
    const timer = setInterval(() => setCounts(soundscapeCounts()), HUD_MS);
    return () => clearInterval(timer);
  }, []);

  // The light field.
  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let lights: Light[] = [];
    const off = onSoundscapeLight((l) => {
      lights.push({
        ...l,
        born: performance.now(),
        drift: l.kind === 'glow' ? (Math.random() - 0.5) * 0.02 : 0,
      });
      if (lights.length > MAX_LIGHTS) lights.shift();
    });
    const size = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
    };
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(size) : null;
    resize?.observe(canvas);
    size();
    let raf = 0;
    const paint = (now: number) => {
      raf = requestAnimationFrame(paint);
      const W = canvas.width;
      const H = canvas.height;
      if (!W || !H) return;
      g.globalCompositeOperation = 'source-over';
      // the lights leave a trail, unless the user asks for less motion
      g.fillStyle = `rgba(0,0,0,${reduced ? 1 : 0.12})`;
      g.fillRect(0, 0, W, H);
      if (getSoundscapeState().on) {
        // the held chord: a slow band of light low on the field
        const tSec = now / 1000;
        const grd = g.createLinearGradient(0, H * (0.6 + 0.08 * Math.sin(tSec * 0.05)), W, H);
        grd.addColorStop(0, 'rgba(47,95,122,0)');
        grd.addColorStop(0.5, 'rgba(74,79,138,0.06)');
        grd.addColorStop(1, 'rgba(47,95,122,0)');
        g.fillStyle = grd;
        g.fillRect(0, 0, W, H);
      }
      g.globalCompositeOperation = 'lighter';
      const s = Math.min(W, H) / 560;
      lights = lights.filter((p) => now - p.born < p.life);
      for (const p of lights) {
        const col = colorsRef.current[p.k];
        const f = (now - p.born) / p.life;
        const x = (p.x + p.drift * f) * W;
        const y = p.y * H;
        if (p.kind === 'signal') {
          // a packet signal: a small dot
          g.fillStyle = withAlpha(col, (1 - f) * 0.9);
          g.beginPath();
          g.arc(x, y, 1.6 * s, 0, Math.PI * 2);
          g.fill();
          continue;
        }
        const r = p.size * s * (0.5 + f * (p.k === 'route' ? 1.6 : 0.8));
        const a = Math.sin(Math.PI * Math.min(1, f * 4)) * (1 - f) ** 1.2 * 0.5;
        const grd = g.createRadialGradient(x, y, 0, x, y, r);
        grd.addColorStop(0, withAlpha(col, a));
        grd.addColorStop(1, withAlpha(col, 0));
        g.fillStyle = grd;
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
      }
    };
    raf = requestAnimationFrame(paint);
    return () => {
      cancelAnimationFrame(raf);
      off();
      resize?.disconnect();
    };
  }, []);

  // The bar fades on an idle full-screen stage and comes back on any move.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (
          document.fullscreenElement === stage &&
          !barRef.current?.contains(document.activeElement)
        )
          setIdle(true);
      }, IDLE_MS);
    };
    const types = ['pointermove', 'pointerdown', 'keydown', 'fullscreenchange'];
    for (const type of types) stage.addEventListener(type, wake);
    return () => {
      clearTimeout(timer);
      for (const type of types) stage.removeEventListener(type, wake);
      if (document.fullscreenElement === stage) {
        document.exitFullscreen().catch(() => {
          /* already left */
        });
      }
    };
  }, []);

  const toggleFullscreen = () => {
    const stage = stageRef.current;
    if (!stage) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {
        /* already left */
      });
    } else if (stage.requestFullscreen) {
      stage.requestFullscreen().catch(() => {
        /* not allowed here */
      });
    }
  };

  return (
    <PageShell>
      <PageHeader icon={AudioLines} title={t('nav_soundscape')} subtitle={t('soundscape_intro')} />
      <PageBody className="flex flex-col gap-3">
        <div
          ref={stageRef}
          data-testid="soundscape-stage"
          className={cn(
            'relative min-h-[22rem] flex-1 overflow-hidden rounded-md bg-black',
            idle && 'cursor-none'
          )}
        >
          <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />
          {!on && (
            <p className="absolute inset-x-0 top-1/3 px-6 text-center text-sm text-white/60">
              {t('soundscape_hint')}
            </p>
          )}
          <div
            className="absolute left-3 top-3 flex flex-wrap gap-x-3 gap-y-1 text-tiny"
            role="status"
            aria-label={t('soundscape_heard')}
          >
            {VOICE_KEYS.map((k) => (
              <span key={k} style={{ color: colors[k] }}>
                {t(`soundscape_voice_${k}`)} <b>{counts[k]}</b>
              </span>
            ))}
          </div>
          <div
            ref={barRef}
            className={cn(
              'absolute inset-x-0 bottom-0 flex flex-wrap items-end gap-3 bg-black/70 p-3 text-white transition-opacity duration-700',
              idle ? 'opacity-0' : 'opacity-100'
            )}
          >
            <button
              type="button"
              onClick={() => setSoundscapeOn(!on)}
              aria-pressed={on}
              className={cn(
                'rounded-md px-4 py-2 text-sm font-medium transition-colors',
                on ? 'bg-primary/80 text-primary-foreground' : 'bg-white/15 hover:bg-white/25'
              )}
            >
              {t(on ? 'soundscape_stop' : 'soundscape_play')}
            </button>
            <SoundscapeMoodPicker className="grid grid-cols-3 gap-0.5 [&_button]:text-white/70 [&_button[aria-checked=true]]:text-white" />
            <div className="flex min-w-36 flex-col gap-2">
              <SoundscapeBedToggle />
              <label className="flex flex-col gap-1 text-xs">
                <span>{t('soundscape_volume')}</span>
                <SoundscapeVolume />
              </label>
            </div>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="ml-auto flex items-center gap-1.5 rounded-md bg-white/15 px-3 py-2 text-xs hover:bg-white/25"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t('soundscape_fullscreen')}
            </button>
          </div>
        </div>
      </PageBody>
    </PageShell>
  );
}
