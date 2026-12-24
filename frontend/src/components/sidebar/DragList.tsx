import { useRef, useState } from 'react';
import { GripVertical, ChevronUp, ChevronDown, Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { FavoriteStar } from './ToolFavoriteFrame';

interface DragListProps<T extends string> {
  items: T[];
  labels: Record<string, string>;
  onReorder: (next: T[]) => void;
  moveUpLabel: string;
  moveDownLabel: string;
  /** Keys currently hidden from the sidebar. When provided, each row gets an
   *  eye/eye-off toggle and hidden rows render greyed. */
  hiddenKeys?: Set<string>;
  onToggleHidden?: (key: T) => void;
  showLabel?: string;
  hideLabel?: string;
  /** Keys marked as favorite. When provided, each row gets a star toggle. */
  favoriteKeys?: ReadonlySet<string>;
  onToggleFavorite?: (key: T) => void;
  /** Accessible name of a row's star, which says what a press does. */
  favoriteLabel?: (key: T, isFavorite: boolean) => string;
}

export function move<T>(items: T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length || from === to) return items;
  const next = [...items];
  const [m] = next.splice(from, 1);
  next.splice(to, 0, m);
  return next;
}

// A reorderable list: native HTML5 drag for pointer devices, plus always-visible
// up/down move buttons so touch and keyboard users reorder identically. Drag does
// not fire on touch and competes with the mobile drawer swipe gestures, so the
// move buttons are the platform-agnostic path.
export function DragList<T extends string>({
  items,
  labels,
  onReorder,
  moveUpLabel,
  moveDownLabel,
  hiddenKeys,
  onToggleHidden,
  showLabel,
  hideLabel,
  favoriteKeys,
  onToggleFavorite,
  favoriteLabel,
}: DragListProps<T>) {
  const dragIndex = useRef<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const handleDrop = (e: React.DragEvent, i: number) => {
    e.preventDefault();
    const from = dragIndex.current;
    dragIndex.current = null;
    setOverIndex(null);
    if (from === null || from === i) return;
    onReorder(move(items, from, i));
  };

  const canHide = !!onToggleHidden;

  return (
    <ul className="space-y-1" role="list">
      {items.map((item, i) => {
        const isHidden = hiddenKeys?.has(item) ?? false;
        const isFavorite = favoriteKeys?.has(item) ?? false;
        return (
          <li
            key={item}
            role="listitem"
            draggable
            onDragStart={() => (dragIndex.current = i)}
            onDragOver={(e) => {
              e.preventDefault();
              setOverIndex(i);
            }}
            onDrop={(e) => handleDrop(e, i)}
            onDragEnd={() => {
              dragIndex.current = null;
              setOverIndex(null);
            }}
            className={cn(
              'flex items-center rounded px-2 py-1.5 bg-background border border-border select-none transition-all',
              // Four buttons in a narrow list: the name needs the room more.
              onToggleFavorite ? 'gap-1' : 'gap-2',
              overIndex === i && dragIndex.current !== i && 'border-primary bg-accent'
            )}
          >
            <GripVertical
              className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50 cursor-grab active:cursor-grabbing"
              aria-hidden="true"
            />
            <span
              className={cn(
                'text-compact flex-1',
                onToggleFavorite ? 'min-w-0 break-words leading-tight' : 'truncate',
                isHidden ? 'text-muted-foreground/50 line-through' : 'text-foreground'
              )}
            >
              {labels[item] ?? item}
            </span>
            {onToggleFavorite && (
              <button
                type="button"
                className="p-0.5 rounded text-muted-foreground hover:text-foreground pointer-coarse:p-1.5"
                onClick={() => onToggleFavorite(item)}
                aria-label={favoriteLabel?.(item, isFavorite)}
                aria-pressed={isFavorite}
                title={favoriteLabel?.(item, isFavorite)}
              >
                <FavoriteStar filled={isFavorite} className="h-3.5 w-3.5" />
              </button>
            )}
            {canHide && (
              <button
                type="button"
                className="p-0.5 rounded text-muted-foreground hover:text-foreground pointer-coarse:p-1.5"
                onClick={() => onToggleHidden?.(item)}
                aria-label={isHidden ? showLabel : hideLabel}
                aria-pressed={isHidden}
                title={isHidden ? showLabel : hideLabel}
              >
                {isHidden ? (
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              type="button"
              className="text-muted-foreground hover:text-foreground disabled:opacity-30"
              onClick={() => onReorder(move(items, i, i - 1))}
              disabled={i === 0}
              aria-label={moveUpLabel}
              title={moveUpLabel}
            >
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              type="button"
              className="text-muted-foreground hover:text-foreground disabled:opacity-30"
              onClick={() => onReorder(move(items, i, i + 1))}
              disabled={i === items.length - 1}
              aria-label={moveDownLabel}
              title={moveDownLabel}
            >
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
