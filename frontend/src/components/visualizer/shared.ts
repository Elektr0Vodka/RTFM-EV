import type { TFn } from '../../i18n';
import * as THREE from 'three';
import type { SimulationLinkDatum } from 'd3-force';
import type { SimulationNodeDatum3D } from 'd3-force-3d';

import type { NodeType } from '../../utils/visualizerUtils';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { isDarkTheme } from '../../utils/theme';
import type { AgeStep } from './storedMesh';

export interface GraphNode extends SimulationNodeDatum3D {
  id: string;
  name: string | null;
  type: NodeType;
  isAmbiguous: boolean;
  lastActivity: number;
  lastActivityReason?: string;
  lastSeen?: number | null;
  probableIdentity?: string | null;
  ambiguousNames?: string[];
}

export interface GraphLink extends SimulationLinkDatum<GraphNode> {
  source: string | GraphNode;
  target: string | GraphNode;
  lastActivity: number;
  hasDirectObservation: boolean;
  hasHiddenIntermediate: boolean;
  hiddenHopLabels: string[];
  /** How many packets used it. */
  count: number;
  /** An end of it may be another node than the one it is drawn to. */
  isGuess: boolean;
  /** Of a stored mesh only: how much used (0 to 3) and how long ago. `quiet`: played back,
   *  and not used at the moment that is shown, so there is no line. */
  stored: { widthStep: number; ageStep: AgeStep; quiet: boolean } | null;
}

/** Line width in pixels per `widthStep`. */
export const LINK_WIDTHS = [1, 1.75, 3, 4.5] as const;

interface LinkShade {
  token: 'foreground' | 'muted-foreground';
  /** Of that colour; the rest is background. */
  share: number;
}

/** Of a stored link, per `ageStep`. Shades of one colour, so no palette has to tell them apart. */
export const AGE_SHADES: readonly LinkShade[] = [
  { token: 'foreground', share: 0.9 },
  { token: 'foreground', share: 0.68 },
  { token: 'foreground', share: 0.5 },
];
/** Of a link in Live, and of one that is a guess. */
export const LIVE_SHADES: readonly [LinkShade, LinkShade] = [
  { token: 'muted-foreground', share: 0.45 },
  { token: 'muted-foreground', share: 0.85 },
];

export const shadeCss = ({ token, share }: LinkShade) =>
  `color-mix(in srgb, hsl(var(--${token})) ${share * 100}%, hsl(var(--background)))`;

/** The same mix for three.js, which has no color-mix. */
export function shadeColor({ token, share }: LinkShade, colors: SceneColors): THREE.Color {
  const own = { r: 0, g: 0, b: 0 };
  const back = { r: 0, g: 0, b: 0 };
  new THREE.Color(token === 'foreground' ? colors.text : colors.muted).getRGB(
    own,
    THREE.SRGBColorSpace
  );
  new THREE.Color(colors.background).getRGB(back, THREE.SRGBColorSpace);
  const mix = (a: number, b: number) => a * share + b * (1 - share);
  return new THREE.Color().setRGB(
    mix(own.r, back.r),
    mix(own.g, back.g),
    mix(own.b, back.b),
    THREE.SRGBColorSpace
  );
}

export interface NodeMeshData {
  mesh: THREE.Mesh;
  /** Of the ball itself, before it is made larger to stay visible from afar. */
  radius: number;
}

const NODE_COLORS = {
  self: 0x22c55e,
  repeater: 0x3b82f6,
  ambiguous: 0x9ca3af,
} as const;

/** The parts of the picture that have to be read against the page of the theme. */
export interface SceneColors {
  background: string;
  /** Labels, and the nodes that are neither a repeater nor a guess. */
  text: string;
  /** Lines, and the labels of guessed nodes. */
  muted: string;
  /** The node pointed at or tapped, its links, and links lit by a packet. */
  active: string;
  neighbor: string;
}

export function readSceneColors(): SceneColors {
  const style = getComputedStyle(document.documentElement);
  // The tokens are HSL triplets without commas, which three.js does not read.
  const token = (name: string) =>
    `hsl(${style.getPropertyValue(name).trim().split(/\s+/).join(', ')})`;
  const dark = isDarkTheme();
  return {
    background: token('--background'),
    text: token('--foreground'),
    muted: token('--muted-foreground'),
    active: dark ? '#ffd700' : '#b45309',
    neighbor: dark ? '#fff0b3' : '#d97706',
  };
}

export const NODE_LEGEND_ITEMS = [
  { color: '#22c55e', label: 'You', size: 14 },
  { color: '#3b82f6', label: 'Repeater', size: 10 },
  { color: 'hsl(var(--foreground))', label: 'Node', size: 10 },
  { color: '#9ca3af', label: 'Ambiguous', size: 10 },
] as const;

export function getBaseNodeColor(
  node: Pick<GraphNode, 'type' | 'isAmbiguous'>,
  colors: SceneColors
): number | string {
  if (node.type === 'self') return NODE_COLORS.self;
  if (node.type === 'repeater') return NODE_COLORS.repeater;
  return node.isAmbiguous ? NODE_COLORS.ambiguous : colors.text;
}

export function growFloat32Buffer(current: Float32Array, requiredLength: number): Float32Array {
  let nextLength = Math.max(12, current.length);
  while (nextLength < requiredLength) {
    nextLength *= 2;
  }
  return new Float32Array(nextLength);
}

export function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function formatRelativeTime(t: TFn, timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 5) return t('visualizer_time_just_now');
  if (seconds < 60) return t('visualizer_time_seconds_ago', { s: seconds });
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 48 * 60) return t('visualizer_time_days_ago', { d: Math.floor(minutes / 1440) });
  if (minutes >= 60) return t('visualizer_time_hours_ago', { h: Math.floor(minutes / 60) });
  const secs = seconds % 60;
  return secs > 0
    ? t('visualizer_time_minutes_seconds_ago', { m: minutes, s: secs })
    : t('visualizer_time_minutes_ago', { m: minutes });
}

/** "14:32", with the day in front when that was not today. */
export function formatSince(ms: number, seconds = false): string {
  const today = new Date(ms).toDateString() === new Date().toDateString();
  return formatDateTime(ms, {
    ...(today ? {} : { month: 'short', day: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
  });
}

export function getSceneNodeLabel(node: Pick<GraphNode, 'id' | 'name' | 'type' | 'isAmbiguous'>) {
  const baseLabel = node.name || (node.type === 'self' ? 'Me' : node.id.slice(0, 8));
  return node.isAmbiguous ? `${baseLabel} (?)` : baseLabel;
}

export function normalizePacketTimestampMs(timestamp: number | null | undefined): number {
  if (!Number.isFinite(timestamp) || !timestamp || timestamp <= 0) {
    return Date.now();
  }
  const ts = Number(timestamp);
  return ts > 1_000_000_000_000 ? ts : ts * 1000;
}
