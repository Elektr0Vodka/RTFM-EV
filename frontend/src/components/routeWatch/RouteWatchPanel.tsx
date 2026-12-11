/**
 * The "Route watch" tab of the Mesh Health page (plan 46): routes the user
 * defined (two or more relays in order), each judged from the packet paths
 * our radio already stored. Cards with a traffic light, a 30-day strip and
 * the recent matching packets; an editor with a dry-run preview; the push
 * switch and recent alerts.
 *
 * Passive: defining, previewing and checking a route never transmit. The
 * server checks every 5 minutes (app/services/route_watch.py).
 */
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, ArrowRight } from 'lucide-react';
import { api } from '../../api';
import { useT, type TFn } from '../../i18n';
import { useConfirm } from '../ui/confirm-dialog';
import type {
  Channel,
  Contact,
  RawPacket,
  RouteWatch,
  RouteWatchEvent,
  RouteWatchInput,
  RouteWatchMatch,
  RouteWatchNode,
  RouteWatchSettings,
} from '../../types';
import { formatTime } from '../../utils/messageParser';
import { subscribeRouteWatchEvents, emitRouteWatchEvent } from '../../utils/routeWatchEvents';
import { RawPacketDetailModal } from '../RawPacketDetailModal';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';
import { toast } from '../ui/sonner';
import { RouteWatchEditor } from './RouteWatchEditor';
import { lightClass, qualityLabel, stateLabel, stripDays, toInput } from './routeWatchShared';

const HISTORY_LIMIT = 10;

interface Props {
  contacts: Contact[];
  channels: Channel[];
  refreshKey: number;
  onLoadingChange?: (loading: boolean) => void;
  onOpenNode?: (publicKey: string, name: string | null) => void;
}

function nodeLabel(node: RouteWatchNode): string {
  return node.name || node.hex.slice(0, 8).toUpperCase();
}

export function RouteWatchPanel({
  contacts,
  channels,
  refreshKey,
  onLoadingChange,
  onOpenNode,
}: Props) {
  const t = useT();
  const confirm = useConfirm();
  const [routes, setRoutes] = useState<RouteWatch[] | null>(null);
  const [history, setHistory] = useState<RouteWatchEvent[]>([]);
  const [settings, setSettings] = useState<RouteWatchSettings | null>(null);
  const [editing, setEditing] = useState<RouteWatch | 'new' | null>(null);
  const [openPacket, setOpenPacket] = useState<RawPacket | null>(null);
  const [error, setError] = useState(false);

  const reload = useCallback(() => {
    onLoadingChange?.(true);
    Promise.all([api.getRouteWatches(), api.getRouteWatchEvents(HISTORY_LIMIT)])
      .then(([list, events]) => {
        setRoutes(list);
        setHistory(events);
        setError(false);
      })
      .catch((err) => {
        console.error('route watch: failed to load', err);
        setError(true);
      })
      .finally(() => onLoadingChange?.(false));
  }, [onLoadingChange]);

  useEffect(() => {
    reload();
  }, [reload, refreshKey]);

  useEffect(() => {
    api
      .getRouteWatchSettings()
      .then(setSettings)
      .catch((err) => console.error('route watch: failed to load settings', err));
    return subscribeRouteWatchEvents(() => reload());
  }, [reload]);

  const togglePush = async (push: boolean) => {
    const previous = settings;
    setSettings({ push });
    try {
      setSettings(await api.updateRouteWatchSettings({ push }));
    } catch (err) {
      setSettings(previous);
      toast.error(t('route_watch_save_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const save = async (route: RouteWatchInput, id: number | null) => {
    try {
      if (id === null) await api.createRouteWatch(route);
      else await api.updateRouteWatch(id, route);
      setEditing(null);
      emitRouteWatchEvent(null);
    } catch (err) {
      toast.error(
        t('route_watch_failed', { error: err instanceof Error ? err.message : String(err) })
      );
    }
  };

  const toggleEnabled = async (route: RouteWatch) => {
    await save(toInput(route, { enabled: !route.enabled }), route.id);
  };

  const remove = async (route: RouteWatch) => {
    const ok = await confirm({
      description: t('route_watch_delete_confirm', { name: route.name }),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.deleteRouteWatch(route.id);
      emitRouteWatchEvent(null);
    } catch (err) {
      toast.error(
        t('route_watch_failed', { error: err instanceof Error ? err.message : String(err) })
      );
    }
  };

  const openMatch = (match: RouteWatchMatch) => {
    if (match.raw_packet_id === null) return;
    api
      .getPacket(match.raw_packet_id)
      .then(setOpenPacket)
      .catch(() => toast.error(t('route_watch_packet_gone')));
  };

  return (
    <div className="space-y-3" data-testid="route-watch-panel">
      <p className="text-compact text-muted-foreground">{t('route_watch_intro')}</p>

      <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
        <Checkbox
          id="route-watch-push"
          checked={settings?.push ?? false}
          disabled={!settings}
          onCheckedChange={(checked) => void togglePush(checked === true)}
          className="mt-0.5"
        />
        <div className="flex-1 space-y-1">
          <Label htmlFor="route-watch-push">{t('route_watch_push_label')}</Label>
          <p className="text-compact text-muted-foreground">{t('route_watch_push_desc')}</p>
        </div>
      </div>

      {editing === null ? (
        <Button type="button" variant="outline" onClick={() => setEditing('new')}>
          {t('route_watch_add')}
        </Button>
      ) : (
        <RouteWatchEditor
          key={editing === 'new' ? 'new' : editing.id}
          initial={editing === 'new' ? null : editing}
          contacts={contacts}
          onSave={(route) => save(route, editing === 'new' ? null : editing.id)}
          onCancel={() => setEditing(null)}
        />
      )}

      {error && <p className="text-sm text-destructive">{t('route_watch_load_failed')}</p>}
      {routes !== null && routes.length === 0 && editing === null && (
        <p className="text-compact text-muted-foreground">{t('route_watch_empty')}</p>
      )}

      {routes?.map((route) => (
        <RouteCard
          key={route.id}
          route={route}
          t={t}
          onEdit={() => setEditing(route)}
          onToggle={() => void toggleEnabled(route)}
          onDelete={() => void remove(route)}
          onOpenMatch={openMatch}
          onOpenNode={onOpenNode}
        />
      ))}

      {history.length > 0 && (
        <div className="space-y-1 rounded-md border border-border/60 p-3">
          <p className="text-sm font-medium">{t('route_watch_history_title')}</p>
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {history.map((event) => (
              <li key={event.id}>
                {t('route_watch_history_row', {
                  time: formatTime(event.fired_at),
                  name: event.name || `#${event.route_id}`,
                  what: stateLabel(event.state, t),
                })}
                {event.cleared_at !== null &&
                  ` ${t('route_watch_history_cleared', { time: formatTime(event.cleared_at) })}`}
                {!event.notified && ` ${t('route_watch_history_quiet')}`}
              </li>
            ))}
          </ul>
        </div>
      )}

      <RawPacketDetailModal
        packet={openPacket}
        channels={channels}
        onClose={() => setOpenPacket(null)}
      />
    </div>
  );
}

function RouteCard({
  route,
  t,
  onEdit,
  onToggle,
  onDelete,
  onOpenMatch,
  onOpenNode,
}: {
  route: RouteWatch;
  t: TFn;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
  onOpenMatch: (match: RouteWatchMatch) => void;
  onOpenNode?: (publicKey: string, name: string | null) => void;
}) {
  const [showMatches, setShowMatches] = useState(false);
  const status = route.status;
  const Arrow = route.reversible ? ArrowLeftRight : ArrowRight;
  return (
    <div
      className="space-y-2 rounded-md border border-border/60 p-3"
      data-testid="route-watch-card"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-block h-3 w-3 shrink-0 rounded-full ${
            status ? lightClass(status.state, status.quality) : 'bg-muted'
          }`}
          aria-hidden="true"
        />
        <span className="text-sm font-medium">{route.name}</span>
        {status ? (
          <span className="text-xs text-muted-foreground" data-testid="route-watch-state">
            {t('route_watch_state_line', {
              state: stateLabel(status.state, t),
              quality: qualityLabel(status.quality, t),
            })}
          </span>
        ) : (
          <span className="rounded bg-muted px-1.5 py-0.5 text-tiny text-muted-foreground">
            {t('route_watch_off')}
          </span>
        )}
        {route.open_event && (
          <span
            className="rounded bg-destructive/15 px-1.5 py-0.5 text-tiny text-destructive"
            data-testid="route-watch-open"
          >
            {t('route_watch_open_since', {
              what: stateLabel(route.open_event.state, t),
              time: formatTime(route.open_event.fired_at),
            })}
          </span>
        )}
        <div className="ml-auto flex gap-2 text-xs">
          <Button variant="link" size="inline" type="button" onClick={onEdit}>
            {t('route_watch_edit')}
          </Button>
          <Button variant="link" size="inline" type="button" onClick={onToggle}>
            {route.enabled ? t('route_watch_disable') : t('route_watch_enable')}
          </Button>
          <Button
            variant="link"
            size="inline"
            type="button"
            className="text-destructive"
            onClick={onDelete}
          >
            {t('route_watch_delete')}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 text-xs">
        {(status?.nodes ?? route.nodes.map((hex) => ({ hex }) as RouteWatchNode)).map(
          (node, index) => (
            <span key={`${node.hex}-${index}`} className="flex items-center gap-1">
              {index > 0 && <Arrow className="h-3 w-3 text-muted-foreground" aria-hidden="true" />}
              <NodeChip node={node} t={t} watching={status !== null} onOpenNode={onOpenNode} />
            </span>
          )
        )}
      </div>

      {status && (
        <>
          <p className="text-xs text-muted-foreground">
            {t('route_watch_counts', {
              count: status.matched,
              threshold: route.threshold,
              hours: route.window_hours,
              receptions: status.receptions_in_window,
            })}
          </p>
          {!status.window_complete && status.state !== 'healthy' && (
            <p className="text-xs text-muted-foreground">{t('route_watch_window_incomplete')}</p>
          )}
          {route.match_width === 1 && (
            <p className="text-xs text-warning">{t('route_watch_width_warning')}</p>
          )}
        </>
      )}

      <DayStrip route={route} t={t} />

      {status && status.recent.length > 0 && (
        <div>
          <Button
            variant="link"
            size="inline"
            type="button"
            className="text-xs"
            onClick={() => setShowMatches((v) => !v)}
            aria-expanded={showMatches}
          >
            {showMatches
              ? t('route_watch_matches_hide')
              : t('route_watch_matches_show', { count: status.recent.length })}
          </Button>
          {showMatches && (
            <ul className="mt-1 space-y-0.5 text-xs" data-testid="route-watch-matches">
              {status.recent.map((match) => (
                <li key={match.payload_hash} className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">{formatTime(match.first_seen)}</span>
                  <span>{match.payload_type ?? '?'}</span>
                  <PathText match={match} />
                  <span className="text-muted-foreground">
                    {t('route_watch_match_copies', { count: match.copies })}
                  </span>
                  {match.raw_packet_id !== null && (
                    <Button
                      variant="link"
                      size="inline"
                      type="button"
                      onClick={() => onOpenMatch(match)}
                    >
                      {t('route_watch_match_open')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function NodeChip({
  node,
  t,
  watching,
  onOpenNode,
}: {
  node: RouteWatchNode;
  t: TFn;
  watching: boolean;
  onOpenNode?: (publicKey: string, name: string | null) => void;
}) {
  const label = nodeLabel(node);
  const missing = watching && !node.heard;
  const title = [
    node.hex.toUpperCase(),
    node.public_key === null && node.candidates > 1
      ? t('route_watch_node_ambiguous', { count: node.candidates })
      : null,
    missing ? t('route_watch_node_not_heard') : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const className = `rounded px-1.5 py-0.5 ${
    missing ? 'bg-muted text-muted-foreground line-through' : 'bg-accent/60'
  }`;
  if (node.public_key && onOpenNode) {
    const key = node.public_key;
    return (
      <button
        type="button"
        className={`${className} hover:underline`}
        title={title}
        onClick={() => onOpenNode(key, node.name)}
      >
        {label}
      </button>
    );
  }
  return (
    <span className={`${className} font-mono`} title={title}>
      {label}
    </span>
  );
}

function PathText({ match }: { match: RouteWatchMatch }) {
  return (
    <span className="font-mono">
      {match.hops.map((hop, index) => (
        <span key={index}>
          {index > 0 && '>'}
          <span
            className={
              index >= match.start && index <= match.end ? 'font-semibold' : 'text-muted-foreground'
            }
          >
            {hop.toUpperCase()}
          </span>
        </span>
      ))}
    </span>
  );
}

function DayStrip({ route, t }: { route: RouteWatch; t: TFn }) {
  const days = stripDays(route.days);
  return (
    <div className="space-y-0.5">
      <div className="flex gap-0.5" role="list" aria-label={t('route_watch_strip_label')}>
        {days.map(({ day, row }) => {
          const title = row
            ? t('route_watch_strip_day', {
                day,
                count: row.matched,
                state: row.state ? stateLabel(row.state, t) : t('route_watch_strip_not_judged'),
              })
            : t('route_watch_strip_no_data', { day });
          return (
            <span
              key={day}
              role="listitem"
              title={title}
              aria-label={title}
              className={`h-3 flex-1 rounded-sm ${row ? lightClass(row.state, row.quality) : 'bg-muted/40'}`}
            />
          );
        })}
      </div>
      <p className="text-tiny text-muted-foreground">{t('route_watch_strip_hint')}</p>
    </div>
  );
}
