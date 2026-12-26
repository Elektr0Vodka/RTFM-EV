/**
 * The ship's jumps. Every so often it heads for a node that was heard lately,
 * drops out of warp there, stays a moment while a screen shows what is stored
 * about that node, and jumps on. This only picks from data the app already
 * has; nothing is asked of the mesh.
 *
 * A state machine stepped by hand (no clock, no randomness of its own), so the
 * scene, a screenshot script and the tests run the same code.
 */

export type JumpPhase = 'cruise' | 'approach' | 'drop' | 'hold' | 'spool';

export interface JumpTarget {
  key: string;
  /** Unix seconds the node was last heard. */
  lastSeen: number;
}

export interface JumpTimes {
  /** Cruise between two jumps: picked at random between these. */
  cruiseMinS: number;
  cruiseMaxS: number;
  approachS: number;
  dropS: number;
  holdS: number;
  spoolS: number;
}

export const DEFAULT_JUMP_TIMES: Readonly<JumpTimes> = Object.freeze({
  cruiseMinS: 45,
  cruiseMaxS: 80,
  approachS: 5,
  dropS: 2.4,
  holdS: 11,
  spoolS: 3.2,
});

export interface JumpState {
  phase: JumpPhase;
  /** 0..1 through the phase. */
  progress: number;
  /** The node the ship is heading for or stopped at; null while cruising. */
  target: string | null;
  /** Flight speed, 0 (stopped) to about 1.5 (the surge before a drop). */
  speed: number;
  /** 0..1: how much of the destination is in view (the beacon outside the window). */
  arrival: number;
  /** True in the one step a phase starts. */
  entered: boolean;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/** Nodes visited last are skipped while there are others to go to. */
const REMEMBER = 4;

export class JumpPlanner {
  private readonly random: () => number;
  private readonly times: JumpTimes;
  private phase: JumpPhase = 'cruise';
  private elapsed = 0;
  private length: number;
  private target: string | null = null;
  private visited: string[] = [];
  private entered = true;
  private halted = false;

  constructor(options: { seed?: number; times?: Partial<JumpTimes>; firstCruiseS?: number } = {}) {
    this.random = mulberry32(options.seed ?? 0x434f434b);
    this.times = { ...DEFAULT_JUMP_TIMES, ...options.times };
    this.length = options.firstCruiseS ?? this.cruiseLength();
  }

  private cruiseLength(): number {
    const { cruiseMinS, cruiseMaxS } = this.times;
    return cruiseMinS + this.random() * Math.max(0, cruiseMaxS - cruiseMinS);
  }

  /**
   * Engines stopped (the radio is gone): the ship drifts and no jump starts. A
   * jump in flight is dropped; on release it cruises again.
   */
  setHalted(halted: boolean): void {
    if (halted === this.halted) return;
    this.halted = halted;
    this.enter('cruise');
    this.target = null;
  }

  /** Go to a node at the next step, whatever the cruise clock says (review screenshots). */
  jumpNow(): void {
    if (this.phase === 'cruise') this.elapsed = this.length;
  }

  private enter(phase: JumpPhase): void {
    this.phase = phase;
    this.elapsed = 0;
    this.entered = true;
    const t = this.times;
    this.length =
      phase === 'cruise'
        ? this.cruiseLength()
        : phase === 'approach'
          ? t.approachS
          : phase === 'drop'
            ? t.dropS
            : phase === 'hold'
              ? t.holdS
              : t.spoolS;
  }

  /** The next node: one heard lately, not one of the last few stops, newer ones more likely. */
  private pick(candidates: readonly JumpTarget[]): string | null {
    if (candidates.length === 0) return null;
    const unseen = candidates.filter((c) => !this.visited.includes(c.key));
    const pool =
      unseen.length > 0
        ? unseen
        : candidates.filter((c) => c.key !== this.visited[this.visited.length - 1]);
    const from = pool.length > 0 ? pool : candidates;
    const ordered = [...from].sort((a, b) => b.lastSeen - a.lastSeen || a.key.localeCompare(b.key));
    // Weights fall off by rank: the newest is most likely, none is ruled out.
    const weights = ordered.map((_, i) => 1 / (1 + i * 0.6));
    let roll = this.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < ordered.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return ordered[i].key;
    }
    return ordered[ordered.length - 1].key;
  }

  step(dt: number, candidates: readonly JumpTarget[]): JumpState {
    if (!this.halted) this.elapsed += Math.max(0, dt);

    if (!this.halted && this.elapsed >= this.length) {
      switch (this.phase) {
        case 'cruise': {
          const next = this.pick(candidates);
          if (next === null) {
            // Nothing to go to: keep cruising and look again later.
            this.enter('cruise');
          } else {
            this.target = next;
            this.enter('approach');
          }
          break;
        }
        case 'approach':
          this.enter('drop');
          break;
        case 'drop':
          this.enter('hold');
          break;
        case 'hold':
          this.enter('spool');
          break;
        case 'spool':
          if (this.target) {
            this.visited.push(this.target);
            if (this.visited.length > REMEMBER) this.visited.shift();
          }
          this.target = null;
          this.enter('cruise');
          break;
      }
    }

    const progress = this.length > 0 ? Math.min(1, this.elapsed / this.length) : 1;
    let speed = 1;
    let arrival = 0;
    switch (this.phase) {
      case 'cruise':
        break;
      case 'approach':
        speed = 1 + 0.5 * smooth(progress);
        break;
      case 'drop':
        speed = 1.5 * (1 - smooth(progress));
        arrival = smooth(progress);
        break;
      case 'hold':
        speed = 0;
        arrival = 1;
        break;
      case 'spool':
        speed = smooth(progress);
        arrival = 1 - smooth(progress * 1.6);
        break;
    }
    if (this.halted) speed = 0;
    const entered = this.entered;
    this.entered = false;
    return {
      phase: this.phase,
      progress,
      target: this.target,
      speed,
      arrival,
      entered,
    };
  }
}
