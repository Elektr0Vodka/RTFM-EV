import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  SortableTableHead,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from '../components/ui/table';

function Sample({ onSort = () => {}, sort = null as 'asc' | 'desc' | null }) {
  return (
    <TableScroll className="rounded border border-border">
      <Table className="text-sm">
        <TableHeader>
          <TableRow>
            <SortableTableHead sort={sort} onSort={onSort}>
              Name
            </SortableTableHead>
            <TableHead className="px-3">Seen</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>alpha</TableCell>
            <TableCell>now</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </TableScroll>
  );
}

describe('table set', () => {
  it('renders plain table elements with the default look, caller classes winning', () => {
    render(<Sample />);
    const table = screen.getByRole('table');
    expect(table).toHaveClass('w-full', 'text-sm');
    expect(table).not.toHaveClass('text-xs');
    const seen = screen.getByRole('columnheader', { name: 'Seen' });
    expect(seen).toHaveClass('px-3', 'py-1', 'font-medium');
    expect(seen).not.toHaveClass('px-2');
    expect(screen.getByRole('cell', { name: 'alpha' })).toHaveClass('px-2', 'py-1');
    expect(table.parentElement).toHaveClass('overflow-x-auto', 'rounded', 'border');
  });

  it('draws no scroll shadow while the table fits', () => {
    const { container } = render(<Sample />);
    expect(container.querySelector('[data-table-shadow]')).toBeNull();
  });

  it('sortable header: aria-sort, click, Enter and Space', () => {
    const onSort = vi.fn();
    const { rerender } = render(<Sample onSort={onSort} />);
    const name = screen.getByRole('columnheader', { name: 'Name' });
    expect(name).toHaveAttribute('aria-sort', 'none');
    expect(name).toHaveAttribute('tabindex', '0');
    fireEvent.click(name);
    fireEvent.keyDown(name, { key: 'Enter' });
    fireEvent.keyDown(name, { key: ' ' });
    fireEvent.keyDown(name, { key: 'a' });
    expect(onSort).toHaveBeenCalledTimes(3);
    rerender(<Sample onSort={onSort} sort="desc" />);
    expect(name).toHaveAttribute('aria-sort', 'descending');
  });
});
