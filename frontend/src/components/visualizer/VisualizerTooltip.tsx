import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import type { PacketNetworkNode } from '../../networkGraph/packetNetworkGraph';
import type { Contact } from '../../types';
import { nodeKindLabel } from './nodeRoles';
import { formatRelativeTime } from './shared';
import type { StoredGraph } from './storedMesh';
import { useT } from '../../i18n';
import { Button } from '../ui/button';

interface VisualizerTooltipProps {
  activeNodeId: string | null;
  /** The contact that the node is, if it is one. */
  contact: Contact | undefined;
  canonicalNodes: Map<string, PacketNetworkNode>;
  canonicalNeighborIds: Map<string, string[]>;
  /** Of a stored period: the neighbours, with how often each was seen. */
  storedNeighbors: StoredGraph['neighbors'] | null;
  renderedNodeIds: Set<string>;
  /** The handhelds folded into this node; empty for a node without. */
  folded: readonly string[];
  /** Its handhelds were opened here. */
  isOpen: boolean;
  onToggleOpen: () => void;
  /** Show one of the neighbours. */
  onPick: (id: string) => void;
  /** Links to the other pages. */
  children?: ReactNode;
  onClose: () => void;
}

export function VisualizerTooltip({
  activeNodeId,
  contact,
  canonicalNodes,
  canonicalNeighborIds,
  storedNeighbors,
  renderedNodeIds,
  folded,
  isOpen,
  onToggleOpen,
  onPick,
  children,
  onClose,
}: VisualizerTooltipProps) {
  const t = useT();
  if (!activeNodeId) return null;

  const node = canonicalNodes.get(activeNodeId);
  if (!node) return null;

  const near: { id: string; count?: number; isGuess?: boolean }[] = storedNeighbors
    ? (storedNeighbors.get(activeNodeId) ?? [])
    : (canonicalNeighborIds.get(activeNodeId) ?? []).map((id) => ({ id }));
  const neighbors = near
    .map(({ id: nid, count, isGuess }) => {
      const neighbor = canonicalNodes.get(nid);
      if (!neighbor) return null;
      const displayName =
        neighbor.name ||
        (neighbor.type === 'self' ? t('visualizer_tooltip_self_label') : neighbor.id.slice(0, 8));
      return {
        id: nid,
        name: displayName,
        count,
        isGuess,
        ambiguousNames: neighbor.ambiguousNames,
        folded: folded.includes(nid),
        hidden: !renderedNodeIds.has(nid) && !folded.includes(nid),
      };
    })
    .filter((neighbor): neighbor is NonNullable<typeof neighbor> => neighbor !== null);

  return (
    <div
      role="group"
      aria-label={t('visualizer_card_label')}
      className="absolute right-2 bottom-2 max-h-[45%] @min-[672px]:right-4 @min-[672px]:top-4 @min-[672px]:bottom-auto @min-[672px]:max-h-[calc(100%-2rem)] bg-background/90 backdrop-blur-xs rounded-lg p-3 text-xs border border-border z-10 max-w-72 overflow-y-auto"
    >
      <div className="flex flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 break-words font-medium">
            {node.name ||
              (node.type === 'self' ? t('visualizer_tooltip_self_label') : node.id.slice(0, 8))}
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onClose}
            aria-label={t('common_close')}
            className="-mt-1 -mr-1"
          >
            <X size={14} aria-hidden />
          </Button>
        </div>
        <div className="text-muted-foreground">{t('visualizer_tooltip_id', { id: node.id })}</div>
        <div className="text-muted-foreground">
          {t(node.isAmbiguous ? 'visualizer_tooltip_type_ambiguous' : 'visualizer_tooltip_type', {
            type: nodeKindLabel(node, contact, t),
          })}
        </div>
        {node.probableIdentity && (
          <div className="text-muted-foreground">
            {t('visualizer_tooltip_probably', { identity: node.probableIdentity })}
          </div>
        )}
        {node.ambiguousNames && node.ambiguousNames.length > 0 && (
          <div className="text-muted-foreground">
            {node.probableIdentity
              ? t('visualizer_tooltip_other_possible', { names: node.ambiguousNames.join(', ') })
              : t('visualizer_tooltip_possible', { names: node.ambiguousNames.join(', ') })}
          </div>
        )}
        {node.type !== 'self' && node.lastActivity > 0 && (
          <div className="text-muted-foreground border-t border-border pt-1 mt-1">
            <div>
              {t('visualizer_tooltip_last_active', {
                relative: formatRelativeTime(t, node.lastActivity),
              })}
            </div>
            {node.lastActivityReason && (
              <div>{t('visualizer_tooltip_reason', { reason: node.lastActivityReason })}</div>
            )}
          </div>
        )}
        {children}
        {(folded.length > 0 || isOpen) && (
          <div className="mt-1 flex flex-wrap items-center gap-2 border-t border-border pt-1">
            {folded.length > 0 && (
              <span>{t('visualizer_folded_here', { count: folded.length })}</span>
            )}
            <Button variant="outline" size="xs" onClick={onToggleOpen}>
              {t(isOpen ? 'visualizer_fold_again' : 'visualizer_unfold')}
            </Button>
          </div>
        )}
        {neighbors.length > 0 && (
          <div className="text-muted-foreground border-t border-border pt-1 mt-1">
            <div className="mb-0.5">{t('visualizer_tooltip_traffic_exchanged')}</div>
            <ul className="pl-3 flex flex-col gap-0.5">
              {neighbors.map((neighbor) => (
                <li key={neighbor.id}>
                  {neighbor.hidden ? (
                    neighbor.name
                  ) : (
                    <Button
                      variant="link"
                      size="inline"
                      onClick={() => onPick(neighbor.id)}
                      className="text-left text-foreground pointer-coarse:py-1"
                    >
                      {neighbor.name}
                    </Button>
                  )}
                  {neighbor.count !== undefined && (
                    <span className="text-muted-foreground/60">
                      {' '}
                      {t(
                        neighbor.isGuess
                          ? 'visualizer_tooltip_count_guess'
                          : 'visualizer_tooltip_count',
                        { count: neighbor.count }
                      )}
                    </span>
                  )}
                  {neighbor.folded && (
                    <span className="text-muted-foreground/60">
                      {' '}
                      {t('visualizer_tooltip_folded')}
                    </span>
                  )}
                  {neighbor.hidden && (
                    <span className="text-muted-foreground/60">
                      {' '}
                      {t('visualizer_tooltip_hidden')}
                    </span>
                  )}
                  {neighbor.ambiguousNames && neighbor.ambiguousNames.length > 0 && (
                    <span className="text-muted-foreground/60">
                      {' '}
                      {t('visualizer_tooltip_paren_names', {
                        names: neighbor.ambiguousNames.join(', '),
                      })}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
