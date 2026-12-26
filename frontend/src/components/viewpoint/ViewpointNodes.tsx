/**
 * The Contacts page while the viewpoint is an observer or Merged: the nodes those
 * sources heard. A list to read: a node that only an observer heard is no contact, unless
 * the user allows adding one and does so (`viewpointActions.ts`). Nothing here messages,
 * copies or exports one.
 */
import { useMemo, useState } from 'react';
import { BookUser } from 'lucide-react';

import { useT } from '../../i18n';
import { setViewpointWalk, useViewpoint } from '../../stores/viewpointStore';
import type { Contact, RadioConfig } from '../../types';
import { contactTypeLabel } from '../../utils/contactTypeLabel';
import { errorText } from '../../utils/localizedError';
import { formatTime } from '../../utils/messageParser';
import type { ViewpointNode } from '../../utils/viewpointMesh';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Loading } from '../ui/loading';
import { PageBody, PageHeader, PageShell } from '../ui/page';
import { Select } from '../ui/select';
import { AddNodeButton } from './AddNodeButton';
import { useViewpointNodes } from './useViewpointMesh';
import { ViewpointHeardWithin } from './ViewpointHeardWithin';
import { useHeardWithin } from './viewpointRanges';
import { ViewpointReports } from './ViewpointReports';

const STEP = 100;
const ROLES = [1, 2, 3, 4];

export function ViewpointNodes({
  contacts,
  config,
  onOpenLinkWalk,
}: {
  contacts: Contact[];
  config: RadioConfig | null;
  /** Opens Link walk; the node is in the viewpoint store. */
  onOpenLinkWalk: () => void;
}) {
  const t = useT();
  const { ownRadio } = useViewpoint();
  const within = useHeardWithin();
  const { nodes, ours, loaded, error, more, filling } = useViewpointNodes(contacts, config);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('all');
  const [sort, setSort] = useState('heard');
  const [extraOnly, setExtraOnly] = useState('all');
  const [limit, setLimit] = useState(STEP);

  const found = useMemo(() => {
    const since = Math.floor(Date.now() / 1000) - within.hours * 3600;
    const text = query.trim().toLowerCase();
    const matches = (node: ViewpointNode) =>
      node.heard_at >= since &&
      (role === 'all' || node.role === Number(role)) &&
      (extraOnly === 'all' || !ownRadio || !node.own) &&
      (!text || (node.name ?? '').toLowerCase().includes(text) || node.node_key.startsWith(text));
    const list = nodes.filter(matches);
    if (sort === 'name') {
      const { compare } = new Intl.Collator(undefined, { sensitivity: 'base' });
      list.sort((a, b) => compare(a.name ?? a.node_key, b.name ?? b.node_key));
    }
    return list;
  }, [nodes, within.hours, query, role, sort, extraOnly, ownRadio]);

  return (
    <PageShell>
      <PageHeader icon={BookUser} title={t('nav_contact_manager')} />
      <PageBody className="space-y-3">
        <p className="text-xs text-muted-foreground">{t('viewpoint_nodes_caption')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="search"
            className="h-9 w-full sm:w-64"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('viewpoint_nodes_search')}
            aria-label={t('viewpoint_nodes_search')}
          />
          <Select
            fieldSize="sm"
            className="w-auto"
            aria-label={t('viewpoint_nodes_role')}
            value={role}
            onChange={(event) => setRole(event.target.value)}
          >
            <option value="all">{t('viewpoint_nodes_all_roles')}</option>
            {ROLES.map((type) => (
              <option key={type} value={type}>
                {contactTypeLabel(type, t)}
              </option>
            ))}
          </Select>
          {ownRadio && (
            <Select
              fieldSize="sm"
              className="w-auto"
              aria-label={t('viewpoint_nodes_which')}
              value={extraOnly}
              onChange={(event) => setExtraOnly(event.target.value)}
            >
              <option value="all">{t('viewpoint_nodes_all')}</option>
              <option value="extra">{t('viewpoint_not_own')}</option>
            </Select>
          )}
          <Select
            fieldSize="sm"
            className="w-auto"
            aria-label={t('viewpoint_nodes_sort')}
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="heard">{t('viewpoint_nodes_sort_heard')}</option>
            <option value="name">{t('viewpoint_nodes_sort_name')}</option>
          </Select>
          <ViewpointHeardWithin within={within} />
        </div>
        {error != null && (
          <p className="text-xs text-destructive" role="alert">
            {errorText(error, t)}
          </p>
        )}
        {!loaded && error == null && <Loading />}
        {filling && (
          <p className="text-xs text-muted-foreground" role="status">
            {t('viewpoint_mesh_filling')}
          </p>
        )}
        {more && (
          <p className="text-xs text-muted-foreground" role="status">
            {t('viewpoint_mesh_more')}
          </p>
        )}
        {loaded && (
          <>
            <p className="text-xs text-muted-foreground" data-testid="viewpoint-node-count">
              {t('viewpoint_nodes_count', { count: found.length })}
            </p>
            <ul className="divide-y divide-border rounded-md border border-border empty:hidden">
              {found.slice(0, limit).map((node) => (
                <li
                  key={node.node_key}
                  data-testid="viewpoint-node"
                  className="grid gap-x-4 gap-y-1 px-3 py-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 break-words text-sm font-medium">
                        {node.name ?? node.node_key.slice(0, 12)}
                      </span>
                      {ownRadio && !node.own && (
                        <Badge className="bg-primary/15 text-foreground">
                          {t('viewpoint_not_own')}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {contactTypeLabel(node.role, t)} ·{' '}
                      <span className="font-mono">{node.node_key.slice(0, 12)}</span> ·{' '}
                      {formatTime(node.heard_at)}
                    </p>
                  </div>
                  <ViewpointReports node={node} />
                  <div className="flex flex-wrap gap-2 justify-self-start self-center">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        setViewpointWalk(node.node_key);
                        onOpenLinkWalk();
                      }}
                    >
                      {t('viewpoint_show_links')}
                    </Button>
                    <AddNodeButton node={node} ours={ours} />
                  </div>
                </li>
              ))}
            </ul>
            {found.length > limit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setLimit(limit + STEP)}
              >
                {t('viewpoint_nodes_show_more')}
              </Button>
            )}
          </>
        )}
      </PageBody>
    </PageShell>
  );
}
