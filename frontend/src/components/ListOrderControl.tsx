import { useT } from '../i18n';
import type { ListOrder } from '../utils/listOrderPreference';
import { SegmentedControl } from './ui/segmented';

/**
 * "Newest first / Oldest first" for a time-ordered list. The same small control
 * in the header of every list that has the choice; the wording is the one the
 * MeshDeck columns and the Packets pages use.
 */
export function ListOrderControl({
  value,
  onChange,
  className,
  'data-testid': testId = 'list-order',
}: {
  value: ListOrder;
  onChange: (order: ListOrder) => void;
  className?: string;
  'data-testid'?: string;
}) {
  const t = useT();
  return (
    <SegmentedControl<ListOrder>
      size="xs"
      aria-label={t('packet_sort_label')}
      value={value}
      onValueChange={onChange}
      className={className}
      data-testid={testId}
      options={[
        { value: 'newest', label: t('meshdeck_sort_newest'), 'data-testid': `${testId}-newest` },
        { value: 'oldest', label: t('meshdeck_sort_oldest'), 'data-testid': `${testId}-oldest` },
      ]}
    />
  );
}
