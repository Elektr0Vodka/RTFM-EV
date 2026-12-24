import { useState, type ReactNode } from 'react';
import { Star } from 'lucide-react';

import { useT } from '../../i18n';
import { useLongPress } from '../../hooks/useLongPress';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from '../ui/dropdown-menu';

/** The favorite star: filled in the theme's favorite colour, or an outline. */
export function FavoriteStar({ filled, className }: { filled: boolean; className?: string }) {
  return (
    <Star
      className={cn('shrink-0', filled ? 'fill-current text-favorite' : 'text-current', className)}
      aria-hidden="true"
    />
  );
}

interface ToolFavoriteFrameProps {
  /** The entry's name, for the accessible name of the star. */
  name: string;
  favorite: boolean;
  onToggle: () => void;
  /** Keep the star of a favorite in view (Tools), not only on hover (Favorites). */
  showMark: boolean;
  children: ReactNode;
}

/**
 * A menu entry with its favorite control. With a mouse or the keyboard that is
 * a star at the end of the row, on hover and focus. A finger has neither: there
 * a long press puts the same choice on the row, and the star only marks what is
 * a favorite, so a tap near the edge still opens the page. The star is beside
 * the row's button, not inside it (a button cannot hold another one).
 */
export function ToolFavoriteFrame({
  name,
  favorite,
  onToggle,
  showMark,
  children,
}: ToolFavoriteFrameProps) {
  const t = useT();
  const [menuOpen, setMenuOpen] = useState(false);
  const longPress = useLongPress(() => setMenuOpen(true));
  const label = t(favorite ? 'nav_tool_favorite_remove' : 'nav_tool_favorite_add', { name });

  return (
    <DropdownMenu
      open={menuOpen}
      onOpenChange={setMenuOpen}
      outsideEvents={['mousedown', 'touchstart']}
      className="sidebar-tool-frame group/tool relative"
    >
      <div className="select-none [-webkit-touch-callout:none]" {...longPress}>
        {children}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className={cn(
          'absolute right-2 top-1/2 h-7 w-7 -translate-y-1/2 text-muted-foreground hover:text-foreground pointer-coarse:pointer-events-none',
          'focus-visible:opacity-100 group-hover/tool:opacity-100 group-has-[:focus-visible]/tool:opacity-100',
          !(favorite && showMark) && 'opacity-0'
        )}
        aria-label={label}
        aria-pressed={favorite}
        title={label}
        onClick={onToggle}
      >
        <FavoriteStar filled={favorite} className="h-3.5 w-3.5" />
      </Button>
      <DropdownMenuContent className="inset-y-0 right-1 flex items-center" aria-label={name}>
        <DropdownMenuItem className="h-full text-compact" onClick={onToggle}>
          <FavoriteStar filled={favorite} className="h-4 w-4" />
          {t(favorite ? 'common_remove_from_favorites' : 'common_add_to_favorites')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
