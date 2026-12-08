/** Most entries the Spam Guard name lists serve per request (`limit` le=200 in app/routers/spam.py). */
export const MAX_PAGE = 200;

/**
 * Read the first `wanted` entries of a paged Spam Guard list, at most
 * MAX_PAGE per request, so Show more keeps working past the backend's cap.
 * An entry seen on an earlier page (the list moved between requests) is
 * kept once.
 */
export async function readPaged<T>(
  wanted: number,
  read: (limit: number, offset: number) => Promise<{ total: number; items: T[] }>,
  keyOf: (item: T) => string
): Promise<{ total: number; items: T[] }> {
  const items: T[] = [];
  const seen = new Set<string>();
  let offset = 0;
  let total = 0;
  while (offset < wanted) {
    const limit = Math.min(MAX_PAGE, wanted - offset);
    const page = await read(limit, offset);
    total = page.total;
    for (const item of page.items) {
      const key = keyOf(item);
      if (!seen.has(key)) {
        seen.add(key);
        items.push(item);
      }
    }
    offset += limit;
    if (page.items.length < limit || offset >= total) break;
  }
  return { total, items };
}
