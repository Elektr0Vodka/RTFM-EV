// The types of engine.js: what controller.ts and the snowman editor use of it.

export type PartType = 'hat' | 'nose' | 'scarf' | 'arm' | 'glasses' | 'antenna';
/** How many kinds of each part there are. */
export const SNOW_PARTS: Record<PartType, number>;
/** The parts no present holds ('type:variant'), by the rare visitor that has them. */
export const SNOW_RARE: Record<'gold' | 'ufo', string>;
export const SNOW_STEPS: Record<
  'intensity' | 'buildup' | 'frost' | 'pace',
  Record<string, unknown>
>;

/** A part on the snowman: kind, variant, offset from his middle, height, turn in degrees. */
export interface SnowmanPart {
  t: PartType;
  v: number;
  dx: number;
  up: number;
  rot?: number;
}

export interface SnowExcuses {
  generic: string[];
  swear: string[];
  parts: Record<string, string[]>;
}

export type SnowPair = [string, string];
export type SnowLines = Record<string, string | string[] | SnowPair[]>;

export interface SnowfallOptions {
  zIndex?: number;
  parent?: HTMLElement;
  reduced?: boolean;
  floor?: number;
  pileRoom?: number;
  maxPile?: number;
  density?: number;
  intensity?: string;
  buildup?: string;
  frost?: string;
  pace?: string;
  lines?: SnowLines;
  excuses?: () => SnowExcuses;
  talk?: boolean;
  swearing?: boolean;
  sound?: boolean;
  gentle?: boolean;
  shovel?: boolean;
  design?: SnowmanPart[] | null;
  unlocked?: string[];
  dry?: number;
  waiting?: number;
  onShovel?: () => void;
  onDesign?: (design: SnowmanPart[]) => void;
  onSanta?: (dry: number) => void;
  onPresent?: (count: number) => void;
  onUnlock?: (type: PartType, variant: number, fresh: boolean, left: number) => void;
  onRare?: (kind: 'gold' | 'ufo', type: PartType, variant: number, fresh: boolean) => void;
  onIntro?: () => void;
  onSeen?: (kind: 'who' | 'line', id: string) => void;
  onFeed?: () => void;
  onDestroyed?: () => void;
  onPasserHit?: (kind: string) => void;
  onThrow?: () => void;
  onCombo?: (hits: number) => void;
  onHunt?: (running: boolean) => void;
  onHuntEnd?: (score: number, over: boolean) => void;
}

export interface SnowfallStats {
  fall: boolean;
  pile: boolean;
  floor: number;
  running: boolean;
  width: number;
  height: number;
  flakes: number;
  pileMax: number;
  pileMean: number;
  quality: number;
  workMs: number;
  [key: string]: unknown;
}

export interface Snowfall {
  canvas: HTMLCanvasElement;
  start(what?: { fall?: boolean; pile?: boolean }): Snowfall;
  stop(): Snowfall;
  setFall(on: boolean): boolean;
  setPile(on: boolean): boolean;
  setIntensity(step: string): string;
  setBuildup(step: string): string;
  setFrost(step: string): string;
  setPace(step: string): string;
  setFloor(px: number, room?: number): number;
  setLines(lines: SnowLines): void;
  setPalette(): unknown;
  setTool(tool: 'blower' | 'ball' | null): string | null;
  setSound(on: boolean): boolean;
  setTalk(on: boolean): boolean;
  setSwearing(on: boolean): boolean;
  setGentle(on: boolean): boolean;
  setSnowman(on: boolean): boolean;
  setRunner(on: boolean): boolean;
  welcome(): boolean;
  arriveLate(): boolean;
  announce(text: string): boolean;
  startHunt(seconds?: number): boolean;
  stopHunt(): boolean;
  addFound(keys: string[]): string[];
  found(): string[];
  design(): SnowmanPart[];
  setDesign(next: SnowmanPart[]): boolean;
  defaultDesign(): SnowmanPart[];
  nudge(part: SnowmanPart, dx: number, up: number, turn?: number): SnowmanPart;
  preview(canvas: HTMLCanvasElement, parts: SnowmanPart[], mark?: SnowmanPart | null): void;
  previewPick(canvas: HTMLCanvasElement, x: number, y: number, parts: SnowmanPart[]): number;
  previewPlace(
    canvas: HTMLCanvasElement,
    x: number,
    y: number,
    part: SnowmanPart
  ): SnowmanPart | null;
  previewPart(canvas: HTMLCanvasElement, type: PartType, variant: number): void;
  throwBall(x: number, y: number): boolean;
  /** For checks: send a passer-by, or Santa, at once. */
  runNow(kind?: string): boolean;
  santaNow(): boolean;
  present(): { x: number; y: number; landed: boolean; count: number } | null;
  snowman(): {
    x: number;
    ground: number;
    height: number;
    hp: number;
    says: string | null;
    [key: string]: unknown;
  } | null;
  /** For checks: advance and draw without the animation loop. */
  step(seconds?: number): SnowfallStats;
  stats(): SnowfallStats;
}

export function createSnowfall(options?: SnowfallOptions): Snowfall;
