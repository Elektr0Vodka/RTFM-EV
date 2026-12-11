import { useState, type ReactNode } from 'react';
import { Check, Wrench } from 'lucide-react';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { MapControlButton } from '../../components/ui/map-control';

/** One entry of the Tools menu: an action, or a tool that is on or off. */
export interface MapToolItem {
  id: string;
  label: string;
  icon: ReactNode;
  /** Omit for a plain action (Export GPX). */
  active?: boolean;
  onSelect: () => void;
}

export interface MapToolsMenuProps {
  items: MapToolItem[];
  /** Where the menu opens: beside a rail button or under a top-right button. */
  placement: 'right' | 'below';
  className?: string;
}

/** The Tools button and its menu: Line of sight, Reach forecast, Export GPX, Fullscreen. */
export function MapToolsMenu({ items, placement, className }: MapToolsMenuProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  const activeCount = items.filter((i) => i.active).length;
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} className={cn('relative', className)}>
      <DropdownMenuTrigger asChild>
        <MapControlButton
          label={t('map_group_tools')}
          expanded={open}
          data-panel-id="tools"
          className={activeCount > 0 ? 'text-primary' : undefined}
        >
          <Wrench size={20} aria-hidden />
        </MapControlButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        aria-label={t('map_group_tools')}
        className={cn(
          'w-56 pointer-events-auto',
          placement === 'right' ? 'left-full top-0 ml-2' : 'right-0 top-full mt-1'
        )}
      >
        {items.map((item) => (
          <DropdownMenuItem
            key={item.id}
            role={item.active === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={item.active === undefined ? undefined : item.active}
            className="text-sm pointer-coarse:min-h-11"
            onClick={item.onSelect}
          >
            <span aria-hidden className="flex w-4 justify-center text-muted-foreground">
              {item.icon}
            </span>
            <span className="flex-1">{item.label}</span>
            {item.active && <Check size={14} aria-hidden className="text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
