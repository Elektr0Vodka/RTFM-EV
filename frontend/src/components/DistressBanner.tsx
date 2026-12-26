/**
 * DistressBanner.tsx
 *
 * Red strip over the main content while received distress calls (MECP
 * MAYDAY/URGENT, FieldMesh !SOS in an "sos" channel, the keyword) wait for an
 * acknowledgement. Plays the siren for each new alarm, also for the
 * conversation on screen and for muted conversations. Acknowledging is local:
 * nothing is sent over RF.
 */

import { useCallback, useEffect } from 'react';
import { Check, CheckCheck, MapPin, MessageSquare, Siren } from 'lucide-react';
import { toast } from './ui/sonner';
import { api } from '../api';
import { useT } from '../i18n';
import {
  DISTRESS_SIREN_CHANGE_EVENT,
  getDistressSirenPrefs,
  sharedSiren,
} from '../lib/distressSiren';
import {
  markDistressAcknowledged,
  mergeDistressEvents,
  subscribeDistressAlarms,
  useOpenDistressAlarms,
} from '../stores/distressStore';
import type { DistressEvent } from '../types';
import { distressHeadline, distressSource, hasDistressPosition } from '../utils/distressLabels';
import { formatTime } from '../utils/messageParser';

/** How many recent alerts the tab loads (open ones plus the badges in chat). */
const LOAD_LIMIT = 500;
/** How many held alarms the banner lists. */
const HELD_LIST_LIMIT = 50;

interface Props {
  onOpenMessage: (event: DistressEvent) => void;
  onShowOnMap: (lat: number, lon: number, label: string) => void;
}

function who(event: DistressEvent): string {
  return event.sender_name || (event.sender_key ?? event.conversation_key).slice(0, 12);
}

export function DistressBanner({ onOpenMessage, onShowOnMap }: Props) {
  const t = useT();
  const open = useOpenDistressAlarms();

  // Load what arrived while no tab was open; again when the tab comes back.
  useEffect(() => {
    const load = () => {
      api
        .getDistressEvents(false, LOAD_LIMIT)
        .then(mergeDistressEvents)
        .catch((err) => console.error('distress: failed to load alerts', err));
    };
    load();
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // The siren, for each new alarm this tab hears.
  useEffect(() => {
    const siren = sharedSiren();
    const unlock = () => siren.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    const onPrefs = () => {
      if (!getDistressSirenPrefs().enabled) siren.stop();
    };
    window.addEventListener(DISTRESS_SIREN_CHANGE_EVENT, onPrefs);
    const unsubscribe = subscribeDistressAlarms(() => {
      const prefs = getDistressSirenPrefs();
      if (prefs.enabled) siren.play(prefs.volume);
    });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener(DISTRESS_SIREN_CHANGE_EVENT, onPrefs);
      unsubscribe();
    };
  }, []);

  const acknowledge = useCallback(
    async (event: DistressEvent | null) => {
      try {
        const result = event
          ? await api.acknowledgeDistress(event.id)
          : await api.acknowledgeAllDistress();
        markDistressAcknowledged(result.acknowledged);
        sharedSiren().stop();
      } catch (err) {
        toast.error(t('distress_ack_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [t]
  );

  if (open.length === 0) return null;
  // Kept without siren or push: over a limit when they came in.
  const held = open.filter((event) => event.throttled);
  // The newest alarm that sounded goes first: a held one must not hide it.
  const latest = open.find((event) => !event.throttled) ?? open[0];
  const headline = distressHeadline(t, latest);
  const label = `${headline} ${who(latest)}`;

  return (
    <div
      role="alert"
      aria-live="assertive"
      data-testid="distress-banner"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-destructive bg-destructive px-3 py-2 text-sm text-destructive-foreground shrink-0"
    >
      <Siren className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="font-bold uppercase tracking-wide">{headline}</span>
      {latest.codes.length > 0 && <span className="font-mono">{latest.codes.join(' ')}</span>}
      {latest.throttled && (
        <span
          className="rounded border border-current/40 px-1.5 text-xs"
          data-testid="distress-held-mark"
        >
          {t('distress_held_mark')}
        </span>
      )}
      <span className="min-w-0">
        {latest.msg_type === 'CHAN' && latest.conversation_name
          ? t('distress_banner_from_in', {
              name: who(latest),
              channel: latest.conversation_name,
            })
          : t('distress_banner_from', { name: who(latest) })}
        <span className="opacity-80">
          {' '}
          · {distressSource(t, latest.kind)} · {formatTime(latest.received_at)}
          {latest.battery !== null && ` · ${t('distress_battery', { pct: latest.battery })}`}
        </span>
      </span>
      <span className="min-w-0 flex-1 basis-48 truncate italic" title={latest.text}>
        {latest.text}
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        {latest.message_id !== null && (
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded border border-current/40 px-2 py-0.5 hover:bg-white/15"
            onClick={() => onOpenMessage(latest)}
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            {t('distress_open_message')}
          </button>
        )}
        {hasDistressPosition(latest) && (
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded border border-current/40 px-2 py-0.5 hover:bg-white/15"
            onClick={() => onShowOnMap(latest.lat, latest.lon, label)}
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            {t('distress_show_on_map')}
          </button>
        )}
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded bg-white/20 px-2 py-0.5 font-semibold hover:bg-white/30"
          onClick={() => void acknowledge(latest)}
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          {t('distress_acknowledge')}
        </button>
        {open.length > 1 && (
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded border border-current/40 px-2 py-0.5 hover:bg-white/15"
            onClick={() => void acknowledge(null)}
          >
            <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {t('distress_acknowledge_all', { count: open.length })}
          </button>
        )}
      </div>
      {held.length > 0 && (
        <details className="basis-full text-xs" data-testid="distress-held">
          <summary className="cursor-pointer">
            {t('distress_held_summary', { count: held.length })}
          </summary>
          <ul className="mt-1 space-y-0.5">
            {held.slice(0, HELD_LIST_LIMIT).map((event) => (
              <li key={event.id}>
                {distressHeadline(t, event)} · {who(event)}
                {event.msg_type === 'CHAN' && event.conversation_name
                  ? ` · ${event.conversation_name}`
                  : ''}{' '}
                · {formatTime(event.received_at)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
