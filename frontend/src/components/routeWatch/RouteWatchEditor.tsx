/**
 * Route watch editor: the route's nodes in order (pick a repeater or room
 * server by name, or type a key or hex prefix), the knobs, and a dry run on
 * the stored receptions. Passive: preview and save never transmit.
 */
import { useId, useMemo, useState } from 'react';
import { api } from '../../api';
import { useT } from '../../i18n';
import type { Contact, RouteWatch, RouteWatchInput, RouteWatchPreview } from '../../types';
import { getContactDisplayName } from '../../utils/pubkey';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import {
  ROUTE_WATCH_DEFAULTS,
  isRelay,
  normalizeNode,
  qualityLabel,
  stateLabel,
  toInput,
} from './routeWatchShared';

interface Draft {
  name: string;
  nodes: string[];
  match_width: string;
  window_hours: string;
  threshold: string;
  clear_threshold: string;
  max_hop_span: string;
  max_path_length: string;
  reversible: boolean;
  enabled: boolean;
}

type ProblemKey = 'node' | 'two_nodes' | 'number' | 'width' | 'clear' | 'ambiguous_name';

function relayName(c: Contact): string {
  return getContactDisplayName(c.name, c.public_key, null);
}

/** Full keys of known relays show as their name when no other relay has that name. */
function toDraft(route: RouteWatchInput, relays: Contact[]): Draft {
  const shown = route.nodes.map((node) => {
    const relay =
      node.length === 64 ? relays.find((c) => c.public_key.toLowerCase() === node) : null;
    if (!relay) return node;
    const name = relayName(relay);
    return relays.filter((c) => relayName(c) === name).length === 1 ? name : node;
  });
  return {
    name: route.name,
    nodes: shown.length >= 2 ? shown : [...shown, '', ''].slice(0, 2),
    match_width: String(route.match_width),
    window_hours: String(route.window_hours),
    threshold: String(route.threshold),
    clear_threshold: String(route.clear_threshold),
    max_hop_span: String(route.max_hop_span),
    max_path_length: route.max_path_length === null ? '' : String(route.max_path_length),
    reversible: route.reversible,
    enabled: route.enabled,
  };
}

function int(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  return Number(text.trim());
}

/** The draft as a route, or the first problem. */
function draftToRoute(
  draft: Draft,
  relays: Contact[]
): { route: RouteWatchInput } | { error: ProblemKey } {
  const nodes: string[] = [];
  for (const raw of draft.nodes) {
    if (!raw.trim()) continue;
    // A picked name resolves to its key; anything else must be hex.
    const byName = relays.filter((c) => relayName(c) === raw.trim());
    if (byName.length > 1) return { error: 'ambiguous_name' };
    const node = byName.length === 1 ? byName[0].public_key.toLowerCase() : normalizeNode(raw);
    if (node === null) return { error: 'node' };
    nodes.push(node);
  }
  if (nodes.length < 2) return { error: 'two_nodes' };
  const numbers = [
    draft.match_width,
    draft.window_hours,
    draft.threshold,
    draft.clear_threshold,
    draft.max_hop_span,
  ].map(int);
  if (numbers.some((n) => n === null)) return { error: 'number' };
  const [match_width, window_hours, threshold, clear_threshold, max_hop_span] = numbers as number[];
  const maxLen = draft.max_path_length.trim() === '' ? null : int(draft.max_path_length);
  if (draft.max_path_length.trim() !== '' && maxLen === null) {
    return { error: 'number' };
  }
  if (nodes.some((n) => n.length < match_width * 2)) return { error: 'width' };
  if (clear_threshold < threshold) return { error: 'clear' };
  return {
    route: {
      name: draft.name.trim(),
      nodes,
      match_width,
      window_hours,
      threshold,
      clear_threshold,
      max_hop_span,
      max_path_length: maxLen,
      reversible: draft.reversible,
      enabled: draft.enabled,
    },
  };
}

export function RouteWatchEditor({
  initial,
  contacts,
  onSave,
  onCancel,
}: {
  /** The route to edit; null for a new one. */
  initial: RouteWatch | null;
  contacts: Contact[];
  onSave: (route: RouteWatchInput) => Promise<void> | void;
  onCancel: () => void;
}) {
  const t = useT();
  const listId = useId();
  const [problem, setProblem] = useState<ProblemKey | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [preview, setPreview] = useState<RouteWatchPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const relays = useMemo(
    () => contacts.filter(isRelay).sort((a, b) => relayName(a).localeCompare(relayName(b))),
    [contacts]
  );
  const [draft, setDraft] = useState<Draft>(() =>
    toDraft(initial ? toInput(initial) : ROUTE_WATCH_DEFAULTS, relays)
  );

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setPreview(null);
  };
  const setNode = (index: number, value: string) =>
    set(
      'nodes',
      draft.nodes.map((n, i) => (i === index ? value : n))
    );

  const build = () => {
    const result = draftToRoute(draft, relays);
    if ('error' in result) {
      setProblem(result.error);
      return null;
    }
    setProblem(null);
    setServerError(null);
    return result.route;
  };

  const runPreview = async () => {
    const route = build();
    if (!route) return;
    setBusy(true);
    try {
      setPreview(await api.previewRouteWatch(route));
    } catch (err) {
      setPreview(null);
      setServerError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    const route = build();
    if (!route) return;
    setBusy(true);
    try {
      await onSave(route);
    } finally {
      setBusy(false);
    }
  };

  const knob = (
    key:
      | 'match_width'
      | 'window_hours'
      | 'threshold'
      | 'clear_threshold'
      | 'max_hop_span'
      | 'max_path_length',
    label: string
  ) => (
    <div className="space-y-1">
      <Label htmlFor={`${listId}-${key}`} className="text-xs">
        {label}
      </Label>
      <Input
        id={`${listId}-${key}`}
        inputMode="numeric"
        value={draft[key]}
        onChange={(e) => set(key, e.target.value)}
        className="h-8"
      />
    </div>
  );

  return (
    <div
      className="space-y-3 rounded-md border border-primary/40 p-3"
      data-testid="route-watch-editor"
    >
      <p className="text-sm font-medium">
        {initial ? t('route_watch_editor_edit') : t('route_watch_editor_new')}
      </p>
      <div className="space-y-1">
        <Label htmlFor={`${listId}-name`} className="text-xs">
          {t('route_watch_field_name')}
        </Label>
        <Input
          id={`${listId}-name`}
          value={draft.name}
          maxLength={80}
          placeholder={t('route_watch_field_name_placeholder')}
          onChange={(e) => set('name', e.target.value)}
          className="h-8"
        />
      </div>

      <div className="space-y-1">
        <p className="text-xs font-medium">{t('route_watch_field_nodes')}</p>
        <datalist id={`${listId}-relays`}>
          {relays.map((c) => (
            <option key={c.public_key} value={relayName(c)}>
              {c.public_key.slice(0, 8).toUpperCase()}
            </option>
          ))}
        </datalist>
        {draft.nodes.map((node, index) => (
          <div key={index} className="flex items-center gap-2">
            <span className="w-5 text-right text-xs text-muted-foreground">{index + 1}</span>
            <Input
              aria-label={t('route_watch_field_node', { n: index + 1 })}
              list={`${listId}-relays`}
              value={node}
              placeholder={t('route_watch_field_node_placeholder')}
              onChange={(e) => setNode(index, e.target.value)}
              className="h-8 flex-1"
            />
            {draft.nodes.length > 2 && (
              <Button
                variant="link"
                size="inline"
                type="button"
                className="text-xs text-destructive"
                onClick={() =>
                  set(
                    'nodes',
                    draft.nodes.filter((_, i) => i !== index)
                  )
                }
              >
                {t('route_watch_remove_node')}
              </Button>
            )}
          </div>
        ))}
        {draft.nodes.length < 16 && (
          <Button
            variant="link"
            size="inline"
            type="button"
            className="text-xs"
            onClick={() => set('nodes', [...draft.nodes, ''])}
          >
            {t('route_watch_add_node')}
          </Button>
        )}
        <p className="text-tiny text-muted-foreground">{t('route_watch_nodes_hint')}</p>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {knob('match_width', t('route_watch_field_match_width'))}
        {knob('window_hours', t('route_watch_field_window'))}
        {knob('threshold', t('route_watch_field_threshold'))}
        {knob('clear_threshold', t('route_watch_field_clear_threshold'))}
        {knob('max_hop_span', t('route_watch_field_max_hop_span'))}
        {knob('max_path_length', t('route_watch_field_max_path_length'))}
      </div>
      {draft.match_width.trim() === '1' && (
        <p className="text-xs text-warning">{t('route_watch_width_warning')}</p>
      )}
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${listId}-reversible`}
          checked={draft.reversible}
          onCheckedChange={(checked) => set('reversible', checked === true)}
        />
        <Label htmlFor={`${listId}-reversible`} className="text-xs">
          {t('route_watch_field_reversible')}
        </Label>
      </div>
      <p className="text-tiny text-muted-foreground">{t('route_watch_knobs_hint')}</p>

      {(problem || serverError) && (
        <p className="text-xs text-destructive" role="alert">
          {problem === 'node'
            ? t('route_watch_error_node')
            : problem === 'two_nodes'
              ? t('route_watch_error_two_nodes')
              : problem === 'number'
                ? t('route_watch_error_number')
                : problem === 'width'
                  ? t('route_watch_error_width')
                  : problem === 'clear'
                    ? t('route_watch_error_clear')
                    : problem === 'ambiguous_name'
                      ? t('route_watch_error_ambiguous_name')
                      : serverError}
        </p>
      )}

      {preview && (
        <div
          className="space-y-1 rounded border border-border/60 p-2 text-xs"
          data-testid="route-watch-preview"
        >
          <p className="font-medium">
            {t('route_watch_preview_result', {
              state: stateLabel(preview.status.state, t),
              quality: qualityLabel(preview.status.quality, t),
              count: preview.status.matched,
              hours: draft.window_hours,
            })}
          </p>
          <p className="text-muted-foreground">
            {preview.status.nodes
              .map(
                (n) =>
                  `${n.name || n.hex.slice(0, 8).toUpperCase()}: ${
                    n.heard ? t('route_watch_preview_heard') : t('route_watch_preview_not_heard')
                  }`
              )
              .join(' · ')}
          </p>
          <p className="text-muted-foreground">
            {preview.days.length === 0
              ? t('route_watch_preview_no_days')
              : t('route_watch_preview_days', {
                  days: preview.days.map((d) => `${d.day} ${d.matched}`).join(', '),
                })}
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => void submit()} disabled={busy}>
          {t('common_save')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void runPreview()}
          disabled={busy}
        >
          {t('route_watch_preview')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          {t('common_cancel')}
        </Button>
      </div>
    </div>
  );
}
