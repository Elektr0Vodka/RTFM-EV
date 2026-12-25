import { useT } from '../../i18n';
import { SegmentedControl } from '../ui/segmented';
import type { useHeardWithin } from './viewpointRanges';

/** How far back the nodes and links of a viewpoint go. */
export function ViewpointHeardWithin({ within }: { within: ReturnType<typeof useHeardWithin> }) {
  const t = useT();
  return (
    <SegmentedControl
      size="xs"
      className="flex-wrap"
      aria-label={t('viewpoint_window')}
      value={within.id}
      onValueChange={within.choose}
      options={within.ranges.map(({ id, labelKey }) => ({ value: id, label: t(labelKey) }))}
    />
  );
}
