import type { SnowExcuses, SnowPair } from '../engine';

/**
 * Everything said in the winter layer, in one language. The three packs hold the
 * same lines in the same places (a test checks it): the album stores a line by
 * its place, so it stays found when the language changes.
 *
 * All of it is made up for this app. Never quote a message from a real channel,
 * and never name or mock a person or a group.
 */
export interface WinterLines {
  /** A passer-by whose line holds this word is trailed by the ghost. */
  haunt: string;
  /** The snowman: now and then, when hit, when the crook comes past. */
  idle: string[];
  hurt: string[];
  spot: string[];
  /** Small talk, [passer-by, snowman]. */
  greet: SnowPair[];
  rare: SnowPair[];
  crookGreet: SnowPair[];
  clownGreet: SnowPair[];
  acrobatGreet: SnowPair[];
  baronGreet: SnowPair[];
  cyclistGreet: SnowPair[];
  tinkererGreet: SnowPair[];
  nodeGreet: SnowPair[];
  /** The snowman greets first, [snowman, passer-by]. */
  open: SnowPair[];
  /** His hat is taken. */
  thief: string[];
  /** Nobody answers him; the rude ones only with Swearing on. */
  rude: string[];
  rudeSwear: string[];
  /** What he shouts at the clown (Swearing), and the acrobat's answer. */
  clownJeer: string[];
  avenge: string[];
  avenged: string[];
  santaFist: string[];
  santaBeat: string[];
  /** He throws a snowball back. */
  back: string[];
  parrot: string[];
  parrotHurt: string[];
  ghost: string[];
  ghostMiss: string[];
  crook: string[];
  clown: string[];
  acrobat: string[];
  baron: string[];
  cyclist: string[];
  tinkerer: string[];
  /** The walking nodes, also the ones in the node hunt. */
  node: string[];
  crookHurt: string[];
  clownHurt: string[];
  acrobatHurt: string[];
  baronHurt: string[];
  cyclistHurt: string[];
  tinkererHurt: string[];
  nodeHurt: string[];
  /** Why he is late, when he walks in on a later visit. `parts` by what he wears. */
  excuses: SnowExcuses;
}
