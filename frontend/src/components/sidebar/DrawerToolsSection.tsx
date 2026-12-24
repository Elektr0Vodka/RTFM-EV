import { useEffect, useRef, type ReactNode, type RefObject } from 'react';

import { BUDDY_ANCHORS } from '../../buddy/buddyAnchors';
import { SidebarSectionHeader } from './SidebarSectionHeader';

interface DrawerToolsSectionProps {
  title: string;
  /** The scrolling list this section is the last part of. */
  listRef: RefObject<HTMLElement | null>;
  collapsed: boolean;
  onToggle: () => void;
  children: ReactNode;
}

/**
 * The tools at the end of the one-drawer sidebar. The chats come first and can
 * be a long list, so the heading stays at the bottom edge until its place in the
 * list is reached. A tap on it there goes to the tools (and unfolds them); with
 * the tools in view it folds them, as on every other heading.
 */
export function DrawerToolsSection({
  title,
  listRef,
  collapsed,
  onToggle,
  children,
}: DrawerToolsSectionProps) {
  const headRef = useRef<HTMLDivElement | null>(null);
  const rowsRef = useRef<HTMLDivElement | null>(null);
  const goThere = useRef(false);

  const scrollToTools = () => {
    const list = listRef.current;
    const head = headRef.current;
    const rows = rowsRef.current;
    if (!list || !head || !rows) return;
    const place = rows.getBoundingClientRect().top - list.getBoundingClientRect().top;
    list.scrollTop += place - head.offsetHeight;
  };

  // Unfolding puts the rows in the page first.
  useEffect(() => {
    if (!goThere.current) return;
    goThere.current = false;
    scrollToTools();
  });

  const handleToggle = () => {
    const list = listRef.current?.getBoundingClientRect();
    const rows = rowsRef.current?.getBoundingClientRect();
    if (collapsed) {
      goThere.current = true;
      onToggle();
    } else if (list && rows && rows.height > 0 && rows.top >= list.bottom - 1) {
      scrollToTools();
    } else {
      onToggle();
    }
  };

  return (
    <>
      <div
        ref={headRef}
        className="sticky bottom-0 z-10 border-t border-border bg-card"
        data-buddy-anchor={BUDDY_ANCHORS.sidebarTools}
      >
        <SidebarSectionHeader
          title={title}
          collapsed={collapsed}
          onToggle={handleToggle}
          isSearching={false}
        />
      </div>
      <div ref={rowsRef}>{!collapsed && children}</div>
    </>
  );
}
