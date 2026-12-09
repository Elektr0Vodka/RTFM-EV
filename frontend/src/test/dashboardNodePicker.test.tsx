import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NodePicker } from '../components/dashboards/NodePicker';

const KEY_A = 'ab'.repeat(32);
const KEY_B = 'cd'.repeat(32);

const nodes = [
  { public_key: KEY_A, name: 'Repeater X', type: 2 },
  { public_key: KEY_B, name: 'Base', type: 1 },
];

const rows = () => screen.queryAllByTestId('node-picker-option');

describe('shared NodePicker', () => {
  it('filters by name and by key prefix', () => {
    render(<NodePicker nodes={nodes} value={null} onChange={vi.fn()} />);
    const search = screen.getByLabelText('Search nodes');
    fireEvent.change(search, { target: { value: 'rep' } });
    expect(rows()).toHaveLength(1);
    fireEvent.change(search, { target: { value: 'CDCD' } });
    expect(rows()).toHaveLength(1);
    expect(within(rows()[0]).getByText('Base')).toBeInTheDocument();
  });

  it('marks no node as chosen when the stored key is not in the list', () => {
    render(<NodePicker nodes={[nodes[0]]} value={'ef'.repeat(32)} onChange={vi.fn()} />);
    expect(within(rows()[0]).getByRole('button')).toHaveAttribute('aria-pressed', 'false');
  });

  it('marks the chosen node, keys compared case-insensitively', () => {
    render(<NodePicker nodes={nodes} value={KEY_A.toUpperCase()} onChange={vi.fn()} />);
    const pressed = rows().filter(
      (r) => within(r).getByRole('button').getAttribute('aria-pressed') === 'true'
    );
    expect(pressed).toHaveLength(1);
    expect(within(pressed[0]).getByText('Repeater X')).toBeInTheDocument();
  });

  it('reports the picked node, also the first one in the list', () => {
    const onChange = vi.fn();
    render(<NodePicker nodes={nodes} value={null} onChange={onChange} />);
    fireEvent.click(within(rows()[0]).getByRole('button'));
    expect(onChange).toHaveBeenCalledWith(nodes[1]);
  });

  it('shows the node type when it is known', () => {
    render(<NodePicker nodes={nodes} value={null} onChange={vi.fn()} />);
    expect(screen.getByText('Repeater')).toBeInTheDocument();
  });

  it('says loading while the list is not there yet, and when it failed', () => {
    const { rerender } = render(<NodePicker nodes={undefined} value={null} onChange={vi.fn()} />);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    rerender(<NodePicker nodes={undefined} error value={null} onChange={vi.fn()} />);
    expect(screen.getByText('Could not load the data')).toBeInTheDocument();
  });

  it('says there is nothing to pick from an empty list', () => {
    render(<NodePicker nodes={[]} value={null} onChange={vi.fn()} />);
    expect(screen.getByText('No nodes to pick from.')).toBeInTheDocument();
  });

  it('offers the own radio only when asked', () => {
    const onOwn = vi.fn();
    const { rerender } = render(<NodePicker nodes={nodes} value={null} onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Own radio' })).toBeNull();
    rerender(
      <NodePicker
        nodes={nodes}
        value={null}
        onChange={vi.fn()}
        own={{ selected: true, onSelect: onOwn }}
      />
    );
    const own = screen.getByRole('button', { name: 'Own radio' });
    expect(own).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(own);
    expect(onOwn).toHaveBeenCalled();
  });

  it('warns about an unknown node and starts the search with its name hint', () => {
    render(
      <NodePicker
        nodes={nodes}
        value={'ef'.repeat(32)}
        nameHint="Far away"
        onChange={vi.fn()}
      />
    );
    expect(screen.getByText('Node not known on this install: Far away')).toBeInTheDocument();
    expect(screen.getByLabelText('Search nodes')).toHaveValue('Far away');
  });
});
