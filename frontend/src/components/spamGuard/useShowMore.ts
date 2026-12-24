import { useState } from 'react';

/** The first `step` items of a list, and `step` more for each Show more. */
export function useShowMore<T>(items: readonly T[], step: number) {
  const [limit, setLimit] = useState(step);
  return {
    shown: items.slice(0, limit),
    remaining: Math.max(0, items.length - limit),
    showMore: () => setLimit((current) => current + step),
  };
}
