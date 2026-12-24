import { lazy, Suspense, useMemo } from 'react';

import type { SpamGuardController } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import { CONTACT_TYPE_REPEATER } from '../../types';
import type { Contact, SpamGuardState } from '../../types';
import { Button } from '../ui/button';
import type { SpamSourcePoint } from './SpamSourcesMap';
import { formatDuration } from './spamGuardText';
import { SpamListGroup } from './SpamListGroup';
import { useShowMore } from './useShowMore';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from '../ui/table';

const SpamSourcesMap = lazy(() =>
  import('./SpamSourcesMap').then((m) => ({ default: m.SpamSourcesMap }))
);

const DIRECT = 'DIRECT';
const PAGE = 20;
/** In a narrow page each row is a block of its own, with the buttons under it. */
const ROW = 'border-t border-border/60 @max-lg:grid @max-lg:grid-cols-3 @max-lg:py-1.5';
const WIDE_CELL = '@max-lg:col-span-3';
const LABEL = 'mr-1 text-muted-foreground @lg:hidden';

function hasLocation(contact: Contact): contact is Contact & { lat: number; lon: number } {
  return (
    typeof contact.lat === 'number' &&
    typeof contact.lon === 'number' &&
    (contact.lat !== 0 || contact.lon !== 0)
  );
}

/**
 * Which repeaters spam enters the mesh through. A route only carries the first
 * bytes of a repeater's key, and a short code is shared by several repeaters,
 * so every repeater that fits is listed as a candidate; nothing is guessed.
 */
export function SpamSourcesTab({
  state,
  guard,
  contacts,
}: {
  state: SpamGuardState;
  guard: SpamGuardController;
  contacts: Contact[];
}) {
  const t = useT();
  const now = Date.now() / 1000;
  const disabled = guard.busy || !state.enabled;
  const repeaters = useMemo(
    () => contacts.filter((c) => c.type === CONTACT_TYPE_REPEATER),
    [contacts]
  );
  const rows = useMemo(
    () =>
      state.metrics.sources.map((source) => {
        const prefix = source.hop.toLowerCase();
        const candidates =
          source.hop === DIRECT
            ? []
            : repeaters.filter((c) => c.public_key.toLowerCase().startsWith(prefix));
        return { source, candidates };
      }),
    [state.metrics.sources, repeaters]
  );
  const points = useMemo(() => {
    const seen = new Set<string>();
    const out: SpamSourcePoint[] = [];
    for (const { source, candidates } of rows) {
      for (const contact of candidates) {
        if (!hasLocation(contact) || seen.has(contact.public_key)) continue;
        seen.add(contact.public_key);
        out.push({
          key: contact.public_key,
          lat: contact.lat,
          lon: contact.lon,
          label: `${contact.name ?? contact.public_key.slice(0, 12)} (${source.hop})`,
          blocked: source.blocked,
        });
      }
    }
    return out;
  }, [rows]);

  const { shown, remaining, showMore } = useShowMore(rows, PAGE);

  if (rows.length === 0) {
    return <p className="text-compact text-muted-foreground">{t('spam_sources_empty')}</p>;
  }

  return (
    <div className="space-y-4">
      <p className="text-compact text-muted-foreground">{t('spam_sources_desc')}</p>
      {points.length > 0 && (
        <Suspense fallback={<div className="h-72 rounded-md border border-border/60" />}>
          <SpamSourcesMap points={points} ariaLabel={t('spam_sources_map_label')} />
        </Suspense>
      )}
      <SpamListGroup
        id="sources"
        title={t('spam_tab_sources')}
        count={rows.length}
        remaining={remaining}
        onShowMore={showMore}
        className="@container"
      >
        <TableScroll>
          <Table className="w-full text-left text-compact @max-lg:block">
            <TableHeader className="text-micro uppercase tracking-wider text-muted-foreground @max-lg:sr-only">
              <TableRow>
                <TableHead className="px-2 py-1 font-medium">{t('spam_sources_col_hop')}</TableHead>
                <TableHead className="px-2 py-1 font-medium">
                  {t('spam_sources_col_candidates')}
                </TableHead>
                <TableHead className="px-2 py-1 font-medium">{t('spam_sources_col_d1')}</TableHead>
                <TableHead className="px-2 py-1 font-medium">{t('spam_sources_col_d7')}</TableHead>
                <TableHead className="px-2 py-1 font-medium">
                  {t('spam_sources_col_last')}
                </TableHead>
                <TableHead className="px-2 py-1 font-medium">
                  <span className="sr-only">{t('spam_sources_col_actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="@max-lg:block">
              {shown.map(({ source, candidates }) => (
                <TableRow key={source.hop} className={ROW} data-testid="spam-source">
                  <TableCell className={`px-2 py-1.5 font-mono text-foreground ${WIDE_CELL}`}>
                    {source.hop === DIRECT ? t('spam_path_direct') : source.hop}
                  </TableCell>
                  <TableCell
                    className={`px-2 py-1.5 wrap-break-word text-muted-foreground ${WIDE_CELL}`}
                  >
                    {candidates.length === 0
                      ? t('spam_sources_unknown')
                      : candidates.map((c) => c.name ?? c.public_key.slice(0, 12)).join(', ')}
                  </TableCell>
                  <TableCell className="px-2 py-1.5">
                    <span className={LABEL}>{t('spam_sources_col_d1')}</span>
                    {source.d1}
                  </TableCell>
                  <TableCell className="px-2 py-1.5">
                    <span className={LABEL}>{t('spam_sources_col_d7')}</span>
                    {source.d7}
                  </TableCell>
                  <TableCell className="px-2 py-1.5 text-muted-foreground">
                    <span className={LABEL}>{t('spam_sources_col_last')}</span>
                    {formatDuration(now - source.last, t)}
                  </TableCell>
                  <TableCell className={`px-2 py-1.5 ${WIDE_CELL}`}>
                    <div className="flex flex-wrap gap-1 @lg:justify-end">
                      {source.hop !== DIRECT &&
                        (source.blocked ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={disabled}
                            onClick={() =>
                              void guard.action('unblock', { key: `hop:${source.hop}` })
                            }
                          >
                            {t('spam_sources_unblock')}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={disabled}
                            onClick={() => void guard.action('block_hop', { hop: source.hop })}
                          >
                            {t('spam_sources_block')}
                          </Button>
                        ))}
                      {source.hop !== DIRECT &&
                        (source.allowed ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={disabled}
                            onClick={() => void guard.action('unallow_hop', { hop: source.hop })}
                          >
                            {t('spam_sources_unallow')}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={disabled}
                            onClick={() => void guard.action('allow_hop', { hop: source.hop })}
                          >
                            {t('spam_sources_allow')}
                          </Button>
                        ))}
                      <Button
                        size="sm"
                        variant="ghost"
                        title={t('spam_sources_remove_hint')}
                        disabled={disabled}
                        onClick={() => void guard.action('forget_source', { hop: source.hop })}
                      >
                        {t('spam_sources_remove')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableScroll>
      </SpamListGroup>
    </div>
  );
}
