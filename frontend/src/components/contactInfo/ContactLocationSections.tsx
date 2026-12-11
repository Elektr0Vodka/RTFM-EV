import { useEffect, useState } from 'react';
import { api } from '../../api';
import { formatTime } from '../../utils/messageParser';
import { type TFn } from '../../i18n';
import { formatCoordinates, useCoordinateFormat } from '../../utils/coordinateFormat';
import { teamBeaconDetails, teamBeaconStatus } from '../../utils/teamPayloadText';
import type { SearchNavigateTarget } from '../SearchView';
import type { ContactLocationHistoryEntry, TeamBeaconPoint, TrackerPosition } from '../../types';
import { SectionLabel } from './ContactInfoParts';
import { Button } from '../ui/button';
import { ListOrderControl } from '../ListOrderControl';
import { inListOrder, useListOrder } from '../../utils/listOrderPreference';

/**
 * "Resolve name from analyzer" (plan 16 case (a)): for a contact known only by
 * its full public key. The server checks the synced external map first, then
 * the analyzer sites that opted in to name resolution, and applies the name.
 */
/**
 * Positions this contact advertised over time (plan 14 location history,
 * newest first). Read-only; renders nothing until at least one is stored.
 */
export function ContactPositionsSection({ publicKey, t }: { publicKey: string; t: TFn }) {
  const coordinateFormat = useCoordinateFormat();
  const [positions, setPositions] = useState<ContactLocationHistoryEntry[]>([]);
  const [order, setOrder] = useListOrder('contact-positions');

  useEffect(() => {
    let cancelled = false;
    setPositions([]);
    api
      .contactLocationHistory(publicKey)
      .then((rows) => {
        if (!cancelled) setPositions(rows);
      })
      .catch(() => {
        if (!cancelled) setPositions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  if (positions.length === 0) return null;
  return (
    <div className="px-5 py-3 border-b border-border" data-testid="contact-positions">
      <SectionLabel>{t('contact_positions_heading')}</SectionLabel>
      <p className="text-xs text-muted-foreground mb-1">{t('contact_positions_note')}</p>
      {positions.length > 1 && (
        <div className="mb-1 flex justify-end">
          <ListOrderControl
            value={order}
            onChange={setOrder}
            data-testid="contact-positions-order"
          />
        </div>
      )}
      <div className="space-y-1">
        {inListOrder(positions, order).map((p) => (
          <div
            key={`${p.lat},${p.lon}`}
            className="flex justify-between items-center gap-2 text-sm"
          >
            <span className="font-mono truncate">
              {formatCoordinates(p.lat, p.lon, coordinateFormat, 4)}
            </span>
            <span className="text-xs text-muted-foreground shrink-0">
              {formatTime(p.first_seen)} &ndash; {formatTime(p.last_seen)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Beacon history rows shown before "Show all".
const BEACON_HISTORY_PREVIEW = 10;

/**
 * MeshCore TEAM position beacons (#TEL: / #T:) this contact sent in followed
 * channels, newest first. Read-only; renders nothing for a node that never
 * sent one, so the section only exists for TEAM / signalk-meshcore nodes.
 */
export function ContactBeaconHistorySection({
  publicKey,
  t,
  onNavigateToMessage,
}: {
  publicKey: string;
  t: TFn;
  onNavigateToMessage?: (target: SearchNavigateTarget) => void;
}) {
  const coordinateFormat = useCoordinateFormat();
  const [beacons, setBeacons] = useState<TeamBeaconPoint[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [order, setOrder] = useListOrder('contact-beacons');

  useEffect(() => {
    let cancelled = false;
    setBeacons([]);
    setShowAll(false);
    api
      .getTeamBeacons({ senderKey: publicKey, latestPerSender: false })
      .then((res) => {
        if (!cancelled) setBeacons(res.beacons);
      })
      .catch(() => {
        if (!cancelled) setBeacons([]);
      });
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  if (beacons.length === 0) return null;
  const ordered = inListOrder(beacons, order);
  const visible = showAll ? ordered : ordered.slice(0, BEACON_HISTORY_PREVIEW);
  return (
    <div className="px-5 py-3 border-b border-border" data-testid="contact-beacons">
      <SectionLabel>{t('contact_beacons_heading')}</SectionLabel>
      <p className="text-xs text-muted-foreground mb-1">{t('contact_beacons_note')}</p>
      {beacons.length > 1 && (
        <div className="mb-1 flex justify-end">
          <ListOrderControl value={order} onChange={setOrder} data-testid="contact-beacons-order" />
        </div>
      )}
      <div className="space-y-1.5">
        {visible.map((beacon) => {
          const channel = beacon.conversation_name || beacon.conversation_key.slice(0, 12);
          const details = teamBeaconDetails(teamBeaconStatus(beacon), t);
          return (
            <div key={beacon.message_id} className="text-sm" data-testid="contact-beacon-row">
              <div className="flex justify-between items-center gap-2">
                <span className="font-mono truncate">
                  {formatCoordinates(beacon.lat, beacon.lon, coordinateFormat, 5)}
                </span>
                <span className="text-xs text-muted-foreground shrink-0">
                  {formatTime(beacon.received_at)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                {details.map((detail, index) => (
                  <span key={index}>{detail}</span>
                ))}
                <span>{channel}</span>
                {onNavigateToMessage && (
                  <Button
                    variant="link"
                    size="inline"
                    type="button"
                    className="underline hover:text-primary/80"
                    onClick={() =>
                      onNavigateToMessage({
                        id: beacon.message_id,
                        type: 'CHAN',
                        conversation_key: beacon.conversation_key,
                        conversation_name: channel,
                      })
                    }
                  >
                    {t('map_shared_locations_open_in_chat')}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {beacons.length > BEACON_HISTORY_PREVIEW && (
        <Button
          variant="link"
          size="inline"
          type="button"
          className="mt-1 text-xs underline hover:text-primary/80"
          onClick={() => setShowAll((all) => !all)}
        >
          {showAll
            ? t('contact_beacons_show_fewer')
            : t('contact_beacons_show_all', { count: beacons.length })}
        </Button>
      )}
    </div>
  );
}

const TRACKER_FIX_PREVIEW = 5;
// The contact pane shows the last week; the map's Trackers overlay covers any window.
const TRACKER_FIX_WINDOW_S = 7 * 86400;

/**
 * MeshCore SAR fast-GPS fixes this node sent. The beacon carries the sender's
 * 6-byte key prefix, which is how the fixes are found.
 */
export function ContactTrackerFixesSection({ publicKey, t }: { publicKey: string; t: TFn }) {
  const coordinateFormat = useCoordinateFormat();
  const [fixes, setFixes] = useState<TrackerPosition[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [order, setOrder] = useListOrder('contact-tracker-fixes');

  useEffect(() => {
    let cancelled = false;
    setFixes([]);
    setShowAll(false);
    api
      .getTrackers({
        since: Math.floor(Date.now() / 1000) - TRACKER_FIX_WINDOW_S,
        identity: publicKey.slice(0, 12).toLowerCase(),
        source: 'sar_fast_gps',
        latestPerIdentity: false,
      })
      .then((res) => {
        if (!cancelled) setFixes(res.positions);
      })
      .catch(() => {
        if (!cancelled) setFixes([]);
      });
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  if (fixes.length === 0) return null;
  const ordered = inListOrder(fixes, order);
  const visible = showAll ? ordered : ordered.slice(0, TRACKER_FIX_PREVIEW);
  return (
    <div className="px-5 py-3 border-b border-border" data-testid="contact-tracker-fixes">
      <SectionLabel>{t('contact_tracker_fixes_heading')}</SectionLabel>
      <p className="text-xs text-muted-foreground mb-1">{t('contact_tracker_fixes_note')}</p>
      {fixes.length > 1 && (
        <div className="mb-1 flex justify-end">
          <ListOrderControl
            value={order}
            onChange={setOrder}
            data-testid="contact-tracker-fixes-order"
          />
        </div>
      )}
      <div className="space-y-1.5">
        {visible.map((fix) => (
          <div
            key={fix.id ?? fix.received_at}
            className="text-sm"
            data-testid="contact-tracker-fix-row"
          >
            <div className="flex justify-between items-center gap-2">
              <span className="font-mono truncate">
                {formatCoordinates(fix.lat, fix.lon, coordinateFormat, 5)}
              </span>
              <span className="text-xs text-muted-foreground shrink-0">
                {formatTime(fix.received_at)}
              </span>
            </div>
            {fix.speed_mps != null && (
              <div className="text-xs text-muted-foreground">
                {t('tracker_popup_speed', { kmh: (fix.speed_mps * 3.6).toFixed(1) })}
              </div>
            )}
          </div>
        ))}
      </div>
      {fixes.length > TRACKER_FIX_PREVIEW && (
        <Button
          variant="link"
          size="inline"
          type="button"
          className="mt-1 text-xs underline hover:text-primary/80"
          onClick={() => setShowAll((all) => !all)}
        >
          {showAll
            ? t('contact_beacons_show_fewer')
            : t('contact_beacons_show_all', { count: fixes.length })}
        </Button>
      )}
    </div>
  );
}
