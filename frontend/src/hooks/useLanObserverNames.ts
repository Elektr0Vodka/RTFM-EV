import { useCallback, useEffect, useState } from 'react';

import { api } from '../api';

export interface LanObserverName {
  name: string;
  color: string | null;
}

/** Name and colour of a LAN observer by its key; a short key until they are loaded. */
export function useLanObserverNames(enabled: boolean): (publicKey: string) => LanObserverName {
  const [names, setNames] = useState<ReadonlyMap<string, LanObserverName>>(new Map());
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    api
      .lanObservers()
      .then(({ observers }) => {
        if (!cancelled) setNames(new Map(observers.map((o) => [o.public_key, o])));
      })
      .catch(() => {
        // The short key stays.
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return useCallback(
    (publicKey) => names.get(publicKey) ?? { name: publicKey.slice(0, 8), color: null },
    [names]
  );
}
