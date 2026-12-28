import { useEffect, useState } from 'react';

// Responsive vocabulary ported from EU-Meshcore-Analyzer web/js/lib/mobile.js.
// COMPACT_MAP_QUERY deliberately uses `pointer: coarse` (primary pointer), so a
// touch laptop with a trackpad stays on the floating desktop panels. Its width
// matches the sidebar drawer (below 768px): a mouse user on a 769-1024px window
// gets the floating panels, not the phone bottom bar.
export const MOBILE_QUERY = '(max-width: 768px)';
export const COMPACT_MAP_QUERY = '(max-width: 767.98px), (pointer: coarse)';
// A touch screen narrower than Tailwind's `sm`: in practice a phone in portrait.
// Landscape phones are wider and keep the desktop arrangement.
export const NARROW_TOUCH_QUERY = '(hover: none) and (max-width: 639px)';
// Below Tailwind's `md` the sidebar is the slide-in drawer, not a fixed column.
export const SIDEBAR_DRAWER_QUERY = '(max-width: 767.98px)';
// Up to here the fixed sidebar starts as the icon rail unless the user chose
// otherwise: portrait and landscape tablets (768-1099 px). 1100 px is the width
// where the conversation header already gets its third column (ChatHeader).
export const SIDEBAR_AUTO_RAIL_QUERY = '(max-width: 1099.98px)';
// From here the chat list can be its own column next to the sidebar (setting
// "Chat list"). Narrower screens keep the chats in the sidebar, rail and drawer.
export const CHAT_LIST_COLUMN_QUERY = '(min-width: 1100px)';
// Room for the theme editor beside the app; below it the editor is a sheet.
export const THEME_EDITOR_DOCK_QUERY = '(min-width: 1280px)';
// The jump rail beside a long list: room for its strip, and ticks too small to tap.
export const LIST_RAIL_QUERY = '(min-width: 1024px) and (pointer: fine)';

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    try {
      return (
        typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(query).matches
      );
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia(query);
    const handler = (e: MediaQueryListEvent) => setMatches(e.matches);
    setMatches(mql.matches);
    if (mql.addEventListener) {
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    }
    // older Safari (<14)
    mql.addListener(handler);
    return () => mql.removeListener(handler);
  }, [query]);
  return matches;
}

export function useIsMobile(): boolean {
  return useMediaQuery(MOBILE_QUERY);
}

/** Chat rows move their actions under the message on these screens (#390). */
export function useIsNarrowTouch(): boolean {
  return useMediaQuery(NARROW_TOUCH_QUERY);
}

// Below Tailwind's `sm`: wide tables keep their key columns and stack the rest.
export const PHONE_TABLE_QUERY = '(max-width: 639.98px)';

export function useIsPhoneTable(): boolean {
  return useMediaQuery(PHONE_TABLE_QUERY);
}

export function useIsCompactMap(): boolean {
  return useMediaQuery(COMPACT_MAP_QUERY);
}

/** Phone widths: the sidebar is a drawer and the chat header uses an overflow menu. */
export function useIsSidebarDrawer(): boolean {
  return useMediaQuery(SIDEBAR_DRAWER_QUERY);
}

/** The fixed sidebar defaults to the icon rail at this width (tablets). */
export function useIsSidebarAutoRail(): boolean {
  return useMediaQuery(SIDEBAR_AUTO_RAIL_QUERY);
}

/** Room for the theme editor beside the app, instead of a sheet over it. */
export function useIsThemeEditorDocked(): boolean {
  return useMediaQuery(THEME_EDITOR_DOCK_QUERY);
}

/** Wide enough for the separate chat list column. */
export function useIsChatListColumnWidth(): boolean {
  return useMediaQuery(CHAT_LIST_COLUMN_QUERY);
}

/** Wide enough, and with a mouse or touchpad, for the jump rail beside a list. */
export function useIsListRailScreen(): boolean {
  return useMediaQuery(LIST_RAIL_QUERY);
}
