import { Binoculars, Check, ChevronDown } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useT } from '../../i18n';
import {
  refreshSnmpViewpoints,
  setViewpoint,
  useViewpoint,
  type Viewpoint,
  type ViewpointInfo,
} from '../../stores/viewpointStore';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

/** What the viewpoint is called: My radio, the observer's name, or Merged. */
export function useViewpointName({ view, shown, snmpNode }: ViewpointInfo): string {
  const t = useT();
  if (view.kind === 'own') return t('viewpoint_own');
  if (view.kind === 'snmp') return snmpNode?.name ?? '';
  return view.kind === 'merged' ? t('viewpoint_merged') : (shown[0]?.name ?? '');
}

/**
 * Whose data the pages show, in the top bar. Renders nothing unless Viewpoints is on.
 * `align` and `compact` as in HeaderRadioMenu.
 */
export function ViewpointSwitch({
  align = 'right',
  compact = false,
}: {
  align?: 'left' | 'right';
  compact?: boolean;
}) {
  const t = useT();
  const viewpoint = useViewpoint();
  const name = useViewpointName(viewpoint);
  const { available, observers, snmpNodes, view, isOwn } = viewpoint;
  if (!available) return null;

  const key = view.kind === 'observer' || view.kind === 'snmp' ? view.key : view.kind;
  const choices: { key: string; label: string; color?: string | null; view: Viewpoint }[] = [
    { key: 'own', label: t('viewpoint_own'), view: { kind: 'own' } },
    ...observers.map((observer) => ({
      key: observer.public_key,
      label: observer.name,
      color: observer.color,
      view: { kind: 'observer', key: observer.public_key } as const,
    })),
    { key: 'merged', label: t('viewpoint_merged'), view: { kind: 'merged' } },
    ...snmpNodes.map((node) => ({
      key: node.public_key,
      label: t('viewpoint_snmp_choice', { name: node.name }),
      view: { kind: 'snmp', key: node.public_key } as const,
    })),
  ];
  const label = t('viewpoint_switch', { name });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        // A node may have been set up since the list was read.
        onClick={() => void refreshSnmpViewpoints()}
        aria-label={label}
        title={label}
        className={cn(
          'flex items-center gap-1 rounded-sm px-1.5 py-1 transition-colors hover:text-foreground pointer-coarse:min-h-10',
          isOwn ? 'text-muted-foreground' : 'text-primary',
          compact && 'h-10'
        )}
      >
        <Binoculars className="h-4 w-4" aria-hidden="true" />
        {!compact && (
          <>
            <span className="max-w-32 truncate text-tiny font-medium max-sm:hidden">{name}</span>
            <ChevronDown className="h-3 w-3 max-sm:hidden" aria-hidden="true" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className={cn(
          'mt-1 max-h-[70dvh] min-w-44 overflow-y-auto bg-card',
          align === 'left' ? 'left-0' : 'right-0'
        )}
      >
        {choices.map((choice) => (
          <DropdownMenuItem
            key={choice.key}
            role="menuitemradio"
            aria-checked={choice.key === key}
            onClick={() => setViewpoint(choice.view)}
            className={choice.key === key ? 'text-foreground' : 'text-muted-foreground'}
          >
            {choice.color && (
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: choice.color }}
              />
            )}
            <span className="max-w-60 flex-1 truncate">{choice.label}</span>
            {choice.key === key && (
              <Check className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
