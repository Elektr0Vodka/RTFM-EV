import type { MessagePath } from '../../types';
import { Route } from 'lucide-react';
import { usePathHopWidth } from '../../contexts/PathHopWidthContext';
import { formatHopCounts, formatPathHopWidths } from '../../utils/pathUtils';
import { classifyMessageScope, formatTransportCode } from '../../utils/messageScope';
import { handleKeyboardActivate } from '../../utils/a11y';
import { useT } from '../../i18n';

// Clickable hop count badge that opens the path modal
interface HopCountBadgeProps {
  paths: MessagePath[];
  onClick: () => void;
  /** 'chip' is the cards layout: a pill with a route icon instead of brackets. */
  variant: 'header' | 'inline' | 'chip';
}

export function HopCountBadge({ paths, onClick, variant }: HopCountBadgeProps) {
  const t = useT();
  const { showPathHopWidth } = usePathHopWidth();
  const hopInfo = formatHopCounts(paths);
  const widthLabel = showPathHopWidth ? formatPathHopWidths(paths) : null;
  const chip = variant === 'chip';
  const plainLabel = widthLabel ? `${hopInfo.display} · ${widthLabel}` : hopInfo.display;
  const label = chip ? plainLabel : `(${plainLabel})`;

  const className = chip
    ? 'inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-tiny font-medium text-muted-foreground cursor-pointer hover:text-primary'
    : variant === 'header'
      ? 'font-normal text-muted-foreground ml-1 text-tiny cursor-pointer hover:text-primary hover:underline'
      : 'text-micro text-muted-foreground ml-1 cursor-pointer hover:text-primary hover:underline';

  return (
    <span
      className={className}
      role="button"
      tabIndex={0}
      onKeyDown={handleKeyboardActivate}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      title={
        widthLabel
          ? t('chat_view_message_path_per_hop', { width: widthLabel })
          : t('chat_view_message_path')
      }
      aria-label={
        widthLabel
          ? t('a11y_hop_count_view_path_with_width', {
              display: hopInfo.display,
              width: widthLabel,
            })
          : t('a11y_hop_count_view_path', { display: hopInfo.display })
      }
    >
      {chip && <Route className="h-3 w-3" aria-hidden="true" />}
      {label}
    </span>
  );
}

// "Direct" badge for messages heard directly (0 hops) on every recorded path,
// i.e. the sender is within direct radio range of our node.
export function DirectBadge() {
  const t = useT();
  return (
    <span
      className="ml-1.5 align-middle text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-status-connected/15 text-status-connected"
      title={t('chat_scope_direct_title')}
    >
      {t('chat_scope_direct')}
    </span>
  );
}

// Region scope badge. Shows the resolved region name, or an explicit "Unscoped" /
// "Scoped" (unknown region) marker so all three scope states are distinguishable.
export function ScopeBadge({
  transportCode,
  region,
}: {
  transportCode: number | null | undefined;
  region: string | null | undefined;
}) {
  const t = useT();
  const scope = classifyMessageScope(transportCode, region);
  if (scope === 'named') {
    return (
      <span
        className="ml-1.5 align-middle text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground"
        title={t('a11y_regional_scope', { region: region! })}
      >
        {region}
      </span>
    );
  }
  if (scope === 'unknown') {
    return (
      <span
        className="ml-1.5 align-middle text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-warning/15 text-warning"
        title={t('chat_scope_unknown_title', { code: formatTransportCode(transportCode!) })}
      >
        {t('chat_scope_unknown')}
      </span>
    );
  }
  return (
    <span
      className="ml-1.5 align-middle text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted/60 text-muted-foreground"
      title={t('chat_scope_unscoped_title')}
    >
      {t('chat_scope_unscoped')}
    </span>
  );
}
