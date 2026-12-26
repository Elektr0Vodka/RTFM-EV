import { describe, expect, it } from 'vitest';
import { EvAnimator, type EvEvent, type EvFrame } from '../buddy/own/evAnimator';
import { idlePose } from '../buddy/own/evClips';
import { evTapOffset } from '../buddy/own/evDims';
import { clonePose, maxPoseDelta, type EvPose } from '../buddy/own/evPose';

const DT = 1 / 60;

/** Step until `done` says so; returns every frame on the way. */
function runUntil(
  animator: EvAnimator,
  done: (frame: EvFrame, t: number) => boolean,
  maxSeconds = 30
): EvFrame[] {
  const frames: EvFrame[] = [];
  for (let t = 0; t < maxSeconds; t += DT) {
    const frame = animator.tick(DT);
    frames.push({ ...frame, pose: clonePose(frame.pose) });
    if (done(frame, t)) return frames;
  }
  throw new Error(`not done after ${maxSeconds} s`);
}

const eventsOf = (frames: EvFrame[]): EvEvent[] => frames.flatMap((frame) => frame.events);

describe('ElektroVodka walking', () => {
  it('walks to a target, stops on it and turns back to the viewer', () => {
    const animator = new EvAnimator({ heightPx: 110, fidgets: false });
    animator.place({ x: 100, y: 300 });
    animator.walkTo({ x: 520, y: 300 });
    const frames = runUntil(animator, (frame) => !animator.isWalking && Math.abs(frame.yaw) < 1e-3);
    expect(animator.position).toEqual({ x: 520, y: 300 });
    expect(eventsOf(frames)).toContain('arrived');
    // Never past the target, never backwards.
    let previous = 100;
    for (const frame of frames) {
      expect(frame.x).toBeGreaterThanOrEqual(previous - 1e-9);
      expect(frame.x).toBeLessThanOrEqual(520);
      previous = frame.x;
    }
  });

  it('faces the way he walks: right, left, up the page, down the page', () => {
    const headings: [{ x: number; y: number }, number][] = [
      [{ x: 400, y: 0 }, Math.PI / 2],
      [{ x: -400, y: 0 }, -Math.PI / 2],
      [{ x: 0, y: 400 }, 0],
    ];
    for (const [target, yaw] of headings) {
      const animator = new EvAnimator({ heightPx: 110, fidgets: false });
      animator.walkTo(target);
      const frames = runUntil(animator, (_frame, t) => t > 0.8);
      expect(frames[frames.length - 1].yaw).toBeCloseTo(yaw, 1);
    }
    const away = new EvAnimator({ heightPx: 110, fidgets: false });
    away.walkTo({ x: 0, y: -400 });
    const frames = runUntil(away, (_frame, t) => t > 0.8);
    expect(Math.abs(frames[frames.length - 1].yaw)).toBeCloseTo(Math.PI, 1);
  });

  it('turns before it walks: little ground is covered while facing the wrong way', () => {
    const animator = new EvAnimator({ heightPx: 110, fidgets: false });
    animator.walkTo({ x: 0, y: -400 });
    const frames = runUntil(animator, (frame) => Math.abs(frame.yaw) > Math.PI / 2);
    expect(Math.abs(frames[frames.length - 1].y)).toBeLessThan(6);
  });

  it('takes a few seconds at most, however far', () => {
    for (const distance of [60, 400, 2400]) {
      const animator = new EvAnimator({ heightPx: 110, fidgets: false });
      animator.walkTo({ x: distance, y: 0 });
      const frames = runUntil(animator, () => !animator.isWalking);
      expect(frames.length * DT).toBeLessThan(5.5);
    }
  });

  it('swings his legs while he walks and stands straight afterwards', () => {
    const animator = new EvAnimator({ heightPx: 110, fidgets: false });
    animator.walkTo({ x: 500, y: 0 });
    const frames = runUntil(animator, (_frame, t) => t > 1);
    expect(Math.max(...frames.map((frame) => Math.abs(frame.pose.hipA)))).toBeGreaterThan(0.4);
    const after = runUntil(animator, (frame, t) => !animator.isWalking && t > 4 && frame.yaw === 0);
    const last = after[after.length - 1].pose;
    expect(Math.abs(last.hipA)).toBeLessThan(1e-6);
    expect(Math.abs(last.kneeA)).toBeLessThan(1e-6);
  });
});

describe('ElektroVodka blending', () => {
  it('never jumps: interrupting one thing with another stays continuous', () => {
    const animator = new EvAnimator({ heightPx: 160, fidgets: false });
    animator.tick(DT);
    const script: [number, () => void][] = [
      [0.2, () => animator.play('tap')],
      [0.7, () => animator.play('point', { dirX: -1, dirY: 0.4 })],
      [1.0, () => animator.play('sip')],
      [1.6, () => animator.play('hop')],
      [1.9, () => animator.walkTo({ x: 300, y: -80 })],
      [2.6, () => animator.play('wipe')],
      [3.2, () => animator.sleep()],
      [4.6, () => animator.wake()],
      [5.0, () => animator.say('Lees de handleiding.')],
      [5.4, () => animator.play('antenna')],
      [5.9, () => animator.stop()],
    ];
    // A jump is a change that does not shrink with the time step, so this runs
    // at 240 steps a second: the fastest honest move (a knee in a quick walk,
    // about 11 rad/s) then stays under 0.05 per step, a jump would not.
    const fine = 1 / 240;
    let previous: EvPose | null = null;
    let worst = 0;
    let next = 0;
    for (let t = 0; t < 8; t += fine) {
      while (next < script.length && t >= script[next][0]) script[next++][1]();
      const pose = clonePose(animator.tick(fine).pose);
      if (previous) worst = Math.max(worst, maxPoseDelta(previous, pose));
      previous = pose;
    }
    expect(worst).toBeLessThan(0.06);
  });

  it('returns to the standing pose after an action', () => {
    const animator = new EvAnimator({ heightPx: 160, fidgets: false, restAfter: 0 });
    animator.play('bowtie');
    const frames = runUntil(animator, (frame, t) => t > 4 && frame.activity === 'rest');
    expect(
      maxPoseDelta(frames[frames.length - 1].pose, idlePose(0, { mug: true, item: false }, 0))
    ).toBeLessThan(1e-6);
  });

  it('holds the mug only when he has one, and cannot sip without it', () => {
    const withMug = new EvAnimator({ fidgets: false, props: { mug: true } });
    const without = new EvAnimator({ fidgets: false, props: { mug: false } });
    expect(withMug.tick(DT).pose.handMy).toBeGreaterThan(without.tick(DT).pose.handMy + 0.1);
    expect(withMug.play('sip')).toBe(true);
    expect(without.play('sip')).toBe(false);
  });

  it('is the same every run for the same seed', () => {
    const run = () => {
      const animator = new EvAnimator({ seed: 7, heightPx: 110 });
      animator.notify({ count: 2, label: 'Alice', target: { x: 240, y: -120 } });
      return runUntil(animator, (_frame, t) => t > 6).map((frame) => [frame.x, frame.pose.handFz]);
    };
    expect(run()).toEqual(run());
  });
});

describe('ElektroVodka notification sequence', () => {
  const target = { x: 150, y: 76 };

  it('shows the count first, then walks, then knocks on the spot', () => {
    const animator = new EvAnimator({ heightPx: 110, fidgets: false });
    animator.place({ x: 360, y: 280 });
    animator.notify({ count: 3, label: '#test', target });
    const first = animator.tick(DT);
    expect(first.face).toMatchObject({ expr: 'message', count: 3, label: '#test' });
    expect(animator.position).toEqual({ x: 360, y: 280 });

    const frames = runUntil(animator, (frame) => frame.events.includes('script-end'));
    const events = eventsOf(frames);
    expect(events.indexOf('arrived')).toBeGreaterThanOrEqual(0);
    expect(events.indexOf('arrived')).toBeLessThan(events.indexOf('knock'));
    expect(events.filter((event) => event === 'knock')).toHaveLength(3);

    // The target is to his left, so he knocks across his body and stands to its right.
    const knock = frames.find((frame) => frame.events.includes('knock'))!;
    expect(knock.tapSide).toBe(-1);
    const offset = evTapOffset(110, -1);
    expect(knock.x + offset.x).toBeCloseTo(target.x, 0);
    expect(knock.y + offset.y).toBeCloseTo(target.y, 0);
    expect(knock.x).toBeGreaterThan(target.x);
    expect(knock.yaw).toBeCloseTo(0, 2);
    expect(knock.face.expr).toBe('message');
    expect(knock.rings.length).toBeGreaterThan(0);

    // Afterwards: the unimpressed look, then his own face again.
    expect(frames.some((frame) => frame.face.expr === 'unimpressed')).toBe(true);
    expect(animator.tick(DT).face.expr).toBe('idle');
  });

  it('knocks with his free hand for something on his right', () => {
    const animator = new EvAnimator({ heightPx: 110, fidgets: false });
    animator.place({ x: 100, y: 280 });
    animator.notify({ count: 1, label: 'radio', target: { x: 500, y: 40 } });
    const frames = runUntil(animator, (frame) => frame.events.includes('knock'));
    const knock = frames[frames.length - 1];
    expect(knock.tapSide).toBe(1);
    expect(knock.x).toBeLessThan(500);
  });

  it('walks home afterwards when given one', () => {
    const animator = new EvAnimator({ heightPx: 110, fidgets: false });
    const home = { x: 360, y: 280 };
    animator.place(home);
    animator.notify({ count: 3, label: '#test', target, home });
    runUntil(animator, (frame) => frame.events.includes('script-end'));
    expect(animator.position).toEqual(home);
  });

  it('wakes up for it', () => {
    const animator = new EvAnimator({ heightPx: 110, fidgets: false });
    animator.sleep();
    runUntil(animator, (_frame, t) => t > 2);
    expect(animator.tick(DT).face.expr).toBe('asleep');
    animator.notify({ count: 1, label: '#test', target });
    const frames = runUntil(animator, (frame) => frame.events.includes('knock'));
    expect(animator.isAsleep).toBe(false);
    expect(frames[frames.length - 1].pose.dim).toBeLessThan(0.05);
  });
});

describe('ElektroVodka calm mode (reduced motion)', () => {
  it('stands still: only the face changes', () => {
    const animator = new EvAnimator({ heightPx: 110, fidgets: true });
    animator.setCalm(true);
    animator.place({ x: 360, y: 280 });
    const still = clonePose(animator.tick(DT).pose);
    animator.notify({ count: 3, label: '#test', target: { x: 150, y: 76 } });
    expect(animator.play('hop')).toBe(false);
    animator.walkTo({ x: 0, y: 0 });
    const frames = runUntil(animator, (_frame, t) => t > 3);
    for (const frame of frames) {
      expect(maxPoseDelta(frame.pose, still)).toBe(0);
      expect(frame.x).toBe(360);
      expect(frame.y).toBe(280);
      expect(frame.yaw).toBe(0);
      expect(frame.activity).toBe('rest');
      expect(frame.rings).toHaveLength(0);
    }
    // The count is shown, with an arrow toward where it is.
    expect(frames[10].face).toMatchObject({ expr: 'message', count: 3, arrow: 'left' });
    // And it goes away again by itself.
    const later = runUntil(animator, (frame) => frame.face.expr === 'idle', 10);
    expect(later.length).toBeGreaterThan(0);
  });

  it('shows an action as a face instead of a movement', () => {
    const animator = new EvAnimator({ fidgets: false });
    animator.setCalm(true);
    animator.play('hop');
    expect(animator.tick(DT).face.expr).toBe('startled');
  });
});

describe('ElektroVodka rest', () => {
  it('breathes for a while, then stands still until something happens', () => {
    const animator = new EvAnimator({ fidgets: false, restAfter: 2 });
    expect(animator.tick(DT).activity).toBe('ambient');
    const frames = runUntil(animator, (frame) => frame.activity === 'rest', 10);
    expect(frames.length * DT).toBeGreaterThan(2);
    const still = clonePose(animator.tick(DT).pose);
    for (let i = 0; i < 120; i++) expect(maxPoseDelta(animator.tick(DT).pose, still)).toBe(0);
    animator.play('tap');
    expect(animator.tick(DT).activity).toBe('active');
  });

  it('keeps the cursor blinking at rest and says when the next change is due', () => {
    const animator = new EvAnimator({ fidgets: false, restAfter: 0 });
    runUntil(animator, (frame) => frame.activity === 'rest', 10);
    const seen = new Set<boolean>();
    for (let i = 0; i < 20; i++) {
      const wait = animator.secondsToNextChange();
      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(0.53 + 1e-9);
      seen.add(animator.tick(wait).face.cursorOn !== false);
    }
    expect(seen).toEqual(new Set([true, false]));
  });

  it('fidgets now and then without being told to, and comes back to rest', () => {
    const animator = new EvAnimator({ seed: 3, fidgets: true, restAfter: 1 });
    const frames = runUntil(animator, (_frame, t) => t > 80, 90);
    const activities = frames.map((frame) => frame.activity);
    expect(activities).toContain('active');
    expect(activities[activities.length - 1]).not.toBe('ambient');
    // At rest most of the time.
    expect(activities.filter((activity) => activity === 'rest').length).toBeGreaterThan(
      activities.length * 0.6
    );
  });
});

describe('ElektroVodka talking and looking', () => {
  it('types the words on his screen and bobs the moustache meanwhile', () => {
    const animator = new EvAnimator({ fidgets: false });
    const rest = animator.tick(DT).pose.stacheY;
    animator.say('Het staat in de handleiding.');
    const frames = runUntil(animator, (frame) => frame.face.expr !== 'talk', 10);
    const texts = frames.map((frame) => frame.face.text ?? '');
    expect(texts[5].length).toBeLessThan(texts[40].length);
    expect(texts).toContain('Het staat in de handleiding.');
    expect(Math.min(...frames.map((frame) => frame.pose.stacheY))).toBeLessThan(rest - 0.02);
  });

  it('turns his head and his eyes toward a point', () => {
    const animator = new EvAnimator({ heightPx: 110, fidgets: false });
    animator.lookAt({ x: 600, y: -60 });
    const frames = runUntil(animator, (_frame, t) => t > 1);
    const last = frames[frames.length - 1];
    expect(last.pose.headRy).toBeGreaterThan(0.3);
    expect(last.face.lookX).toBe(1);
    animator.lookAt(null);
    const back = runUntil(animator, (_frame, t) => t > 1.5);
    expect(Math.abs(back[back.length - 1].pose.headRy)).toBeLessThan(0.02);
  });
});

describe('ElektroVodka wandering off', () => {
  const stage = { width: 800, height: 400 };
  const home = { x: 700, y: 380 };
  const make = () => {
    const animator = new EvAnimator({ heightPx: 110, fidgets: false, seed: 5 });
    animator.place(home);
    animator.setWander({ stage, home, minSeconds: 4, maxSeconds: 5 });
    return animator;
  };

  it('gets distracted when nothing happens and walks off the nearer side', () => {
    const animator = make();
    const frames = runUntil(animator, (frame) => frame.events.includes('wandered'), 40);
    expect(frames.length * DT).toBeGreaterThan(4);
    expect(animator.isAway).toBe(true);
    // Home is on the right half, so he leaves on the right, beyond the stage.
    expect(animator.position.x).toBeGreaterThan(stage.width + 100);
    // He looked that way first.
    expect(frames.some((frame) => frame.face.expr === 'listen' && frame.face.lookX === 1)).toBe(
      true
    );
    // Gone means nothing to draw.
    expect(animator.tick(DT).activity).toBe('rest');
    expect(animator.wantsFrames).toBe(false);
  });

  it('strolls out and hurries back', () => {
    const animator = make();
    const out = runUntil(animator, (frame) => frame.events.includes('wandered'), 40);
    const leaving = out.filter((frame) => frame.x > home.x + 1 && frame.x < stage.width);
    expect(animator.comeBack()).toBe(true);
    expect(animator.wantsFrames).toBe(true);
    const back = runUntil(animator, (frame) => frame.events.includes('returned'), 20);
    expect(animator.position).toEqual(home);
    expect(animator.isAway).toBe(false);
    const returning = back.filter((frame) => frame.x > home.x + 1 && frame.x < stage.width);
    // Fewer frames on the way back over the same stretch: he is quicker.
    expect(returning.length).toBeLessThan(leaving.length);
    // One excuse per return, and not again by itself.
    expect(eventsOf(back).filter((event) => event === 'returned')).toHaveLength(1);
    expect(animator.comeBack()).toBe(false);
  });

  it('comes back for a message and knocks, then reports that he is back', () => {
    const animator = make();
    runUntil(animator, (frame) => frame.events.includes('wandered'), 40);
    animator.notify({ count: 2, label: '#test', target: { x: 150, y: 76 } });
    expect(animator.isAway).toBe(false);
    const frames = runUntil(animator, (frame) => frame.events.includes('returned'), 30);
    const events = eventsOf(frames);
    expect(events.filter((event) => event === 'knock')).toHaveLength(3);
    expect(events.indexOf('knock')).toBeLessThan(events.indexOf('returned'));
    expect(animator.position.x).toBeGreaterThan(0);
    expect(animator.position.x).toBeLessThan(stage.width);
  });

  it('turns round when he is called back on his way out', () => {
    const animator = make();
    runUntil(animator, (frame) => frame.x > home.x + 20, 40);
    expect(animator.isAway).toBe(true);
    animator.say('Ja?');
    runUntil(animator, (frame) => frame.events.includes('returned'), 20);
    expect(animator.position).toEqual(home);
  });

  it('keeps counting when he is told his stage and home again', () => {
    // The app does that with every animation it plays; it must not put the walk off for ever.
    const animator = make();
    let wandered = false;
    for (let t = 0; t < 12 && !wandered; t += 1) {
      animator.setWander({ stage, home, minSeconds: 4, maxSeconds: 5 });
      for (let i = 0; i < 60; i += 1) {
        if (animator.tick(DT).events.includes('wandered')) wandered = true;
      }
    }
    expect(animator.isAway).toBe(true);
  });

  it('wanders off in the app, where an idle animation plays every few seconds', () => {
    // What the buddy player does: stage and home again, then a short script, then a pause.
    const animator = new EvAnimator({ heightPx: 150, fidgets: false, seed: 9 });
    animator.place(home);
    let seconds = 0;
    let wandered = false;
    while (seconds < 420 && !wandered) {
      // Once he is on his way out the figure keeps idle animations from him.
      if (!animator.isAway) {
        animator.setWander({ stage, home });
        animator.run([{ do: 'act', name: 'chin' }]);
      }
      for (let i = 0; i < 12 * 60 && !wandered; i += 1) {
        if (animator.tick(DT).events.includes('wandered')) wandered = true;
      }
      seconds += 12;
    }
    expect(wandered).toBe(true);
    // 75 to 180 s without anything to do, and the animations in between do not count.
    expect(seconds).toBeGreaterThan(75);
    expect(seconds).toBeLessThan(300);
  });

  it('turns back when he is stopped on his way out, and can leave again later', () => {
    const animator = make();
    runUntil(animator, () => animator.isAway, 40);
    // Leaving, not gone yet.
    expect(animator.tick(DT).events).not.toContain('wandered');
    animator.stop();
    const back = runUntil(animator, (frame) => frame.events.includes('returned'), 40);
    expect(back.length).toBeGreaterThan(0);
    expect(animator.isAway).toBe(false);
    runUntil(animator, (frame) => frame.events.includes('wandered'), 40);
    expect(animator.isAway).toBe(true);
  });

  it('does not wander while busy, asleep or switched off', () => {
    const busy = make();
    for (let t = 0; t < 30; t += 1) {
      busy.play('hop');
      runUntil(busy, (_frame, s) => s > 1);
    }
    expect(busy.isAway).toBe(false);
    const asleep = make();
    asleep.sleep();
    runUntil(asleep, (_frame, t) => t > 20);
    expect(asleep.isAway).toBe(false);
    const off = make();
    off.setWander(null);
    runUntil(off, (_frame, t) => t > 20);
    expect(off.isAway).toBe(false);
    expect(off.position).toEqual(home);
  });

  it('calm mode: he stays where he is and only looks elsewhere', () => {
    const animator = make();
    animator.setCalm(true);
    const frames = runUntil(animator, (frame) => frame.events.includes('wandered'), 40);
    expect(animator.position).toEqual(home);
    expect(animator.isAway).toBe(true);
    expect(frames[frames.length - 1].face).toMatchObject({ expr: 'idle', lookX: 1, text: '...' });
    animator.comeBack();
    const back = runUntil(animator, (frame) => frame.events.includes('returned'), 5);
    expect(back.length).toBeLessThan(5);
    expect(animator.tick(DT).face.text).toBeUndefined();
  });
});

describe('ElektroVodka looking with the user', () => {
  const make = () => {
    const animator = new EvAnimator({ heightPx: 110, fidgets: false, seed: 9 });
    animator.place({ x: 400, y: 300 });
    animator.tick(DT);
    return animator;
  };

  it('turns his back to the viewer to look at something straight ahead on the page', () => {
    const animator = make();
    animator.setAttention({ x: 400, y: 120 });
    const frames = runUntil(
      animator,
      (frame) => frame.activity !== 'active' && animator.isFacingPage,
      10
    );
    expect(Math.abs(frames[frames.length - 1].yaw)).toBeCloseTo(Math.PI, 1);
    // He stays where he is: looking is not walking.
    expect(animator.position).toEqual({ x: 400, y: 300 });
  });

  it('faces into the page toward the side the thing is on', () => {
    for (const [x, sign] of [
      [700, 1],
      [100, -1],
    ] as const) {
      const animator = make();
      animator.setAttention({ x, y: 250 });
      const frames = runUntil(
        animator,
        (frame) => frame.activity !== 'active' && animator.isFacingPage,
        10
      );
      const yaw = frames[frames.length - 1].yaw;
      // Three-quarter back: past his profile, short of straight away.
      expect(Math.sign(yaw)).toBe(sign);
      expect(Math.abs(yaw)).toBeGreaterThan(Math.PI / 2);
      expect(Math.abs(yaw)).toBeLessThan(Math.PI - 0.2);
    }
  });

  it('leads with his head and eyes: they move before his body does', () => {
    const animator = make();
    animator.setAttention({ x: 700, y: 250 });
    const frames = runUntil(animator, (_frame, t) => t > 0.3);
    const early = frames[frames.length - 1];
    expect(early.yaw).toBe(0);
    expect(early.pose.headRy).toBeGreaterThan(0.4);
    expect(early.face.lookX).toBe(1);
    const later = runUntil(animator, (_frame, t) => t > 1);
    expect(later[later.length - 1].yaw).toBeGreaterThan(0.5);
  });

  it('glances back over his shoulder now and then while he looks', () => {
    const animator = make();
    animator.setAttention({ x: 400, y: 120 });
    const frames = runUntil(animator, (_frame, t) => t > 14, 20);
    // Turned away, his head still comes round toward the viewer at times.
    const turned = frames.filter((frame) => Math.abs(frame.yaw) > 3);
    const glancing = turned.filter((frame) => Math.abs(frame.pose.headRy) > 1.1);
    const looking = turned.filter((frame) => Math.abs(frame.pose.headRy) < 0.1);
    expect(glancing.length).toBeGreaterThan(30);
    expect(looking.length).toBeGreaterThan(glancing.length);
  });

  it('turns back to the viewer, slowly, when he has something to say', () => {
    const animator = make();
    animator.setAttention({ x: 400, y: 120 });
    runUntil(animator, (frame) => frame.activity !== 'active' && animator.isFacingPage, 10);
    animator.say('Kijk.');
    const back = runUntil(animator, (frame) => Math.abs(frame.yaw) < 0.01, 10);
    // Unhurried: clearly slower than the brisk turn of a walk.
    expect(back.length * DT).toBeGreaterThan(0.7);
    expect(animator.isFacingPage).toBe(false);
    // When he is done talking he looks at it again.
    runUntil(animator, (frame) => frame.face.expr !== 'talk' && animator.isFacingPage, 10);
  });

  it('faces the viewer again when there is nothing to look at any more', () => {
    const animator = make();
    animator.setAttention({ x: 650, y: 200 });
    runUntil(animator, (frame) => frame.activity !== 'active' && animator.isFacingPage, 10);
    animator.setAttention(null);
    const frames = runUntil(animator, (frame) => frame.activity !== 'active', 10);
    const last = frames[frames.length - 1];
    expect(last.yaw).toBe(0);
    expect(last.pose.headRy).toBeCloseTo(0, 2);
  });

  it('looks at what he knocked on, then back at the viewer', () => {
    const animator = make();
    animator.notify({ count: 1, label: '#test', target: { x: 150, y: 76 } });
    const frames = runUntil(animator, (frame) => frame.events.includes('script-end'), 30);
    const lastKnock = frames.map((frame) => frame.events.includes('knock')).lastIndexOf(true);
    const after = frames.slice(lastKnock);
    expect(after.some((frame) => Math.abs(frame.yaw) > 1.5)).toBe(true);
    const done = runUntil(animator, (frame) => frame.activity !== 'active', 10);
    expect(done[done.length - 1].yaw).toBe(0);
  });

  it('watches a spot for a while on request', () => {
    const animator = make();
    animator.watch({ x: 400, y: 100 }, 2);
    const frames = runUntil(animator, (frame) => frame.events.includes('script-end'), 10);
    expect(Math.max(...frames.map((frame) => Math.abs(frame.yaw)))).toBeGreaterThan(2.5);
    expect(frames.length * DT).toBeGreaterThanOrEqual(2);
  });

  it('calm mode: he changes facing in one step', () => {
    const animator = make();
    animator.setCalm(true);
    animator.setAttention({ x: 400, y: 120 });
    const yaws = new Set(runUntil(animator, (_frame, t) => t > 1).map((frame) => frame.yaw));
    // Facing away at once: nothing in between.
    expect([...yaws]).toEqual([Math.PI]);
    animator.setAttention({ x: 900, y: 120 });
    expect(animator.tick(DT).yaw).toBe(2.3);
    animator.setAttention(null);
    expect(animator.tick(DT).yaw).toBe(0);
  });

  it('does not wander off while he is looking at something with the user', () => {
    const animator = make();
    animator.setWander({
      stage: { width: 800, height: 400 },
      home: { x: 400, y: 300 },
      minSeconds: 2,
      maxSeconds: 3,
    });
    animator.setAttention({ x: 400, y: 120 });
    runUntil(animator, (_frame, t) => t > 15, 20);
    expect(animator.isAway).toBe(false);
  });
});

describe('a buddy that is asked to stay', () => {
  it('does not wander off until it is let go', () => {
    const animator = new EvAnimator({ heightPx: 150, fidgets: false, seed: 9 });
    animator.place({ x: 600, y: 400 });
    animator.setWander({
      stage: { width: 1000, height: 600 },
      home: { x: 600, y: 400 },
      minSeconds: 4,
      maxSeconds: 5,
    });
    animator.setStayPut(true);
    for (let i = 0; i < 60 * 60; i += 1) animator.tick(DT);
    expect(animator.isAway).toBe(false);
    expect(animator.position).toEqual({ x: 600, y: 400 });
    animator.setStayPut(false);
    runUntil(animator, () => animator.isAway, 30);
  });
});
