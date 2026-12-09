import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSharedQuery } from '../components/dashboards/data/sharedQuery';

function Probe({
  label,
  queryKey,
  fetcher,
}: {
  label: string;
  queryKey: string | null;
  fetcher: (signal: AbortSignal) => Promise<number>;
}) {
  const { data, loading } = useSharedQuery(queryKey, fetcher, { refreshMs: 1000 });
  return <div data-testid={label}>{loading ? 'loading' : String(data)}</div>;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useSharedQuery', () => {
  it('shares one request, one value and one refresh timer per key', async () => {
    vi.useFakeTimers();
    let n = 0;
    const fetcher = vi.fn(async () => {
      n += 1;
      return n;
    });
    const view = render(
      <>
        <Probe label="one" queryKey="k-shared" fetcher={fetcher} />
        <Probe label="two" queryKey="k-shared" fetcher={fetcher} />
      </>
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('one').textContent).toBe('1');
    expect(screen.getByTestId('two').textContent).toBe('1');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('two').textContent).toBe('2');

    view.unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('fetches nothing for a null key', async () => {
    const fetcher = vi.fn(async () => 1);
    render(<Probe label="none" queryKey={null} fetcher={fetcher} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('reports an error to every subscriber', async () => {
    const fetcher = vi.fn(async () => {
      throw new Error('boom');
    });
    function ErrProbe() {
      const { error } = useSharedQuery('k-error', fetcher);
      return <div data-testid="err">{error ? 'error' : 'ok'}</div>;
    }
    render(<ErrProbe />);
    expect(await screen.findByText('error')).toBeInTheDocument();
  });

  it('turns a fetcher that throws at once into an error instead of a crash', async () => {
    function Thrower() {
      const { error, loading } = useSharedQuery('k-throws', () => {
        throw new Error('boom');
      });
      return <div data-testid="t">{loading ? 'loading' : String((error as Error)?.message)}</div>;
    }
    render(<Thrower />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId('t').textContent).toBe('boom');
  });
});
