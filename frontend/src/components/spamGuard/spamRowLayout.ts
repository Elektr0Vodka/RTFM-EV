/**
 * Layout of a Spam Guard row with buttons. The list measures its own width
 * (`ROW_LIST`), so the sidebar does not matter: the text takes the free width
 * and wraps, the buttons keep a column on the right, and in a narrow list they
 * sit under the text.
 */
export const ROW_LIST = '@container';
export const ROW_GRID =
  'grid grid-cols-1 gap-x-3 gap-y-2 @lg:grid-cols-[minmax(10rem,1fr)_auto] @lg:items-start';
export const ROW_ACTIONS = 'flex flex-wrap items-center gap-1 @lg:justify-end';
/** A row with one small link or "×": it stays on the right at every width. */
export const ROW_COMPACT = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2';
