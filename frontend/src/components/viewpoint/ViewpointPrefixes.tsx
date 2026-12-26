/**
 * Mesh Health > Prefix collisions, for an observer or for Merged: which nodes the chosen
 * sources know share the first bytes of their key. Worked out in the browser.
 */
import { useMemo, useState } from 'react';

import { useT } from '../../i18n';
import { useViewpoint } from '../../stores/viewpointStore';
import type { Contact, RadioConfig } from '../../types';
import { contactTypeLabel } from '../../utils/contactTypeLabel';
import { prefixUse } from '../../utils/viewpointReports';
import { StatTile } from '../meshHealthShared';
import { AssessmentPill, PrefixMatrix, byteHex } from '../PrefixMatrix';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Loading } from '../ui/loading';
import { SegmentedControl } from '../ui/segmented';
import { useViewpointNodes } from './useViewpointMesh';
import { useViewpointNames } from './useViewpointNames';
import { ViewpointNotes } from './viewpointTable';

const WIDTHS = [1, 2, 3];
const STEP = 50;

export function ViewpointPrefixes({
  refreshKey,
  contacts,
  config,
}: {
  refreshKey: number;
  contacts: Contact[];
  config: RadioConfig | null;
}) {
  const t = useT();
  const { ownRadio } = useViewpoint();
  const { nodes, loaded, error, filling, more } = useViewpointNodes(contacts, config, refreshKey);
  const { nameOf } = useViewpointNames(nodes);
  const [width, setWidth] = useState(1);
  const [byte, setByte] = useState<number | null>(null);
  const [limit, setLimit] = useState(STEP);
  const use = useMemo(() => prefixUse(nodes, width), [nodes, width]);
  const space = 256 ** width;
  const groups =
    byte === null
      ? use.groups
      : use.groups.filter(({ prefix }) => prefix.startsWith(byteHex(byte)));

  return (
    <>
      <p className="text-xs text-muted-foreground">{t('viewpoint_prefix_caption')}</p>
      <SegmentedControl
        className="flex-nowrap"
        aria-label={t('mesh_health_pc_width_label')}
        value={String(width)}
        onValueChange={(value) => {
          setWidth(Number(value));
          setByte(null);
        }}
        options={WIDTHS.map((size) => ({
          value: String(size),
          label: t(`mesh_health_pc_width_${size}b`),
        }))}
      />
      <ViewpointNotes
        error={error}
        notes={[filling && t('viewpoint_mesh_filling'), more && t('viewpoint_mesh_more')]}
      />
      {!loaded && error == null && <Loading />}
      {loaded && (
        <>
          <div
            data-slot="stat-strip"
            data-testid="viewpoint-prefix-tiles"
            className="grid grid-cols-2 gap-2 md:grid-cols-4"
          >
            <StatTile label={t('viewpoint_adverts_nodes')} value={nodes.length} />
            <StatTile
              label={t('mesh_health_pc_stat_space_used')}
              value={`${((use.distinct / space) * 100).toFixed(width > 1 ? 3 : 1)}%`}
              sub={`${use.distinct} / ${space.toLocaleString()}`}
            />
            <StatTile
              label={t('mesh_health_pc_stat_colliding_prefixes')}
              value={use.groups.length}
            />
            <StatTile
              label={t('mesh_health_pc_stat_colliding_nodes')}
              value={use.colliding_nodes}
            />
          </div>
          <div data-testid="viewpoint-prefix-matrix">
            <PrefixMatrix matrix={use.matrix} selected={byte} onSelect={setByte} />
          </div>
          {groups.length === 0 ? (
            <p className="text-compact text-muted-foreground">
              {byte === null
                ? t('mesh_health_pc_empty')
                : t('mesh_health_pc_empty_cell', { prefix: byteHex(byte).toUpperCase() })}
            </p>
          ) : (
            <ul
              className="divide-y divide-border rounded-md border border-border"
              data-testid="viewpoint-prefixes"
            >
              {groups.slice(0, limit).map((group) => (
                <li key={group.prefix} className="space-y-1 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold">{group.prefix}</span>
                    <span className="text-tiny text-muted-foreground">
                      {t('viewpoint_nodes_count', { count: group.nodes.length })}
                    </span>
                    <AssessmentPill group={group} />
                  </div>
                  <ul className="space-y-0.5 text-xs">
                    {group.nodes.map((node) => (
                      <li key={node.node_key} className="flex flex-wrap items-center gap-x-2">
                        <span className="min-w-0 break-words">{nameOf(node.node_key)}</span>
                        <span className="text-muted-foreground">
                          {contactTypeLabel(node.role, t)} ·{' '}
                          <span className="font-mono">{node.node_key.slice(0, 12)}</span>
                        </span>
                        {ownRadio && !node.own && (
                          <Badge className="bg-primary/15 text-foreground">
                            {t('viewpoint_not_own')}
                          </Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
          {groups.length > limit && (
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
    </>
  );
}
