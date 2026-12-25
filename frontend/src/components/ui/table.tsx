import * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * The shared table set. Each part is the plain element with the app's most
 * common look as default classes; pass `className` to adjust (tailwind-merge
 * lets a caller's class win).
 *
 *   <TableScroll>
 *     <Table>
 *       <TableHeader>
 *         <TableRow className="text-left text-muted-foreground">
 *           <SortableTableHead sort={dir} onSort={...}>Name</SortableTableHead>
 *           <TableHead>Seen</TableHead>
 *         </TableRow>
 *       </TableHeader>
 *       <TableBody>
 *         <TableRow><TableCell>...</TableCell></TableRow>
 *       </TableBody>
 *     </Table>
 *   </TableScroll>
 *
 * Virtualised or very custom tables (Contact Manager, packet feed) build their
 * own; see the exception list in eslint.config.js.
 */

type ScrollEdges = { left: boolean; right: boolean };

/**
 * Horizontal scroll for a table, with a soft shadow at an edge that has more
 * columns behind it. Nothing extra is drawn while the table fits.
 * `className` goes on the scrolling box (border, rounding, background);
 * `outerClassName` on the positioned box around it (margins, flex sizing).
 * Set `shadow={false}` on a box that already has `table-scroll-cue`.
 */
function TableScroll({
  className,
  outerClassName,
  shadow = true,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { outerClassName?: string; shadow?: boolean }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [edges, setEdges] = React.useState<ScrollEdges>({ left: false, right: false });

  React.useEffect(() => {
    const el = ref.current;
    if (!el || !shadow) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      const next = { left: el.scrollLeft > 1, right: max - el.scrollLeft > 1 };
      setEdges((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(el);
    if (el.firstElementChild) observer?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [shadow]);

  return (
    <div className={cn('relative', outerClassName)}>
      <div ref={ref} className={cn('overflow-x-auto', className)} {...props}>
        {children}
      </div>
      {edges.left && (
        <span
          aria-hidden="true"
          data-table-shadow="left"
          className="pointer-events-none absolute inset-y-0 left-0 w-3 bg-linear-to-r from-foreground/25 to-transparent"
        />
      )}
      {edges.right && (
        <span
          aria-hidden="true"
          data-table-shadow="right"
          className="pointer-events-none absolute inset-y-0 right-0 w-3 bg-linear-to-l from-foreground/25 to-transparent"
        />
      )}
    </div>
  );
}

function Table({ className, ...props }: React.ComponentProps<'table'>) {
  return <table data-slot="table" className={cn('w-full text-xs', className)} {...props} />;
}

function TableHeader(props: React.ComponentProps<'thead'>) {
  return <thead {...props} />;
}

function TableBody(props: React.ComponentProps<'tbody'>) {
  return <tbody {...props} />;
}

function TableRow(props: React.ComponentProps<'tr'>) {
  return <tr {...props} />;
}

function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th data-slot="table-head" className={cn('px-2 py-1 font-medium', className)} {...props} />
  );
}

function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return <td data-slot="table-cell" className={cn('px-2 py-1', className)} {...props} />;
}

export type TableSortDirection = 'asc' | 'desc';

/**
 * A header cell that sorts its column: click, Enter or Space calls `onSort`;
 * `sort` is this column's direction, or null when another column sorts. Shows
 * nothing of its own: put the caller's arrow in `children`.
 */
function SortableTableHead({
  sort,
  onSort,
  className,
  onKeyDown,
  ...props
}: Omit<React.ComponentProps<'th'>, 'onClick'> & {
  sort: TableSortDirection | null;
  onSort: () => void;
}) {
  return (
    <TableHead
      scope="col"
      tabIndex={0}
      aria-sort={sort === 'asc' ? 'ascending' : sort === 'desc' ? 'descending' : 'none'}
      className={cn('cursor-pointer select-none', className)}
      onClick={onSort}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSort();
        }
      }}
      {...props}
    />
  );
}

export {
  TableScroll,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  SortableTableHead,
};
