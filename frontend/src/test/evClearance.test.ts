import { describe, expect, it } from 'vitest';
import { EvAnimator } from '../buddy/own/evAnimator';
import { EV_CHARACTER_IDS, EV_CHARACTERS } from '../buddy/own/evCharacters';
import { EV_ACTION_NAMES, EV_ACTIONS, type EvClip } from '../buddy/own/evClips';
import { EV_BODY, type Vec3 } from '../buddy/own/evDims';
import { evPropsOf } from '../buddy/own/evOptions';
import { solveSideArm, type EvPose } from '../buddy/own/evPose';

/**
 * Arms must not pass through the body or the case. This measures the centre
 * line of both arms against the torso box and the case box (torso space, at
 * rest orientation) through every movement of every character.
 */
const BOXES: { name: string; centre: Vec3; half: Vec3 }[] = [
  { name: 'torso', centre: [0, 0.37, 0], half: [0.37, 0.31, 0.235] },
  {
    name: 'case',
    centre: [0, EV_BODY.neckTopY + EV_BODY.caseH / 2, 0],
    half: [EV_BODY.caseW / 2, EV_BODY.caseH / 2, EV_BODY.caseD / 2],
  },
];
/** How deep an arm's centre line may sink into a box: its own thickness, about. */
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

/** The deepest any arm point sits inside a box in this pose, and where. */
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
    // The shoulder sits at the edge of the torso by design, and a hand may
    // rest on the body: leave the first part of the upper arm and the wrist out.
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

describe('the buddy family: arms stay outside the body and the case', () => {
  for (const id of EV_CHARACTER_IDS) {
    it(`${EV_CHARACTERS[id].name}: every movement`, () => {
      const problems: string[] = [];
      for (const name of EV_ACTION_NAMES) {
        const clip: EvClip = EV_ACTIONS[name];
        for (const variant of name === 'tap' ? [1, -1] : name === 'point' ? [1, -1, 0] : [0]) {
          const animator = new EvAnimator({
            props: evPropsOf(EV_CHARACTERS[id].options),
            fidgets: false,
          });
          animator.tick(1 / 30);
          const params =
            name === 'tap'
              ? { side: variant as 1 | -1 }
              : name === 'point'
                ? variant === 0
                  ? { dirX: 0.3, dirY: 0.95 }
                  : { dirX: variant, dirY: 0.2 }
                : {};
          if (!animator.play(name, params)) continue;
          let worst = { depth: -Infinity, where: '', at: 0 };
          for (let t = 0; t < clip.duration + 0.3; t += 1 / 30) {
            const found = worstOf(animator.tick(1 / 30).pose);
            if (found.depth > worst.depth) worst = { ...found, at: t };
          }
          if (worst.depth > ALLOWED) {
            problems.push(
              `${name}${variant ? ` (${variant})` : ''}: ${worst.where}, ${worst.depth.toFixed(3)} deep at ${worst.at.toFixed(2)} s`
            );
          }
        }
      }
      expect(problems).toEqual([]);
    });
  }

  it('walking, standing and sleeping', () => {
    for (const id of EV_CHARACTER_IDS) {
      const animator = new EvAnimator({
        props: evPropsOf(EV_CHARACTERS[id].options),
        fidgets: false,
      });
      animator.walkTo({ x: 600, y: 200 });
      let worst = -Infinity;
      for (let t = 0; t < 6; t += 1 / 30)
        worst = Math.max(worst, worstOf(animator.tick(1 / 30).pose).depth);
      animator.sleep();
      for (let t = 0; t < 4; t += 1 / 30)
        worst = Math.max(worst, worstOf(animator.tick(1 / 30).pose).depth);
      expect(worst).toBeLessThanOrEqual(ALLOWED);
    }
  });
});
