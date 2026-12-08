/** A card's reference to one node: its key, plus the name it had when picked. */
export interface NodeRef {
  public_key: string;
  /** Shown when the key is not known on this install (for example after an import). */
  name_hint: string;
}

const PUBLIC_KEY_RE = /^[0-9a-f]{64}$/;

export function parseNodeRef(v: unknown): NodeRef | null {
  if (!v || typeof v !== 'object') return null;
  const raw = v as Record<string, unknown>;
  if (typeof raw.public_key !== 'string') return null;
  const key = raw.public_key.toLowerCase();
  if (!PUBLIC_KEY_RE.test(key)) return null;
  return { public_key: key, name_hint: typeof raw.name_hint === 'string' ? raw.name_hint : '' };
}

/** The node with this key in a list, keys compared case-insensitively. */
export function findNode<T extends { public_key: string }>(
  nodes: T[] | undefined,
  key: string
): T | undefined {
  const k = key.toLowerCase();
  return nodes?.find((n) => n.public_key.toLowerCase() === k);
}
