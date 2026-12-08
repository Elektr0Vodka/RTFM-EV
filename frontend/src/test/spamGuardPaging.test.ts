import { describe, expect, it, vi } from 'vitest';

import { MAX_PAGE, readPaged } from '../components/spamGuard/spamGuardPaging';

function server(items: string[]) {
  return vi.fn((limit: number, offset: number) => {
    if (limit > MAX_PAGE) return Promise.reject(new Error('limit too large'));
    return Promise.resolve({ total: items.length, items: items.slice(offset, offset + limit) });
  });
}

const names = (n: number) => Array.from({ length: n }, (_, i) => `n${i}`);

describe('readPaged', () => {
  it('asks for one request when the wanted count fits', async () => {
    const read = server(names(120));
    const result = await readPaged(50, read, (x) => x);
    expect(result).toEqual({ total: 120, items: names(50) });
    expect(read.mock.calls).toEqual([[50, 0]]);
  });

  it('splits a wanted count over the cap into requests of at most MAX_PAGE', async () => {
    const read = server(names(500));
    const result = await readPaged(450, read, (x) => x);
    expect(result.items).toEqual(names(450));
    expect(read.mock.calls).toEqual([
      [200, 0],
      [200, 200],
      [50, 400],
    ]);
  });

  it('stops at the end of the list', async () => {
    const read = server(names(224));
    const result = await readPaged(400, read, (x) => x);
    expect(result).toEqual({ total: 224, items: names(224) });
    expect(read.mock.calls).toEqual([
      [200, 0],
      [200, 200],
    ]);
  });

  it('keeps an entry once when the list moved between requests', async () => {
    // A new name arrived at the top after the first request, so the second
    // page starts with the last name of the first one.
    const all = names(300);
    const read = vi
      .fn()
      .mockResolvedValueOnce({ total: 300, items: all.slice(0, 200) })
      .mockResolvedValueOnce({ total: 301, items: all.slice(199, 250) });
    const result = await readPaged(250, read, (x: string) => x);
    expect(result.items).toEqual(all.slice(0, 250));
  });

  it('passes a failed request on', async () => {
    const read = vi.fn().mockRejectedValue(new Error('down'));
    await expect(readPaged(50, read, (x: string) => x)).rejects.toThrow('down');
  });
});
