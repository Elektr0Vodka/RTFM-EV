// Contacts page bulk runs: split the keys into chunks, call one request per
// chunk, report progress and collect the keys that failed.

export interface BulkFailure {
  key: string;
  error: string;
}

export interface BulkProgress {
  done: number;
  total: number;
}

export interface BulkOutcome {
  total: number;
  failed: BulkFailure[];
}

/**
 * Run `fn` over `keys` in chunks of `chunkSize`, one chunk at a time. `fn`
 * returns the keys of its chunk that failed; a chunk that throws counts every
 * key in it as failed with the error text, and the run goes on with the next.
 */
export async function runBulkInChunks(
  keys: string[],
  chunkSize: number,
  fn: (chunk: string[]) => Promise<BulkFailure[]>,
  onProgress?: (progress: BulkProgress) => void
): Promise<BulkOutcome> {
  const failed: BulkFailure[] = [];
  const total = keys.length;
  onProgress?.({ done: 0, total });
  for (let start = 0; start < total; start += chunkSize) {
    const chunk = keys.slice(start, start + chunkSize);
    try {
      failed.push(...(await fn(chunk)));
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      failed.push(...chunk.map((key) => ({ key, error })));
    }
    onProgress?.({ done: Math.min(start + chunk.length, total), total });
  }
  return { total, failed };
}
