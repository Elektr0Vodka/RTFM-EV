import { AlertTriangle } from 'lucide-react';

import { useT } from '../i18n';

/** Warning sign for a node that uses fewer path hash bytes than our radio. */
export function NarrowHashMarker({ nodeBytes, ownBytes }: { nodeBytes: number; ownBytes: number }) {
  const t = useT();
  const label = t('hash_width_narrow_marker_title', { node: nodeBytes, own: ownBytes });
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex shrink-0">
      <AlertTriangle aria-hidden="true" className="h-3 w-3 text-warning-text" />
    </span>
  );
}
