import { lazy, Suspense } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PageErrorBoundary } from '../components/PageErrorBoundary';
import { appReload } from '../utils/appReload';

// What a tab that was open across a rebuild gets: the file name it asks for is gone.
const missingChunk = () =>
  lazy(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));

describe('PageErrorBoundary', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the rest of the app and offers a reload when a page cannot load', async () => {
    const reload = vi.spyOn(appReload, 'now').mockImplementation(() => {});
    const Missing = missingChunk();
    render(
      <div>
        <nav>sidebar</nav>
        <PageErrorBoundary resetKey="map">
          <Suspense fallback="loading">
            <Missing />
          </Suspense>
        </PageErrorBoundary>
      </div>
    );
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('sidebar')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('shows the next page once the reader goes somewhere else', async () => {
    const Missing = missingChunk();
    const page = (key: string) => (
      <PageErrorBoundary resetKey={key}>
        <Suspense fallback="loading">{key === 'map' ? <Missing /> : <p>channel</p>}</Suspense>
      </PageErrorBoundary>
    );
    const { rerender } = render(page('map'));
    await screen.findByRole('alert');
    rerender(page('channel-1'));
    expect(screen.getByText('channel')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not remount a working page when the key changes', () => {
    let mounts = 0;
    function Page() {
      // Counted through a ref callback: it runs with a node on mount only.
      return <p ref={(node) => void (node && mounts++)}>page</p>;
    }
    const element = <Page />;
    const { rerender } = render(<PageErrorBoundary resetKey="a">{element}</PageErrorBoundary>);
    const before = screen.getByText('page');
    rerender(<PageErrorBoundary resetKey="b">{element}</PageErrorBoundary>);
    expect(screen.getByText('page')).toBe(before);
    expect(mounts).toBe(1);
  });
});
