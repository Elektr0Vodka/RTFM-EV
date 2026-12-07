// The soundscape engine: the Web Audio graph and the instruments, all synthesised (no audio
// files). A hall (a convolver over a generated impulse) and a ping-pong echo that feeds it, a bus
// per voice, the held strings, the piano pulse, the broken chords, the sequencer and the bands of
// the moods, and the loop of every voice, which speaks on its turn when its packet types were heard.
// The rules (moods, notes, patterns) are the pure soundscape/rules.ts. The AudioContext factory is
// injected (makeContext) so tests can run the engine against a fake context.

import {
  BANDS,
  DARK_KICKS,
  KICKS,
  STEP_S,
  VOICES,
  VOICE_KEYS,
  bandStep,
  darkSection,
  euclid,
  freqOf as noteOf,
  growArea,
  loopNotes,
  moodOf,
  placeOf,
  sectionOf,
  snrShare,
  stringFreq,
  technoSection,
  type Area,
  type BandId,
  type Mood,
  type Section,
  type SoundEvent,
  type VoiceKey,
} from './rules';

const MAX_VOICES = 90;
const SIGNALS = 0.4; // the level of the packet signals
const SIGNAL_GAP_MS = 70; // at most one signal per voice in this time
const TICK_MS = 50;
const LOOKAHEAD_S = 0.25; // how far ahead the sequencer schedules its steps
const DELAY_FEEDBACK = 0.4;
const DELAY_TONE = 1800;
// A chord stays long, and the strings glide to the next one slowly: ambient, not a song.
const CHORD_BEATS = 16; // beats of the pulse and the broken chords per chord (two rounds of 8)
const CHORD_STEPS = 64; // sixteenths of the sequencer per chord (four bars)

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];

// The register and the scale degrees of each voice's packet signal.
const SIG: Record<VoiceKey, [number, number[]]> = {
  advert: [6, [0, 2, 4]],
  channel: [5, [0, 2, 3, 4]],
  direct: [6, [1, 3]],
  ack: [7, [0, 1, 2, 3, 4]],
  route: [4, [0, 2]],
  request: [7, [0, 2, 4]],
  other: [7, [0, 4]],
};
const MELODY = [4, 2, 3, 1]; // the violin's note over each chord
const ARP = [0, 4, 7, 9, 7, 4, 9, 7]; // up through the chord and back, in eighths
const TUNE = [
  [9, 11, 9, 7],
  [8, 9, 11, 8],
  [7, 9, 11, 9],
  [7, 9, 8, 7],
]; // the melody over each chord
const ARPA = [0, 2, 4, 6, 4]; // 5 steps against 16
const ARPB = [7, 4, 9, 4, 7, 2, 4]; // 7 steps against 16
const BEATS_MOTIF: Record<number, number> = { 0: 0, 6: 1, 12: 2, 20: 3, 26: 1 }; // the piano of the beats mood, step of two bars: place in TUNE
const BEATS_BASS: Record<number, number> = { 6: 0, 11: 4, 16: 0, 22: 7, 27: 4, 30: 2 }; // its bass, step of two bars: degree
// The band moods (scale degrees above the chord; a step or a place without a note is null).
const LOFI_NOTES = [0, 2, 4, 7, 9, 11, 14]; // what the wandering piano picks from
const SOAR = [
  [9, 11, 14, 11],
  [11, 9, 11, 14],
  [9, 11, 9, 7],
  [11, 14, 16, 14],
]; // the strings of the haze, a note a bar
const GROOVE_BASS: Record<number, number>[] = [
  { 0: 0, 3: 0, 4: 7, 6: 0, 8: 0, 10: 4, 11: 6, 12: 7, 14: 4 },
  { 0: 0, 2: 0, 3: 7, 6: 4, 8: 0, 10: 2, 11: 3, 12: 4, 14: 6, 15: 7 },
]; // step: degree
const GROOVE_LEAD: (number | null)[][] = [
  [7, 9, 11, 9],
  [9, 7, 4, null],
  [11, 9, 7, 4],
  [4, 7, 9, null],
]; // a note per half bar, chord tones only
const TECHNO_BASS: (number | null)[] = [null, 0, 0, 7, null, 0, 3, 0, null, 0, 0, 7, null, 4, 3, 0]; // off the kick
const TECHNO_WALK = [0, 2, 3, 4, 6, 7, 9, 10, 11];
// How long a light of each voice lives on the light field (seconds) and its size.
const LIFE: Record<VoiceKey, number> = {
  advert: 7,
  channel: 4,
  direct: 5,
  ack: 3,
  route: 10,
  request: 3,
  other: 14,
};
const SIZE: Record<VoiceKey, number> = {
  advert: 34,
  channel: 16,
  direct: 22,
  ack: 12,
  route: 50,
  request: 14,
  other: 18,
};

/** A light of the light field. */
export interface SoundLight {
  kind: 'glow' | 'signal';
  k: VoiceKey;
  x: number;
  y: number;
  life: number;
  size: number;
}

export interface SoundEngineStart {
  mood?: string;
  volume?: number;
  bed?: boolean;
}

export interface SoundEngineDebug {
  state: string;
  voices: number;
  bed: boolean;
  stringGain: number;
  chordIdx: number;
  stepNo: number;
  bandStepNo: number;
  strings: number[];
}

export interface SoundEngine {
  running(): boolean;
  /** Builds the graph; call it from a click, a browser lets a page make sound only then. */
  start(opts?: SoundEngineStart): void;
  stop(): void;
  setMood(id: string): void;
  setVolume(v: number): void;
  /** The bed of the mood: its held strings, pulse and band. Off leaves the packet sounds. */
  setBed(on: boolean): void;
  event(se: SoundEvent): void;
  counts(): Record<VoiceKey, number>;
  mood(): Mood;
  onLight(fn: (l: SoundLight) => void): () => void;
  debug(): SoundEngineDebug;
}

export interface SoundEngineDeps {
  makeContext?: () => AudioContext;
}

interface Send {
  pan?: number;
  rev?: number;
  dly?: number;
}
interface StruckOpts extends Send {
  freq: number;
  at?: number;
  parts: [number, number, number?][];
  decay: number;
  peak: number;
  attack?: number;
  tremolo?: number;
  lowpass?: number;
}
type InstrumentOpts = Partial<Omit<StruckOpts, 'freq'>>;
interface PianoOpts extends Send {
  vel?: number;
  at?: number;
}
interface BowedOpts extends Send {
  at?: number;
  a: number;
  h: number;
  r: number;
  peak: number;
  cut: number;
  q: number;
  vibHz: number;
  vibDepth: number;
  vibIn?: number;
  dets: number[];
}
interface SynthOpts extends Send {
  freq: number;
  dur?: number;
  peak?: number;
  cut?: number;
  q?: number;
  attack?: number;
  types?: OscillatorType[];
  sweep?: number;
  detune?: number;
}
interface Placed extends SoundEvent {
  pan: number;
  x: number;
  y: number;
}
interface Graph {
  master: GainNode;
  limiter: DynamicsCompressorNode;
  tone: BiquadFilterNode;
  dry: GainNode;
  revIn: GainNode;
  conv: ConvolverNode;
  revOut: GainNode;
  dlyIn: GainNode;
  dlyOut: GainNode;
  dL: DelayNode;
  dR: DelayNode;
  fb: GainNode;
  dlyFilt: BiquadFilterNode;
  low: BiquadFilterNode;
  wow: GainNode;
  hiss: GainNode;
  mod: Record<VoiceKey | 'bed', GainNode>;
  crunch: GainNode;
}
interface StringVoice {
  o: OscillatorNode;
  deg: number;
  oct: number;
}

function defaultContext(): AudioContext {
  const w = window as unknown as { webkitAudioContext?: typeof AudioContext };
  const Ctor = window.AudioContext ?? w.webkitAudioContext;
  return new Ctor();
}

// createSoundEngine makes the engine; nothing sounds and no AudioContext exists until start().
export function createSoundEngine(deps: SoundEngineDeps = {}): SoundEngine {
  const makeContext = deps.makeContext ?? defaultContext;
  let ctx: AudioContext | null = null;
  let out: Graph | null = null;
  let strings: { vio: GainNode; cel: GainNode; all: StringVoice[] } | null = null;
  let noiseBuf: AudioBuffer | null = null;
  let voices = 0;
  let mood = moodOf(null);
  let volume = 0.75;
  let chordIdx = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let chordTimer: ReturnType<typeof setInterval> | undefined;
  let reverbTimer: ReturnType<typeof setTimeout> | undefined;
  let area: Area | null = null;
  const lights = new Set<(l: SoundLight) => void>();
  const counts = Object.fromEntries(VOICE_KEYS.map((k) => [k, 0])) as Record<VoiceKey, number>;
  const pending = Object.fromEntries(VOICE_KEYS.map((k) => [k, { n: 0, e: null }])) as Record<
    VoiceKey,
    { n: number; e: Placed | null }
  >;
  const nextLoop: Partial<Record<VoiceKey, number>> = {};
  const lastSig: Partial<Record<VoiceKey, number>> = {};
  const sigQ: { k: VoiceKey; e: Placed }[] = [];
  let nextBeat = 0;
  let beat = 0;
  let seqNext = 0;
  let stepNo = 0;
  let kickPat = KICKS[0];
  let hatK = 9;
  let hatRot = 0;
  let bandNext = 0;
  let bandStepNo = 0;
  let walkAt = 3; // where the wandering voice of a band is in its notes
  let bed = true; // the held strings, the pulse and the band of the mood; off leaves the packet sounds
  let drumBus: AudioNode | null = null; // where the kick and the brushes go, when not straight to the bed
  let darkKick = DARK_KICKS[0];
  let metalK = 5;
  let metalRot = 0;

  // Only called while the graph exists (every caller checks ctx first).
  const C = () => ctx as AudioContext;
  const G = () => out as Graph;
  const freqOf = (deg: number, oct: number, follow = true) =>
    noteOf(mood, chordIdx, deg, oct, follow);
  // The octave of a bass line: a key high in the octave (A, B flat, B) takes its bass an octave lower, so it stays a bass.
  const bassOct = () => (mood.root >= 9 ? 1 : 2);
  const levelOf = (k: VoiceKey | 'bed') => (k === 'bed' ? 1 : VOICES[k].level);
  const light = (l: SoundLight) => {
    for (const fn of lights) fn(l);
  };
  const glow = (k: VoiceKey, e: Placed) =>
    light({
      kind: 'glow',
      k,
      x: e.x,
      y: e.y,
      life: LIFE[k] * 1000 * (1 + mood.dream * 0.5),
      size: SIZE[k],
    });

  // ---------- the graph ----------

  function impulse(seconds: number) {
    const c = C();
    const len = Math.floor(c.sampleRate * seconds);
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        lp += 0.35 * (Math.random() * 2 - 1 - lp); // a darker tail, like a warm hall
        d[i] = lp * 2 * (1 - i / len) ** 2.4 * (i < 600 ? i / 600 : 1);
      }
    }
    return buf;
  }

  // A second of white noise, made once: the brushes, the snare and the hiss.
  function noise() {
    const c = C();
    if (!noiseBuf) {
      noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuf;
  }

  function build() {
    const c = makeContext();
    ctx = c;
    const gain = (v?: number) => {
      const g = c.createGain();
      if (v !== undefined) g.gain.value = v;
      return g;
    };
    const filter = (type: BiquadFilterType, freq?: number, q?: number) => {
      const f = c.createBiquadFilter();
      f.type = type;
      if (freq !== undefined) f.frequency.value = freq;
      if (q !== undefined) f.Q.value = q;
      return f;
    };
    const o: Graph = {
      master: gain(0.0001),
      limiter: c.createDynamicsCompressor(),
      tone: filter('lowpass'),
      dry: gain(),
      revIn: gain(),
      conv: c.createConvolver(),
      revOut: gain(),
      dlyIn: gain(),
      dlyOut: gain(),
      dL: c.createDelay(4),
      dR: c.createDelay(4),
      fb: gain(),
      dlyFilt: filter('lowpass'),
      // the low end, lifted a little so the basses carry
      low: filter('lowshelf', 140),
      wow: gain(0),
      hiss: gain(0),
      mod: {} as Graph['mod'],
      crunch: gain(2.4),
    };
    out = o;
    o.limiter.threshold.value = -14;
    o.limiter.ratio.value = 6;
    o.limiter.attack.value = 0.02;
    o.limiter.release.value = 0.6;
    o.conv.buffer = impulse(mood.reverbSize);
    o.revIn.connect(o.conv);
    o.conv.connect(o.revOut);
    const merge = c.createChannelMerger(2);
    o.dlyIn.connect(o.dL);
    o.dL.connect(o.dR);
    o.dR.connect(o.dlyFilt);
    o.dlyFilt.connect(o.fb);
    o.fb.connect(o.dL);
    o.dL.connect(merge, 0, 0);
    o.dR.connect(merge, 0, 1);
    merge.connect(o.dlyOut);
    o.dlyOut.connect(o.revIn);
    for (const n of [o.dry, o.revOut, o.dlyOut]) n.connect(o.tone);
    o.low.gain.value = 5;
    o.tone.connect(o.low);
    o.low.connect(o.limiter);
    o.limiter.connect(o.master);
    o.master.connect(c.destination);
    // The tape: slow wobbles of the pitch in cents (wow and flutter), sent to every voice, and a hiss.
    for (const [hz, cents] of [
      [0.31, 14],
      [0.83, 5],
      [5.7, 2.5],
    ]) {
      const l = c.createOscillator();
      const lg = gain(cents);
      l.frequency.value = hz;
      l.connect(lg);
      lg.connect(o.wow);
      l.start();
    }
    const hissSrc = c.createBufferSource();
    hissSrc.buffer = noise();
    hissSrc.loop = true;
    const hissBand = filter('bandpass', 3500, 0.4);
    hissSrc.connect(hissBand);
    hissBand.connect(o.hiss);
    o.hiss.connect(o.limiter);
    hissSrc.start();
    for (const k of [...VOICE_KEYS, 'bed'] as const) {
      o.mod[k] = gain();
      o.mod[k].connect(o.dry);
    }
    // A worn tape for the drums of the haze: driven, dull and a little boxy.
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) curve[i] = Math.tanh(3 * (i / 511.5 - 1));
    shaper.curve = curve;
    const crLow = filter('lowpass', 4200, 1);
    const crHigh = filter('highpass', 60);
    const crOut = gain(0.3);
    o.crunch.connect(shaper);
    shaper.connect(crLow);
    crLow.connect(crHigh);
    crHigh.connect(crOut);
    crOut.connect(o.mod.bed);
    startStrings();
    applyAll();
  }

  function applyAll() {
    if (!ctx || !out) return;
    const t = ctx.currentTime;
    const d = mood.dream;
    out.master.gain.setTargetAtTime(volume, t, 0.1);
    out.tone.frequency.setTargetAtTime(mood.brightness * (1 - 0.4 * d), t, 0.3);
    out.wow.gain.setTargetAtTime(mood.tape, t, 0.5);
    out.hiss.gain.setTargetAtTime(mood.tape * 0.012, t, 0.5);
    out.revOut.gain.setTargetAtTime(Math.min(1.2, mood.reverbMix * (0.8 + 0.7 * d)), t, 0.3);
    out.dry.gain.setTargetAtTime(1 - 0.4 * mood.reverbMix * d, t, 0.3);
    out.dlyOut.gain.setTargetAtTime(mood.delayMix, t, 0.3);
    out.dL.delayTime.setTargetAtTime(mood.delayTime * (1 + 0.4 * d), t, 0.5);
    out.dR.delayTime.setTargetAtTime(mood.delayTime * 0.75 * (1 + 0.4 * d), t, 0.5);
    out.fb.gain.setTargetAtTime(Math.min(0.85, DELAY_FEEDBACK + 0.1 * d), t, 0.3);
    out.dlyFilt.frequency.setTargetAtTime(DELAY_TONE, t, 0.3);
    for (const k of VOICE_KEYS) out.mod[k].gain.setTargetAtTime(levelOf(k), t, 0.4);
    if (strings) {
      strings.vio.gain.setTargetAtTime(bed ? mood.strings * 0.11 : 0, t, bed ? 2 : 0.6);
      strings.cel.gain.setTargetAtTime(bed ? mood.cello * 0.14 : 0, t, bed ? 2 : 0.6);
    }
  }

  // route: a sound's stereo place and its sends to the hall and the echo, scaled by its voice's level.
  function route(mod: VoiceKey | 'bed', node: AudioNode, { pan = 0, rev = 0.5, dly = 0.2 }: Send) {
    const c = C();
    const g = G();
    const pn = c.createStereoPanner();
    pn.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(pn);
    pn.connect(g.mod[mod]);
    const lvl = levelOf(mod);
    if (rev > 0) {
      const s = c.createGain();
      s.gain.value = rev * lvl;
      pn.connect(s);
      s.connect(g.revIn);
    }
    if (dly > 0) {
      const s = c.createGain();
      s.gain.value = dly * lvl;
      pn.connect(s);
      s.connect(g.dlyIn);
    }
  }

  // ---------- the instruments ----------

  // A struck sound as a sum of sines, each with its own decay (higher ones die sooner).
  function struck(
    mod: VoiceKey | 'bed',
    {
      freq,
      at = 0,
      parts,
      decay,
      peak,
      attack = 0.004,
      tremolo = 0,
      lowpass = 0,
      ...send
    }: StruckOpts
  ) {
    if (!ctx || !out || voices >= MAX_VOICES) return;
    const c = ctx;
    const t = c.currentTime + 0.03 + at;
    const sum = c.createGain();
    let head: AudioNode = sum;
    if (lowpass) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lowpass;
      sum.connect(f);
      head = f;
    }
    if (tremolo) {
      const tg = c.createGain();
      tg.gain.value = 0.82;
      const l = c.createOscillator();
      const lg = c.createGain();
      l.frequency.value = tremolo;
      lg.gain.value = 0.18;
      l.connect(lg);
      lg.connect(tg.gain);
      l.start(t);
      l.stop(t + decay + 0.1);
      head.connect(tg);
      head = tg;
    }
    let longest: OscillatorNode | null = null;
    for (const [ratio, amp, dk = 1] of parts) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * ratio;
      out.wow.connect(o.detune);
      const g = c.createGain();
      const d = decay * dk;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * amp), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g);
      g.connect(sum);
      o.start(t);
      o.stop(t + d + 0.05);
      if (!longest || dk >= 1) longest = o;
    }
    route(mod, head, send);
    voices++;
    if (longest)
      longest.onended = () => {
        voices--;
      };
  }
  // A felt piano: soft hammer, warm partials, a longer decay low than high.
  function piano(
    mod: VoiceKey | 'bed',
    freq: number,
    { vel = 0.6, at = 0, ...send }: PianoOpts = {}
  ) {
    const decay = Math.min(9, Math.max(1.6, 7 * (220 / freq) ** 0.4));
    struck(mod, {
      freq,
      at,
      decay,
      peak: 0.14 * vel,
      attack: 0.006,
      lowpass: 1200 + 2600 * vel,
      parts: [
        [1, 1],
        [2.001, 0.42 * vel, 0.6],
        [3.003, 0.18 * vel, 0.4],
        [4.01, 0.08 * vel, 0.3],
        [1.0015, 0.5],
      ],
      ...send,
    });
  }
  const vibes = (mod: VoiceKey, freq: number, opt: InstrumentOpts = {}) =>
    struck(mod, {
      freq,
      decay: 4.5,
      peak: 0.09,
      attack: 0.003,
      tremolo: 4.2,
      parts: [
        [1, 1],
        [4, 0.22, 0.3],
        [10, 0.05, 0.12],
      ],
      ...opt,
    });
  const celesta = (mod: VoiceKey, freq: number, opt: InstrumentOpts = {}) =>
    struck(mod, {
      freq,
      decay: 2.2,
      peak: 0.08,
      attack: 0.002,
      parts: [
        [1, 1],
        [2, 0.3, 0.5],
        [4.02, 0.12, 0.25],
      ],
      ...opt,
    });
  // An electric piano: a soft tine with a tremolo.
  const rhodes = (mod: VoiceKey | 'bed', freq: number, opt: InstrumentOpts = {}) =>
    struck(mod, {
      freq,
      decay: 3.5,
      peak: 0.05,
      attack: 0.004,
      tremolo: 4.6,
      lowpass: 2600,
      parts: [
        [1, 1],
        [2, 0.32, 0.5],
        [3, 0.08, 0.3],
        [4, 0.06, 0.25],
      ],
      ...opt,
    });

  // A slow-blooming glass tone.
  function glass(mod: VoiceKey | 'bed', freq: number, { at = 0, ...send }: PianoOpts = {}) {
    if (!ctx || voices >= MAX_VOICES) return;
    const c = ctx;
    const t = c.currentTime + 0.03 + at;
    const a = 3.5;
    const r = 7;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.045, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + r);
    for (const [ratio, amp] of [
      [1, 1],
      [2.0, 0.25],
      [3.0, 0.08],
    ]) {
      const o = c.createOscillator();
      o.frequency.value = freq * ratio;
      const og = c.createGain();
      og.gain.value = amp;
      o.connect(og);
      og.connect(g);
      o.start(t);
      o.stop(t + a + r + 0.05);
      if (ratio === 1) {
        voices++;
        o.onended = () => {
          voices--;
        };
      }
    }
    route(mod, g, send);
  }
  // A bowed tone: two detuned saws through a lowpass with a vibrato, swelling in and out.
  function bowed(
    mod: VoiceKey | 'bed',
    freq: number,
    { at = 0, a, h, r, peak, cut, q, vibHz, vibDepth, vibIn = 0, dets, ...send }: BowedOpts
  ) {
    if (!ctx || voices >= MAX_VOICES) return;
    const c = ctx;
    const t = c.currentTime + 0.03 + at;
    const end = t + a + h + r;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cut;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + a + h);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    const vib = c.createOscillator();
    const vg = c.createGain();
    vib.frequency.value = vibHz;
    if (vibIn) {
      vg.gain.setValueAtTime(0, t);
      vg.gain.linearRampToValueAtTime(freq * vibDepth, t + vibIn);
    } else vg.gain.value = freq * vibDepth;
    vib.connect(vg);
    vib.start(t);
    vib.stop(end);
    for (const det of dets) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      o.detune.value = det;
      vg.connect(o.frequency);
      o.connect(f);
      o.start(t);
      o.stop(end + 0.05);
    }
    f.connect(g);
    route(mod, g, send);
    voices++;
    vib.onended = () => {
      voices--;
    };
  }
  const cello = (mod: VoiceKey, freq: number, opt: Partial<BowedOpts> = {}) =>
    bowed(mod, freq, {
      a: 2.6,
      h: 1.5,
      r: 4.5,
      peak: 0.06,
      cut: 700,
      q: 0.8,
      vibHz: 5,
      vibDepth: 0.004,
      dets: [-4, 5],
      ...opt,
    });
  // The slow line over the chords.
  const violin = (freq: number) =>
    bowed('bed', freq, {
      a: 1.8,
      h: 4,
      r: 4,
      peak: Math.max(0.0002, 0.05 * mood.strings),
      cut: 1900,
      q: 0.6,
      vibHz: 5.4,
      vibDepth: 0.005,
      vibIn: 2.8,
      dets: [-3, 4],
      pan: -0.2,
      rev: 0.8,
      dly: 0.1,
    });

  // Drums of the beats mood: a soft kick, brushed noise, a rim, a sub bass; quiet and mostly dry.
  function kick(at: number, vel: number) {
    const c = C();
    const t = c.currentTime + 0.03 + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5 * vel, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g);
    g.connect(drumBus || G().mod.bed);
    o.start(t);
    o.stop(t + 0.45);
  }
  function brush(
    at: number,
    vel: number,
    { hp = 5000, dur = 0.06, rev = 0.15 }: { hp?: number; dur?: number; rev?: number } = {}
  ) {
    const c = C();
    const t = c.currentTime + 0.03 + at;
    const src = c.createBufferSource();
    src.buffer = noise();
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hp;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.12 * vel), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(drumBus || G().mod.bed);
    const rs = c.createGain();
    rs.gain.value = rev;
    g.connect(rs);
    rs.connect(G().revIn);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
  function sub(freq: number, at: number, dur: number, vel: number) {
    const c = C();
    const t = c.currentTime + 0.03 + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22 * vel, t + 0.04);
    g.gain.setValueAtTime(0.22 * vel, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(G().mod.bed);
    o.start(t);
    o.stop(t + dur + 0.05);
    // an octave above, soft: what a small speaker plays of the sub
    const o2 = c.createOscillator();
    const g2 = c.createGain();
    o2.type = 'triangle';
    o2.frequency.value = freq * 2;
    g2.gain.value = 0.3;
    o2.connect(g2);
    g2.connect(g);
    o2.start(t);
    o2.stop(t + dur + 0.05);
  }
  const R = (t: number) => t - C().currentTime - 0.03; // an audio time as the `at` of the instruments above
  // A short filtered saw and square: the arps, the string ostinato and the packet signals on the grid.
  function synth(
    mod: VoiceKey | 'bed',
    t: number,
    {
      freq,
      dur = 0.18,
      peak = 0.06,
      cut = 1500,
      q = 4,
      pan = 0,
      rev = 0.25,
      dly = 0.3,
      attack = 0.004,
      types = ['sawtooth', 'square'],
      sweep = 2.2,
      detune = 1,
    }: SynthOpts
  ) {
    const c = C();
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(Math.min(12000, cut * sweep), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(120, cut), t + dur * 0.7);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    types.forEach((type, i) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = (i ? 7 : -5) * detune;
      G().wow.connect(o.detune);
      const og = c.createGain();
      og.gain.value = i ? 0.35 : 0.6;
      o.connect(og);
      og.connect(f);
      o.start(t);
      o.stop(t + dur + 0.03);
    });
    f.connect(g);
    route(mod, g, { pan, rev, dly });
  }
  function rim(t: number, vel: number) {
    const c = C();
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(420, t);
    o.frequency.exponentialRampToValueAtTime(190, t + 0.05);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16 * vel, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(g);
    route('bed', g, { pan: 0.1, rev: 0.35, dly: 0.15 });
    o.start(t);
    o.stop(t + 0.12);
    brush(R(t), vel * 0.9, { hp: 2200, dur: 0.08, rev: 0.4 });
  }

  function snare(t: number, vel: number) {
    const c = C();
    brush(R(t), vel * 1.6, { hp: 1400, dur: 0.16, rev: 0.4 });
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(230, t);
    o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12 * vel, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g);
    route('bed', g, { pan: 0.05, rev: 0.35, dly: 0.1 });
    o.start(t);
    o.stop(t + 0.16);
  }

  function tom(t: number, vel: number, f: number) {
    const c = C();
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.setValueAtTime(f * 1.5, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.09);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3 * vel, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g);
    route('bed', g, { pan: -0.2, rev: 0.4, dly: 0.1 });
    o.start(t);
    o.stop(t + 0.33);
  }
  // A snare off a worn tape: more noise, and a body that drops in pitch.
  function dustSnare(t: number, vel: number) {
    const c = C();
    brush(R(t), vel * 1.7, { hp: 700, dur: 0.2, rev: 0.25 });
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(210, t);
    o.frequency.exponentialRampToValueAtTime(95, t + 0.14);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.2 * vel, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g);
    g.connect(drumBus || G().mod.bed);
    o.start(t);
    o.stop(t + 0.22);
  }
  // A short inharmonic hit, like struck steel.
  const metal = (t: number, vel: number, freq: number, pan: number) =>
    struck('bed', {
      freq,
      at: R(t),
      decay: 0.32,
      peak: 0.05 * vel,
      attack: 0.001,
      parts: [
        [1, 1],
        [2.76, 0.55, 0.7],
        [5.4, 0.3, 0.45],
        [8.93, 0.14, 0.25],
      ],
      pan,
      rev: 0.5,
      dly: 0.6,
    });

  // ---------- the held chord ----------

  function startStrings() {
    const c = C();
    const g = G();
    const vio = c.createGain();
    vio.gain.value = 0.0001;
    const cel = c.createGain();
    cel.gain.value = 0.0001;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1100;
    f.Q.value = 0.5;
    const lfo = c.createOscillator();
    const lg = c.createGain();
    lfo.frequency.value = 0.05;
    lg.gain.value = 250;
    lfo.connect(lg);
    lg.connect(f.frequency);
    lfo.start();
    vio.connect(f);
    cel.connect(f);
    f.connect(g.dry);
    const rs = c.createGain();
    rs.gain.value = 0.7;
    f.connect(rs);
    rs.connect(g.revIn);
    const make = (deg: number, oct: number, bus: GainNode, dets: number[]): StringVoice[] =>
      dets.map((det) => {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.detune.value = det;
        o.frequency.value = stringFreq(mood, chordIdx, deg, oct);
        g.wow.connect(o.detune);
        const vib = c.createOscillator();
        const vg = c.createGain();
        vib.frequency.value = rnd(4.5, 5.5);
        vg.gain.value = 2.2;
        vib.connect(vg);
        vg.connect(o.detune);
        vib.start();
        const pn = c.createStereoPanner();
        pn.pan.value = det / 12;
        o.connect(pn);
        pn.connect(bus);
        o.start();
        return { o, deg, oct };
      });
    strings = {
      vio,
      cel,
      all: [
        ...make(0, 3, vio, [-7, 6]),
        ...make(2, 3, vio, [-5, 8]),
        ...make(4, 3, vio, [-6, 4]),
        ...make(0, 4, vio, [3]),
        ...make(0, 2, cel, [-4, 5]),
      ],
    };
  }
  function retune(time: number) {
    if (!strings || !ctx) return;
    for (const v of strings.all)
      v.o.frequency.setTargetAtTime(
        stringFreq(mood, chordIdx, v.deg, v.oct),
        ctx.currentTime,
        time / 3
      );
  }
  // A mood without a beat, or any mood without its bed, moves its chord on a timer; the pulse, the
  // broken chords and the sequencer move it themselves.
  function restartChords() {
    clearInterval(chordTimer);
    chordTimer = setInterval(() => {
      if (bed && (mood.pulse > 0 || mood.arp > 0 || mood.beats > 0 || mood.band)) return;
      chordIdx = (chordIdx + 1) % 4;
      retune(Math.min(8, mood.chordSeconds * 0.3));
    }, mood.chordSeconds * 1000);
  }

  // ---------- the bed of a mood ----------

  // On a beat (chordSeconds is 8 of them): the piano chord (pulse), the broken chord and its melody (arp).
  function pulse(now: number, stretch: number) {
    if (mood.pulse <= 0 && mood.arp <= 0) {
      nextBeat = 0;
      return;
    }
    if (!nextBeat) {
      nextBeat = now;
      beat = 0;
    }
    if (now < nextBeat) return;
    const len = (mood.chordSeconds / 8) * stretch; // seconds per beat
    nextBeat += len * 1000;
    const b8 = beat % 8;
    if (b8 === 0) {
      if (beat > 0 && beat % CHORD_BEATS === 0) {
        chordIdx = (chordIdx + 1) % 4;
        retune(7);
      }
      if (mood.pulse > 0) {
        piano('bed', freqOf(0, bassOct()), { vel: 0.75 * mood.pulse, rev: 0.6, dly: 0 });
        if (mood.strings > 0) violin(freqOf(MELODY[chordIdx % 4], 4));
      }
      if (mood.arp > 0)
        piano('bed', freqOf(0, bassOct()), { vel: 0.55 * mood.arp, rev: 0.4, dly: 0 });
    }
    if (mood.pulse > 0) {
      const soft = beat % 2 ? 0.6 : 0.85;
      for (const [i, d] of [0, 2, 4].entries())
        piano('bed', freqOf(d, 3), {
          vel: 0.5 * mood.pulse * soft,
          at: i * 0.012,
          pan: (i - 1) * 0.15,
          rev: 0.6,
          dly: 0.05,
        });
    }
    if (mood.arp > 0) {
      for (let i = 0; i < 2; i++) {
        // two eighths per beat, a little uneven like a hand
        const d = ARP[(b8 * 2 + i) % 8];
        piano('bed', freqOf(d, 3), {
          vel: mood.arp * (i ? 0.38 : 0.5) * rnd(0.85, 1.1),
          at: (i * len) / 2 + rnd(0, 0.02),
          pan: -0.15 + d * 0.03,
          rev: 0.4,
          dly: 0.04,
        });
      }
      if (b8 % 2 === 0 && Math.random() < 0.85)
        piano('bed', freqOf(TUNE[chordIdx % 4][b8 / 2], 4), {
          vel: 0.75 * mood.arp,
          at: rnd(0, 0.03),
          pan: 0.2,
          rev: 0.5,
          dly: 0.1,
        });
    }
    beat++;
  }

  // One sixteenth of the beats mood at audio time t.
  function playStep(n: number, t: number) {
    const v = mood.beats;
    const s16 = n % 16;
    const bar = Math.floor(n / 16);
    const sec = sectionOf(bar);
    const has = (set: string) => set.includes(sec as Section);
    if (n % 32 === 0) {
      // two bars: the kick and the hats take a new pattern; every four the chord moves
      if (n > 0 && n % CHORD_STEPS === 0) {
        chordIdx = (chordIdx + 1) % 4;
        retune(5);
      }
      kickPat = pick(KICKS);
      hatK = pick([7, 9, 10, 11]);
      hatRot = Math.floor(rnd(0, 4));
      sub(freqOf(0, 1), R(t), STEP_S * 30, v * (sec === 'E' ? 0.6 : 1));
      if (sec !== 'A')
        for (const [i, d] of [0, 4, 9].entries())
          piano('bed', freqOf(d, 3), {
            vel: 0.4,
            at: R(t) + i * 0.02,
            pan: 0.2,
            rev: 0.6,
            dly: 0.2,
          });
    }
    if (n % 64 === 0 && has('EA') && mood.strings > 0) violin(freqOf(MELODY[chordIdx % 4], 4));
    // the filter of the arps opens and closes over 16 bars, and stays low in the break
    const cut =
      (700 + 2600 * (0.5 - 0.5 * Math.cos((2 * Math.PI * n) / 256))) * (sec === 'E' ? 0.45 : 1);
    // string ostinato: eighths on two notes of the chord, accents in 3 + 3 + 2
    if (s16 % 2 === 0) {
      const deg = bar % 4 === 3 && s16 >= 12 ? 4 : (s16 / 2) % 2 ? 2 : 0;
      const acc = [0, 6, 12].includes(s16) ? 1 : 0.55;
      synth('bed', t, {
        freq: freqOf(deg, 3),
        dur: 0.26,
        peak: 0.07 * acc * (0.5 + mood.strings),
        cut: 1300,
        q: 0.8,
        pan: -0.1,
        rev: 0.5,
        dly: 0.05,
        attack: 0.02,
        types: ['sawtooth', 'sawtooth'],
        sweep: 1.3,
      });
      // a second desk of strings a third above, from the moment the drums enter
      if (has('CDE'))
        synth('bed', t, {
          freq: freqOf(deg + 2, 3),
          dur: 0.24,
          peak: 0.045 * acc * (0.5 + mood.strings),
          cut: 1500,
          q: 0.8,
          pan: 0.25,
          rev: 0.5,
          dly: 0.05,
          attack: 0.02,
          types: ['sawtooth', 'sawtooth'],
          sweep: 1.3,
        });
    }
    // violins in sixteenths high above, swelling through each bar (only in the full part)
    if (sec === 'D')
      synth('bed', t, {
        freq: freqOf([4, 7, 9, 7][s16 % 4], 4),
        dur: 0.12,
        peak: 0.02 * (0.5 + mood.strings) * (0.4 + (0.6 * s16) / 15),
        cut: 2600,
        q: 0.7,
        pan: 0.4,
        rev: 0.6,
        dly: 0.2,
        attack: 0.012,
        types: ['sawtooth', 'sawtooth'],
        sweep: 1.2,
      });
    // a low string line under it, one long note a bar
    if (s16 === 0 && has('DE'))
      synth('bed', t, {
        freq: freqOf([7, 6, 4, 6][bar % 4], 2),
        dur: STEP_S * 17,
        peak: 0.05 * (0.5 + mood.strings),
        cut: 800,
        q: 0.7,
        pan: -0.3,
        rev: 0.7,
        dly: 0,
        attack: 0.45,
        types: ['sawtooth', 'sawtooth'],
        sweep: 1.1,
        detune: 1.6,
      });
    // the piano: a small motif over two bars, in the echo
    if (has('CDE') && BEATS_MOTIF[n % 32] != null)
      piano('bed', freqOf(TUNE[chordIdx % 4][BEATS_MOTIF[n % 32]], 4), {
        vel: sec === 'E' ? 0.4 : 0.55,
        at: R(t),
        pan: 0.25,
        rev: 0.6,
        dly: 0.35,
      });
    // the bass moves: root, fifth and a step up into the next two bars
    if (has('CD') && BEATS_BASS[n % 32] != null)
      synth('bed', t, {
        freq: freqOf(BEATS_BASS[n % 32], bassOct()),
        dur: 0.3,
        peak: 0.13 * v,
        cut: 420,
        q: 1.5,
        pan: 0,
        rev: 0.03,
        dly: 0,
        attack: 0.008,
        types: ['triangle', 'sine'],
        sweep: 2.2,
        detune: 0.3,
      });
    if (has('BCDE'))
      synth('bed', t, {
        freq: freqOf(ARPA[n % 5], 4),
        peak: 0.05 * v * (n % 5 === 0 ? 1.3 : 0.8),
        cut,
        pan: -0.35,
        dly: 0.35,
      });
    if (has('DE') && Math.random() > 0.12)
      synth('bed', t, {
        freq: freqOf(ARPB[n % 7], 5),
        dur: 0.14,
        peak: 0.03 * v * (n % 7 === 0 ? 1.4 : 0.8),
        cut: cut * 1.4,
        pan: 0.4,
        dly: 0.4,
        types: ['square', 'sawtooth'],
      });
    if (has('CD')) {
      if (kickPat.includes(s16)) {
        kick(R(t), v * (s16 === 0 ? 1 : 0.8));
        if (s16 !== 0) sub(freqOf(0, 1), R(t), 0.25, v * 0.6);
      } else if (s16 === 15 && Math.random() < 0.15) kick(R(t), v * 0.45);
      if (s16 === 4 || s16 === 12) rim(t, v);
      else if (sec === 'D' && (s16 === 7 || s16 === 14) && Math.random() < 0.3) rim(t, v * 0.4);
      if (sec === 'D') {
        if (s16 === 12) brush(R(t) + 0.01, v * 0.9, { hp: 1100, dur: 0.11, rev: 0.5 }); // a clap on the four
        if ([3, 9, 14].includes(s16)) tom(t, v * 0.7, s16 === 14 ? 96 : 128); // low toms in 3 + 3 + 2 against the kick
        if (s16 === 10) brush(R(t), v * 0.7, { hp: 5500, dur: 0.16, rev: 0.25 }); // an open hat
        if (!euclid(s16, hatK, 16, hatRot))
          brush(R(t), v * 0.16, { hp: 8000, dur: 0.02, rev: 0.05 }); // ghost hats between
      }
      if (bar % 4 === 3 && s16 >= 12) {
        // a fill out of each part
        tom(t, v * (0.5 + (s16 - 12) * 0.12), 150 - (s16 - 12) * 16);
        if (s16 % 2 === 0) rim(t, v * 0.5);
      }
      if (n % 64 === 0) brush(R(t), v * 0.9, { hp: 3800, dur: 1.6, rev: 0.7 }); // a cymbal into each part
    }
    const k = sec === 'A' ? 0 : sec === 'B' ? 5 : sec === 'E' ? 4 : hatK;
    if (k && euclid(s16, k, 16, hatRot)) {
      const acc = s16 % 4 === 2 ? 1 : 0.55;
      brush(R(t), v * acc * rnd(0.7, 1), { dur: s16 % 8 === 6 ? 0.12 : 0.035, hp: 6500 });
      if (sec === 'D' && Math.random() < 0.14)
        brush(R(t + STEP_S / 2), v * 0.45, { dur: 0.03, hp: 7500 }); // a ratchet
    }
    // the packet signals, on the grid: at most two per step, each in its voice's register
    gridSignals(t, STEP_S, { dur: 0.09, peak: 0.045, cut: 5000, dly: 0.45, rev: 0.4 });
  }
  // The sequencer: schedules the steps of the next quarter second on the audio clock.
  function beatEngine() {
    const c = C();
    if (mood.beats <= 0) {
      seqNext = 0;
      return;
    }
    if (!seqNext || seqNext < c.currentTime - 0.5) {
      seqNext = c.currentTime + 0.1;
      stepNo = 0;
      sigQ.length = 0;
    }
    while (seqNext < c.currentTime + LOOKAHEAD_S) {
      playStep(stepNo, seqNext);
      seqNext += STEP_S * (stepNo % 2 ? 0.94 : 1.06); // a light swing
      stepNo++;
    }
  }

  // ---------- the bands ----------

  // The packet signals of a grid mood, on its grid: at most two per step, each in its voice's register.
  function gridSignals(
    t: number,
    step: number,
    {
      dur,
      peak,
      cut,
      dly,
      detune = 1,
      top = 9,
      rev = 0.45,
    }: {
      dur: number;
      peak: number;
      cut: number;
      dly: number;
      detune?: number;
      top?: number;
      rev?: number;
    }
  ) {
    for (let i = 0; i < 2 && sigQ.length; i++) {
      const { k: m, e } = sigQ.shift() as { k: VoiceKey; e: Placed };
      const [oct, degs] = SIG[m];
      synth(m, t + (i * step) / 2, {
        freq: freqOf(pick(degs), Math.min(top, oct)),
        dur,
        peak: peak * SIGNALS * 2,
        cut,
        q: 1,
        pan: e.pan,
        rev,
        dly,
        types: ['triangle', 'sine'],
        detune,
      });
      light({ kind: 'signal', k: m, x: e.x, y: e.y, life: 1400, size: 5 });
    }
  }

  // Cozy lofi: ninth chords on the electric piano, a round bass, a lazy beat, a wandering piano, crackle.
  function playLofi(n: number, t: number, v: number, step: number) {
    const s16 = n % 16;
    const bar = Math.floor(n / 16);
    const drums = bar >= 2 && bar % 16 < 15; // the beat enters after two bars and rests for one of every 16
    if (n > 0 && n % 32 === 0) {
      chordIdx = (chordIdx + 1) % 4;
      retune(4);
    } // two bars per chord
    if (s16 === 0 || (s16 === 10 && bar % 2)) {
      // the chord, rolled like a hand
      const soft = s16 === 0 ? 1 : 0.55;
      for (const [i, d] of [0, 2, 4, 6, 8].entries())
        rhodes('bed', freqOf(d, 3), {
          at: R(t) + 0.02 + i * 0.03,
          peak: 0.045 * soft,
          decay: s16 === 0 ? 4 : 2,
          pan: -0.3 + i * 0.15,
          rev: 0.4,
          dly: 0.1,
        });
    }
    if (s16 === 0 || s16 === 11)
      synth('bed', t, {
        freq: freqOf(0, 2),
        dur: s16 === 0 ? 0.7 : 0.3,
        peak: 0.15 * v,
        cut: 380,
        q: 1,
        pan: 0,
        rev: 0.03,
        dly: 0,
        attack: 0.01,
        types: ['sine', 'triangle'],
        sweep: 1.5,
        detune: 0.3,
      });
    if (drums) {
      if (s16 === 0 || s16 === 10 || (s16 === 7 && bar % 2 === 0)) kick(R(t), v * 0.75);
      if (s16 === 4 || s16 === 12) snare(t, v * 0.55);
      if (s16 % 2 === 0 && Math.random() < 0.9)
        brush(R(t), v * (s16 % 4 === 2 ? 0.6 : 0.35) * rnd(0.6, 1), {
          hp: 5200,
          dur: 0.04,
          rev: 0.1,
        });
    }
    if (s16 % 2 === 0 && bar >= 1 && Math.random() < 0.3) {
      // a few piano notes that wander, soft and dull
      walkAt = Math.max(0, Math.min(LOFI_NOTES.length - 1, walkAt + pick([-2, -1, 1, 1, 2])));
      piano('bed', freqOf(LOFI_NOTES[walkAt], 4), {
        vel: 0.35,
        at: R(t) + rnd(0, 0.03),
        pan: 0.25,
        rev: 0.45,
        dly: 0.2,
      });
    }
    if (Math.random() < 0.45)
      brush(R(t) + rnd(0, step), rnd(0.2, 0.8), { hp: 1800, dur: 0.005, rev: 0 }); // crackle
    gridSignals(t, step, { dur: 0.14, peak: 0.035, cut: 2400, dly: 0.4, detune: 1.5, top: 6 });
  }

  // The haze: a long opening that swells, then a wide band with a tremolo guitar, a loud live kit and strings.
  function playHaze(n: number, t: number, v: number, step: number) {
    const s16 = n % 16;
    const bar = Math.floor(n / 16);
    const drums = bar >= 8 && bar % 32 < 30; // two bars of air every 32
    const grow = Math.min(1, 0.3 + bar / 10);
    if (n > 0 && n % CHORD_STEPS === 0) {
      chordIdx = (chordIdx + 1) % 4;
      retune(6);
    }
    // the opening: a wash of noise that rises under the guitar
    if (bar < 8 && s16 === 0)
      brush(R(t), 0.25 + bar * 0.12, { hp: 900 + bar * 250, dur: step * 17, rev: 0.9 });
    if (drums && s16 === 0 && bar % 4 === 0) brush(R(t), v * 1.3, { hp: 3200, dur: 2.6, rev: 0.9 }); // a crash on each chord
    // the guitar: open strummed chords with a fast tremolo; down on 1 and 3, up-strokes between
    const strum = s16 === 0 || s16 === 8 ? 1 : bar >= 4 && (s16 === 6 || s16 === 14) ? 0.5 : 0;
    if (strum) {
      const notes = strum === 1 ? [0, 4, 7, 9, 11, 14] : [14, 11, 9, 7];
      for (const [i, d] of notes.entries()) {
        struck('bed', {
          freq: freqOf(d, 3),
          at: R(t) + i * 0.022,
          decay: 2.8,
          peak: 0.04 * v * grow * strum,
          attack: 0.003,
          tremolo: 7.5,
          lowpass: 3600,
          parts: [
            [1, 1],
            [2, 0.55, 0.6],
            [3, 0.3, 0.45],
            [4, 0.16, 0.3],
            [5, 0.08, 0.2],
            [6, 0.04, 0.15],
          ],
          pan: -0.45 + i * 0.16,
          rev: 0.85,
          dly: 0.4,
        });
      }
    }
    if (drums) {
      if (s16 === 0) sub(freqOf(0, 1), R(t), step * 14, v * 0.9);
      // the bass guitar: the root with the kick, round and close
      if (s16 === 0 || s16 === 6 || s16 === 8)
        synth('bed', t, {
          freq: freqOf(0, 2),
          dur: s16 === 6 ? 0.25 : 0.55,
          peak: 0.15 * v,
          cut: 480,
          q: 1.5,
          pan: 0,
          rev: 0.05,
          dly: 0,
          attack: 0.01,
          types: ['triangle', 'sawtooth'],
          sweep: 2,
          detune: 0.3,
        });
      // the drums: a loud live kit pushed into the tape; kick, kick, snare under a wall of cymbals
      drumBus = G().crunch;
      const kv =
        ({ 0: 1.15, 6: 0.85, 8: 1 } as Record<number, number>)[s16] ||
        (bar % 2 && s16 === 10 ? 0.8 : 0);
      if (kv) kick(R(t), v * kv);
      if (s16 === 4 || s16 === 12) dustSnare(t, v * 1.2);
      else if (s16 === 15 && bar % 2 === 0) dustSnare(t, v * 0.3); // a ghost note into the bar
      if (bar % 4 === 3 && s16 >= 10 && s16 % 2 === 0) tom(t, v * 0.9, 170 - (s16 - 10) * 14); // toms down into the next chord
      drumBus = null;
      if (s16 === 4 || s16 === 12) brush(R(t), v * 0.7, { hp: 1800, dur: 0.4, rev: 0.9 }); // the snare in the hall
      if (s16 % 4 === 0)
        brush(R(t), v * (s16 === 0 ? 1.1 : 0.8) * rnd(0.85, 1), { hp: 3600, dur: 0.75, rev: 0.6 });
      // a crash ride on every beat, ringing into the next
      else if (s16 % 2 === 0) brush(R(t), v * 0.35, { hp: 5200, dur: 0.2, rev: 0.4 });
    }
    if (s16 === 0 && bar >= 8) {
      // the strings above it all: one long soaring note per bar
      const d = SOAR[chordIdx % 4][bar % 4];
      synth('bed', t, {
        freq: freqOf(d, 4),
        dur: step * 18,
        peak: 0.05 * v,
        cut: 2400,
        q: 0.7,
        pan: 0.2,
        rev: 0.9,
        dly: 0.3,
        attack: 0.5,
        types: ['sawtooth', 'sawtooth'],
        sweep: 1.1,
        detune: 2.2,
      });
      synth('bed', t, {
        freq: freqOf(d, 5),
        dur: step * 18,
        peak: 0.02 * v,
        cut: 3000,
        q: 0.7,
        pan: -0.2,
        rev: 0.9,
        dly: 0.3,
        attack: 0.7,
        types: ['sawtooth', 'triangle'],
        sweep: 1.1,
        detune: 2.6,
      });
    }
    gridSignals(t, step, { dur: 0.16, peak: 0.04, cut: 3200, dly: 0.6, detune: 2, top: 6 });
  }

  // The groove: a busy bass, an electric piano, soft drums with a clap and tight hats, a string machine, a slow lead.
  function playGroove(n: number, t: number, v: number, step: number) {
    const s16 = n % 16;
    const bar = Math.floor(n / 16);
    const drums = bar >= 2 && bar % 16 < 15;
    if (n > 0 && n % 32 === 0) {
      chordIdx = (chordIdx + 1) % 4;
      retune(1.2);
    } // two bars per chord; the strings slide to it in under a second
    const line = bar % 2 ? GROOVE_BASS[1] : GROOVE_BASS[0]; // the second bar answers the first
    if (line[s16] != null)
      synth('bed', t, {
        freq: freqOf(line[s16], bassOct()),
        dur: line[s16 + 1] != null ? 0.16 : 0.34,
        peak: 0.17 * v,
        cut: 560,
        q: 2,
        pan: 0,
        rev: 0.04,
        dly: 0,
        attack: 0.008,
        types: ['triangle', 'sine'],
        sweep: 2.6,
        detune: 0.3,
      });
    // the electric piano: the chord on the one and two pushes ahead of the beat
    if (s16 === 0 || s16 === 7 || (s16 === 11 && bar % 2)) {
      for (const [i, d] of [0, 2, 4, 7].entries())
        rhodes('bed', freqOf(d, 3), {
          at: R(t) + i * 0.012,
          peak: s16 === 0 ? 0.05 : 0.032,
          decay: s16 === 0 ? 3.5 : 1.6,
          pan: -0.25 + i * 0.15,
          rev: 0.45,
          dly: 0.12,
        });
    }
    if (drums) {
      if (s16 === 0 || s16 === 8 || (s16 === 11 && bar % 4 === 3)) kick(R(t), v * 0.8);
      if (s16 === 4 || s16 === 12) {
        rim(t, v * 0.7);
        brush(R(t) + 0.012, v * 0.9, { hp: 1100, dur: 0.11, rev: 0.45 });
      } // rim and clap
      brush(R(t), v * (s16 % 4 === 2 ? 0.55 : s16 % 2 ? 0.2 : 0.35) * rnd(0.8, 1), {
        hp: 7500,
        dur: 0.03,
        rev: 0.1,
      }); // tight hats in sixteenths
    }
    // the string machine: two held chord tones high above, from the fifth bar
    if (s16 === 0 && bar % 2 === 0 && bar >= 4) {
      for (const [i, d] of [4, 7].entries())
        synth('bed', t, {
          freq: freqOf(d, 4),
          dur: step * 31,
          peak: 0.016 * v,
          cut: 2600,
          q: 0.5,
          pan: i ? 0.4 : -0.4,
          rev: 0.7,
          dly: 0.1,
          attack: 0.9,
          types: ['sawtooth', 'sawtooth'],
          sweep: 1.1,
          detune: 2.6,
        });
    }
    // the lead: a slow resonant voice from the ninth bar, silent in the last quarter of every 16 bars
    if (s16 % 8 === 0 && bar >= 8 && bar % 16 < 12) {
      const d = GROOVE_LEAD[chordIdx % 4][(bar % 2) * 2 + s16 / 8];
      if (d != null)
        synth('bed', t, {
          freq: freqOf(d, 4),
          dur: 1.3,
          peak: 0.045 * v,
          cut: 950,
          q: 3.5,
          pan: 0.2,
          rev: 0.5,
          dly: 0.4,
          attack: 0.05,
          types: ['sawtooth', 'square'],
          sweep: 2.8,
          detune: 1.2,
        });
    }
    gridSignals(t, step, { dur: 0.1, peak: 0.04, cut: 4200, dly: 0.45 });
  }

  // Techno: four on the floor with a shuffle, an off-beat hat, hand drums, a detuned bass, stabs, a lead that walks, a break.
  function playTechno(n: number, t: number, v: number, step: number) {
    const s16 = n % 16;
    const bar = Math.floor(n / 16);
    const { sec, brk } = technoSection(bar);
    if (n > 0 && n % CHORD_STEPS === 0) {
      chordIdx = (chordIdx + 1) % 4;
      retune(1);
    }
    if (bar % 8 === 0 && s16 === 0 && bar > 0)
      brush(R(t), v * 1.1, { hp: 3500, dur: 1.8, rev: 0.7 }); // a crash into each part
    if (!brk) {
      if (s16 % 4 === 0) kick(R(t), v * 1.15);
      if (s16 % 4 === 2) brush(R(t), v * 0.9, { hp: 6000, dur: 0.09, rev: 0.15 });
      // the open hat off the beat
      else if (sec >= 1 && s16 % 2 === 1)
        brush(R(t), v * 0.3 * rnd(0.7, 1), { hp: 8000, dur: 0.025, rev: 0.05 });
      if (sec >= 1 && (s16 === 4 || s16 === 12))
        brush(R(t), v * 1.3, { hp: 1100, dur: 0.12, rev: 0.5 }); // clap
    } else {
      const left = 4 * 16 - (((bar % 8) - 4) * 16 + s16); // steps until the kick is back
      if (left <= 32 && (left <= 16 || s16 % 2 === 0)) snare(t, v * (0.25 + 0.6 * (1 - left / 32))); // the roll
    }
    if (sec >= 2 && !brk && s16 % 4 === 0) brush(R(t), v * 0.4, { hp: 6800, dur: 0.14, rev: 0.2 }); // a ride on the beat while the lead plays
    if (sec >= 1 && !brk && euclid(s16, 5, 16, 3))
      tom(t, v * 0.3 * rnd(0.7, 1), s16 % 3 ? 230 : 270); // shuffling hand drums
    // the bass: two saws well apart, beating, in sixteenths between the kicks; its filter opens and closes over 32 bars
    const cut = 260 + 1900 * (0.5 - 0.5 * Math.cos((2 * Math.PI * n) / 512));
    const bassDeg = TECHNO_BASS[s16];
    if (bassDeg != null)
      synth('bed', t, {
        freq: freqOf(bassDeg, 2),
        dur: 0.2,
        peak: 0.12 * v * (brk ? 0.6 : 1),
        cut: brk ? cut * 0.5 : cut,
        q: 5,
        pan: 0,
        rev: 0.05,
        dly: 0.08,
        types: ['sawtooth', 'sawtooth'],
        sweep: 2.2,
        detune: 3.2,
      });
    // chord stabs on a glassy keyboard, pushed, mostly heard in the echo
    if (sec >= 1 && [3, 6, 11].includes(s16) && (s16 !== 11 || bar % 2)) {
      for (const [i, d] of [0, 2, 4, 6].entries())
        struck('bed', {
          freq: freqOf(d, 4),
          at: R(t),
          decay: 0.3,
          peak: 0.028 * v,
          attack: 0.002,
          parts: [
            [1, 1],
            [3, 0.5, 0.5],
            [7, 0.2, 0.25],
          ],
          pan: -0.3 + i * 0.2,
          rev: 0.4,
          dly: 0.55,
        });
    }
    // the lead: a nasal voice that walks through the scale, never the same twice; phrases of three bars, then a breath
    if (
      sec >= 2 &&
      !brk &&
      s16 % 2 === 0 &&
      Math.random() < (s16 % 4 === 0 ? 0.3 : 0.5) * (bar % 4 === 3 ? 0.25 : 1)
    ) {
      walkAt = Math.max(0, Math.min(TECHNO_WALK.length - 1, walkAt + pick([-2, -1, -1, 1, 1, 2])));
      synth('bed', t, {
        freq: freqOf(TECHNO_WALK[walkAt], 4),
        dur: rnd(0.2, 0.8),
        peak: 0.05 * v,
        cut: 1250,
        q: 10,
        pan: 0.15,
        rev: 0.45,
        dly: 0.4,
        attack: 0.03,
        types: ['sawtooth', 'sawtooth'],
        sweep: 1.8,
        detune: 1.4,
      });
    }
    gridSignals(t, step, { dur: 0.08, peak: 0.04, cut: 5000, dly: 0.5 });
  }

  // Dark: a broken kick over a sub, metallic hits in the echo, tight hats, a pulse, noise, glass far away.
  function playDark(n: number, t: number, v: number, step: number) {
    const s16 = n % 16;
    const bar = Math.floor(n / 16);
    const { sec, brk } = darkSection(bar);
    if (n > 0 && n % 128 === 0) {
      chordIdx = (chordIdx + 1) % 4;
      retune(8);
    } // eight bars per chord
    if (n % 32 === 0) {
      // two bars: a new kick and a new pattern of metal, and one long note of the sub
      darkKick = pick(DARK_KICKS);
      metalK = pick([3, 5, 7]);
      metalRot = Math.floor(rnd(0, 8));
      sub(freqOf(0, 1), R(t), step * 30, v * (brk ? 0.5 : 1));
    }
    if (sec >= 1 && !brk) {
      if (darkKick.includes(s16)) kick(R(t), v * (s16 === 0 ? 1.25 : 0.95));
      brush(R(t), v * (euclid(s16, 11, 16, 2) ? 0.5 : 0.14) * rnd(0.8, 1), {
        hp: 9000,
        dur: 0.018,
        rev: 0.05,
      }); // tight hats, accents spread unevenly
    }
    // metallic hits, wandering left and right in the echo
    if (euclid(s16, metalK, 16, metalRot) && (sec !== 0 || s16 % 4 === 0))
      metal(
        t,
        v * (sec === 0 ? 0.5 : 1) * rnd(0.6, 1),
        freqOf(pick([0, 1, 4]), 6),
        ((n % 3) - 1) * 0.6
      );
    // the pulse: one note in sixteenths with holes, a step up at the end of every fourth bar; its filter opens over 32 bars
    const cut = 220 + 2400 * (0.5 - 0.5 * Math.cos((2 * Math.PI * n) / 512));
    if (euclid(s16, 9, 16, 1))
      synth('bed', t, {
        freq: freqOf(bar % 4 === 3 && s16 >= 8 ? 1 : 0, bassOct()),
        dur: 0.11,
        peak: 0.1 * v * (brk ? 0.5 : 1),
        cut: brk ? cut * 0.4 : cut,
        q: 7,
        pan: 0,
        rev: 0.08,
        dly: 0.12,
        types: ['sawtooth', 'square'],
        sweep: 2.2,
        detune: 0.4,
      });
    // noise: a swell into every fourth bar, and a long one out of the breakdown
    if (bar % 4 === 3 && s16 === 8) brush(R(t), v * 0.5, { hp: 2500, dur: step * 8, rev: 0.7 });
    if (sec === 3 && bar % 8 === 3 && s16 === 0)
      brush(R(t), v * 0.9, { hp: 1200, dur: step * 16, rev: 0.9 });
    // glass, far away: one cold note every four bars, and more of them in the breakdown
    if (s16 === 0 && (bar % 4 === 0 || brk))
      glass('bed', freqOf(pick([0, 4, 1, 7]), 5), { pan: rnd(-0.6, 0.6), rev: 0.95, dly: 0.3 });
    // a high figure of five against the sixteen, only when everything plays
    if (sec === 2 && n % 5 === 0)
      synth('bed', t, {
        freq: freqOf([0, 4, 7, 4, 1][(n / 5) % 5], 5),
        dur: 0.09,
        peak: 0.02 * v,
        cut: 3200,
        q: 3,
        pan: 0.45,
        rev: 0.5,
        dly: 0.6,
        types: ['square', 'triangle'],
      });
    gridSignals(t, step, { dur: 0.06, peak: 0.04, cut: 6000, dly: 0.6 });
  }

  const PLAY: Record<BandId, (n: number, t: number, v: number, step: number) => void> = {
    lofi: playLofi,
    haze: playHaze,
    groove: playGroove,
    techno: playTechno,
    dark: playDark,
  };
  // The band of a band mood: schedules its steps of the next quarter second on the audio clock.
  function bandEngine() {
    const c = C();
    const band = mood.band;
    if (!band) {
      bandNext = 0;
      return;
    }
    if (!bandNext || bandNext < c.currentTime - 0.5) {
      bandNext = c.currentTime + 0.1;
      bandStepNo = 0;
      walkAt = 3;
      sigQ.length = 0;
    }
    const base = 60 / BANDS[band].bpm / 4;
    while (bandNext < c.currentTime + LOOKAHEAD_S) {
      PLAY[band](bandStepNo, bandNext, mood.bandLevel, base);
      bandNext += bandStep(band, bandStepNo);
      bandStepNo++;
    }
  }

  // ---------- the voices ----------

  // What each voice plays when its loop comes round: n notes from its newest packet. The SNR of the
  // packet sets the note (a clearer signal, a higher note) and its hops lengthen the echo.
  const echoOf = (e: Placed, base: number) => Math.min(0.75, base + e.hops * 0.08);
  const PHRASE: Record<VoiceKey, (e: Placed, n: number, k: VoiceKey) => void> = {
    // an advert: a piano phrase, higher for a clearer signal
    advert(e, n, k) {
      const d = Math.round(snrShare(e.snr) * 6);
      for (let i = 0; i < n; i++)
        piano(k, freqOf(d + [0, 2, 1][i], 4), {
          vel: rnd(0.45, 0.7),
          at: i * rnd(0.5, 1.1),
          pan: e.pan * 0.6,
          rev: 0.55,
          dly: echoOf(e, 0.12),
        });
    },
    // a channel message: a piano note in the middle, echoing with its hops
    channel(e, n, k) {
      for (let i = 0; i < n; i++)
        piano(k, freqOf(pick([0, 1, 2, 4]), 5), {
          vel: 0.4,
          at: i * rnd(0.4, 0.9),
          pan: e.pan,
          rev: 0.4,
          dly: echoOf(e, 0.3),
        });
    },
    // a direct message: vibraphone
    direct(e, n, k) {
      for (let i = 0; i < Math.min(2, n); i++)
        vibes(k, freqOf(pick([0, 2, 4]), 5), {
          at: i * 0.9,
          pan: e.pan,
          rev: 0.5,
          dly: echoOf(e, 0.3),
        });
    },
    // acks: soft high piano notes, quickly
    ack(e, n, k) {
      for (let i = 0; i < n; i++)
        piano(k, freqOf(pick([0, 1, 2, 3, 4]), 6), {
          vel: 0.3,
          at: i * rnd(0.25, 0.6),
          pan: e.pan,
          rev: 0.6,
          dly: 0.25,
        });
    },
    // a path or a trace: the cello, on the root when it came a long way
    route(e, _n, k) {
      cello(k, freqOf(e.hops >= 3 ? 0 : 2, 2), {
        pan: e.pan * 0.4,
        rev: 0.6,
        dly: echoOf(e, 0.05),
      });
    },
    // requests and responses: a celesta
    request(e, n, k) {
      for (let i = 0; i < n; i++)
        celesta(k, freqOf(pick([0, 2, 3, 4]), 6), {
          at: i * rnd(0.3, 0.7),
          pan: e.pan,
          rev: 0.45,
          dly: 0.35,
        });
    },
    // anything else: glass, far away
    other(e, _n, k) {
      glass(k, freqOf(pick([0, 2, 4]), 6), { pan: e.pan, rev: 0.75, dly: 0.2 });
    },
  };

  // The packet signal: every packet, at once, as a very soft high note of its voice.
  function signal(k: VoiceKey, e: Placed) {
    const now = performance.now();
    if (now - (lastSig[k] || 0) < SIGNAL_GAP_MS) return;
    lastSig[k] = now;
    if (bed && (mood.beats > 0 || mood.band)) {
      if (sigQ.length < 8) sigQ.push({ k, e });
      return;
    } // on the grid, by the sequencer
    const [oct, degs] = SIG[k];
    struck(k, {
      freq: freqOf(pick(degs), oct),
      decay: 0.7,
      peak: 0.05 * SIGNALS,
      attack: 0.002,
      parts: [
        [1, 1],
        [2, 0.2, 0.5],
      ],
      pan: e.pan,
      rev: 0.5,
      dly: 0.25,
    });
    light({ kind: 'signal', k, x: e.x, y: e.y, life: 1400, size: 5 });
  }

  function tick() {
    if (!ctx) return;
    const now = performance.now();
    const stretch = 1 + 0.8 * mood.dream;
    if (bed) {
      pulse(now, stretch);
      beatEngine();
      bandEngine();
    }
    for (const k of VOICE_KEYS) {
      const m = VOICES[k];
      const next = nextLoop[k];
      if (next === undefined) {
        nextLoop[k] = now + rnd(0.5, 1) * m.loop * 1000 * stretch * 0.4;
        continue;
      }
      if (now < next) continue;
      nextLoop[k] = now + m.loop * 1000 * stretch;
      const q = pending[k];
      // A loop speaks when its voice heard something since its last turn (and not every turn).
      const n = loopNotes(q.n, m.notes);
      if (n > 0 && q.e && Math.random() < 0.35 + 0.6 * m.density) {
        PHRASE[k](q.e, n, k);
        glow(k, q.e);
      }
      q.n = 0;
    }
  }

  return {
    running: () => !!ctx,
    start(opts = {}) {
      if (ctx) return;
      if (opts.mood) mood = moodOf(opts.mood);
      if (typeof opts.volume === 'number' && Number.isFinite(opts.volume)) volume = opts.volume;
      if (typeof opts.bed === 'boolean') bed = opts.bed;
      chordIdx = 0;
      nextBeat = 0;
      seqNext = 0;
      bandNext = 0;
      sigQ.length = 0;
      voices = 0;
      for (const k of VOICE_KEYS) {
        pending[k].n = 0;
        delete nextLoop[k];
      }
      build();
      const c = ctx as AudioContext | null;
      if (c && c.state === 'suspended')
        c.resume().catch(() => {
          /* stays silent until a click */
        });
      timer = setInterval(tick, TICK_MS);
      restartChords();
    },
    stop() {
      if (!ctx || !out) return;
      clearInterval(timer);
      clearInterval(chordTimer);
      clearTimeout(reverbTimer);
      const old = ctx;
      out.master.gain.setTargetAtTime(0.0001, old.currentTime, 0.15);
      ctx = null;
      out = null;
      strings = null;
      noiseBuf = null;
      setTimeout(() => {
        old.close().catch(() => {
          /* already closed */
        });
      }, 900);
    },
    setMood(id) {
      mood = moodOf(id);
      chordIdx = 0;
      nextBeat = 0;
      seqNext = 0;
      bandNext = 0;
      if (!ctx) return;
      applyAll();
      retune(3);
      restartChords();
      clearTimeout(reverbTimer);
      const size = mood.reverbSize;
      reverbTimer = setTimeout(() => {
        if (ctx && out) out.conv.buffer = impulse(size);
      }, 300);
    },
    setVolume(v) {
      volume = v;
      applyAll();
    },
    setBed(on) {
      bed = !!on;
      nextBeat = 0;
      seqNext = 0;
      bandNext = 0;
      sigQ.length = 0;
      applyAll();
    },
    event(se) {
      if (!se || !VOICES[se.k]) return;
      counts[se.k]++;
      area = growArea(area, se.lat, se.lon);
      if (!ctx) return;
      const e: Placed = { ...se, ...placeOf(area, se.lat, se.lon, [Math.random(), Math.random()]) };
      pending[se.k].n++;
      pending[se.k].e = e;
      signal(se.k, e);
    },
    counts: () => ({ ...counts }),
    mood: () => mood,
    // The lights of the light field.
    onLight(fn) {
      lights.add(fn);
      return () => {
        lights.delete(fn);
      };
    },
    // For the checks: the state of the graph.
    debug: () => ({
      state: ctx ? ctx.state : 'none',
      voices,
      bed,
      stringGain: strings ? strings.vio.gain.value : 0,
      chordIdx,
      stepNo,
      bandStepNo,
      strings: strings ? strings.all.map((v) => Math.round(v.o.frequency.value)) : [],
    }),
  };
}
