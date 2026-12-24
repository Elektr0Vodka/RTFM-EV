import type { BuddyFigure } from './buddyFigure';
import type { BuddyMood } from './buddyMood';

/** In the character's words: its left is the right of the screen. */
export type BuddySide = 'Left' | 'Right' | 'Up' | 'Down';

/** Something to act out. */
export type BuddyCue = BuddyMood | `point${BuddySide}` | `move${BuddySide}`;

/** A small movement of the whole figure, made by the app. */
export type BodyMotion =
  | 'hop'
  | 'shake'
  | 'bounce'
  | 'nod'
  | 'tilt'
  | 'breathe'
  | `lean${BuddySide}`
  | `travel${BuddySide}`;

/** One bit of acting: an animation of the character, a movement, or both at once. */
export interface BuddyScene {
  animation?: string;
  motion?: BodyMotion;
  /** Show the animation in mirror image. */
  mirror?: boolean;
}

/** What one character does for each cue. */
export interface BuddyActing {
  scene(cue: BuddyCue): BuddyScene;
  /** What it may do while nothing happens. */
  idles: readonly BuddyScene[];
  /** Small acts out of nowhere; empty when it knows none. */
  tricks: readonly BuddyScene[];
  /** The animation that ends the pose this one leaves the character in. */
  returnOf(animation: string): string | null;
}

/** Animation names per cue, best first; the first one that really moves is used. */
const CHAINS: Record<BuddyMood, readonly string[]> = {
  attention: ['GetAttention', 'Wave', 'Alert'],
  happy: ['Congratulate', 'Pleased', 'Wave'],
  alert: ['Alert', 'GetAttention', 'Surprised'],
  info: ['Announce', 'Explain', 'GetAttention'],
  explain: ['Explain', 'Thinking'],
};
const POINT_CHAIN = ['Gesture', 'Look', 'Glance'];

/** For a character without a fitting animation. */
const MOOD_MOTIONS: Record<BuddyMood, BodyMotion> = {
  attention: 'hop',
  happy: 'bounce',
  alert: 'shake',
  info: 'nod',
  explain: 'tilt',
};

/** With fewer idle animations than this, it also just breathes. */
const FEW_IDLES = 3;

/**
 * Animations that are fine out of nowhere. Left out are the ones that say
 * something happened (`Alert`, `SendMail`, `EmptyTrash`), that leave the screen
 * (`Hide`, `GoodBye`), and halves of a longer movement (`...Return`).
 */
const TRICKS =
  /^(Acknowledge|Wave|Wink|Clap|Dance|danse|gratte|interrogate|DoMagic\d?|Majik|Hover|Color|Get(Artsy|Techy|Wizardy)|Think(ing)?|Read(ing)?|Writ(e|ing)|Process(ing)?|Search(ing)?|Suggest|Pleased|Sports|Cooking|Shopping|Books|Money|Celebrity|Pat|PlayCraps|Reward|4DEV_(MuscleFlex\d|headstand|Pushups|Scout|Somersault|Kick))$/;

interface CharacterNotes {
  /** Better than what the chains find; judged by eye from the frames. */
  scenes?: Partial<Record<BuddyCue, BuddyScene>>;
  /** Drawn the other way round: its "Left" animations go to the left of the screen. */
  swapped?: boolean;
  /** Points to one side only; the mirror image serves for the other. */
  mirrors?: boolean;
  /** `XReturn` is a separate animation (the converter joins them for the others). */
  returns?: boolean;
  /** Fine as idle movement, besides the animations called `Idle...`. */
  idles?: readonly string[];
}

const GLANCES = ['GlanceLeft', 'GlanceRight', 'GlanceUp', 'GlanceDown'];

/** What the names in the data do not tell. A character that needs nothing is not listed. */
const NOTES: Record<string, CharacterNotes> = {
  bonzi: {
    returns: true,
    // Its Alert is two nearly equal frames.
    scenes: { alert: { animation: 'Alert', motion: 'shake' } },
  },
  cami: { scenes: { info: { animation: 'Suggest' }, explain: { animation: 'Suggest' } } },
  charlie: { swapped: true, scenes: { explain: { animation: 'Acknowledge' } } },
  checkmate: {
    scenes: {
      attention: { motion: 'hop' },
      alert: { animation: 'Surprised', motion: 'shake' },
      info: { animation: 'GestureRight' },
    },
    idles: ['GlanceLeft', 'GlanceRight'],
  },
  courtney: { mirrors: true },
  earl: {
    mirrors: true,
    scenes: { attention: { animation: 'GetAttentionMinor' } },
    idles: ['CheckingSomething'],
  },
  electra: {
    // Hers take 0.3 to 0.5 s, too short to notice by themselves.
    scenes: {
      alert: { animation: 'Alert', motion: 'shake' },
      explain: { animation: 'Explain', motion: 'tilt' },
      pointLeft: { animation: 'GestureLeft', motion: 'leanLeft' },
      pointRight: { animation: 'GestureRight', motion: 'leanRight' },
    },
  },
  eman: {
    // 4DEV_Alert changes his clothes.
    scenes: {
      attention: { animation: '4DEV_GetAttention' },
      happy: { animation: '4DEV_Excited' },
      alert: { animation: '4DEV_surprise' },
      info: { animation: '4DEV_wave' },
    },
  },
  ewoman: {
    scenes: {
      attention: { animation: '4DEV_GetAttention' },
      happy: { animation: '4DEV_Excited' },
      alert: { animation: '4DEV_Surprise' },
      info: { animation: '4DEV_HornBlow' },
    },
  },
  genie: { returns: true, scenes: { alert: { animation: 'Surprised' } } },
  gourdy: {
    scenes: {
      // The lid lifts.
      attention: { animation: 'Idle1_2' },
      happy: { animation: 'Idle1_2', motion: 'bounce' },
      // Wide eyes.
      alert: { animation: 'MoveUp', motion: 'shake' },
    },
    idles: GLANCES,
  },
  hanz: { idles: [...GLANCES, 'Pat'] },
  max: { mirrors: true, scenes: { info: { animation: 'Wave' } } },
  merlin: { returns: true, scenes: { alert: { animation: 'Surprised' } } },
  milton: { swapped: true, idles: GLANCES },
  oscar: { idles: ['Pleased'] },
  ozzar: { scenes: { alert: { animation: 'Alert', motion: 'shake' } } },
  peedy: { returns: true, scenes: { alert: { animation: 'Surprised' } } },
  plany: { idles: GLANCES },
  rover: { mirrors: true },
  spaceman: {
    scenes: {
      happy: { animation: 'Hover', motion: 'bounce' },
      explain: { animation: 'Processing' },
    },
  },
  totem: {
    scenes: {
      happy: { animation: 'danse' },
      alert: { animation: 'cogne' },
      info: { animation: 'gratte' },
      explain: { animation: 'interrogate', motion: 'tilt' },
      pointLeft: { animation: 'pointe' },
      pointRight: { animation: 'pointe', mirror: true },
      pointUp: { animation: 'lookup', motion: 'leanUp' },
      pointDown: { animation: 'lookdown', motion: 'leanDown' },
      // Its walks are drawn the other way round.
      moveLeft: { animation: 'walkright' },
      moveRight: { animation: 'walkleft' },
      moveUp: { animation: 'walkup' },
    },
  },
};

const OPPOSITE: Record<BuddySide, BuddySide> = {
  Left: 'Right',
  Right: 'Left',
  Up: 'Up',
  Down: 'Down',
};

/** What `id` does for each cue; one that is not in the table gets the general rules. */
export function actingFor(id: string, figure: BuddyFigure): BuddyActing {
  const notes = NOTES[id] ?? {};
  const moving = (names: readonly string[]) => names.find((name) => figure.moves(name));
  const drawn = (side: BuddySide) => (notes.swapped ? OPPOSITE[side] : side);

  const scene = (cue: BuddyCue): BuddyScene => {
    const noted = notes.scenes?.[cue];
    if (noted) return noted;
    if (cue.startsWith('move')) {
      const side = cue.slice('move'.length) as BuddySide;
      const animation = moving([`Move${drawn(side)}`]);
      return animation ? { animation } : { motion: `travel${side}` };
    }
    if (cue.startsWith('point')) {
      const side = cue.slice('point'.length) as BuddySide;
      const to = (s: BuddySide) => moving(POINT_CHAIN.map((name) => `${name}${drawn(s)}`));
      const animation = to(side);
      if (animation) return { animation };
      const other = notes.mirrors && OPPOSITE[side] !== side ? to(OPPOSITE[side]) : undefined;
      return other ? { animation: other, mirror: true } : { motion: `lean${side}` };
    }
    const mood = cue as BuddyMood;
    const animation = moving(CHAINS[mood]);
    return animation ? { animation } : { motion: MOOD_MOTIONS[mood] };
  };

  const names = figure.names().filter((name) => figure.moves(name));
  const idles: BuddyScene[] = names
    .filter((name) => name.startsWith('Idle') || notes.idles?.includes(name))
    .map((animation) => ({ animation }));
  if (idles.length < FEW_IDLES) idles.push({ motion: 'breathe' });

  return {
    scene,
    idles,
    tricks: names.filter((name) => TRICKS.test(name)).map((animation) => ({ animation })),
    returnOf: (animation) => {
      const back = `${animation}Return`;
      return notes.returns && figure.has(back) ? back : null;
    },
  };
}

/** The side of the screen a side of the character is on: 1 is right, or down. */
const SIGN: Record<BuddySide, number> = { Left: 1, Right: -1, Up: -1, Down: 1 };
const isSideways = (side: BuddySide) => side === 'Left' || side === 'Right';

const REST = 'none';
const at = (offset: number, transform: string): Keyframe => ({ offset, transform });

/** Time for one hop of a trip. */
const TRAVEL_HOP_MS = 350;

/**
 * The movement as keyframes for `Element.animate`. It starts and ends at rest.
 * `maxMs` is the time there is; only a trip fills it.
 */
export function motionKeyframes(
  motion: BodyMotion,
  maxMs: number
): { keyframes: Keyframe[]; duration: number; iterations: number } {
  const once = (duration: number, ...steps: Keyframe[]) => ({
    keyframes: [at(0, REST), ...steps, at(1, REST)],
    duration,
    iterations: 1,
  });
  switch (motion) {
    case 'hop':
      return once(500, at(0.35, 'translateY(-10%)'), at(0.65, REST), at(0.82, 'translateY(-4%)'));
    case 'shake':
      return once(450, ...[1, 2, 3, 4, 5].map((i) => at(i / 6, `translateX(${i % 2 ? -3 : 3}%)`)));
    case 'bounce':
      return once(
        700,
        at(0.18, 'scale(1.03, 0.94)'),
        at(0.48, 'translateY(-8%)'),
        at(0.75, 'scale(1.02, 0.97)')
      );
    case 'nod':
      return once(600, at(0.25, 'rotate(4deg)'), at(0.5, REST), at(0.75, 'rotate(4deg)'));
    case 'tilt':
      return once(1400, at(0.25, 'rotate(5deg)'), at(0.75, 'rotate(5deg)'));
    case 'breathe':
      return { ...once(4000, at(0.5, 'scaleY(1.015)')), iterations: 3 };
  }
  const travels = motion.startsWith('travel');
  const side = motion.slice(travels ? 'travel'.length : 'lean'.length) as BuddySide;
  const sign = SIGN[side];
  if (travels) {
    const iterations = Math.max(1, Math.round(maxMs / TRAVEL_HOP_MS));
    const turn = isSideways(side) ? `rotate(${5 * sign}deg) ` : '';
    return { ...once(maxMs / iterations, at(0.5, `${turn}translateY(-3%)`)), iterations };
  }
  const leaned = isSideways(side)
    ? `translateX(${6 * sign}%) rotate(${4 * sign}deg)`
    : `translateY(${6 * sign}%)`;
  return once(900, at(0.25, leaned), at(0.8, leaned));
}
