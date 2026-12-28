import type { ReactNode } from 'react';
import { PanelBottomClose, PanelBottomOpen } from 'lucide-react';

import { toolAnchor } from '../../buddy/buddyAnchors';
import { handleKeyboardActivate } from '../../utils/a11y';
import { cn } from '@/lib/utils';

interface SidebarActionRowProps {
  /** Names the row's buddy anchor; the fallback for its accessible name in the rail. */
  rowKey: string;
  active?: boolean;
  /** The row switches a panel on and off instead of opening a page. */
  toggle?: boolean;
  icon: ReactNode;
  label: ReactNode;
  onClick: () => void;
  iconOnly?: boolean;
  iconTitle?: string;
  /** Accessible name when the visible content does not say it all. */
  ariaLabel?: string;
  /** The row also folds something open and shut: whether that is open. */
  expanded?: boolean;
  /** Tooltip saying what a click does, after the name in the rail. */
  hint?: string;
  badge?: ReactNode;
  /** False for a second row of the same tool: the buddy points at the first. */
  anchored?: boolean;
  className?: string;
}

/** A row that opens a page or a panel: the tools and the Chats entry. */
export function SidebarActionRow({
  rowKey,
  active = false,
  icon,
  label,
  onClick,
  iconOnly = false,
  iconTitle,
  toggle = false,
  ariaLabel,
  expanded,
  hint,
  badge,
  anchored = true,
  className,
}: SidebarActionRowProps) {
  if (iconOnly) {
    const labelText = ariaLabel ?? iconTitle ?? (typeof label === 'string' ? label : rowKey);
    return (
      <div
        data-active={active ? 'true' : undefined}
        className={cn(
          'w-full py-2 cursor-pointer flex items-center justify-center border-l-2 border-transparent hover:bg-accent transition-colors',
          active && 'bg-accent border-l-primary'
        )}
        role="button"
        tabIndex={0}
        aria-current={active && !toggle ? 'page' : undefined}
        aria-pressed={toggle ? active : undefined}
        aria-label={labelText}
        aria-expanded={expanded}
        data-buddy-anchor={toolAnchor(rowKey)}
        title={hint ? `${labelText}: ${hint}` : labelText}
        onKeyDown={handleKeyboardActivate}
        onClick={onClick}
      >
        <span aria-hidden="true">{icon}</span>
      </div>
    );
  }
  return (
    <div
      data-active={active ? 'true' : undefined}
      className={cn(
        'sidebar-action-row px-3 py-2 cursor-pointer flex items-center gap-2 border-l-2 border-transparent hover:bg-accent transition-colors text-compact',
        active && 'bg-accent border-l-primary',
        className
      )}
      role="button"
      tabIndex={0}
      aria-current={active && !toggle ? 'page' : undefined}
      aria-pressed={toggle ? active : undefined}
      aria-label={ariaLabel}
      aria-expanded={expanded}
      title={hint}
      data-buddy-anchor={anchored ? toolAnchor(rowKey) : undefined}
      onKeyDown={handleKeyboardActivate}
      onClick={onClick}
    >
      <span className="sidebar-tool-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="sidebar-tool-label flex-1 truncate">{label}</span>
      {badge}
      {/* Sets a panel toggle apart from the page rows around it. */}
      {toggle &&
        (active ? (
          <PanelBottomClose className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        ) : (
          <PanelBottomOpen
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        ))}
    </div>
  );
}
