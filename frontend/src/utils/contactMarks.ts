// Contacts page: the groups the jump rail beside the list points at, made from
// the rows as shown (filtered and sorted). Pure; labels are translated by
// components/contacts/contactMarkText.ts.
import type { ContactRow, ContactSortField } from './contactsTable';
import { contactGroupNames } from './contactsTable';
import {
  groupMarks,
  markKey,
  mergeMarks,
  spreadMarks,
  timeGrouper,
  type ListMark,
  type MarkGroup,
} from './listMarks';

export interface ContactMarkOptions {
  /** The most marks there is room for. */
  max: number;
  now: Date;
  groupNames: Map<string, string>;
}

function hopsGroup(hops: number | null): MarkGroup {
  if (hops === null) return { id: 'flood', label: markKey('contacts_page_flood') };
  if (hops >= 20) return { id: 'h20+', label: markKey('contacts_rail_hops_more', { from: 20 }) };
  if (hops >= 10) {
    return { id: 'h10-19', label: markKey('contacts_rail_hops_range', { from: 10, to: 19 }) };
  }
  return { id: `h${hops}`, label: markKey('contacts_page_hops_count', { count: hops }) };
}

function stateGroup(state: 'on_radio' | 'favorite' | 'blocked', yes: boolean): MarkGroup {
  return {
    id: yes ? 'yes' : 'no',
    label: markKey(`contacts_page_state_${yes ? '' : 'not_'}${state}`),
  };
}

/** The group a row belongs to; null for the sorts that spread their marks evenly. */
function grouper(
  field: ContactSortField,
  { now, groupNames }: ContactMarkOptions
): ((row: ContactRow) => MarkGroup) | null {
  switch (field) {
    case 'last_heard': {
      const group = timeGrouper(now);
      return (row) => group(row.lastHeard);
    }
    case 'first_heard': {
      const group = timeGrouper(now);
      return (row) => group(row.contact.first_seen);
    }
    case 'hops':
      return (row) => hopsGroup(row.hops);
    case 'type':
      return ({ contact: { type } }) => ({ id: `t${type}`, label: { kind: 'type', type } });
    case 'on_radio':
      return (row) => stateGroup('on_radio', row.contact.on_radio);
    case 'favorite':
      return (row) => stateGroup('favorite', row.contact.favorite);
    case 'blocked':
      return (row) => stateGroup('blocked', row.blocked);
    case 'groups':
      return (row) => {
        const name = contactGroupNames(row, groupNames)[0];
        return name
          ? { id: `g:${name}`, label: { kind: 'text', text: name } }
          : { id: 'none', label: markKey('contacts_page_group_none') };
      };
    default:
      return null;
  }
}

/**
 * The marks for the rows as shown, in their order, together covering every row
 * once. Empty when there is nothing to jump between.
 */
export function contactMarks(
  rows: ContactRow[],
  field: ContactSortField,
  options: ContactMarkOptions
): ListMark[] {
  const groupOf = grouper(field, options);
  let marks: ListMark[];
  if (!groupOf) {
    marks = spreadMarks(rows, field === 'name', options.max);
  } else {
    marks = mergeMarks(groupMarks(rows, groupOf), options.max);
  }
  return marks.length < 2 ? [] : marks;
}
