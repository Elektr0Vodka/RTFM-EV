import { render, screen } from '@testing-library/react';
import { Hash } from 'lucide-react';
import { describe, expect, it } from 'vitest';

import { EmptyState } from '../components/ui/empty-state';
import { Loading } from '../components/ui/loading';

describe('EmptyState', () => {
  it('shows the title alone', () => {
    const { container } = render(<EmptyState title="Nothing here" />);
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('shows icon, description and action', () => {
    const { container } = render(
      <EmptyState
        icon={Hash}
        title="No channels"
        description="Import a list"
        action={<button type="button">Import</button>}
      />
    );
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Import a list')).toHaveClass('text-xs');
    expect(screen.getByRole('button', { name: 'Import' })).toBeInTheDocument();
  });
});

describe('Loading', () => {
  it('is a status with the shared loading text', () => {
    render(<Loading />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading...');
  });

  it('takes its own label and a spinner', () => {
    const { container } = render(<Loading spinner label="Fetching catalog" />);
    expect(screen.getByRole('status')).toHaveTextContent('Fetching catalog');
    expect(container.querySelector('svg.animate-spin')).not.toBeNull();
  });
});
