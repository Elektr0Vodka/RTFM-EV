import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { actingFor, type BuddyActing } from '../buddy/buddyActing';
import type {
  BuddyFigure,
  FigureCallbacks,
  SpriteData,
  SpriteFrame,
  SpriteMouth,
  SpriteMouths,
} from '../buddy/buddyFigure';
import { SpriteFigure } from '../buddy/buddyFigure';
import type { BuddyMotion } from '../buddy/buddyLook';
import {
  BuddyPlayer,
  EXIT_GRACE_MS,
  IDLE_HANDOVER_MS,
  IDLE_PAUSE_MAX_MS,
  IDLE_PAUSE_MIN_MS,
} from '../buddy/buddyPlayer';

const pic = (n: number, duration = 100, extra: Partial<SpriteFrame> = {}): SpriteFrame => ({
  duration,
  images: [[n * 10, 0]],
  ...extra,
});
/** A branching point, or the invisible end of an animation. */
const blank: SpriteFrame = { duration: 0, images: [] };

function sprite(animations: SpriteData['animations']) {
  const painted: (number | null)[] = [];
  const figure = new SpriteFigure({ framesize: [10, 10], animations }, 'sheet.png', (layers) =>
    painted.push(layers.length > 0 ? layers[0][0] / 10 : null)
  );
  const calls = { onHold: vi.fn(), onEnd: vi.fn() };
  return { figure, painted, calls };
}

let hidden = false;

function setHidden(value: boolean) {
  hidden = value;
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('SpriteFigure', () => {
  it('shows the frames for their own time and leaves no timer behind', () => {
    const { figure, painted, calls } = sprite({ Wave: { frames: [pic(1), pic(2, 300)] } });
    figure.play('Wave', calls);
    vi.advanceTimersByTime(100);
    expect(painted).toEqual([1, 2]);
    vi.advanceTimersByTime(299);
    expect(calls.onEnd).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(calls.onEnd).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('never draws an empty 0 ms frame, so the buddy stays in sight', () => {
    const { figure, painted, calls } = sprite({
      Wave: { frames: [pic(1), blank, pic(2), blank] },
    });
    figure.play('Wave', calls);
    vi.advanceTimersByTime(1000);
    expect(painted).toEqual([1, 2]);
    expect(figure.visible).toBe(true);
    expect(calls.onEnd).toHaveBeenCalledTimes(1);
  });

  it('does draw an empty frame that lasts', () => {
    const { figure, painted, calls } = sprite({
      Hide: { frames: [pic(1), { duration: 100, images: [] }] },
    });
    figure.play('Hide', calls);
    vi.advanceTimersByTime(1000);
    expect(painted).toEqual([1, null]);
    expect(figure.picture()).toBeNull();
  });

  it('holds the last pose without a timer until it is asked to exit', () => {
    const { figure, painted, calls } = sprite({
      Read: { useExitBranching: true, frames: [pic(1), pic(2, 100, { exitBranch: 2 }), pic(3)] },
    });
    figure.play('Read', calls);
    vi.advanceTimersByTime(60_000);
    expect(calls.onHold).toHaveBeenCalledTimes(1);
    expect(calls.onEnd).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    figure.exit();
    vi.advanceTimersByTime(200);
    expect(painted).toEqual([1, 2, 3]);
    expect(calls.onEnd).toHaveBeenCalledTimes(1);
  });

  it('leaves a loop that has no exit once it is asked to', () => {
    const { figure, calls } = sprite({
      Reading: {
        frames: [
          pic(1),
          pic(2),
          pic(3, 100, { branching: { branches: [{ frameIndex: 1, weight: 100 }] } }),
          pic(4),
        ],
      },
    });
    figure.play('Reading', calls);
    vi.advanceTimersByTime(60_000);
    expect(calls.onEnd).not.toHaveBeenCalled();
    figure.exit();
    vi.advanceTimersByTime(400);
    expect(calls.onEnd).toHaveBeenCalledTimes(1);
  });

  it('gets out of a ring of exit frames', () => {
    const { figure, calls } = sprite({
      Odd: {
        useExitBranching: true,
        frames: [pic(1, 100, { exitBranch: 1 }), pic(2, 100, { exitBranch: 0 }), pic(3), pic(4)],
      },
    });
    figure.play('Odd', calls);
    figure.exit();
    vi.advanceTimersByTime(1000);
    expect(calls.onEnd).toHaveBeenCalledTimes(1);
  });

  it('survives a holding animation of one frame', () => {
    const { figure, painted, calls } = sprite({
      LookRight: { useExitBranching: true, frames: [pic(1)] },
    });
    calls.onHold.mockImplementation(() => figure.exit());
    figure.play('LookRight', calls);
    expect(calls.onEnd).not.toHaveBeenCalled(); // never from inside play()
    vi.advanceTimersByTime(100);
    expect(painted).toEqual([1]);
    expect(calls.onEnd).toHaveBeenCalledTimes(1);
  });

  it('stands in the pose it appears in', () => {
    const { figure, painted } = sprite({ Show: { frames: [pic(1), pic(2), blank] } });
    figure.stand();
    expect(painted).toEqual([2]);
    expect(figure.picture()).toEqual({
      image: 'sheet.png',
      width: 10,
      height: 10,
      layers: [[20, 0]],
    });
  });

  describe('with mouths', () => {
    const MOUTHS: SpriteMouths = {
      size: [4, 3],
      poses: [
        // Shape 0 looks like the picture itself.
        { at: [90, 0], box: [2, 5, 4, 3], shapes: [null, 0, 1, 2, 3, 4, 5] },
        { at: [20, 0], box: [1, 5, 4, 3], shapes: [6, 7, 7, 7, 7, 7, 7] },
      ],
    };

    function talker() {
      const paint = vi.fn();
      const figure = new SpriteFigure(
        {
          framesize: [10, 10],
          animations: { Show: { frames: [pic(1)] }, GestureLeft: { frames: [pic(2, 5000)] } },
        },
        'sheet.png',
        paint,
        undefined,
        MOUTHS
      );
      /** What was painted last: the picture and the mouth over it. */
      const now = () => {
        const [[[x]], , mouth] = paint.mock.lastCall as [number[][], boolean, SpriteMouth | null];
        return [x / 10, mouth?.patch ?? null];
      };
      return { figure, paint, now };
    }

    it('moves its mouth in the pose for that, until it is told to stop', () => {
      const { figure, now } = talker();
      figure.stand();
      expect(now()).toEqual([1, null]);
      figure.talk?.(true);
      figure.stand();
      const seen = new Set<number | null>();
      for (let i = 0; i < 60; i += 1) {
        vi.advanceTimersByTime(100);
        const [pose, patch] = now();
        expect(pose).toBe(9);
        seen.add(patch);
      }
      expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5, null]);
      figure.talk?.(false);
      expect(now()).toEqual([9, null]);
      figure.stand();
      expect(now()).toEqual([1, null]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('goes on in a gesture that has mouths, and skips a picture without', () => {
      const { figure, now, paint } = talker();
      figure.talk?.(true);
      figure.play('Show', { onHold: () => {}, onEnd: () => {} });
      vi.advanceTimersByTime(90);
      expect(now()).toEqual([1, null]);
      figure.play('GestureLeft', { onHold: () => {}, onEnd: () => {} });
      expect(now()).toEqual([2, 6]);
      vi.advanceTimersByTime(100);
      expect(now()).toEqual([2, 7]);
      expect(paint.mock.lastCall?.[2].box).toEqual([1, 5, 4, 3]);
      figure.talk?.(false);
    });

    it('cannot talk without them', () => {
      expect(sprite({ Show: { frames: [pic(1)] } }).figure.talk).toBeUndefined();
    });
  });
});

/** A figure that is no sprite sheet: animations end when the test says so. */
function fakeFigure(names: string[], extra: Partial<BuddyFigure> = {}) {
  const log: string[] = [];
  let on: FigureCallbacks | null = null;
  const figure: BuddyFigure = {
    size: { width: 100, height: 80 },
    names: () => names,
    has: (name) => names.includes(name),
    moves: (name) => names.includes(name),
    play: (name, callbacks) => {
      log.push(name);
      on = callbacks;
    },
    exit: () => log.push('exit'),
    stop: () => {
      on = null;
    },
    visible: true,
    stand: () => log.push('stand'),
    picture: () => null,
    ...extra,
  };
  const end = () => on?.onEnd();
  const hold = () => on?.onHold();
  return { figure, log, end, hold };
}

/** The general rules, with the character's own idle animations only. */
function plainActing(figure: BuddyFigure): BuddyActing {
  const acting = actingFor('test', figure);
  return { ...acting, idles: acting.idles.filter((idle) => idle.animation) };
}

function makePlayer(
  figure: BuddyFigure,
  acting: BuddyActing = plainActing(figure),
  motion?: BuddyMotion
) {
  const el = document.createElement('div');
  const balloonEl = document.createElement('div');
  document.body.append(el, balloonEl);
  el.style.left = '500px';
  el.style.top = '300px';
  el.getBoundingClientRect = () =>
    ({ left: parseFloat(el.style.left), top: parseFloat(el.style.top) }) as DOMRect;
  const body = {
    el,
    balloon: { el: balloonEl, speak: vi.fn(), hide: vi.fn() },
    figure,
    acting,
    motion,
    reposition: vi.fn(),
    dispose: vi.fn(),
  };
  return { player: new BuddyPlayer(body), body, el };
}

describe('BuddyPlayer', () => {
  it('cuts an animation that never ends', () => {
    const { figure, log } = fakeFigure(['Alert']);
    const { player } = makePlayer(figure);
    const onEnd = vi.fn();
    player.play('Alert', { maxMs: 3000, onEnd });
    vi.advanceTimersByTime(3000);
    expect(log).toEqual(['Alert', 'exit']);
    expect(onEnd).not.toHaveBeenCalled();
    vi.advanceTimersByTime(EXIT_GRACE_MS);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('is done at once when there is nothing to play', () => {
    const { player } = makePlayer(fakeFigure([]).figure);
    const onEnd = vi.fn();
    player.play(null, { maxMs: 1000, onEnd });
    player.play('Alert', { maxMs: 1000, onEnd });
    expect(onEnd).toHaveBeenCalledTimes(2);
  });

  it('leaves a held pose right away, or holds it when asked', () => {
    const { figure, log, hold } = fakeFigure(['Read', 'MoveLeft']);
    const { player } = makePlayer(figure);
    player.play('MoveLeft', { maxMs: 700, hold: true });
    hold();
    expect(log).toEqual(['MoveLeft']);
    vi.advanceTimersByTime(700);
    expect(log).toEqual(['MoveLeft', 'exit']);
    player.play('Read', { maxMs: 3000 });
    hold();
    expect(log).toEqual(['MoveLeft', 'exit', 'Read', 'exit']);
  });

  it('gives an idle animation a moment to wrap up, then goes on without it', () => {
    const { figure, log } = fakeFigure(['Idle1', 'Alert']);
    const { player } = makePlayer(figure);
    player.show();
    vi.advanceTimersByTime(0);
    expect(log).toEqual(['Idle1']);
    const onEnd = vi.fn();
    player.play('Alert', { maxMs: 3000, onEnd });
    expect(log).toEqual(['Idle1', 'exit']);
    vi.advanceTimersByTime(IDLE_HANDOVER_MS);
    expect(log).toEqual(['Idle1', 'exit', 'Alert']);
    // Its own time starts now.
    vi.advanceTimersByTime(2999);
    expect(log).toHaveLength(3);
  });

  it('strings idle animations together with pauses, and does not repeat one', () => {
    const { figure, log, end } = fakeFigure(['Idle1', 'Idle2']);
    const { player } = makePlayer(figure);
    player.show();
    vi.advanceTimersByTime(0);
    for (let i = 0; i < 6; i += 1) {
      end();
      const before = log.length;
      vi.advanceTimersByTime(IDLE_PAUSE_MIN_MS - 1);
      expect(log).toHaveLength(before);
      vi.advanceTimersByTime(IDLE_PAUSE_MAX_MS);
      expect(log).toHaveLength(before + 1);
    }
    for (let i = 1; i < log.length; i += 1) expect(log[i]).not.toBe(log[i - 1]);
  });

  it('blinks between idle animations when the character can', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { figure, log, end } = fakeFigure(['Idle1', 'Blink']);
    makePlayer(figure).player.show();
    vi.advanceTimersByTime(0);
    end();
    vi.advanceTimersByTime(IDLE_PAUSE_MIN_MS);
    expect(log).toEqual(['Idle1', 'Blink']);
  });

  it('stands still after one idle animation with reduced motion', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const { figure, log, end } = fakeFigure(['Idle1', 'Idle2']);
    makePlayer(figure).player.show();
    vi.advanceTimersByTime(0);
    end();
    vi.advanceTimersByTime(10 * 60_000);
    expect(log).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('goes by the chosen motion before what the system asks for', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const lively = fakeFigure(['Idle1', 'Idle2']);
    makePlayer(lively.figure, undefined, 'full').player.show();
    vi.advanceTimersByTime(0);
    lively.end();
    vi.advanceTimersByTime(60_000);
    expect(lively.log.length).toBeGreaterThan(1);

    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList);
    const { player } = makePlayer(fakeFigure(['Idle1']).figure, undefined, 'calm');
    player.show();
    expect(player.travelMs({ x: 1500, y: 300 })).toBe(0);
  });

  it('only does tricks that mean nothing', () => {
    const names = ['Hide', 'Alert', 'EmptyTrash', 'ReadReturn', 'Congratulate', 'DoMagic1'];
    const { figure, log, end } = fakeFigure(names);
    const { player } = makePlayer(figure);
    player.show();
    for (let i = 0; i < 20; i += 1) {
      player.trick();
      end();
    }
    expect(new Set(log)).toEqual(new Set(['DoMagic1']));
  });

  it('moves a little when the character knows no trick', () => {
    const { figure, log } = fakeFigure(['Hide', 'Idle1']);
    const { player } = makePlayer(figure);
    player.show();
    player.poke();
    expect(log).toEqual(['Idle1']);
  });

  it('lets a line through while a trick hangs', () => {
    const { figure, log } = fakeFigure(['DoMagic1', 'Alert']);
    const { player } = makePlayer(figure);
    player.show();
    player.trick();
    const said = vi.fn();
    player.enqueue((done) => player.play('Alert', { maxMs: 3000, onEnd: () => (said(), done()) }));
    vi.advanceTimersByTime(IDLE_HANDOVER_MS + 3000 + EXIT_GRACE_MS);
    expect(log.slice(0, 3)).toEqual(['DoMagic1', 'exit', 'Alert']);
    expect(said).toHaveBeenCalledTimes(1);
  });

  it('always leaves, also from an idle animation that hangs', () => {
    const { figure } = fakeFigure(['Idle1', 'Hide']);
    const { player, el } = makePlayer(figure);
    player.show();
    vi.advanceTimersByTime(0);
    const gone = vi.fn();
    player.hide(gone);
    vi.advanceTimersByTime(4000 + EXIT_GRACE_MS);
    expect(gone).toHaveBeenCalledTimes(1);
    expect(el.style.display).toBe('none');
    vi.advanceTimersByTime(60_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does nothing in a hidden tab, but keeps its lines coming', () => {
    const { figure, log } = fakeFigure(['Idle1', 'Alert']);
    const { player } = makePlayer(figure);
    player.show();
    vi.advanceTimersByTime(0);
    const waiting = vi.fn();
    player.play('Alert', { maxMs: 3000, onEnd: waiting });
    setHidden(true);
    expect(waiting).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    log.length = 0;
    const onEnd = vi.fn();
    player.play('Alert', { maxMs: 3000, onEnd });
    player.trick();
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(log).toEqual([]);

    setHidden(false);
    vi.advanceTimersByTime(0);
    expect(log).toEqual(['Idle1']);
  });

  it('runs steps one after another', () => {
    const { player } = makePlayer(fakeFigure([]).figure);
    const order: string[] = [];
    let finish = () => {};
    player.enqueue((done) => {
      order.push('a');
      finish = done;
    });
    player.enqueue(() => order.push('b'));
    expect(order).toEqual(['a']);
    player.clearSteps();
    player.enqueue(() => order.push('c'));
    finish();
    finish();
    expect(order).toEqual(['a', 'c']);
  });

  it("names a side in the character's words", () => {
    const { player } = makePlayer(fakeFigure([]).figure);
    expect(player.directionTo(900, 340)).toBe('Left');
    expect(player.directionTo(0, 340)).toBe('Right');
    expect(player.directionTo(550, 0)).toBe('Up');
    expect(player.directionTo(550, 700)).toBe('Down');
  });

  it('glides to a spot, kept on screen', () => {
    const { figure, log } = fakeFigure(['MoveUp', 'MoveRight', 'MoveLeft', 'MoveDown']);
    const { player, el } = makePlayer(figure);
    const done = vi.fn();
    player.goTo({ x: -50, y: 300, ms: 700, target: null }, done);
    expect(el.style.left).toBe('5px');
    expect(el.style.transition).toContain('700ms');
    expect(log).toEqual(['MoveRight']);
    vi.advanceTimersByTime(700);
    expect(done).toHaveBeenCalledTimes(1);
    expect(el.style.transition).toBe('');
  });

  it('does not walk on the spot after it has arrived', () => {
    const { figure, log } = fakeFigure(['Idle1', 'MoveRight']);
    const { player } = makePlayer(figure);
    player.show();
    vi.advanceTimersByTime(0);
    // The idle animation takes longer to make way than the trip lasts.
    player.goTo({ x: 5, y: 300, ms: 700, target: null });
    vi.advanceTimersByTime(3000);
    expect(log).toEqual(['Idle1', 'exit']);
  });

  it('takes longer for a longer trip, and jumps with reduced motion', () => {
    const { player } = makePlayer(fakeFigure([]).figure);
    expect(player.travelMs({ x: 510, y: 300 })).toBe(350);
    expect(player.travelMs({ x: 1500, y: 300 })).toBe(700);
    expect(player.travelMs({ x: 5000, y: 300 })).toBe(1100);
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    expect(player.travelMs({ x: 1500, y: 300 })).toBe(0);
  });

  it('acts with the whole figure when the character has no animation for it', () => {
    const { figure, log } = fakeFigure(['Idle1', 'Idle2', 'Idle3']);
    const { player, el } = makePlayer(figure);
    const animation = { cancel: vi.fn() };
    const animate = vi.fn(() => animation);
    el.animate = animate as unknown as typeof el.animate;
    const onEnd = vi.fn();
    player.act('attention', { maxMs: 3000, onEnd });
    expect(log).toEqual(['stand']);
    expect(animate).toHaveBeenCalledTimes(1);
    // A press lets go of the movement; the act still takes its time.
    player.still();
    expect(animation.cancel).toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('moves nothing by itself with reduced motion', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const { figure } = fakeFigure([]);
    const { player, el } = makePlayer(figure);
    el.animate = vi.fn();
    const onEnd = vi.fn();
    player.act('attention', { maxMs: 3000, onEnd });
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(el.animate).not.toHaveBeenCalled();
  });

  it('mirrors a gesture for as long as it lasts', () => {
    const { figure, end } = fakeFigure(['GestureLeft']);
    const { player, el } = makePlayer(figure, actingFor('rover', figure));
    player.pointAt({ x: 0, y: 340 }, { maxMs: 2000 });
    expect(el.style.scale).toBe('-1 1');
    end();
    expect(el.style.scale).toBe('');
  });

  it('ends a pose with the animation that belongs to it', () => {
    const { figure, log, end } = fakeFigure(['GetAttention', 'GetAttentionReturn']);
    const { player } = makePlayer(figure, actingFor('merlin', figure));
    const onEnd = vi.fn();
    player.act('attention', { maxMs: 3000, onEnd });
    end();
    expect(log).toEqual(['GetAttention', 'GetAttentionReturn']);
    expect(onEnd).not.toHaveBeenCalled();
    end();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  describe('says a line with a figure that has mouths', () => {
    const talking = () => {
      const log: string[] = [];
      const fake = fakeFigure(['Idle1', 'GestureLeft', 'Wave'], {
        talk: (on) => log.push(on ? 'talk' : 'quiet'),
        stand: () => log.push('stand'),
      });
      const made = makePlayer(fake.figure);
      const spoken = vi.fn();
      made.player.show();
      log.length = 0;
      const lastWord = () => made.body.balloon.speak.mock.lastCall?.[1]();
      return { ...fake, ...made, log, played: fake.log, spoken, lastWord };
    };

    it('stands still while it talks, then idles again', () => {
      const { player, log, played, spoken, lastWord } = talking();
      player.say('Hello there', spoken);
      expect(log).toEqual(['talk', 'stand']);
      vi.advanceTimersByTime(60_000);
      player.trick();
      expect(played).toEqual([]);
      lastWord();
      expect(log).toEqual(['talk', 'stand', 'quiet', 'stand']);
      expect(spoken).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(0);
      expect(played).toEqual(['Idle1']);
    });

    it('has an idle animation make way, and finishes a gesture first', () => {
      const { player, log, played, end, spoken } = talking();
      vi.advanceTimersByTime(0);
      expect(played).toEqual(['Idle1']);
      player.say('Hello there', spoken);
      expect(played).toEqual(['Idle1', 'exit']);
      expect(log).toEqual(['talk']);
      end();
      expect(log).toEqual(['talk', 'stand']);
      player.pointAt({ x: 900, y: 340 }, { maxMs: 2000 });
      expect(played).toEqual(['Idle1', 'exit', 'GestureLeft']);
      end();
      expect(log).toEqual(['talk', 'stand', 'stand']);
      vi.advanceTimersByTime(60_000);
      expect(played).toHaveLength(3);
    });

    it('stops when the balloon is closed, when it leaves and in a hidden tab', () => {
      const { player, log, spoken, lastWord } = talking();
      player.say('One', spoken);
      player.hideBalloon();
      expect(log.filter((entry) => entry === 'quiet')).toHaveLength(1);
      // The library still says when the text would have been over.
      lastWord();
      expect(spoken).toHaveBeenCalledTimes(1);
      expect(log.filter((entry) => entry === 'quiet')).toHaveLength(1);
      player.say('Two', spoken);
      setHidden(true);
      expect(log.filter((entry) => entry === 'quiet')).toHaveLength(2);
      player.say('Three', spoken);
      setHidden(false);
      expect(log.filter((entry) => entry === 'talk')).toHaveLength(2);
      player.say('Four', spoken);
      player.hide(() => {});
      expect(log.filter((entry) => entry === 'quiet')).toHaveLength(3);
      player.dispose();
    });

    it('keeps its mouth shut with reduced motion, and says the line', () => {
      const { player, body, log, spoken } = talking();
      vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
      player.say('Hello there', spoken);
      expect(log).toEqual([]);
      expect(body.balloon.speak).toHaveBeenCalled();
    });
  });

  it('leaves a trip to a figure that travels in its own way', () => {
    const goTo = vi.fn(() => () => {});
    const { player, el } = makePlayer(fakeFigure(['MoveLeft'], { goTo }).figure);
    const target = { left: 700, top: 8, width: 120, height: 24 };
    const done = vi.fn();
    player.goTo({ x: 700, y: 40, ms: 700, target }, done);
    expect(goTo).toHaveBeenCalledWith({ x: 700, y: 40, ms: 700, target }, done);
    expect(el.style.left).toBe('500px');
  });
});
