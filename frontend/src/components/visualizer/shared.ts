import type { TFn } from '../../i18n';
import * as THREE from 'three';
import type { SimulationLinkDatum } from 'd3-force';
import type { SimulationNodeDatum3D } from 'd3-force-3d';
import type { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

import type { NodeType } from '../../utils/visualizerUtils';
import { isDarkTheme } from '../../utils/theme';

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
}

export interface NodeMeshData {
  mesh: THREE.Mesh;
  label: CSS2DObject;
  labelDiv: HTMLDivElement;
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
  const secs = seconds % 60;
  return secs > 0
    ? t('visualizer_time_minutes_seconds_ago', { m: minutes, s: secs })
    : t('visualizer_time_minutes_ago', { m: minutes });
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
