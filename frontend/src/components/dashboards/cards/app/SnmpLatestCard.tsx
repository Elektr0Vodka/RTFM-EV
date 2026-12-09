import { useT } from '../../../../i18n';
import { SnmpLatestDashboard } from '../../../snmp/SnmpLatestDashboard';
import { SnmpValueGroups } from '../../../snmp/SnmpValueGroups';
import type { CardRenderProps, CardSettingsProps } from '../../cardTypes';
import { useSharedQuery } from '../../data/sharedQuery';
import { ageText } from './ageText';
import { SNMP_NODES_KEY, fetchSnmpNodes } from './appData';
import { CardEmpty, CardError, CardLoading } from './CardState';
import { NodePicker } from '../../NodePicker';
import { findNode, parseNodeRef, type NodeRef } from './nodeRef';
import { SettingSelect } from './SettingSelect';
import { UnknownNodeNotice } from './UnknownNodeNotice';

export type SnmpLayout = 'list' | 'dashboard';

export interface SnmpLatestConfig {
  node: NodeRef | null;
  layout: SnmpLayout;
}

export function parseSnmpLatestConfig(v: unknown): SnmpLatestConfig {
  const raw = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    node: parseNodeRef(raw.node),
    layout: raw.layout === 'dashboard' ? 'dashboard' : 'list',
  };
}

const SNMP_REFRESH_MS = 60_000;

/**
 * The newest stored SNMP poll of one node. Reads what the scheduled polls
 * stored; never polls (Poll now stays on the SNMP page).
 */
export function SnmpLatestCard({ card, editing }: CardRenderProps<SnmpLatestConfig>) {
  const t = useT();
  const config = parseSnmpLatestConfig(card.config);
  const { data, error, loading } = useSharedQuery(SNMP_NODES_KEY, fetchSnmpNodes, {
    refreshMs: SNMP_REFRESH_MS,
  });
  if (!config.node) return <CardEmpty text={t('dashboards_app_pick_node')} />;
  if (loading) return <CardLoading />;
  if (error && !data) return <CardError />;
  const node = findNode(data, config.node.public_key);
  if (!node) return <UnknownNodeNotice hint={config.node.name_hint} editing={editing} />;
  if (!node.latest) return <CardEmpty text={t('dashboards_app_snmp_no_poll')} />;
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="truncate font-semibold">{node.name ?? config.node.name_hint}</span>
        <span className="shrink-0 text-muted-foreground">{ageText(node.latest.timestamp, t)}</span>
      </div>
      {config.layout === 'dashboard' ? (
        <SnmpLatestDashboard values={node.latest.values} />
      ) : (
        <SnmpValueGroups values={node.latest.values} className="space-y-2" />
      )}
    </div>
  );
}

export function SnmpLatestSettings({ config, onChange }: CardSettingsProps<SnmpLatestConfig>) {
  const t = useT();
  const c = parseSnmpLatestConfig(config);
  const { data, error } = useSharedQuery(SNMP_NODES_KEY, fetchSnmpNodes);
  return (
    <div className="space-y-3">
      <NodePicker
        nodes={data}
        error={Boolean(error)}
        value={c.node?.public_key ?? null}
        onChange={(n) =>
          onChange({ ...c, node: { public_key: n.public_key, name_hint: n.name ?? '' } })
        }
      />
      <SettingSelect
        label={t('dashboards_app_snmp_layout_label')}
        value={c.layout}
        options={[
          { value: 'list', label: t('dashboards_app_snmp_layout_list') },
          { value: 'dashboard', label: t('dashboards_app_snmp_layout_dashboard') },
        ]}
        onChange={(layout) => onChange({ ...c, layout })}
      />
    </div>
  );
}
