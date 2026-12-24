import { useThemeLayout } from '../../hooks/useThemeLayout';

/** How the Node Map arranges its controls. `rail`: the button column, panels
 *  and the phone bottom bar. `chips`: a row of layer chips with one card, a
 *  gear and square buttons at the bottom right, as the EU MeshCore Analyzer. */
export type MapArrangement = 'rail' | 'chips';

/** The arrangement the theme's layout asks for. Small maps ignore it. */
export function useMapArrangement(): MapArrangement {
  return useThemeLayout() === 'atlas' ? 'chips' : 'rail';
}
