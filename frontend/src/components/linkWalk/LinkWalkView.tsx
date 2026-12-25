/**
 * Link walk: one node in the centre with its observed links around it, stepped
 * through node by node. Used by the Link walk tab of Mesh Health and by the
 * map's node popup (LinkWalkDialog); the caller holds the centre node, so it
 * can be in the address.
 *
 * Passive: it reads GET /links/{node}, which merges stored evidence. Nothing
 * here asks a repeater for its neighbours or sends a trace.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { api, isAbortError } from '../../api';
import { useDistanceUnit } from '../../contexts/DistanceUnitContext';
import { useT } from '../../i18n';
import type { Contact, LinkWalk, LinkWalkLink, LinkWalkNode, RadioConfig } from '../../types';
import { contactTypeLabel } from '../../utils/contactTypeLabel';
import { formatTime } from '../../utils/messageParser';
import { formatDistance } from '../../utils/pathUtils';
import { contactMatchesQuery, getContactDisplayName } from '../../utils/pubkey';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { LinkWalkGraph } from './LinkWalkGraph';
import {
  LINE_DASH,
  SNR_FAIR,
  SNR_GOOD,
  SNR_STRONG,
  TIER_COLOR,
  lineStyle,
  nextTrail,
  packetCount,
  snrText,
  snrTier,
  type LineStyle,
  type SnrTier,
} from './linkWalk';

const MAX_MATCHES = 8;

interface Props {
  /** Public key of the centre node; null starts at the connected radio. */
  node: string | null;
  /** Another node became the centre (put it in the address). */
  onNode: (publicKey: string) => void;
  config: RadioConfig | null;
  contacts: Contact[];
  refreshKey?: number;
  onLoadingChange?: (loading: boolean) => void;
}

function displayName(c: Contact): string {
  return getContactDisplayName(c.name, c.public_key, c.last_advert, c.nickname);
}

export function LinkWalkView({
  node,
  onNode,
  config,
  contacts,
  refreshKey = 0,
  onLoadingChange,
}: Props) {
  const t = useT();
  const { distanceUnit } = useDistanceUnit();
  const self = config?.public_key?.toLowerCase() || null;
  const current = node?.toLowerCase() ?? self;
  const [trail, setTrail] = useState<string[]>([]);
  const [data, setData] = useState<LinkWalk | null>(null);
  const [error, setError] = useState(false);
  // Names of nodes met on the way that are not in the contact list.
  const [metNames, setMetNames] = useState<Record<string, string>>({});

  useEffect(() => {
    if (current) setTrail((prev) => nextTrail(prev, current));
  }, [current]);
  const shownTrail = current ? nextTrail(trail, current) : [];

  useEffect(() => {
    if (!current) return;
    const controller = new AbortController();
    setError(false);
    onLoadingChange?.(true);
    api
      .getNodeLinks(current, controller.signal)
      .then((result) => {
        setData(result);
        const met = [result.node, ...result.links.map((l) => l.peer)];
        setMetNames((prev) => ({
          ...prev,
          ...Object.fromEntries(met.flatMap((n) => (n.name ? [[n.pubkey, n.name]] : []))),
        }));
      })
      .catch((err) => {
        if (isAbortError(err)) return;
        console.error('link walk: failed to load', err);
        setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) onLoadingChange?.(false);
      });
    return () => {
      controller.abort();
      onLoadingChange?.(false);
    };
  }, [current, refreshKey, onLoadingChange]);

  const contactByKey = useMemo(
    () => new Map(contacts.map((c) => [c.public_key.toLowerCase(), c])),
    [contacts]
  );
  const nameOfKey = useCallback(
    (key: string) => {
      if (key === self && config?.name) return config.name;
      const contact = contactByKey.get(key);
      return contact ? displayName(contact) : (metNames[key] ?? key.slice(0, 12));
    },
    [self, config?.name, contactByKey, metNames]
  );
  const nameOf = useCallback((n: LinkWalkNode) => nameOfKey(n.pubkey), [nameOfKey]);
  const letterOf = (n: LinkWalkNode) =>
    n.kind === 'contact' && n.type ? contactTypeLabel(n.type, t).charAt(0) : '';

  const back = shownTrail.length > 1 ? shownTrail[shownTrail.length - 2] : null;
  // A result of the previous centre is not shown under the new one's name.
  const shown = data && data.node.pubkey === current ? data : null;

  return (
    <div className="min-w-0 space-y-3" data-testid="link-walk">
      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label={t('link_walk_trail_label')} className="min-w-0 flex-1 basis-48">
          <ol className="flex flex-wrap items-center gap-1 text-sm">
            {shownTrail.map((key, i) => (
              <li key={key} className="flex min-w-0 items-center gap-1">
                {i > 0 && (
                  <ChevronRight className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                )}
                {key === current ? (
                  <span aria-current="page" className="truncate font-semibold">
                    {nameOfKey(key)}
                  </span>
                ) : (
                  <Button variant="link" size="inline" type="button" onClick={() => onNode(key)}>
                    {nameOfKey(key)}
                  </Button>
                )}
              </li>
            ))}
          </ol>
        </nav>
        <NodeFinder
          contacts={contacts}
          onPick={(key) => {
            setTrail([key]); // a new walk
            onNode(key);
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={back === null}
          onClick={() => back !== null && onNode(back)}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('link_walk_back')}
        </Button>
      </div>

      {!current && (
        <p className="text-compact text-muted-foreground">{t('link_walk_pick_start')}</p>
      )}
      {error && <p className="text-sm text-destructive">{t('link_walk_load_failed')}</p>}
      {current && !shown && !error && (
        <p className="text-compact text-muted-foreground">{t('link_walk_loading')}</p>
      )}

      {shown && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section className="min-w-0 space-y-2 rounded-md border border-border/60 p-3">
            <h3 className="text-xs text-muted-foreground">
              {t('link_walk_graph_title', {
                name: nameOf(shown.node),
                count: shown.links.length,
              })}
            </h3>
            {shown.links.length === 0 ? (
              <p className="text-compact">{t('link_walk_empty', { days: shown.days })}</p>
            ) : (
              <>
                <LinkWalkGraph
                  centre={{ name: nameOf(shown.node), letter: letterOf(shown.node) }}
                  links={shown.links.map((link) => ({
                    key: link.peer.pubkey,
                    name: nameOf(link.peer),
                    letter: letterOf(link.peer),
                    snr: link.snr,
                    style: lineStyle(link),
                    walkable: !link.peer.is_prefix,
                  }))}
                  onWalk={onNode}
                />
                <Legend />
              </>
            )}
          </section>
          <section className="min-w-0 space-y-2 rounded-md border border-border/60 p-3">
            <h3 className="text-xs text-muted-foreground">{t('link_walk_list_title')}</h3>
            <ul
              className="divide-y divide-border/60 lg:max-h-[26rem] lg:overflow-y-auto"
              data-testid="link-walk-list"
            >
              {shown.links.map((link) => (
                <LinkRow
                  key={link.peer.pubkey}
                  link={link}
                  name={nameOf(link.peer)}
                  distance={
                    link.distance_km === null
                      ? null
                      : formatDistance(link.distance_km, distanceUnit)
                  }
                  onWalk={onNode}
                />
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              {t('link_walk_passive', { days: shown.days })}
            </p>
          </section>
        </div>
      )}
    </div>
  );
}

function LinkRow({
  link,
  name,
  distance,
  onWalk,
}: {
  link: LinkWalkLink;
  name: string;
  distance: string | null;
  onWalk: (publicKey: string) => void;
}) {
  const t = useT();
  const packets = packetCount(link);
  return (
    <li className="space-y-1 py-2">
      <div className="flex items-center gap-2 text-sm">
        <span
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: TIER_COLOR[snrTier(link.snr)] }}
          aria-hidden="true"
        />
        {link.peer.is_prefix ? (
          <span
            className="min-w-0 flex-1 truncate font-mono text-xs"
            title={t('link_walk_prefix_hint')}
          >
            {name}
          </span>
        ) : (
          <Button
            type="button"
            variant="link"
            size="inline"
            className="min-w-0 flex-1 justify-start text-foreground pointer-coarse:min-h-10"
            title={t('link_walk_walk_to', { name })}
            onClick={() => onWalk(link.peer.pubkey)}
          >
            <span className="truncate">{name}</span>
          </Button>
        )}
        <span className="shrink-0 text-xs">
          {link.snr === null ? (
            <span className="text-muted-foreground">{t('link_walk_no_snr')}</span>
          ) : (
            t('link_walk_db', { value: snrText(link.snr) })
          )}
        </span>
        {distance && <span className="shrink-0 text-xs text-muted-foreground">{distance}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1 pl-4 text-tiny text-muted-foreground">
        {link.evidence.map((e) => (
          <span key={e.kind} className="rounded border border-border px-1.5 py-0.5">
            {t(`link_walk_kind_${e.kind}`)}
          </span>
        ))}
        <span className="ml-auto">
          {[
            packets > 0 && t('link_walk_packets', { count: packets }),
            link.last_seen !== null && formatTime(link.last_seen),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
    </li>
  );
}

const LEGEND_LINES: LineStyle[] = ['measured', 'trace', 'relay', 'route'];

function Legend() {
  const t = useT();
  const tiers: [SnrTier, string][] = [
    ['strong', t('link_walk_tier_from', { from: snrText(SNR_STRONG) })],
    ['good', t('link_walk_tier_between', { from: SNR_GOOD, to: snrText(SNR_STRONG) })],
    ['fair', t('link_walk_tier_between', { from: SNR_FAIR, to: SNR_GOOD })],
    ['weak', t('link_walk_tier_below', { to: SNR_FAIR })],
    ['none', t('link_walk_no_snr')],
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-tiny text-muted-foreground">
      {LEGEND_LINES.map((style) => (
        <li key={style} className="flex items-center gap-1.5">
          <svg width={22} height={4} aria-hidden="true">
            <line
              x1={0}
              y1={2}
              x2={22}
              y2={2}
              stroke="currentColor"
              strokeWidth={2}
              strokeDasharray={LINE_DASH[style]}
            />
          </svg>
          {t(`link_walk_line_${style}`)}
        </li>
      ))}
      {tiers.map(([tier, label]) => (
        <li key={tier} className="flex items-center gap-1.5">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: TIER_COLOR[tier] }}
            aria-hidden="true"
          />
          {label}
        </li>
      ))}
    </ul>
  );
}

/** Find a node by name, nickname or the start of its public key. */
function NodeFinder({
  contacts,
  onPick,
}: {
  contacts: Contact[];
  onPick: (publicKey: string) => void;
}) {
  const t = useT();
  const [text, setText] = useState('');
  const query = text.trim().toLowerCase();
  const matches = useMemo(
    () =>
      query
        ? contacts
            .filter((c) => c.public_key.length === 64 && contactMatchesQuery(c, query))
            .slice(0, MAX_MATCHES)
        : [],
    [contacts, query]
  );
  const pick = (c: Contact) => {
    setText('');
    onPick(c.public_key.toLowerCase());
  };
  return (
    <form
      role="search"
      className="relative w-full sm:w-56"
      onSubmit={(e) => {
        e.preventDefault();
        if (matches[0]) pick(matches[0]);
      }}
    >
      <Input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('link_walk_find')}
        aria-label={t('link_walk_find')}
        className="h-9"
      />
      {query && (
        <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-md border border-border bg-popover p-1 text-sm text-popover-foreground shadow-md">
          {matches.map((c) => (
            <li key={c.public_key}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="flex w-full justify-start gap-2 px-2 font-normal pointer-coarse:min-h-10"
                onClick={() => pick(c)}
              >
                <span className="min-w-0 flex-1 truncate text-left">{displayName(c)}</span>
                <span className="font-mono text-tiny text-muted-foreground">
                  {c.public_key.slice(0, 6)}
                </span>
              </Button>
            </li>
          ))}
          {matches.length === 0 && (
            <li className="px-2 py-1.5 text-muted-foreground">{t('link_walk_find_none')}</li>
          )}
        </ul>
      )}
    </form>
  );
}
