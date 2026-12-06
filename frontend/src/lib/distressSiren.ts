// The distress siren: a rising and falling tone made with Web Audio, so there
// is no sound file to ship. Separate from the mention sound: its own on/off and
// volume (browser-local), and it plays even for the conversation on screen and
// for muted conversations. play() never throws; without Web Audio it does nothing.

const SWEEP_SECONDS = 0.6;
const SWEEPS = 5;
const LOW_HZ = 650;
const HIGH_HZ = 1300;
/** Loudest gain at volume 100; a square-ish tone is loud, keep headroom. */
const MAX_GAIN = 0.35;

type AudioContextCtor = new () => AudioContext;

export interface SirenPlayer {
  play(volume0to100: number): void;
  stop(): void;
  unlock(): void;
}

function defaultContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export function createSirenPlayer(
  ctor: AudioContextCtor | null = defaultContextCtor()
): SirenPlayer {
  let ctx: AudioContext | null = null;
  let current: { osc: OscillatorNode; gain: GainNode } | null = null;

  const context = (): AudioContext | null => {
    if (!ctor) return null;
    if (!ctx) {
      try {
        ctx = new ctor();
      } catch {
        return null;
      }
    }
    return ctx;
  };

  const stop = () => {
    if (!current) return;
    try {
      current.osc.stop();
      current.osc.disconnect();
      current.gain.disconnect();
    } catch {
      /* already stopped */
    }
    current = null;
  };

  return {
    play(volume0to100: number) {
      const ac = context();
      if (!ac) return;
      stop();
      try {
        void Promise.resolve(ac.resume()).catch(() => {});
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'sawtooth';
        const start = ac.currentTime + 0.02;
        const level = MAX_GAIN * Math.max(0, Math.min(1, volume0to100 / 100));
        gain.gain.setValueAtTime(level, start);
        for (let i = 0; i < SWEEPS; i += 1) {
          const t0 = start + i * SWEEP_SECONDS;
          osc.frequency.setValueAtTime(LOW_HZ, t0);
          osc.frequency.linearRampToValueAtTime(HIGH_HZ, t0 + SWEEP_SECONDS / 2);
          osc.frequency.linearRampToValueAtTime(LOW_HZ, t0 + SWEEP_SECONDS);
        }
        const end = start + SWEEPS * SWEEP_SECONDS;
        gain.gain.setValueAtTime(level, end - 0.05);
        gain.gain.linearRampToValueAtTime(0, end);
        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start(start);
        osc.stop(end);
        const node = { osc, gain };
        current = node;
        osc.onended = () => {
          if (current === node) current = null;
        };
      } catch {
        /* environment without Web Audio playback; ignore */
      }
    },
    stop,
    unlock() {
      const ac = context();
      if (!ac) return;
      void Promise.resolve(ac.resume()).catch(() => {});
    },
  };
}

// Browser-local preferences, like the buddy's: each device decides whether it sounds.
const PREFS_KEY = 'rtfm:distress-siren';
export const DISTRESS_SIREN_CHANGE_EVENT = 'rtfm:distress-siren-change';

export interface DistressSirenPrefs {
  enabled: boolean;
  volume: number;
}

const DEFAULT_PREFS: DistressSirenPrefs = { enabled: true, volume: 80 };

export function getDistressSirenPrefs(): DistressSirenPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<DistressSirenPrefs>;
    const volume = Number(parsed.volume);
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_PREFS.enabled,
      volume: Number.isFinite(volume) ? Math.max(0, Math.min(100, volume)) : DEFAULT_PREFS.volume,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function setDistressSirenPrefs(prefs: DistressSirenPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* storage full or blocked; the setting lasts for this page only */
  }
  window.dispatchEvent(new Event(DISTRESS_SIREN_CHANGE_EVENT));
}

let shared: SirenPlayer | null = null;

/** One siren per tab, shared by the banner and the settings test button. */
export function sharedSiren(): SirenPlayer {
  shared ??= createSirenPlayer();
  return shared;
}
