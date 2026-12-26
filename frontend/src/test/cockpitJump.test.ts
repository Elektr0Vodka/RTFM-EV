import { describe, expect, it } from 'vitest';

import { JumpPlanner, type JumpPhase, type JumpTarget } from '../cockpit/data/jumpPlanner';

const TIMES = { cruiseMinS: 10, cruiseMaxS: 10, approachS: 4, dropS: 2, holdS: 6, spoolS: 3 };
const NODES: JumpTarget[] = [
  { key: 'aa', lastSeen: 300 },
  { key: 'bb', lastSeen: 200 },
  { key: 'cc', lastSeen: 100 },
];

/** Step in tenths of a second and note each phase as it starts. */
function fly(planner: JumpPlanner, seconds: number, nodes: readonly JumpTarget[] = NODES) {
  const phases: { phase: JumpPhase; target: string | null; at: number }[] = [];
  let state = planner.step(0, nodes);
  for (let i = 1; i <= seconds * 10; i++) {
    state = planner.step(0.1, nodes);
    if (state.entered) phases.push({ phase: state.phase, target: state.target, at: i / 10 });
  }
  return { phases, state };
}

describe('jump planner', () => {
  it('cruises, heads for a node, drops out, holds and jumps on', () => {
    const planner = new JumpPlanner({ seed: 1, times: TIMES });
    const { phases } = fly(planner, 26);
    expect(phases.map((p) => p.phase)).toEqual(['approach', 'drop', 'hold', 'spool', 'cruise']);
    const at = (phase: JumpPhase) => phases.find((p) => p.phase === phase)!.at;
    expect(at('approach')).toBeCloseTo(10, 0);
    expect(at('drop')).toBeCloseTo(14, 0);
    expect(at('hold')).toBeCloseTo(16, 0);
    expect(at('spool')).toBeCloseTo(22, 0);
    expect(at('cruise')).toBeCloseTo(25, 0);
  });

  it('keeps one target from the approach until it jumps on', () => {
    const planner = new JumpPlanner({ seed: 7, times: TIMES });
    const { phases } = fly(planner, 26);
    const target = phases[0].target;
    expect(target).not.toBeNull();
    expect(phases.slice(0, 4).every((p) => p.target === target)).toBe(true);
    expect(phases[4].target).toBeNull();
  });

  it('stops for the hold and surges before the drop', () => {
    const planner = new JumpPlanner({ seed: 1, times: TIMES });
    planner.step(0, NODES);
    const last = (list: number[]) => list[list.length - 1];
    const speeds: Partial<Record<JumpPhase, number[]>> = {};
    const arrivals: Partial<Record<JumpPhase, number[]>> = {};
    for (let i = 0; i < 260; i++) {
      const state = planner.step(0.1, NODES);
      (speeds[state.phase] ??= []).push(state.speed);
      (arrivals[state.phase] ??= []).push(state.arrival);
    }
    expect(speeds.cruise!.every((s) => s === 1)).toBe(true);
    expect(Math.max(...speeds.approach!)).toBeGreaterThan(1.3);
    expect(speeds.hold!.every((s) => s === 0)).toBe(true);
    expect(last(speeds.drop!)).toBeLessThan(0.1);
    expect(last(speeds.spool!)).toBeGreaterThan(0.9);
    // The destination comes into view during the drop and is there for the hold.
    expect(arrivals.approach!.every((a) => a === 0)).toBe(true);
    expect(arrivals.hold!.every((a) => a === 1)).toBe(true);
    expect(last(arrivals.spool!)).toBe(0);
  });

  it('speed never jumps between two steps', () => {
    const planner = new JumpPlanner({ seed: 3, times: TIMES });
    let last = planner.step(0, NODES).speed;
    for (let i = 0; i < 600; i++) {
      const { speed } = planner.step(1 / 30, NODES);
      expect(Math.abs(speed - last)).toBeLessThan(0.08);
      last = speed;
    }
  });

  it('with no node heard it just keeps cruising', () => {
    const planner = new JumpPlanner({ seed: 1, times: TIMES });
    const { phases, state } = fly(planner, 60, []);
    expect(phases.every((p) => p.phase === 'cruise')).toBe(true);
    expect(state.target).toBeNull();
    expect(state.speed).toBe(1);
  });

  it('does not go back to the node it just left while there are others', () => {
    const planner = new JumpPlanner({ seed: 11, times: TIMES });
    const { phases } = fly(planner, 25 * 12);
    const stops = phases.filter((p) => p.phase === 'approach').map((p) => p.target);
    expect(stops.length).toBeGreaterThanOrEqual(10);
    for (let i = 1; i < stops.length; i++) expect(stops[i]).not.toBe(stops[i - 1]);
    // Every node gets a visit.
    expect(new Set(stops).size).toBe(3);
  });

  it('visits the only node again when there is just one', () => {
    const planner = new JumpPlanner({ seed: 1, times: TIMES });
    const { phases } = fly(planner, 60, [{ key: 'solo', lastSeen: 1 }]);
    const stops = phases.filter((p) => p.phase === 'approach').map((p) => p.target);
    expect(stops).toEqual(['solo', 'solo']);
  });

  it('is the same flight for the same seed', () => {
    const run = () =>
      fly(new JumpPlanner({ seed: 42, times: TIMES }), 120)
        .phases.filter((p) => p.phase === 'approach')
        .map((p) => p.target);
    expect(run()).toEqual(run());
  });

  it('engines stopped: no speed, no jump, and it cruises again afterwards', () => {
    const planner = new JumpPlanner({ seed: 1, times: TIMES });
    fly(planner, 12);
    planner.setHalted(true);
    const halted = fly(planner, 60);
    expect(halted.state.speed).toBe(0);
    expect(halted.state.target).toBeNull();
    expect(halted.phases.filter((p) => p.phase !== 'cruise')).toEqual([]);
    planner.setHalted(false);
    const again = fly(planner, 12);
    expect(again.phases.map((p) => p.phase)).toContain('approach');
  });

  it('can be told to jump now', () => {
    const planner = new JumpPlanner({
      seed: 1,
      times: { ...TIMES, cruiseMinS: 500, cruiseMaxS: 500 },
    });
    planner.step(0, NODES);
    planner.jumpNow();
    expect(planner.step(0.1, NODES).phase).toBe('approach');
  });
});
