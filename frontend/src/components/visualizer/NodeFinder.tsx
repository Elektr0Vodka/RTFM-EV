import { useId, useState, type KeyboardEvent } from 'react';

import { cn } from '@/lib/utils';
import { useT } from '../../i18n';
import { Input } from '../ui/input';
import { findNodes, type MeshNode } from './meshNodes';
import { getSceneNodeLabel } from './shared';

/** Find a node of the graph by its name or key, with the keyboard too. */
export function NodeFinder({
  getRows,
  onPick,
}: {
  /** Asked for while something is typed, so a busy mesh costs nothing before that. */
  getRows: () => MeshNode[];
  onPick: (id: string) => void;
}) {
  const t = useT();
  const listId = useId();
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState(0);
  const found = text.trim() ? findNodes(getRows(), text) : [];
  const at = Math.min(chosen, found.length - 1);

  const pick = (row: MeshNode) => {
    setText('');
    onPick(row.id);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!text) return;
    if (event.key === 'ArrowDown') setChosen(Math.min(at + 1, found.length - 1));
    else if (event.key === 'ArrowUp') setChosen(Math.max(at - 1, 0));
    else if (event.key === 'Enter') {
      if (found[at]) pick(found[at]);
    } else if (event.key === 'Escape') setText('');
    else return;
    // The Escape is for this box, not for the node that is shown.
    event.preventDefault();
  };

  return (
    <div role="search" className="relative min-w-0 flex-1 md:w-44 md:flex-none">
      <Input
        fieldSize="xs"
        role="combobox"
        aria-expanded={!!text.trim()}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={found[at] ? `${listId}-${found[at].id}` : undefined}
        aria-label={t('visualizer_find')}
        placeholder={t('visualizer_find')}
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setChosen(0);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setText('')}
      />
      {text.trim() && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('visualizer_find')}
          className="absolute left-0 top-full z-20 mt-1 max-h-72 w-64 overflow-y-auto rounded-md border border-border bg-popover p-1 text-xs text-popover-foreground shadow-md"
        >
          {found.map((row, i) => (
            <li
              key={row.id}
              id={`${listId}-${row.id}`}
              role="option"
              aria-selected={i === at}
              // Before the box loses the focus, which closes the list.
              onMouseDown={(event) => {
                event.preventDefault();
                pick(row);
              }}
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-accent pointer-coarse:min-h-10',
                i === at && 'bg-accent text-accent-foreground'
              )}
            >
              <span className="min-w-0 flex-1 truncate">{getSceneNodeLabel(row.node)}</span>
              <span className="font-mono text-tiny text-muted-foreground">
                {row.id.slice(0, 6)}
              </span>
            </li>
          ))}
          {found.length === 0 && (
            <li className="px-2 py-1.5 text-muted-foreground">{t('visualizer_find_none')}</li>
          )}
        </ul>
      )}
    </div>
  );
}
