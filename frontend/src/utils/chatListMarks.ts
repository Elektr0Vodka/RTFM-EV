// Chat list: the groups its jump rail points at, made from the rows as shown.
import type { ChatListSort } from './chatListPreference';
import { chatListHeardTime, type ChatListEntry } from './chatListRows';
import {
  groupMarks,
  markKey,
  mergeMarks,
  spreadMarks,
  timeGrouper,
  type ListMark,
} from './listMarks';

/** Moves a section's marks to where the section starts in the list. */
const shift = (marks: ListMark[], by: number, section: string): ListMark[] =>
  marks.map((mark) => ({ ...mark, id: `${section}:${mark.id}`, start: mark.start + by }));

/** Chats with messages by date, then those without by when the contact was last heard. */
function recentMarks(rows: ChatListEntry[], max: number, now: Date): ListMark[] {
  const firstQuiet = rows.findIndex((row) => !row.time);
  const split = firstQuiet < 0 ? rows.length : firstQuiet;
  const group = timeGrouper(now);
  const dated = groupMarks(rows.slice(0, split), (row) => group(row.time));
  const quiet = groupMarks(rows.slice(split), (row) => group(chatListHeardTime(row)));
  // Each part gives up marks of its own, so no mark spans both.
  let [forDated, forQuiet] = [dated.length, quiet.length];
  while (forDated + forQuiet > max && forDated + forQuiet > 2) {
    if (forDated > forQuiet) forDated--;
    else forQuiet--;
  }
  return [
    ...shift(mergeMarks(dated, forDated), 0, 'message'),
    ...shift(mergeMarks(quiet, forQuiet), split, 'heard').map((mark): ListMark => {
      // Blocked chats show no messages at all, so nothing is said about them.
      if (rows[mark.start].blocked) return mark;
      return {
        ...mark,
        label:
          mark.id === 'heard:never'
            ? markKey('chat_rail_no_messages')
            : { kind: 'quiet', when: mark.label },
      };
    }),
  ];
}

/**
 * The marks for the rows as shown, in their order, together covering every row
 * once. The list puts favourites first in both sorts, so they are one mark,
 * unless there is nothing else. Empty when there is nothing to jump between.
 */
export function chatListMarks(
  rows: ChatListEntry[],
  sort: ChatListSort,
  { max, now }: { max: number; now: Date }
): ListMark[] {
  const firstOther = rows.findIndex((row) => !row.favorite);
  const favorites = Math.max(0, firstOther);
  const rest = favorites > 0 ? rows.slice(favorites) : rows;
  const room = favorites > 0 ? max - 1 : max;
  const marks =
    sort === 'name'
      ? spreadMarks(
          rest.map((row) => ({ label: row.name, key: row.id })),
          true,
          room
        )
      : recentMarks(rest, room, now);
  const all = shift(marks, favorites, 'rest');
  if (favorites > 0) {
    all.unshift({
      id: 'favorites',
      start: 0,
      count: favorites,
      label: markKey('chat_list_filter_favorites'),
    });
  }
  const fitting = mergeMarks(all, max);
  return fitting.length < 2 ? [] : fitting;
}
