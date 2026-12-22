import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Channel, Contact } from '../types';

const apiMock = vi.hoisted(() => ({ getChannels: vi.fn(), getRecentPackets: vi.fn() }));
vi.mock('../api', () => ({ api: apiMock }));

import { useInitialAppData } from '../hooks/useInitialAppData';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup() {
  const channels = deferred<Channel[]>();
  const contacts = deferred<Contact[]>();
  apiMock.getChannels.mockReturnValue(channels.promise);
  const args = {
    fetchConfig: vi.fn(),
    fetchAppSettings: vi.fn(),
    fetchUndecryptedCount: vi.fn(),
    fetchAllContacts: vi.fn(() => contacts.promise),
    setChannels: vi.fn(),
    setContacts: vi.fn(),
    setContactsLoaded: vi.fn(),
    popoutMode: null,
  };
  const { result } = renderHook(() => useInitialAppData(args));
  return { result, channels, contacts, args };
}

describe('useInitialAppData', () => {
  beforeEach(() => {
    apiMock.getRecentPackets.mockResolvedValue([]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('reports loaded only once both the contacts and the channels are in', async () => {
    const { result, channels, contacts, args } = setup();
    contacts.resolve([]);
    await waitFor(() => expect(args.setContactsLoaded).toHaveBeenCalledWith(true));
    expect(result.current).toBe(false);
    channels.resolve([]);
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('does not wait forever for a request that failed', async () => {
    const { result, channels, contacts } = setup();
    channels.reject(new Error('down'));
    contacts.resolve([]);
    await waitFor(() => expect(result.current).toBe(true));
  });
});
