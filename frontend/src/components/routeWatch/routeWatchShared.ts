/**
 * Route watch: helpers shared by the panel, the editor and the "Watch this
 * route" entry points. Passive: defining and checking a route never transmit.
 */
import type { TFn } from '../../i18n';
import type {
  Contact,
  RouteWatch,
  RouteWatchDay,
  RouteWatchInput,
  RouteWatchQuality,
  RouteWatchState,
} from '../../types';

/** The server's defaults (app/route_watch.py), used for a new route. */
export const ROUTE_WATCH_DEFAULTS: RouteWatchInput = {
  name: '',
  nodes: ['', ''],
  match_width: 2,
  window_hours: 6,
  threshold: 5,
  clear_threshold: 15,
  max_hop_span: 8,
  max_path_length: null,
  reversible: true,
  enabled: true,
};

/** Days in the strip (the server keeps 90). */
export const STRIP_DAYS = 30;

const REPEATER = 2;
const ROOM = 3;

export function isRelay(contact: Contact): boolean {
  return contact.type === REPEATER || contact.type === ROOM;
}

/** Lowercase hex of whole bytes (1 to 32), or null. Mirrors normalize_node on the server. */
export function normalizeNode(text: string): string | null {
  const value = text.trim().toLowerCase();
  if (!value || value.length % 2 !== 0 || value.length > 64 || !/^[0-9a-f]+$/.test(value)) {
    return null;
  }
  return value;
}

/**
 * Route nodes from a received path: a hop that resolved to one known relay
 * becomes its full key, any other hop stays the prefix. The match width is the
 * path's hash width, at most the default (a 1-byte path can only be matched
 * at 1 byte).
 */
export function routeFromPath(
  hops: { prefix: string; matches: Contact[] }[]
): Pick<RouteWatchInput, 'nodes' | 'match_width'> | null {
  if (hops.length < 2) return null;
  const nodes = hops.map((hop) =>
    hop.matches.length === 1 ? hop.matches[0].public_key.toLowerCase() : hop.prefix.toLowerCase()
  );
  const width = Math.min(...hops.map((hop) => Math.max(1, Math.floor(hop.prefix.length / 2))));
  return { nodes, match_width: Math.min(width, ROUTE_WATCH_DEFAULTS.match_width) };
}

export function stateLabel(state: RouteWatchState, t: TFn): string {
  if (state === 'healthy') return t('route_watch_state_healthy');
  if (state === 'unhealthy') return t('route_watch_state_unhealthy');
  return t('route_watch_state_no_coverage');
}

export function qualityLabel(quality: RouteWatchQuality, t: TFn): string {
  if (quality === 'clear') return t('route_watch_quality_clear');
  if (quality === 'marginal') return t('route_watch_quality_marginal');
  if (quality === 'failing') return t('route_watch_quality_failing');
  return t('route_watch_quality_unknown');
}

/** Traffic-light colour class for a state and quality. */
export function lightClass(
  state: RouteWatchState | null | undefined,
  quality: RouteWatchQuality | null | undefined
): string {
  if (state === 'healthy') return quality === 'clear' ? 'bg-success' : 'bg-warning';
  if (state === 'unhealthy') return 'bg-destructive';
  if (state === 'no_coverage') return 'bg-muted-foreground/60';
  return 'bg-muted';
}

/** The last STRIP_DAYS UTC days, oldest first, with the stored row when there is one. */
export function stripDays(
  days: RouteWatchDay[],
  now: number = Date.now()
): { day: string; row: RouteWatchDay | null }[] {
  const byDay = new Map(days.map((d) => [d.day, d]));
  const out: { day: string; row: RouteWatchDay | null }[] = [];
  for (let i = STRIP_DAYS - 1; i >= 0; i -= 1) {
    const day = new Date(now - i * 86_400_000).toISOString().slice(0, 10);
    out.push({ day, row: byDay.get(day) ?? null });
  }
  return out;
}

/** The editable part of a stored route. */
export function toInput(route: RouteWatch, change: Partial<RouteWatchInput> = {}): RouteWatchInput {
  return {
    name: route.name,
    nodes: route.nodes,
    match_width: route.match_width,
    window_hours: route.window_hours,
    threshold: route.threshold,
    clear_threshold: route.clear_threshold,
    max_hop_span: route.max_hop_span,
    max_path_length: route.max_path_length,
    reversible: route.reversible,
    enabled: route.enabled,
    ...change,
  };
}
