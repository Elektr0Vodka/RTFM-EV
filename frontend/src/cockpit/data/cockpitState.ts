import type { ChatView } from './chatModel';
import type { JumpPhase } from './jumpPlanner';
import type { NodeFacts } from './nodeFacts';
import type { PacketKind } from './packetKinds';
import type { ScopeView } from './scopeModel';

/**
 * Everything the instruments can show, as one snapshot. The runtime fills it
 * from what the app already holds; an instrument only reads it and draws.
 */

export interface RadioState {
  connected: boolean;
  /** Seconds since the connection was lost; null while connected. */
  lostForS: number | null;
  noiseFloor: number | null;
  rssi: number | null;
  snr: number | null;
  /** Share of the radio's uptime spent sending and receiving, 0..1. */
  txShare: number | null;
  rxShare: number | null;
  batteryV: number | null;
  /** How long the radio itself has been running, in seconds; null when it does not say. */
  upForS: number | null;
}

export type GuardState = 'on' | 'off' | 'unknown';

export interface AlertState {
  /** Spam Guard is in lockdown. */
  lockdown: boolean;
  /** A node watch condition is raised: for which node, and what. */
  watch: { name: string; kind: 'silent' | 'battery' | 'snr' } | null;
  /** A distress call nobody acknowledged yet: from whom. */
  distress: { sender: string } | null;
}

/** A picture of the buddy for the cabin screen (a buddy that has no back view). */
export interface CabinPicture {
  image: CanvasImageSource;
  /** Size of one frame in the image, and the layers to draw, bottom to top. */
  width: number;
  height: number;
  layers: readonly (readonly [number, number])[];
  /** The mouth to draw over it while it talks. */
  mouth: {
    image: CanvasImageSource;
    patchHeight: number;
    patch: number;
    box: readonly number[];
  } | null;
}

export interface CockpitState {
  /** Unix seconds. */
  nowS: number;
  radio: RadioState;
  /** Packets a minute, in all and by kind. */
  rate: { total: number; byKind: Record<PacketKind, number> };
  /** 0..1: how full the tunnel is. */
  intensity: number;
  scope: ScopeView;
  chat: ChatView;
  jump: {
    phase: JumpPhase;
    /** The node the ship is heading for or stopped at, else the last stop; null before the first. */
    facts: NodeFacts | null;
    /** True while `facts` is where the ship is going or is. */
    current: boolean;
  };
  alerts: AlertState;
  /** Whether Spam Guard is switched on; unknown until the app has said. */
  guard: GuardState;
  /** Whether the app could read the node watch state; "all quiet" is only said when it could. */
  watchKnown: boolean;
  cabin: CabinPicture | null;
  /** Reduced motion: nothing on a screen moves by itself. */
  calm: boolean;
}

export const EMPTY_RADIO: Readonly<RadioState> = Object.freeze({
  connected: true,
  lostForS: null,
  noiseFloor: null,
  rssi: null,
  snr: null,
  txShare: null,
  rxShare: null,
  batteryV: null,
  upForS: null,
});
