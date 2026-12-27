import { useEffect, useRef, useState } from 'react';

import { watchAccessibility } from '../utils/accessibility';
import { THEME_CHANGE_EVENT } from '../utils/theme';

/**
 * Colours for a canvas or a map, which cannot read CSS: what `read` gives now, and
 * again when a theme or the colourblind mode is painted (a theme being tried or
 * edited too). The same colours again are no change, so nothing repaints for them.
 */
export function usePaintedColors<T>(read: () => T): T {
  const [colors, setColors] = useState(read);
  const latest = useRef(read);
  latest.current = read;
  useEffect(() => {
    const update = () =>
      setColors((before) => {
        const now = latest.current();
        return JSON.stringify(before) === JSON.stringify(now) ? before : now;
      });
    update();
    window.addEventListener(THEME_CHANGE_EVENT, update);
    // The colourblind mode puts the colours of a made theme aside.
    const stop = watchAccessibility(update);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, update);
      stop();
    };
  }, []);
  return colors;
}
