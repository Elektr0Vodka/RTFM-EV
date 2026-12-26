/**
 * Mesh Health > Link walk, for an observer or for Merged: one node with the links that
 * the chosen sources reported around it. Only reads what is stored.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';

import { api } from '../../api';
import { useT } from '../../i18n';
import { setViewpointWalk, useViewpoint } from '../../stores/viewpointStore';
import type { Contact, RadioConfig } from '../../types';
import { contactTypeLabel } from '../../utils/contactTypeLabel';
import { errorText } from '../../utils/localizedError';
import { formatTime } from '../../utils/messageParser';
import { byStrength, neighboursOf, type ViewpointNeighbour } from '../../utils/viewpointMesh';
import { useRefreshed } from '../lanObservers/useRefreshed';
import { LinkWalkGraph, type GraphLink } from '../linkWalk/LinkWalkGraph';
import { TIER_COLOR, lineStyle, nextTrail, snrText, snrTier } from '../linkWalk/linkWalk';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Loading } from '../ui/loading';
import { ViewpointLinkDetail } from './ViewpointLinkDetail';
import { useViewpointNodes } from './useViewpointMesh';

const DAYS = 7;
const MAX_MATCHES = 8;

export function ViewpointLinkWalk({
  node,
  refreshKey,
  contacts,
  config,
}: {
  /** The node in the address, where to start; null starts at our own radio in Merged, else at
   * the first observer. The nodes walked to from there are in the viewpoint store. */
  node: string | null;
  /** Another number asks for everything again. */
  refreshKey: number;
  contacts: Contact[];
  config: RadioConfig | null;
}) {
  const t = useT();
  const { ownRadio, shown, observers, historyDays, walkNode } = useViewpoint();
  const {
    nodes,
    resolve,
    loaded,
    error,
    filling,
    more: moreNodes,
  } = useViewpointNodes(contacts, config, refreshKey);
  const days = Math.min(DAYS, historyDays);
  const self = (ownRadio && config?.public_key?.toLowerCase()) || null;
  const centre = walkNode ?? node ?? self ?? shown[0]?.public_key ?? null;
  const [trail, setTrail] = useState<string[]>([]);
  const [text, setText] = useState('');
  /** The link that is looked at; only here, never in the address. */
  const [opened, setOpened] = useState<{ from: string; to: string } | null>(null);
  // Another viewpoint can start at another node: that is another link, so back to the walk.
  if (opened && opened.from !== centre) setOpened(null);
  useEffect(() => {
    if (centre) setTrail((before) => nextTrail(before, centre));
  }, [centre]);
  const walked = centre ? nextTrail(trail, centre) : [];

  const byKey = useMemo(() => new Map(nodes.map((known) => [known.node_key, known])), [nodes]);
  // Our own part only for a node our own radio knows: the rest is not its business.
  const askOwn = ownRadio && (centre === self || byKey.get(centre ?? '')?.own === true);
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!centre) return null;
      const since = Math.floor(Date.now() / 1000) - days * 86400;
      const [own, lan] = await Promise.all([
        askOwn ? api.getNodeLinks(centre, signal, days) : null,
        shown.length === 0
          ? null
          : api.lanLinks(
              { observers: shown.map((o) => o.public_key), since, node: centre },
              signal
            ),
      ]);
      return { centre, own, lan: lan?.links ?? [], more: lan?.more ?? false };
    },
    [centre, askOwn, shown, days]
  );
  const { value, error: linksError } = useRefreshed(load, refreshKey);
  const answer = value?.centre === centre ? value : null;

  const { links, unsure } = useMemo(() => {
    if (!answer) return { links: [], unsure: 0 };
    const { neighbours, unsure } = neighboursOf(answer.centre, answer.lan, resolve);
    const known = new Map(neighbours.map((neighbour) => [neighbour.id, neighbour]));
    for (const { peer, snr, last_seen, ...link } of answer.own?.links ?? []) {
      const id = peer.pubkey.toLowerCase();
      const same = known.get(id);
      const ours: ViewpointNeighbour = {
        data_source: 'lan_observer',
        id,
        known: !peer.is_prefix,
        heard_at: Math.max(last_seen ?? 0, same?.heard_at ?? 0),
        snr: snr ?? same?.snr ?? null,
        measured:
          same?.measured === true || lineStyle({ peer, snr, last_seen, ...link }) === 'measured',
        observers: same?.observers ?? [],
        own: true,
      };
      known.set(id, ours);
    }
    return { links: [...known.values()].sort(byStrength), unsure };
  }, [answer, resolve]);

  const nameOf = (key: string) =>
    byKey.get(key)?.name ??
    observers.find(({ public_key }) => public_key === key)?.name ??
    key.slice(0, 12);
  const letterOf = (key: string) => {
    const role = byKey.get(key)?.role;
    return role ? contactTypeLabel(role, t).charAt(0) : '';
  };
  const graph: GraphLink[] = links.map((link) => ({
    key: link.id,
    name: nameOf(link.id),
    letter: letterOf(link.id),
    snr: link.snr,
    style: link.measured ? 'measured' : 'relay',
    walkable: link.known,
  }));
  const query = text.trim().toLowerCase();
  const matches = query
    ? nodes
        .filter(
          ({ name, node_key: key }) =>
            (name ?? '').toLowerCase().includes(query) || key.startsWith(query)
        )
        .slice(0, MAX_MATCHES)
    : [];
  const failed = error ?? linksError;

  if (opened) {
    return (
      <ViewpointLinkDetail
        a={opened.from}
        b={opened.to}
        contacts={contacts}
        config={config}
        refreshKey={refreshKey}
        onBack={() => setOpened(null)}
      />
    );
  }
  return (
    <div className="min-w-0 space-y-3" data-testid="viewpoint-link-walk">
      <p className="text-xs text-muted-foreground">{t('viewpoint_walk_caption', { days })}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={walked.length < 2}
          onClick={() => setViewpointWalk(walked[walked.length - 2])}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('link_walk_back')}
        </Button>
        <div className="relative w-full sm:w-64">
          <Input
            type="search"
            className="h-9"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={t('link_walk_find')}
            aria-label={t('link_walk_find')}
          />
          {query && (
            <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-md border border-border bg-popover p-1 text-sm text-popover-foreground shadow-md">
              {matches.map(({ node_key: key }) => (
                <li key={key}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="flex w-full justify-start gap-2 px-2 font-normal pointer-coarse:min-h-10"
                    onClick={() => {
                      setText('');
                      setViewpointWalk(key);
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate text-left">{nameOf(key)}</span>
                    <span className="font-mono text-tiny text-muted-foreground">
                      {key.slice(0, 6)}
                    </span>
                  </Button>
                </li>
              ))}
              {matches.length === 0 && (
                <li className="px-2 py-1.5 text-muted-foreground">{t('link_walk_find_none')}</li>
              )}
            </ul>
          )}
        </div>
      </div>
      {failed != null && (
        <p className="text-xs text-destructive" role="alert">
          {errorText(failed, t)}
        </p>
      )}
      {filling && (
        <p className="text-xs text-muted-foreground" role="status">
          {t('viewpoint_mesh_filling')}
        </p>
      )}
      {(moreNodes || answer?.more) && (
        <p className="text-xs text-muted-foreground" role="status">
          {t('viewpoint_mesh_more')}
        </p>
      )}
      {!centre && <p className="text-compact text-muted-foreground">{t('link_walk_pick_start')}</p>}
      {centre && failed == null && (!loaded || !answer) && <Loading />}
      {centre && loaded && answer && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section className="min-w-0 space-y-2 rounded-md border border-border/60 p-3">
            <h3 className="break-words text-xs text-muted-foreground">
              {t('link_walk_graph_title', { name: nameOf(centre), count: links.length })}
            </h3>
            {links.length === 0 ? (
              <p className="text-compact">{t('viewpoint_walk_empty', { days })}</p>
            ) : (
              <LinkWalkGraph
                centre={{ name: nameOf(centre), letter: letterOf(centre) }}
                links={graph}
                onWalk={setViewpointWalk}
              />
            )}
            {unsure > 0 && (
              <p className="text-xs text-muted-foreground">
                {t('viewpoint_walk_unsure', { count: unsure })}
              </p>
            )}
          </section>
          <section className="min-w-0 space-y-2 rounded-md border border-border/60 p-3">
            <h3 className="text-xs text-muted-foreground">{t('link_walk_list_title')}</h3>
            <ul
              className="divide-y divide-border/60 lg:max-h-[26rem] lg:overflow-y-auto"
              data-testid="viewpoint-walk-list"
            >
              {links.map((link) => (
                <li key={link.id} className="space-y-1 py-2">
                  <div className="flex items-center gap-2 text-sm">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: TIER_COLOR[snrTier(link.snr)] }}
                      aria-hidden="true"
                    />
                    {link.known ? (
                      <Button
                        type="button"
                        variant="link"
                        size="inline"
                        className="min-w-0 flex-1 justify-start text-foreground pointer-coarse:min-h-10"
                        title={t('link_walk_walk_to', { name: nameOf(link.id) })}
                        onClick={() => setViewpointWalk(link.id)}
                      >
                        <span className="truncate">{nameOf(link.id)}</span>
                      </Button>
                    ) : (
                      <span
                        className="min-w-0 flex-1 truncate font-mono text-xs"
                        title={t('link_walk_prefix_hint')}
                      >
                        {link.id}
                      </span>
                    )}
                    <span className="shrink-0 text-xs">
                      {link.snr === null
                        ? t('link_walk_no_snr')
                        : t('link_walk_db', { value: snrText(link.snr) })}
                    </span>
                  </div>
                  {link.known && link.id !== centre && (
                    <Button
                      type="button"
                      variant="link"
                      size="inline"
                      className="ml-4 text-tiny pointer-coarse:min-h-10"
                      onClick={() => setOpened({ from: centre, to: link.id })}
                    >
                      {t('viewpoint_link_open')}
                    </Button>
                  )}
                  <p className="pl-4 text-tiny text-muted-foreground">
                    {[
                      ...(link.own ? [t('viewpoint_own')] : []),
                      ...link.observers.map(
                        (key) => observers.find((o) => o.public_key === key)?.name ?? nameOf(key)
                      ),
                    ].join(', ')}
                    {link.heard_at > 0 && ` · ${formatTime(link.heard_at)}`}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
