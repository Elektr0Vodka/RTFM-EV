import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../i18n/I18nProvider';
import { createPlaybackStore } from '../../map/packets/playbackStore';
import { StorePlaybackBar } from '../../map/controls/PlaybackBar';

describe('playback store', () => {
  it('notifies only on a real change', () => {
    const store = createPlaybackStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.setSnapshot({ mode: 'live', currentMs: 0, rate: 1, playing: true });
    store.setRange({ minMs: 0, maxMs: 0 });
    expect(listener).not.toHaveBeenCalled();
    store.setSnapshot({ mode: 'replay', currentMs: 5000, rate: 2, playing: false });
    store.setRange({ minMs: 1000, maxMs: 9000 });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.get().snapshot.currentMs).toBe(5000);
    expect(store.get().range).toEqual({ minMs: 1000, maxMs: 9000 });
  });

  it('feeds the playback bar, which re-renders on its own', () => {
    const store = createPlaybackStore();
    const noop = () => {};
    render(
      <I18nProvider>
        <StorePlaybackBar
          store={store}
          onPlay={noop}
          onPause={noop}
          onSeek={noop}
          onRate={noop}
          onLive={noop}
          lookbackMs={3_600_000}
          onLookback={noop}
        />
      </I18nProvider>
    );
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    act(() => {
      store.setRange({ minMs: 0, maxMs: 10_000 });
      store.setSnapshot({ mode: 'replay', currentMs: 4000, rate: 1, playing: false });
    });
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(screen.getByRole('slider')).toHaveValue('4000');
  });
});
