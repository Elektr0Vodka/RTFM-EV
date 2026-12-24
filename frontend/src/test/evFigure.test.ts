import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BuddyPlayer } from '../buddy/buddyPlayer';
import { newEvCustomBuddy, evCharacterOf } from '../buddy/own/evEditor';
import { createOwnPlayer } from '../buddy/own/evFigure';

/**
 * The own buddies behind the buddy player's seam. jsdom has no WebGL and no
 * 2D canvas, so nothing is drawn here: this checks what the player relies on.
 */
describe('own buddies as a buddy figure', () => {
  let player: BuddyPlayer;
  const make = (
    who: Parameters<typeof createOwnPlayer>[0] = 'elektrovodka',
    look?: Parameters<typeof createOwnPlayer>[1]
  ) => {
    player = createOwnPlayer(who, look);
    player.el.style.left = '600px';
    player.el.style.top = '400px';
    return player;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    player?.dispose();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('puts an element and a balloon on the page and takes them away again', () => {
    make();
    expect(document.body.contains(player.el)).toBe(true);
    expect(document.body.contains(player.balloonEl)).toBe(true);
    expect(player.el.querySelector('canvas')).not.toBeNull();
    expect(player.size.width).toBeGreaterThan(100);
    const { el, balloonEl } = player;
    player.dispose();
    expect(document.body.contains(el)).toBe(false);
    expect(document.body.contains(balloonEl)).toBe(false);
  });

  it('knows the animations the player asks for, by what he carries', () => {
    make('elektrovodka');
    for (const name of ['Show', 'GetAttention', 'Alert', 'GestureLeft', 'GestureUp', 'Idle1']) {
      expect(player.has(name)).toBe(true);
    }
    // No laptop, so nothing to write on; and nothing he does not know.
    expect(player.has('Writing')).toBe(false);
    expect(player.has('DoMagic1')).toBe(false);
    player.dispose();
    make('richard');
    expect(player.has('Writing')).toBe(true);
    expect(player.canAttend).toBe(true);
  });

  it('ends every animation it starts, also when asked to wrap up early', () => {
    make();
    player.show();
    const ended = vi.fn();
    player.play('Alert', { maxMs: 3000, onEnd: ended });
    vi.advanceTimersByTime(6000);
    expect(ended).toHaveBeenCalledTimes(1);
    const cut = vi.fn();
    const stop = player.play('GetAttention', { maxMs: 60000, onEnd: cut });
    stop();
    vi.advanceTimersByTime(3000);
    expect(cut).not.toHaveBeenCalled();
    const unknown = vi.fn();
    player.play('NoSuchAnimation', { maxMs: 1000, onEnd: unknown });
    expect(unknown).toHaveBeenCalledTimes(1);
  });

  it('says a line in its balloon, in the style of the character', () => {
    make('richard');
    player.show();
    const done = vi.fn();
    player.say('Found another spam node...', done);
    expect(player.balloonEl.classList.contains('hidden')).toBe(false);
    // Richard's balloon is a terminal: his prompt in front of the line.
    expect(player.balloonEl.textContent).toBe('$ Found another spam node...');
    expect(player.balloonEl.className).toContain('font-mono');
    vi.advanceTimersByTime(3000);
    expect(done).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(7000);
    expect(player.balloonEl.classList.contains('hidden')).toBe(true);
    player.say('Again.', () => {});
    player.hideBalloon();
    expect(player.balloonEl.classList.contains('hidden')).toBe(true);
  });

  it('walks to where the player sends it and says when it is there', () => {
    make();
    player.show();
    const arrived = vi.fn();
    player.goTo({ x: 200, y: 300, ms: 1500, target: null }, arrived);
    vi.advanceTimersByTime(8000);
    expect(arrived).toHaveBeenCalledTimes(1);
    expect(player.spot()).toEqual({ x: 200, y: 300 });
  });

  it('goes to what a line is about and comes back, and never blocks the queue', () => {
    make();
    player.show();
    const done = vi.fn();
    player.attend({ count: 3, point: { x: 150, y: 80 } }, done);
    const seen: number[] = [];
    for (let t = 0; t < 24; t += 1) {
      vi.advanceTimersByTime(1000);
      seen.push(Math.round(player.spot()?.x ?? 0));
      if (done.mock.calls.length > 0) break;
    }
    expect(done).toHaveBeenCalledTimes(1);
    // He went over to it (his element moved a long way) and came home by himself.
    expect(Math.min(...seen)).toBeLessThan(200);
    expect(seen.length).toBeLessThan(22);
    expect(player.spot()).toEqual({ x: 600, y: 400 });
  });

  it('takes the size from the settings, element and canvas alike', () => {
    const normal = make().size;
    player.dispose();
    for (const [size, times] of [
      ['small', 0.7],
      ['large', 1.4],
    ] as const) {
      make('richard', { size, motion: 'system' });
      expect(player.size.width / normal.width).toBeCloseTo(times, 1);
      expect(player.size.height / normal.height).toBeCloseTo(times, 1);
      expect(player.el.style.height).toBe(`${player.size.height}px`);
      expect(player.el.querySelector('canvas')?.style.height).toBe(`${player.size.height}px`);
      player.dispose();
    }
  });

  it('keeps calm when the settings say so, and moves when they say that', () => {
    const arrived = vi.fn();
    make('elektrovodka', { size: 'normal', motion: 'calm' });
    player.show();
    player.goTo({ x: 200, y: 300, ms: 1500, target: null }, arrived);
    vi.advanceTimersByTime(0);
    // No walk: he is simply there.
    expect(arrived).toHaveBeenCalledTimes(1);
    player.dispose();

    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as MediaQueryList);
    make('elektrovodka', { size: 'normal', motion: 'full' });
    player.show();
    const walked = vi.fn();
    player.goTo({ x: 200, y: 300, ms: 1500, target: null }, walked);
    vi.advanceTimersByTime(200);
    expect(walked).not.toHaveBeenCalled();
    vi.advanceTimersByTime(8000);
    expect(walked).toHaveBeenCalledTimes(1);
  });

  it('plays a buddy made in the editor', () => {
    const made = newEvCustomBuddy('sarkasper', 'Nachtuil');
    made.options = { ...made.options, handItem: 'laptop', balloon: 'note' };
    make(evCharacterOf(made));
    expect(player.has('Writing')).toBe(true);
    player.say('Hoi.', () => {});
    expect(player.balloonEl.textContent).toBe('Hoi.');
    expect(player.balloonEl.className).toContain('bg-warning/15');
  });

  it('wanders off under the real player and comes back with word of it when the user returns', () => {
    make('sarkasper');
    player.show();
    const back = vi.fn();
    player.onBack(back);
    const left = () => parseFloat(player.el.style.left);
    // The player keeps playing idle animations and making him stand: he leaves all the same.
    let gone = -1;
    for (let t = 0; t < 420 && gone < 0; t += 1) {
      vi.advanceTimersByTime(1000);
      if (left() > window.innerWidth) gone = t;
    }
    expect(gone).toBeGreaterThan(75);
    expect(back).not.toHaveBeenCalled();
    // Left alone he stays away.
    vi.advanceTimersByTime(30000);
    expect(left()).toBeGreaterThan(window.innerWidth);
    window.dispatchEvent(new Event('keydown'));
    vi.advanceTimersByTime(20000);
    expect(back).toHaveBeenCalledTimes(1);
    expect(left()).toBeCloseTo(600, 0);
  }, 120000);
});
