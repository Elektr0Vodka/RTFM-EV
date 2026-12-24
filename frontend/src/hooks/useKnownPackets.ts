import { useEffect, useRef, useState } from 'react';

import { api } from '../api';

/** Most hashes the server takes in one request (`KNOWN_HASHES_MAX`). */
const MAX_HASHES = 200;

/**
 * Which of these packet hashes our own radio received too. Each is asked once per
 * visit to the page.
 */
export function useKnownPackets(hashes: string[]): ReadonlySet<string> {
  const asked = useRef(new Set<string>());
  const [known, setKnown] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const fresh = [...new Set(hashes)].filter((hash) => !asked.current.has(hash));
    for (const hash of fresh) asked.current.add(hash);
    for (let start = 0; start < fresh.length; start += MAX_HASHES) {
      const part = fresh.slice(start, start + MAX_HASHES);
      api
        .knownPackets(part)
        .then((found) => {
          const here = Object.keys(found.known);
          if (here.length > 0) setKnown((current) => new Set([...current, ...here]));
        })
        .catch(() => {
          // Ask again with the next rows.
          for (const hash of part) asked.current.delete(hash);
        });
    }
  }, [hashes]);
  return known;
}
