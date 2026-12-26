import type { PacketKind } from './packetKinds';

/**
 * From packets to streaks. Every packet heard is one streak, until more arrive
 * than the scene should draw: then streaks are sampled (a cap per second) and
 * the rate shows as `intensity` instead, a number that can only move slowly.
 * A flood so reads as a tunnel that fills up, never as a flash.
 */

export interface WarpPacket {
  kind: PacketKind;
  /** 0..1, from how well it was heard. */
  brightness: number;
}

export interface WarpSamplerOptions {
  /** Streaks spawned per second at most. */
  maxPerSecond: number;
  /** Packets waiting for a free slot at most; the rest only count toward the rate. */
  maxQueued?: number;
  /** Seconds over which the rate is averaged. */
  rateWindowS?: number;
  /** Packets a second at which intensity reaches about two thirds. */
  rateForFullS?: number;
  /** Largest change of intensity per second. */
  maxSlewPerS?: number;
}

export interface WarpStep {
  /** Streaks to start now. */
  spawn: WarpPacket[];
  /** Smoothed packets a second. */
  rate: number;
  /** 0..1: how full the tunnel is. Changes by at most `maxSlewPerS` a second. */
  intensity: number;
}

export class WarpSampler {
  private readonly maxPerSecond: number;
  private readonly maxQueued: number;
  private readonly rateWindowS: number;
  private readonly rateForFullS: number;
  private readonly maxSlewPerS: number;

  private queue: WarpPacket[] = [];
  private tokens: number;
  private level = 0;
  private intensity = 0;
  private lastS: number | null = null;
  /** Packets seen since the last step that never got a streak. */
  private dropped = 0;

  constructor(options: WarpSamplerOptions) {
    this.maxPerSecond = Math.max(1, options.maxPerSecond);
    this.maxQueued = options.maxQueued ?? Math.ceil(this.maxPerSecond / 2);
    this.rateWindowS = options.rateWindowS ?? 4;
    this.rateForFullS = options.rateForFullS ?? 3;
    this.maxSlewPerS = options.maxSlewPerS ?? 0.3;
    // A short burst after a quiet spell is drawn whole.
    this.tokens = Math.min(this.maxPerSecond, 6);
  }

  /** A packet was heard. */
  push(packet: WarpPacket): void {
    this.level += 1;
    if (this.queue.length < this.maxQueued) this.queue.push(packet);
    else this.dropped += 1;
  }

  /** How many packets were sampled away so far. */
  get sampledAway(): number {
    return this.dropped;
  }

  step(nowS: number): WarpStep {
    const dt = this.lastS === null ? 0 : Math.max(0, Math.min(1, nowS - this.lastS));
    this.lastS = nowS;

    this.tokens = Math.min(Math.min(this.maxPerSecond, 6), this.tokens + this.maxPerSecond * dt);
    const spawn: WarpPacket[] = [];
    while (this.queue.length > 0 && this.tokens >= 1) {
      spawn.push(this.queue.shift() as WarpPacket);
      this.tokens -= 1;
    }

    // A leaky count: each packet adds one, the whole drains over the window.
    this.level *= Math.exp(-dt / this.rateWindowS);
    const rate = this.level / this.rateWindowS;
    const want = 1 - Math.exp(-rate / this.rateForFullS);
    const maxStep = this.maxSlewPerS * dt;
    const delta = want - this.intensity;
    this.intensity += Math.max(-maxStep, Math.min(maxStep, delta));
    return { spawn, rate, intensity: this.intensity };
  }
}
