import { describe, expect, it } from 'vitest';

import { EvAnimator } from '../buddy/own/evAnimator';
import { EV_CHARACTER_IDS, EV_CHARACTERS } from '../buddy/own/evCharacters';
import { EV_ACTION_NAMES, EV_SEATED_ACTIONS, idlePose, seatedPose } from '../buddy/own/evClips';
import { EV_BODY, type Vec3 } from '../buddy/own/evDims';
import { evPropsOf } from '../buddy/own/evOptions';
import { EV_POSE_KEYS, solveSideArm, type EvPose } from '../buddy/own/evPose';
import { CockpitPilot, PILOT_FORWARD_YAW } from '../cockpit/pilot/cockpitPilot';

const CARRY = { mug: true, item: false };

function run(
  pilot: CockpitPilot,
  seconds: number,
  each?: (frame: ReturnType<CockpitPilot['tick']>) => void
) {
  let frame = pilot.tick(0);
  for (let i = 0; i < seconds * 30; i++) {
    frame = pilot.tick(1 / 30);
    each?.(frame);
  }
  return frame;
}

const pilotOf = (over: Partial<ConstructorParameters<typeof CockpitPilot>[0]> = {}) => {
  const pilot = new CockpitPilot({ carry: CARRY, turnYaw: 0.2, seed: 5, ...over });
  pilot.setHabits(false);
  return pilot;
};

describe('the buddy as a pilot', () => {
  it('sits facing forward, his back to the viewer', () => {
    const frame = run(pilotOf(), 2);
    expect(frame.yaw).toBeCloseTo(PILOT_FORWARD_YAW);
    // Thighs forward, shins down.
    expect(frame.pose.hipA).toBeGreaterThan(1.2);
    expect(frame.pose.kneeA).toBeGreaterThan(1.2);
    expect(frame.pose.hipB).toBeGreaterThan(1.2);
    expect(frame.face.expr).toBe('idle');
  });

  it('looks at an instrument and back', () => {
    const pilot = pilotOf();
    run(pilot, 1);
    pilot.glance('left', 2);
    const looking = run(pilot, 1);
    expect(looking.pose.headRy).toBeGreaterThan(0.45);
    expect(looking.yaw).toBeCloseTo(PILOT_FORWARD_YAW);
    const back = run(pilot, 3);
    expect(Math.abs(back.pose.headRy)).toBeLessThan(0.03);
    pilot.glance('right', 2);
    expect(run(pilot, 1).pose.headRy).toBeLessThan(-0.45);
    pilot.glance('up', 2);
    expect(run(pilot, 1).pose.headRx).toBeLessThan(-0.2);
  });

  it('turns round to the viewer with the message on his screen, then back', () => {
    const pilot = pilotOf();
    run(pilot, 1);
    pilot.turnRound({ expr: 'message', count: 2 }, 4);
    const turned = run(pilot, 2.5);
    expect(turned.yaw).toBeCloseTo(0.2, 1);
    expect(turned.face).toEqual({ expr: 'message', count: 2 });
    expect(pilot.isTurned).toBe(true);
    const back = run(pilot, 5);
    expect(back.yaw).toBeCloseTo(PILOT_FORWARD_YAW);
    expect(back.face.expr).toBe('idle');
    expect(pilot.isTurned).toBe(false);
  });

  it('never swivels faster than the seat can turn', () => {
    const pilot = pilotOf();
    let last = run(pilot, 1).yaw;
    pilot.turnRound({ expr: 'message', count: 1 }, 3);
    run(pilot, 8, (frame) => {
      expect(Math.abs(frame.yaw - last)).toBeLessThanOrEqual(2.4 / 30 + 1e-9);
      last = frame.yaw;
    });
  });

  it('braces: hands on his case, head down, and lets go again', () => {
    const pilot = pilotOf();
    const before = run(pilot, 1);
    pilot.brace();
    const braced = run(pilot, 1);
    expect(pilot.isBracing).toBe(true);
    expect(braced.pose.handFy).toBeGreaterThan(0.8);
    expect(braced.pose.handMy).toBeGreaterThan(0.8);
    expect(braced.pose.handFx).toBeGreaterThan(0.7);
    expect(braced.pose.handMx).toBeLessThan(-0.7);
    expect(braced.pose.headRx).toBeGreaterThan(before.pose.headRx + 0.1);
    expect(braced.pose.mugHide).toBeGreaterThan(0.9);
    expect(braced.face.expr).toBe('startled');
    const after = run(pilot, 3);
    expect(pilot.isBracing).toBe(false);
    expect(after.pose.handFy).toBeLessThan(0.2);
    expect(after.pose.mugHide).toBeLessThan(0.01);
  });

  it('nods off when told the mesh is quiet and wakes for anything', () => {
    const pilot = pilotOf();
    run(pilot, 1);
    pilot.setAsleep(true);
    const asleep = run(pilot, 3);
    expect(pilot.isAsleep).toBe(true);
    expect(asleep.pose.headRx).toBeGreaterThan(0.25);
    expect(asleep.pose.dim).toBeGreaterThan(0.4);
    expect(asleep.face.expr).toBe('asleep');
    expect(asleep.led).toBeLessThan(0.5);
    pilot.turnRound({ expr: 'message', count: 1 }, 2);
    expect(pilot.isAsleep).toBe(false);
    pilot.setAsleep(true);
    // Not while he has something to show.
    expect(pilot.isAsleep).toBe(false);
    run(pilot, 6);
    pilot.setAsleep(true);
    pilot.brace();
    expect(pilot.isAsleep).toBe(false);
  });

  it('calm: he sits still and only his face changes', () => {
    const pilot = pilotOf({ calm: true });
    const first = run(pilot, 1);
    const later = run(pilot, 5);
    for (const key of EV_POSE_KEYS) expect(later.pose[key]).toBe(first.pose[key]);
    pilot.turnRound({ expr: 'message', count: 3 }, 3);
    const turned = pilot.tick(1 / 30);
    // In one step, no swing.
    expect(turned.yaw).toBeCloseTo(0.2);
    expect(turned.face).toEqual({ expr: 'message', count: 3 });
    pilot.brace();
    expect(pilot.isBracing).toBe(false);
    expect(run(pilot, 4).yaw).toBeCloseTo(PILOT_FORWARD_YAW);
  });

  it('his status light is steady', () => {
    const pilot = pilotOf();
    pilot.turnRound({ expr: 'message', count: 9 }, 5);
    const seen = new Set<number>();
    run(pilot, 5, (frame) => seen.add(frame.led));
    expect([...seen]).toEqual([1]);
  });

  it('does small things on his own, and never a pose with a broken number', () => {
    const pilot = new CockpitPilot({ carry: CARRY, seed: 9 });
    let moved = 0;
    let last = 0;
    run(pilot, 240, (frame) => {
      for (const key of EV_POSE_KEYS) expect(Number.isFinite(frame.pose[key])).toBe(true);
      if (Math.abs(frame.pose.headRy - last) > 0.01) moved += 1;
      last = frame.pose.headRy;
    });
    expect(moved).toBeGreaterThan(10);
  });
});

/** The same measure as evClearance.test.ts, for the seated movements. */
const BOXES: { name: string; centre: Vec3; half: Vec3 }[] = [
  { name: 'torso', centre: [0, 0.37, 0], half: [0.37, 0.31, 0.235] },
  {
    name: 'case',
    centre: [0, EV_BODY.neckTopY + EV_BODY.caseH / 2, 0],
    half: [EV_BODY.caseW / 2, EV_BODY.caseH / 2, EV_BODY.caseD / 2],
  },
];
const ALLOWED = 0.05;

function depthInside(point: Vec3, box: { centre: Vec3; half: Vec3 }): number {
  const q = point.map((v, i) => Math.abs(v - box.centre[i]) - box.half[i]);
  const outside = Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0));
  const inside = Math.min(Math.max(q[0], q[1], q[2]), 0);
  return -(outside + inside);
}
const along = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
function worstOf(pose: EvPose): { depth: number; where: string } {
  let worst = { depth: -Infinity, where: '' };
  const arms: [1 | -1, Vec3, number, string][] = [
    [1, [pose.handFx, pose.handFy, pose.handFz], pose.elbowF, 'free arm'],
    [-1, [pose.handMx, pose.handMy, pose.handMz], pose.elbowM, 'mug arm'],
  ];
  for (const [side, target, out, label] of arms) {
    const shoulder: Vec3 = [side * EV_BODY.shoulderX, EV_BODY.shoulderY, 0];
    const arm = solveSideArm(side, target, out);
    const points: [Vec3, string][] = [];
    for (let t = 0.45; t <= 1; t += 0.11) points.push([along(shoulder, arm.elbow, t), 'upper']);
    for (let t = 0; t <= 0.8; t += 0.1) points.push([along(arm.elbow, arm.wrist, t), 'fore']);
    for (const [point, part] of points) {
      for (const box of BOXES) {
        const depth = depthInside(point, box);
        if (depth > worst.depth) worst = { depth, where: `${label} ${part}arm in the ${box.name}` };
      }
    }
  }
  return worst;
}

describe('the seated movements keep arms outside the body and the case', () => {
  for (const id of EV_CHARACTER_IDS) {
    it(`${EV_CHARACTERS[id].name}: sitting, bracing, sleeping, turning`, () => {
      const props = evPropsOf(EV_CHARACTERS[id].options);
      const pilot = new CockpitPilot({ carry: props, seed: 3 });
      const problems: string[] = [];
      const check = (label: string) => (frame: ReturnType<CockpitPilot['tick']>) => {
        const worst = worstOf(frame.pose);
        if (worst.depth > ALLOWED)
          problems.push(`${label}: ${worst.where} by ${worst.depth.toFixed(3)}`);
      };
      run(pilot, 60, check('sitting'));
      pilot.brace();
      run(pilot, 4, check('brace'));
      pilot.setAsleep(true);
      run(pilot, 6, check('asleep'));
      pilot.turnRound({ expr: 'message', count: 1 }, 3);
      run(pilot, 8, check('turn'));
      expect([...new Set(problems)].slice(0, 5)).toEqual([]);
    });
  }
});

describe('nothing changes for a buddy outside the cockpit', () => {
  it('the seated movements are not in the list the buddies pick from', () => {
    for (const name of Object.keys(EV_SEATED_ACTIONS)) {
      expect(EV_ACTION_NAMES as string[]).not.toContain(name);
    }
  });

  it('the animator of a buddy on the page never sits', () => {
    const animator = new EvAnimator({ props: { mug: true }, seed: 4 });
    for (let i = 0; i < 30 * 120; i++) {
      const frame = animator.tick(1 / 30);
      // A seated thigh points forward; a walking one never comes near it.
      expect(frame.pose.hipA).toBeLessThan(1);
      expect(frame.pose.hipB).toBeLessThan(1);
    }
  });

  it('standing still is what it was', () => {
    const pose = idlePose(0, CARRY, 0);
    expect(pose.hipA).toBe(0);
    expect(pose.kneeA).toBe(0);
    expect(pose.rootY).toBe(0);
    // And the seat is its own pose, not a change to it.
    expect(seatedPose(0, CARRY, 0).hipA).toBeGreaterThan(1);
  });
});
