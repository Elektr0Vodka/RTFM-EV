import { useEffect, useRef, useState } from 'react';
import { AudioLines, Check } from 'lucide-react';

import { useT } from '../i18n';
import { cn } from '@/lib/utils';
import { MOODS } from '../soundscape/rules';
import {
  preloadSoundscape,
  setSoundscapeBed,
  setSoundscapeMood,
  setSoundscapeOn,
  setSoundscapeVolume,
  useSoundscape,
} from '../soundscape/controller';

const preload = () => {
  preloadSoundscape().catch(() => {
    /* tried again on the click */
  });
};

/** The moods as a radio group; mood names are proper names and stay untranslated. */
export function SoundscapeMoodPicker({ className }: { className?: string }) {
  const t = useT();
  const { mood } = useSoundscape();
  return (
    <div role="radiogroup" aria-label={t('soundscape_mood')} className={className}>
      {MOODS.map((m) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          aria-checked={mood === m.id}
          onClick={() => setSoundscapeMood(m.id)}
          className={cn(
            'flex w-full items-center gap-2 rounded-sm px-2 py-1 text-xs text-left transition-colors hover:bg-accent/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
            mood === m.id ? 'text-foreground' : 'text-muted-foreground'
          )}
        >
          <span className="flex-1 whitespace-nowrap">{m.name}</span>
          {mood === m.id && <Check className="h-3.5 w-3.5 text-primary" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

export function SoundscapeVolume({ className }: { className?: string }) {
  const t = useT();
  const { volume } = useSoundscape();
  return (
    <input
      type="range"
      min={0}
      max={100}
      step={1}
      value={Math.round(volume * 100)}
      onChange={(e) => setSoundscapeVolume(Number(e.target.value) / 100)}
      aria-label={t('soundscape_volume')}
      className={cn('w-full accent-primary', className)}
    />
  );
}

export function SoundscapeBedToggle({ className }: { className?: string }) {
  const t = useT();
  const { bed } = useSoundscape();
  return (
    <label
      className={cn('flex items-center gap-2 text-xs cursor-pointer', className)}
      title={t('soundscape_bed_hint')}
    >
      <input
        type="checkbox"
        checked={bed}
        onChange={(e) => setSoundscapeBed(e.target.checked)}
        className="accent-primary"
      />
      <span>{t('soundscape_bed')}</span>
    </label>
  );
}

/**
 * The header's sound button: plays the soundscape (music made from the packets the radio hears)
 * and opens a menu with play/stop, the bed, the moods, the volume and a link to the page. The
 * engine is fetched when the pointer reaches the button, so the click can start the sound.
 */
export function SoundscapeMenu() {
  const t = useT();
  const { on } = useSoundscape();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointer = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const label = `${t('soundscape_title')}: ${t(on ? 'soundscape_state_on' : 'soundscape_state_off')}`;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          preload();
          setOpen((v) => !v);
        }}
        onPointerEnter={preload}
        onFocus={preload}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        className={cn(
          'p-0.5 pointer-coarse:inline-flex pointer-coarse:size-10 pointer-coarse:items-center pointer-coarse:justify-center rounded-sm transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
          on ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
        )}
      >
        <AudioLines className="h-4 w-4" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t('soundscape_title')}
          className="absolute right-0 mt-1 w-56 rounded-md border border-border bg-card p-2 shadow-lg z-50 space-y-2"
        >
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={on}
            onClick={() => setSoundscapeOn(!on)}
            className={cn(
              'w-full rounded-md px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
              on
                ? 'bg-primary/15 text-primary hover:bg-primary/25'
                : 'bg-secondary text-foreground hover:bg-accent'
            )}
          >
            {t(on ? 'soundscape_stop' : 'soundscape_play')}
          </button>
          <SoundscapeBedToggle className="px-1 text-muted-foreground" />
          <div className="border-t border-border pt-2">
            <div className="px-1 pb-1 text-[0.6875rem] font-medium text-muted-foreground">
              {t('soundscape_mood')}
            </div>
            <SoundscapeMoodPicker />
          </div>
          <div className="border-t border-border pt-2 px-1">
            <div className="pb-1 text-[0.6875rem] font-medium text-muted-foreground">
              {t('soundscape_volume')}
            </div>
            <SoundscapeVolume />
          </div>
          <div className="border-t border-border pt-2 px-1">
            <a
              href="#soundscape"
              onClick={() => setOpen(false)}
              className="text-xs text-primary underline-offset-2 hover:underline"
            >
              {t('soundscape_open_page')}
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
