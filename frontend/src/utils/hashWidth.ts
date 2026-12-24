/**
 * Path hash width (bytes per hop) of a node compared with our own radio's.
 * A null width means unknown, and unknown never warns.
 */
import type { RadioConfig } from '../types';

/** Our radio's bytes per hop; null when the firmware does not report it. */
export function ownHashBytes(config: RadioConfig | null): number | null {
  if (!config?.path_hash_mode_supported) return null;
  const mode = config.path_hash_mode;
  return mode >= 0 && mode <= 2 ? mode + 1 : null;
}

export function isNarrowerHash(nodeBytes: number | null, ownBytes: number | null): boolean {
  return nodeBytes !== null && ownBytes !== null && nodeBytes < ownBytes;
}

/** Widest hop seen on a node's advert paths; null when no advert carried a hop. */
export function advertPathHashBytes(paths: { path: string; path_len: number }[]): number | null {
  let widest: number | null = null;
  for (const { path, path_len } of paths) {
    const bytes = path_len > 0 ? Math.floor(path.length / path_len / 2) : 0;
    if (bytes > 0 && (widest === null || bytes > widest)) widest = bytes;
  }
  return widest;
}
