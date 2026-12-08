import type { ReactNode } from 'react';
import { useT } from '../../../../i18n';
import type { EntityBaseConfig } from './entityConfig';
import { collectionLink, metricLabel } from './metrics';
import { useEntityData, type EntityData, type EntityOk, type EntityWindow } from './useEntityData';

function nodeName(config: EntityBaseConfig, data: EntityData, ownLabel: string): string {
  if (!config.node) return ownLabel;
  const contact = data.status === 'ok' || data.status === 'no_data' ? data.contact : null;
  return contact?.name || config.node.name_hint || config.node.public_key.slice(0, 12);
}

function Muted({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

/**
 * Common frame of every entity card: the heading and the states before there
 * is a reading (not set up, loading, unknown node, no data with a link to
 * where collection is switched on). `children` draws the reading itself.
 */
export function EntityCardBody({
  config,
  win,
  children,
}: {
  config: EntityBaseConfig;
  win: EntityWindow;
  children: (data: EntityOk) => ReactNode;
}) {
  const t = useT();
  const data = useEntityData(config, win);
  const { metric } = config;

  if (data.status === 'unset' || metric === null) {
    return <Muted>{t('dashboards_entity_unset')}</Muted>;
  }
  const heading =
    config.label ||
    `${nodeName(config, data, t('dashboards_entity_own_radio'))} · ${metricLabel(metric, t)}`;

  let body: ReactNode;
  switch (data.status) {
    case 'loading':
      body = <Muted>{t('common_loading')}</Muted>;
      break;
    case 'error':
      body = <p className="text-sm text-destructive">{t('dashboards_card_error')}</p>;
      break;
    case 'unknown_node':
      body = (
        <div className="space-y-1 text-sm">
          <p>{t('dashboards_entity_unknown_node', { name: data.nameHint || '?' })}</p>
          <p className="text-muted-foreground">{t('dashboards_entity_unknown_node_hint')}</p>
        </div>
      );
      break;
    case 'unsupported':
      body = <Muted>{t('dashboards_entity_unsupported')}</Muted>;
      break;
    case 'no_data': {
      const link = data.contact ? collectionLink(data.contact, metric) : null;
      body = (
        <div className="space-y-1 text-sm">
          <p className="text-muted-foreground">{t('dashboards_entity_no_data')}</p>
          {link && (
            <a href={link.href} className="text-primary underline-offset-2 hover:underline">
              {t(link.labelKey)}
            </a>
          )}
        </div>
      );
      break;
    }
    case 'ok':
      body = children(data);
      break;
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-1">
      <div className="truncate text-xs text-muted-foreground" title={heading}>
        {heading}
      </div>
      <div className="min-h-0 flex-1">{body}</div>
    </div>
  );
}
