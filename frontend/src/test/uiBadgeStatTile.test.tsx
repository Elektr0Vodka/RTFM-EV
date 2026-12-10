import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Badge } from '../components/ui/badge';
import { StatTile } from '../components/ui/stat-tile';
import { StatTile as MeshHealthStatTile } from '../components/meshHealthShared';

describe('Badge', () => {
  it('appends the tone to the base classes as given', () => {
    render(
      <Badge className="bg-success/15 text-success" title="hint" data-testid="b">
        OK
      </Badge>
    );
    const el = screen.getByTestId('b');
    expect(el.tagName).toBe('SPAN');
    expect(el.className).toBe(
      'inline-block rounded px-1.5 py-0.5 text-[10px] font-medium bg-success/15 text-success'
    );
    expect(el).toHaveAttribute('title', 'hint');
    expect(el).toHaveTextContent('OK');
  });
});

describe('StatTile', () => {
  it('renders label, value and the optional sub line with the Mesh Health classes', () => {
    const { container } = render(<StatTile label="Nodes" value={12} sub="last hour" />);
    const tile = container.firstElementChild as HTMLElement;
    expect(tile.className).toBe('rounded border border-border bg-background p-2');
    expect(screen.getByText('Nodes').className).toBe(
      'text-[10px] font-medium uppercase tracking-wide text-muted-foreground'
    );
    expect(screen.getByText('12').className).toBe(
      'mt-0.5 text-lg font-semibold tabular-nums text-foreground'
    );
    expect(screen.getByText('last hour').className).toBe('text-[10px] text-muted-foreground');
  });

  it('leaves out the sub line when there is none', () => {
    const { container } = render(<StatTile label="Nodes" value="3" />);
    expect(container.firstElementChild?.children).toHaveLength(2);
  });

  it('is the tile the Mesh Health panels import', () => {
    expect(MeshHealthStatTile).toBe(StatTile);
  });
});
