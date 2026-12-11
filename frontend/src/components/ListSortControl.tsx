import { useT } from '../i18n';
import { isNameSort, type ListSort, type ListSortState } from '../utils/listOrderPreference';
import { ListOrderControl } from './ListOrderControl';
import { SegmentedControl } from './ui/segmented';
import { Select } from './ui/select';

const SORT_LABELS: Record<ListSort, string> = {
  time: 'list_sort_time',
  message: 'list_sort_message',
  conversation: 'list_sort_conversation',
  sender: 'list_sort_sender',
};

/**
 * "Sort by" plus the direction, for the lists the server pages (Mentions,
 * Bookmarks, Message Search). Time sorts keep the Newest/Oldest first switch;
 * the name sorts get A to Z / Z to A.
 */
export function ListSortControl({
  state,
  sorts,
  className,
}: {
  state: ListSortState;
  /** The keys this list offers, `time` first. */
  sorts: readonly ListSort[];
  className?: string;
}) {
  const t = useT();
  return (
    <div className={className ?? 'flex flex-wrap items-center gap-2'} data-testid="list-sort">
      <Select
        fieldSize="xs"
        className="w-auto"
        aria-label={t('list_sort_by')}
        data-testid="list-sort-by"
        value={state.sort}
        onChange={(e) => state.setSort(e.target.value as ListSort)}
      >
        {sorts.map((sort) => (
          <option key={sort} value={sort}>
            {sort === 'time' && sorts.includes('message')
              ? t('list_sort_bookmarked')
              : t(SORT_LABELS[sort])}
          </option>
        ))}
      </Select>
      {isNameSort(state.sort) ? (
        <SegmentedControl<'asc' | 'desc'>
          size="xs"
          aria-label={t('packet_sort_label')}
          value={state.nameDirection}
          onValueChange={state.setNameDirection}
          data-testid="list-order"
          options={[
            { value: 'asc', label: t('list_sort_az'), 'data-testid': 'list-order-asc' },
            { value: 'desc', label: t('list_sort_za'), 'data-testid': 'list-order-desc' },
          ]}
        />
      ) : (
        <ListOrderControl value={state.timeOrder} onChange={state.setTimeOrder} />
      )}
    </div>
  );
}
