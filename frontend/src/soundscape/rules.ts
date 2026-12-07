// The soundscape: the pure rules of the generative music RTFM-EV plays from the packets it hears.
// The voices (one per group of packet types), the moods, the scales and their notes, the stored
// settings, what a packet sounds like, where it stands, and the pattern rules of the beat moods.
// No Web Audio here: the engine is soundscape/engine.ts, the packet source soundscape/feed.ts,
// the shared state soundscape/controller.ts.

import { typeColor } from '../components/mynode/packetTypeColors';

// The voices of the soundscape. Each listens to a group of payload types (as the raw feed names
// them) and has its level, how often its loop speaks (density), the length of its loop in seconds
// and the most notes it plays a turn. The loops have lengths that never line up, so the piece does
// not repeat. A packet of a type no voice lists goes to `other`. The light of a voice has the
// colour of its first payload type in the packet type charts.
export const VOICE_KEYS = [
  'advert',
  'channel',
  'direct',
  'ack',
  'route',
  'request',
  'other',
] as const;
export type VoiceKey = (typeof VOICE_KEYS)[number];

export interface VoiceSpec {
  types: readonly string[];
  level: number;
  density: number;
  loop: number;
  notes: number;
  color: string;
}

export const VOICES: Readonly<Record<VoiceKey, VoiceSpec>> = {
  advert: {
    types: ['Advert'],
    level: 0.7,
    density: 0.6,
    loop: 17.8,
    notes: 3,
    color: typeColor('Advert'),
  },
  channel: {
    types: ['GroupText'],
    level: 0.55,
    density: 0.5,
    loop: 15.1,
    notes: 2,
    color: typeColor('GroupText'),
  },
  direct: {
    types: ['TextMessage'],
    level: 0.55,
    density: 0.45,
    loop: 23.1,
    notes: 2,
    color: typeColor('TextMessage'),
  },
  ack: { types: ['Ack'], level: 0.35, density: 0.5, loop: 11.9, notes: 3, color: typeColor('Ack') },
  route: {
    types: ['Path', 'Trace'],
    level: 0.6,
    density: 0.5,
    loop: 31.7,
    notes: 1,
    color: typeColor('Path'),
  },
  request: {
    types: ['Request', 'Response', 'AnonRequest'],
    level: 0.4,
    density: 0.45,
    loop: 19.7,
    notes: 3,
    color: typeColor('Request'),
  },
  other: {
    types: [],
    level: 0.35,
    density: 0.4,
    loop: 41.3,
    notes: 1,
    color: typeColor('Control'),
  },
};

const VOICE_OF_TYPE: Record<string, VoiceKey> = Object.fromEntries(
  VOICE_KEYS.flatMap((k) => VOICES[k].types.map((type) => [type, k]))
);

/** The voice that plays a packet of this payload type (raw feed name). */
export function voiceOfType(payloadType: string): VoiceKey {
  return VOICE_OF_TYPE[payloadType] ?? 'other';
}

const SCALES = {
  pentatonic: [0, 2, 4, 7, 9],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
} as const;

export type BandId = 'lofi' | 'haze' | 'groove' | 'techno' | 'dark';

// A mood. scale and root (semitones above C) give the key, path the chord under the piece as
// scale degrees, chordSeconds how long a chord lasts. strings and cello are the weight of the held
// chord; drone holds it on root and fifth whatever chord plays over it. pulse is the piano chord on
// every beat, arp the broken chords with their melody, beats the sequencer. dream slows and
// softens; band is the band a mood plays with (BANDS) and bandLevel its level, tape the wow,
// flutter and hiss of a worn tape, brightness the lowpass over everything; the rest sets the hall
// and the echo.
export interface Mood {
  id: string;
  name: string;
  scale: keyof typeof SCALES;
  root: number;
  path: readonly number[];
  chordSeconds: number;
  strings: number;
  cello: number;
  drone: boolean;
  pulse: number;
  arp: number;
  beats: number;
  dream: number;
  reverbSize: number;
  reverbMix: number;
  delayMix: number;
  delayTime: number;
  band: BandId | null;
  bandLevel: number;
  tape: number;
  brightness: number;
}

const MOOD_BASE = { band: null, bandLevel: 0, tape: 0, brightness: 5000 } as const;
type MoodInput = Omit<Mood, keyof typeof MOOD_BASE> & Partial<Pick<Mood, keyof typeof MOOD_BASE>>;

// Each mood follows the chords, the key and the tempo of one reference piece (named with it);
// nothing else of a recording is in here, no melody and no riff.
const MOOD_LIST: MoodInput[] = [
  // Loops that never line up over a quiet pad, no pulse. In D, as "1/1" of Music for Airports.
  {
    id: 'eno',
    name: 'Eno',
    scale: 'pentatonic',
    root: 2,
    path: [0, 3, 0, 2],
    chordSeconds: 40,
    strings: 0.35,
    cello: 0.15,
    drone: false,
    pulse: 0,
    arp: 0,
    beats: 0,
    dream: 0.3,
    reverbSize: 6,
    reverbMix: 0.5,
    delayMix: 0.2,
    delayTime: 0.75,
  },
  // i, v, III, VI in B flat minor at 61 bpm (the chords of "On the Nature of Daylight"): the chord
  // on the piano every beat, a bass note and a violin line per chord.
  {
    id: 'richter',
    name: 'Richter',
    scale: 'minor',
    root: 10,
    path: [0, 4, 2, 5],
    chordSeconds: 7.9,
    strings: 0.55,
    cello: 0.4,
    drone: false,
    pulse: 0.55,
    arp: 0,
    beats: 0,
    dream: 0.25,
    reverbSize: 5,
    reverbMix: 0.45,
    delayMix: 0.1,
    delayTime: 0.62,
  },
  // i, v, VI, III in A minor (after "November") on a 16-step sequencer at 92 bpm: layers that enter
  // and leave, figures of 5 and 7 steps against the 16, kick patterns that change, two desks of
  // strings, a piano motif, a bass that moves, toms and fills, the packet signals on the grid.
  {
    id: 'richter-beats',
    name: 'Richter + beats',
    scale: 'minor',
    root: 9,
    path: [0, 4, 5, 2],
    chordSeconds: 5.2,
    strings: 0.4,
    cello: 0.25,
    drone: false,
    pulse: 0,
    arp: 0,
    beats: 0.8,
    dream: 0,
    reverbSize: 3.5,
    reverbMix: 0.3,
    delayMix: 0.24,
    delayTime: 0.489,
  },
  // I, V, vi, IV in D flat major: broken chords on a close, soft piano with a small melody, over a held drone.
  {
    id: 'kita',
    name: 'Kita Kouhei',
    scale: 'major',
    root: 1,
    path: [0, 4, 5, 3],
    chordSeconds: 8.8,
    strings: 0.3,
    cello: 0.3,
    drone: true,
    pulse: 0,
    arp: 0.6,
    beats: 0,
    dream: 0.1,
    reverbSize: 3,
    reverbMix: 0.3,
    delayMix: 0.08,
    delayTime: 0.55,
  },
  // ii, V, I, vi in E flat major at 76 bpm: ninth chords on an electric piano, a round bass, a lazy
  // swung beat and a few piano notes that wander, dull and wobbling like a worn tape, with crackle.
  // No held strings under it.
  {
    id: 'lofi',
    name: 'Cozy lofi',
    scale: 'major',
    root: 3,
    path: [1, 4, 0, 5],
    chordSeconds: 6.3,
    strings: 0,
    cello: 0,
    drone: false,
    pulse: 0,
    arp: 0,
    beats: 0,
    band: 'lofi',
    bandLevel: 0.8,
    tape: 0.7,
    brightness: 2400,
    dream: 0,
    reverbSize: 2.5,
    reverbMix: 0.25,
    delayMix: 0.12,
    delayTime: 0.592,
  },
  // vi, I, V, ii in A major at 84 bpm (the chords of "Dayvan Cowboy": F sharp minor, A, E, B minor):
  // a hazy opening that swells into a wide band, with a strummed tremolo guitar drenched in the
  // hall, a loud live kit under a wall of cymbals from the ninth bar and strings soaring above,
  // all a little off pitch like tape.
  {
    id: 'boc',
    name: 'Boards of Canada',
    scale: 'major',
    root: 9,
    path: [-2, 0, -3, 1],
    chordSeconds: 11.4,
    strings: 0.7,
    cello: 0.4,
    drone: false,
    pulse: 0,
    arp: 0,
    beats: 0,
    band: 'haze',
    bandLevel: 0.8,
    tape: 0.45,
    brightness: 4000,
    dream: 0.135,
    reverbSize: 5,
    reverbMix: 0.5,
    delayMix: 0.225,
    delayTime: 0.536,
  },
  // i, i, v, IV in B dorian at 80 bpm, two bars each (the chords of "La femme d'argent"): a busy
  // melodic bass, an electric piano with tremolo, soft drums with a clap and tight hats, a string
  // machine and a slow analog lead.
  {
    id: 'air',
    name: 'Air',
    scale: 'dorian',
    root: 11,
    path: [0, 0, 4, 3],
    chordSeconds: 6,
    strings: 0.3,
    cello: 0.1,
    drone: false,
    pulse: 0,
    arp: 0,
    beats: 0,
    band: 'groove',
    bandLevel: 0.8,
    tape: 0.08,
    brightness: 4200,
    dream: 0,
    reverbSize: 3,
    reverbMix: 0.28,
    delayMix: 0.15,
    delayTime: 0.523,
  },
  // F minor, A flat, B flat, F minor at 128 bpm with a shuffle (the chords of "The Man with the Red
  // Face"): four on the floor, an off-beat hat, hand drums, a detuned bass whose filter opens over
  // minutes, a glassy keyboard in the echo, a nasal lead that improvises in phrases, a break and a
  // roll back in.
  {
    id: 'garnier',
    name: 'Laurent Garnier',
    scale: 'dorian',
    root: 5,
    path: [0, 2, 3, 0],
    chordSeconds: 7.5,
    strings: 0.25,
    cello: 0.1,
    drone: false,
    pulse: 0,
    arp: 0,
    beats: 0,
    band: 'techno',
    bandLevel: 0.8,
    brightness: 5200,
    dream: 0,
    reverbSize: 3,
    reverbMix: 0.25,
    delayMix: 0.28,
    delayTime: 0.352,
  },
  // A minor, C, E minor, B minor at 122 bpm, eight bars each (the chords of "Amber Decay", twice its
  // tempo): dark, cold and precise, a broken kick over a deep sub, metallic hits in the echo, tight
  // hats, a pulse whose filter opens over minutes, noise that swells, glass far away.
  {
    id: 'kangding',
    name: 'Kangding Ray',
    scale: 'dorian',
    root: 9,
    path: [0, 2, 4, 1],
    chordSeconds: 15,
    strings: 0.3,
    cello: 0.5,
    drone: false,
    pulse: 0,
    arp: 0,
    beats: 0,
    band: 'dark',
    bandLevel: 0.8,
    brightness: 4600,
    dream: 0,
    reverbSize: 6,
    reverbMix: 0.42,
    delayMix: 0.3,
    delayTime: 0.369,
  },
];
export const MOODS: readonly Mood[] = MOOD_LIST.map((m) => Object.freeze({ ...MOOD_BASE, ...m }));
export const DEFAULT_MOOD = 'eno';

export function moodOf(id: string | null | undefined): Mood {
  return MOODS.find((m) => m.id === id) ?? MOODS[0];
}

const C0 = 16.3516;
// The frequency of a scale degree in an octave: above the root of the mood's current chord
// (follow) or above the root of its key.
export function freqOf(mood: Mood, chordIdx: number, deg: number, oct: number, follow = true) {
  const sc = SCALES[mood.scale];
  const n = sc.length;
  const d = deg + (follow ? mood.path[((chordIdx % 4) + 4) % 4] : 0);
  const semi = sc[((d % n) + n) % n] + mood.root + 12 * (oct + Math.floor(d / n));
  return C0 * 2 ** (semi / 12);
}

// The held chord: the degree and octave of each string voice. A drone mood holds root and fifth of
// the key (the third becomes the fifth) and does not follow the chords.
export function stringFreq(mood: Mood, chordIdx: number, deg: number, oct: number) {
  return mood.drone
    ? freqOf(mood, 0, deg === 2 ? 4 : deg, oct, false)
    : freqOf(mood, chordIdx, deg, oct);
}

// ---------- the stored settings ----------

export const SOUNDSCAPE_STORAGE_KEY = 'rtfm-soundscape';
export const DEFAULT_VOLUME = 0.75;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export interface SoundSettings {
  mood: string;
  volume: number;
  /** The bed: the held strings, the pulse and the band of a mood. Off leaves the packet sounds. */
  bed: boolean;
}

// The settings of a browser. Whether the sound plays is not stored: a browser only lets a page
// make sound after a click of this visit.
export function loadSoundSettings(storage: Pick<Storage, 'getItem'>): SoundSettings {
  let raw: unknown;
  try {
    raw = JSON.parse(storage.getItem(SOUNDSCAPE_STORAGE_KEY) ?? 'null');
  } catch {
    raw = null;
  }
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    mood: MOODS.some((m) => m.id === s.mood) ? (s.mood as string) : DEFAULT_MOOD,
    volume:
      typeof s.volume === 'number' && Number.isFinite(s.volume)
        ? clamp01(s.volume)
        : DEFAULT_VOLUME,
    bed: s.bed !== false,
  };
}

export function saveSoundSettings(storage: Pick<Storage, 'setItem'>, s: SoundSettings): void {
  try {
    storage.setItem(
      SOUNDSCAPE_STORAGE_KEY,
      JSON.stringify({ mood: s.mood, volume: s.volume, bed: s.bed !== false })
    );
  } catch {
    /* this visit only */
  }
}

// ---------- from a packet to what it sounds like ----------

/** A packet as the engine hears it. */
export interface SoundEvent {
  k: VoiceKey;
  lat: number | null;
  lon: number | null;
  /** Signal-to-noise ratio in dB, null when unknown. */
  snr: number | null;
  /** Hops the packet took to reach us (path length), 0 when heard direct. */
  hops: number;
}

/** The fields of a raw packet stats observation the soundscape reads. */
export interface HeardPacket {
  payloadType: string;
  snr: number | null;
  pathTokenCount: number;
  sourceKey: string | null;
}

export type Locate = (sourceKey: string) => { lat: number; lon: number } | null;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// A heard packet as a sound event: its voice, the place of its sender when we know it (a full
// public key that resolves to a contact with a position), its SNR and its hops.
export function soundOfPacket(p: HeardPacket, locate?: Locate): SoundEvent {
  const pos = p.sourceKey && locate ? locate(p.sourceKey) : null;
  return {
    k: voiceOfType(p.payloadType),
    lat: pos ? num(pos.lat) : null,
    lon: pos ? num(pos.lon) : null,
    snr: num(p.snr),
    hops: Math.max(0, Math.min(8, Math.floor(p.pathTokenCount || 0))),
  };
}

const SNR_LO = -20;
const SNR_HI = 10;
/** SNR on 0..1 (LoRa span -20..10 dB); unknown counts as the middle. */
export function snrShare(snr: number | null): number {
  if (snr == null || !Number.isFinite(snr)) return 0.5;
  return clamp01((snr - SNR_LO) / (SNR_HI - SNR_LO));
}

// Where an event stands in the stereo image and on the light field. The area is the box of the
// positions seen so far (grown by growArea), so a deployment anywhere fills the field; an event
// without a position gets a place from rand (two numbers 0..1).
export interface Area {
  west: number;
  east: number;
  south: number;
  north: number;
}
export function growArea(area: Area | null, lat: number | null, lon: number | null): Area | null {
  if (lat == null || lon == null) return area;
  if (!area) return { west: lon, east: lon, south: lat, north: lat };
  return {
    west: Math.min(area.west, lon),
    east: Math.max(area.east, lon),
    south: Math.min(area.south, lat),
    north: Math.max(area.north, lat),
  };
}
const MIN_SPAN = 0.5; // degrees: a smaller area would throw two neighbours to opposite sides
export function placeOf(
  area: Area | null,
  lat: number | null,
  lon: number | null,
  rand: [number, number]
) {
  let x = rand[0];
  let y = rand[1];
  if (area && lat != null && lon != null) {
    const w = Math.max(MIN_SPAN, area.east - area.west);
    const h = Math.max(MIN_SPAN, area.north - area.south);
    x = clamp01(0.5 + (lon - (area.west + area.east) / 2) / w);
    y = clamp01(0.5 - (lat - (area.south + area.north) / 2) / h);
  }
  return { pan: (x - 0.5) * 1.7, x: 0.05 + 0.9 * x, y: 0.06 + 0.88 * y };
}

// How many notes a loop plays for the n events its voice heard since its last turn.
export function loopNotes(n: number, max: number): number {
  if (!(n > 0)) return 0;
  return Math.max(1, Math.min(max, Math.ceil(Math.log2(n + 1))));
}

// ---------- the sequencer of the beats mood ----------

export const BEAT_BPM = 92;
export const STEP_S = 60 / BEAT_BPM / 4; // a sixteenth
// Sections of 4 bars: A the strings alone, B the first arp and hats, C the drums, D everything,
// E the break. After the first pass the piece loops from B.
export const SECTIONS = ['A', 'B', 'C', 'D', 'D', 'E'] as const;
export type Section = (typeof SECTIONS)[number];
export function sectionOf(bar: number): Section {
  const si = Math.floor(bar / 4);
  return SECTIONS[si < SECTIONS.length ? si : 1 + ((si - 1) % (SECTIONS.length - 1))];
}
// A Euclidean rhythm: whether step i of n sounds when k hits are spread over the n, turned by rot.
export function euclid(i: number, k: number, n: number, rot: number): boolean {
  return ((i + rot) * k) % n < k;
}
// The bands of the band moods: the tempo and the swing (how much longer an even sixteenth is than
// an odd one, as a share of a step).
export const BANDS: Readonly<Record<BandId, { bpm: number; swing: number }>> = {
  lofi: { bpm: 76, swing: 0.16 },
  haze: { bpm: 84, swing: 0 },
  groove: { bpm: 80, swing: 0.08 },
  techno: { bpm: 128, swing: 0.1 },
  dark: { bpm: 122, swing: 0 },
};
// The length of sixteenth n of a band, in seconds.
export function bandStep(band: BandId, n: number): number {
  const b = BANDS[band];
  return (60 / b.bpm / 4) * (n % 2 ? 1 - b.swing : 1 + b.swing);
}
// The sections of the techno mood, 8 bars each: 0 the opening, 1 the groove, 2 and 3 with the lead;
// the last four bars of 3 are the break. After the first pass it loops from 1.
export function technoSection(bar: number): { sec: number; brk: boolean } {
  const phase = Math.floor(bar / 8);
  const sec = phase < 4 ? phase : 1 + ((phase - 1) % 3);
  return { sec, brk: sec === 3 && bar % 8 >= 4 };
}
export const KICKS: readonly (readonly number[])[] = [
  [0, 6, 10],
  [0, 3, 10, 14],
  [0, 7, 8, 11],
  [0, 6, 9, 12],
  [0, 10, 13],
];
// The sections of the dark mood, 8 bars each: 0 the texture alone, 1 the kick, 2 everything, 3 a
// breakdown of four bars and then back. After the first pass it loops from 1.
export function darkSection(bar: number): { sec: number; brk: boolean } {
  const phase = Math.floor(bar / 8);
  const sec = phase < 4 ? phase : 1 + ((phase - 1) % 3);
  return { sec, brk: sec === 3 && bar % 8 < 4 };
}
export const DARK_KICKS: readonly (readonly number[])[] = [
  [0, 3, 10],
  [0, 6, 11, 14],
  [0, 3, 10, 13],
  [0, 7, 10],
];
