import { beforeAll, describe, expect, it } from 'vitest';
import { BUDDY_AGENT_IDS } from '../buddy/agents';
import {
  actingFor,
  motionKeyframes,
  type BodyMotion,
  type BuddyActing,
  type BuddyCue,
} from '../buddy/buddyActing';
import { SpriteFigure } from '../buddy/buddyFigure';
import { buddyAgentData } from './helpers/buddyAgentData';

const MOODS = ['attention', 'happy', 'alert', 'info', 'explain'] as const;
const SIDES = ['Left', 'Right', 'Up', 'Down'] as const;
const CUES: BuddyCue[] = [
  ...MOODS,
  ...SIDES.map((side) => `point${side}` as const),
  ...SIDES.map((side) => `move${side}` as const),
];

const figures = new Map<string, SpriteFigure>();
const actings = new Map<string, BuddyActing>();

beforeAll(async () => {
  for (const id of BUDDY_AGENT_IDS) {
    const figure = new SpriteFigure(await buddyAgentData(id), '', () => {});
    figures.set(id, figure);
    actings.set(id, actingFor(id, figure));
  }
});

const scene = (id: string, cue: BuddyCue) => actings.get(id)?.scene(cue);

describe('actingFor', () => {
  it.each(BUDDY_AGENT_IDS)('%s: has something that moves for every cue', (id) => {
    for (const cue of CUES) {
      const { animation, motion } = scene(id, cue) ?? {};
      expect(animation ?? motion, cue).toBeTruthy();
      if (animation) expect(figures.get(id)?.moves(animation), `${cue}: ${animation}`).toBe(true);
    }
    expect(actings.get(id)?.idles.length).toBeGreaterThan(1);
  });

  it('takes the first animation of the chain that moves', () => {
    expect(MOODS.map((mood) => scene('clippy', mood)?.animation)).toEqual([
      'GetAttention',
      'Congratulate',
      'Alert',
      'Explain', // Clippy has no Announce
      'Explain',
    ]);
    // Birdie's Announce is one still picture.
    expect(scene('birdie', 'info')).toEqual({ animation: 'Explain' });
  });

  it('moves the figure itself when there is no animation', () => {
    expect(scene('cami', 'alert')).toEqual({ motion: 'shake' });
    expect(scene('cami', 'pointLeft')).toEqual({ motion: 'leanLeft' });
    expect(scene('clippy', 'moveRight')).toEqual({ motion: 'travelRight' });
  });

  it('points to the right side for characters drawn the other way round', () => {
    expect(scene('clippy', 'pointLeft')).toEqual({ animation: 'GestureLeft' });
    expect(scene('milton', 'pointLeft')).toEqual({ animation: 'GestureRight' });
    expect(scene('milton', 'moveRight')).toEqual({ animation: 'MoveLeft' });
    expect(scene('milton', 'pointUp')).toEqual({ animation: 'GestureUp' });
    expect(scene('charlie', 'pointRight')).toEqual({ animation: 'LookLeft' });
    expect(scene('totem', 'moveLeft')).toEqual({ animation: 'walkright' });
  });

  it('mirrors a gesture that exists for one side only', () => {
    for (const id of ['earl', 'courtney', 'rover']) {
      expect(scene(id, 'pointLeft')).toEqual({ animation: 'GestureLeft' });
      expect(scene(id, 'pointRight')).toEqual({ animation: 'GestureLeft', mirror: true });
    }
    expect(scene('max', 'pointLeft')).toEqual({ animation: 'GlanceRight', mirror: true });
  });

  it('knows the separate return animations, but not the ones that are joined already', () => {
    expect(actings.get('merlin')?.returnOf('GetAttention')).toBe('GetAttentionReturn');
    expect(actings.get('merlin')?.returnOf('Wave')).toBeNull();
    expect(actings.get('milton')?.returnOf('GestureLeft')).toBeNull();
  });

  it('idles with more than the animations called Idle, and breathes when there are few', () => {
    const names = (id: string) => actings.get(id)?.idles.map((idle) => idle.animation);
    expect(names('milton')).toContain('GlanceUp');
    expect(names('hanz')).toContain('Pat');
    expect(names('earl')).toContain('CheckingSomething');
    expect(actings.get('rover')?.idles).toContainEqual({ motion: 'breathe' });
    expect(actings.get('clippy')?.idles).not.toContainEqual({ motion: 'breathe' });
  });

  it('only does tricks that mean nothing', () => {
    const tricks = [...actings.values()].flatMap((acting) => acting.tricks.map((t) => t.animation));
    for (const name of ['Hide', 'GoodBye', 'Alert', 'SendMail', 'EmptyTrash', 'ReadReturn']) {
      expect(tricks).not.toContain(name);
    }
    expect(actings.get('checkmate')?.tricks).toEqual([]);
  });
});

describe('motionKeyframes', () => {
  const motions: BodyMotion[] = [
    'hop',
    'shake',
    'bounce',
    'nod',
    'tilt',
    'breathe',
    ...SIDES.flatMap((side) => [`lean${side}` as const, `travel${side}` as const]),
  ];

  it.each(motions)('%s starts and ends at rest, in order', (motion) => {
    const { keyframes, duration, iterations } = motionKeyframes(motion, 1000);
    expect(keyframes[0]).toEqual({ offset: 0, transform: 'none' });
    expect(keyframes[keyframes.length - 1]).toEqual({ offset: 1, transform: 'none' });
    const offsets = keyframes.map((frame) => frame.offset as number);
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
    expect(duration * iterations).toBeGreaterThan(0);
  });

  it("leans to the side the character means: its left is the screen's right", () => {
    expect(motionKeyframes('leanLeft', 0).keyframes[1].transform).toContain('translateX(6%)');
    expect(motionKeyframes('leanRight', 0).keyframes[1].transform).toContain('translateX(-6%)');
  });

  it('hops for as long as the trip takes', () => {
    const { duration, iterations } = motionKeyframes('travelLeft', 1050);
    expect(iterations).toBe(3);
    expect(duration * iterations).toBe(1050);
  });
});
