import { useMemo } from 'react';

import { useT } from '../../i18n';
import { useViewpoint } from '../../stores/viewpointStore';
import type { ViewpointNode } from '../../utils/viewpointMesh';

/** Names for the lists of a viewpoint: always text, never a link to a page of our own. */
export function useViewpointNames(nodes: ViewpointNode[]) {
  const t = useT();
  const { observers } = useViewpoint();
  return useMemo(() => {
    const names = new Map(nodes.map(({ node_key, name }) => [node_key, name]));
    const observerName = (key: string) =>
      observers.find(({ public_key }) => public_key === key)?.name ?? key.slice(0, 12);
    return {
      /** A node by its key; an end that is not known whose it is stays as it was heard. */
      nameOf: (key: string) =>
        names.get(key) ?? (key.length === 64 ? observerName(key) : key.toUpperCase()),
      /** Who heard something; null: our own radio. */
      sourceName: (key: string | null) => (key === null ? t('viewpoint_own') : observerName(key)),
    };
  }, [nodes, observers, t]);
}
