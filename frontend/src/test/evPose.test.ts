import { describe, expect, it } from 'vitest';
import {
  EV_BODY,
  EV_FRAME,
  evFeetPoint,
  evFrameSize,
  evProject,
  evTapOffset,
  type Vec3,
} from '../buddy/own/evDims';
import {
  blendPose,
  clonePose,
  envelope,
  EV_POSE_KEYS,
  EV_REST_POSE,
  maxPoseDelta,
  mixPoses,
  overlayPose,
  smoothstep,
  solveArm,
  wrapAngle,
} from '../buddy/own/evPose';

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('ElektroVodka pose maths', () => {
  it('blends channel by channel and hits both ends exactly', () => {
    const a = clonePose(EV_REST_POSE);
    const b = clonePose(EV_REST_POSE);
    b.headRx = 0.4;
    b.handFx = 1;
    expect(blendPose(a, b, 0)).toEqual(a);
    expect(blendPose(a, b, 1)).toEqual(b);
    const half = blendPose(a, b, 0.5);
    expect(half.headRx).toBeCloseTo(0.2);
    expect(half.handFx).toBeCloseTo((a.handFx + 1) / 2);
    // Channels neither pose moved stay where they were.
    expect(half.torsoRy).toBe(0);
  });

  it('has a rest value for every channel', () => {
    expect(Object.keys(EV_REST_POSE).sort()).toEqual([...EV_POSE_KEYS].sort());
  });

  it('overlays only the channels a clip sets, by weight', () => {
    const base = clonePose(EV_REST_POSE);
    overlayPose(base, { headRz: 1 }, 0.25);
    expect(base.headRz).toBeCloseTo(0.25);
    expect(base.headRx).toBe(0);
    const untouched = clonePose(EV_REST_POSE);
    overlayPose(untouched, { headRz: 1 }, 0);
    expect(untouched).toEqual(EV_REST_POSE);
  });

  it('mixes poses by weight whatever the weights add up to', () => {
    const a = clonePose(EV_REST_POSE);
    const b = clonePose(EV_REST_POSE);
    a.rootY = 0;
    b.rootY = 1;
    expect(
      mixPoses([
        { pose: a, weight: 3 },
        { pose: b, weight: 1 },
      ]).rootY
    ).toBeCloseTo(0.25);
    expect(
      mixPoses([
        { pose: a, weight: 0 },
        { pose: b, weight: 0.2 },
      ]).rootY
    ).toBeCloseTo(1);
    expect(mixPoses([{ pose: b, weight: 0 }])).toEqual(EV_REST_POSE);
  });

  it('gives an action a weight that starts and ends at zero', () => {
    expect(envelope(0, 2, 0.3, 0.4)).toBe(0);
    expect(envelope(2, 2, 0.3, 0.4)).toBe(0);
    expect(envelope(1, 2, 0.3, 0.4)).toBe(1);
    expect(envelope(0.15, 2, 0.3, 0.4)).toBeCloseTo(0.5);
    // No step larger than a frame's worth anywhere along the way.
    let previous = 0;
    for (let t = 0; t <= 2; t += 1 / 60) {
      const w = envelope(t, 2, 0.3, 0.4);
      expect(Math.abs(w - previous)).toBeLessThan(0.1);
      previous = w;
    }
  });

  it('smoothstep and wrapAngle behave at their edges', () => {
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 2)).toBe(1);
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5);
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(Math.PI);
    expect(wrapAngle(-Math.PI * 1.5)).toBeCloseTo(Math.PI / 2);
    expect(wrapAngle(0.3)).toBeCloseTo(0.3);
  });

  it('measures the largest channel change between two poses', () => {
    const a = clonePose(EV_REST_POSE);
    const b = clonePose(EV_REST_POSE);
    b.headRy = 0.3;
    b.hipA = -0.7;
    expect(maxPoseDelta(a, b)).toBeCloseTo(0.7);
  });
});

describe('ElektroVodka arm solver', () => {
  const shoulder: Vec3 = [EV_BODY.shoulderX, EV_BODY.shoulderY, 0];
  const pole: Vec3 = [0.55, -0.75, -0.35];

  it('puts the wrist on a target within reach and keeps both bones their length', () => {
    const target: Vec3 = [0.5, 0.1, 0.1];
    const arm = solveArm(shoulder, target, pole);
    expect(arm.stretch).toBe(1);
    expect(dist(arm.wrist, target)).toBeLessThan(1e-6);
    expect(dist(shoulder, arm.elbow)).toBeCloseTo(EV_BODY.upperArm, 5);
    expect(dist(arm.elbow, arm.wrist)).toBeCloseTo(EV_BODY.lowerArm, 5);
  });

  it('stretches for a target just out of reach and still gets there', () => {
    const target: Vec3 = [shoulder[0], shoulder[1], 0.7];
    const arm = solveArm(shoulder, target, pole);
    expect(arm.stretch).toBeGreaterThan(1);
    expect(arm.stretch).toBeLessThanOrEqual(EV_BODY.maxStretch);
    expect(dist(arm.wrist, target)).toBeLessThan(1e-3);
    expect(dist(shoulder, arm.elbow)).toBeCloseTo(EV_BODY.upperArm * arm.stretch, 5);
  });

  it('stops short, on the line to the target, when it is far out of reach', () => {
    const target: Vec3 = [shoulder[0] + 3, shoulder[1], 0];
    const arm = solveArm(shoulder, target, pole);
    expect(arm.stretch).toBe(EV_BODY.maxStretch);
    const reach = (EV_BODY.upperArm + EV_BODY.lowerArm) * EV_BODY.maxStretch;
    expect(dist(shoulder, arm.wrist)).toBeCloseTo(reach, 3);
    expect(arm.wrist[1]).toBeCloseTo(shoulder[1]);
    expect(arm.wrist[2]).toBeCloseTo(0);
  });

  it('bends the elbow toward the pole side', () => {
    const arm = solveArm(shoulder, [0.5, 0.0, 0.04], pole);
    // Hanging arm: elbow behind and outside the straight line.
    expect(arm.elbow[2]).toBeLessThan(0.04);
  });

  it('does not blow up when the target is the shoulder itself', () => {
    const arm = solveArm(shoulder, shoulder, pole);
    for (const value of [...arm.elbow, ...arm.wrist]) expect(Number.isFinite(value)).toBe(true);
  });
});

describe('ElektroVodka frame and camera', () => {
  it('stands about his nominal height tall in the picture', () => {
    for (const heightPx of [110, 160, 320]) {
      const frame = evFrameSize(heightPx);
      const feet = evProject([0, 0, 0], frame);
      const top = evProject([0, EV_BODY.height, 0], frame);
      expect(Math.abs(feet.y - top.y - heightPx) / heightPx).toBeLessThan(0.06);
      expect(feet.x).toBeCloseTo(frame.width / 2);
      // Feet near the bottom, with room below for the shadow.
      expect(feet.y / frame.height).toBeGreaterThan(0.8);
      expect(feet.y / frame.height).toBeLessThan(0.95);
    }
  });

  it('keeps the whole character inside the frame', () => {
    const frame = evFrameSize(160);
    const antennaTop = evProject([0.5, EV_BODY.height + 0.7, 0], frame);
    const hand = evProject([EV_BODY.shoulderX + 0.8, 1.2, 0.3], frame);
    expect(antennaTop.y).toBeGreaterThan(0);
    expect(hand.x).toBeLessThan(frame.width);
    expect(evFeetPoint(160).y).toBeLessThan(frame.height);
  });

  it('knocks on his free side to the right of his feet and across to the left', () => {
    const right = evTapOffset(160, 1);
    const left = evTapOffset(160, -1);
    expect(right.x).toBeGreaterThan(10);
    expect(left.x).toBeLessThan(-10);
    // Both at about chest height, above the feet.
    expect(right.y).toBeLessThan(-40);
    expect(left.y).toBeLessThan(-40);
  });

  it('scales the frame with his height', () => {
    expect(evFrameSize(200)).toEqual({
      width: Math.round(200 * EV_FRAME.widthPerHeight),
      height: Math.round(200 * EV_FRAME.heightPerHeight),
    });
  });
});
