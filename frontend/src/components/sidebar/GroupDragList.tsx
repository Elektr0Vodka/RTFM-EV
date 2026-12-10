import { useRef, useState, type ReactNode } from 'react';
import { GripVertical, ChevronUp, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { move } from './DragList';

interface GroupDragListProps<T extends string> {
  groups: T[];
  titles: Record<string, string>;
  onReorder: (next: T[]) => void;
  moveUpLabel: (title: string) => string;
  moveDownLabel: (title: string) => string;
  /** The group's own content, shown under its heading (its tool list). */
  renderBody: (group: T) => ReactNode;
}

// Groups that reorder as whole blocks: each heading has a drag handle and the
// same up/down buttons as a DragList row, so touch and keyboard users can move
// a group too. Only the heading starts a group drag; a tool drag inside a
// group body is ignored here (groupDrag stays null).
export function GroupDragList<T extends string>({
  groups,
  titles,
  onReorder,
  moveUpLabel,
  moveDownLabel,
  renderBody,
}: GroupDragListProps<T>) {
  const groupDrag = useRef<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const endDrag = () => {
    groupDrag.current = null;
    setOverIndex(null);
  };

  return (
    <div className="space-y-2">
      {groups.map((group, i) => {
        const title = titles[group] ?? group;
        return (
          <div
            key={group}
            role="group"
            aria-label={title}
            onDragOver={(e) => {
              if (groupDrag.current === null) return;
              e.preventDefault();
              setOverIndex(i);
            }}
            onDrop={(e) => {
              const from = groupDrag.current;
              if (from === null) return;
              e.preventDefault();
              endDrag();
              if (from !== i) onReorder(move(groups, from, i));
            }}
            className={cn(
              'rounded transition-all',
              overIndex === i && groupDrag.current !== i && 'bg-accent ring-1 ring-primary'
            )}
          >
            <div
              draggable
              onDragStart={() => (groupDrag.current = i)}
              onDragEnd={endDrag}
              className="flex items-center gap-2 mb-1 select-none"
            >
              <GripVertical
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50 cursor-grab active:cursor-grabbing"
                aria-hidden="true"
              />
              <span className="text-[0.6875rem] text-muted-foreground flex-1 truncate">
                {title}
              </span>
              <button
                type="button"
                className="p-0.5 rounded text-muted-foreground hover:text-foreground disabled:opacity-30 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onReorder(move(groups, i, i - 1))}
                disabled={i === 0}
                aria-label={moveUpLabel(title)}
                title={moveUpLabel(title)}
              >
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="p-0.5 rounded text-muted-foreground hover:text-foreground disabled:opacity-30 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onReorder(move(groups, i, i + 1))}
                disabled={i === groups.length - 1}
                aria-label={moveDownLabel(title)}
                title={moveDownLabel(title)}
              >
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            {renderBody(group)}
          </div>
        );
      })}
    </div>
  );
}
