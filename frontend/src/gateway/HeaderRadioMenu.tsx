import { useEffect, useState } from 'react';
import { Check, ChevronDown, RadioTower, Settings2 } from 'lucide-react';

import { useT } from '../i18n';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { gatewayApi, radioHref, radiosPageHref, type GatewayRadioInfo } from './api';
import { getGatewayContext } from './context';
import { RADIO_STATE_DOT, RADIO_STATE_LABEL } from './radioState';
import { useRadioUnreads } from './unreads';
import { setVisibleInterval } from '../utils/visibleInterval';

const REFRESH_MS = 5000;

function badgeText(count: number): string {
  return count > 99 ? '99+' : String(count);
}

function badgeClass(alerting: boolean): string {
  return cn(
    'rounded-full px-1.5 text-micro font-semibold leading-4',
    alerting ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
  );
}

/**
 * Radio switcher for the header, shown only in multi-radio mode. Each radio is
 * its own workspace under /r/<key>/, so switching is a plain link. Modeled on
 * HeaderLanguageMenu. `align` is the side of the button the menu lines up with:
 * the Atlas top bar has the button on its left. `compact` leaves the radio's name
 * and the arrow out of the button (the Atlas phone bar).
 */
export function HeaderRadioMenu({
  align = 'right',
  compact = false,
}: {
  align?: 'left' | 'right';
  compact?: boolean;
}) {
  const t = useT();
  const context = getGatewayContext();
  const current = context?.page === 'workspace' ? context.radio : null;
  const active = current !== null;
  const [open, setOpen] = useState(false);
  const [radios, setRadios] = useState<GatewayRadioInfo[] | null>(null);
  const unreads = useRadioUnreads();

  useEffect(() => {
    if (!open || !active) return;

    let cancelled = false;
    const load = () => {
      gatewayApi
        .listRadios()
        .then((list) => {
          if (!cancelled) setRadios(list);
        })
        .catch(() => {
          if (!cancelled) setRadios((previous) => previous ?? []);
        });
    };
    load();
    const stopPoll = setVisibleInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      stopPoll();
    };
  }, [open, active]);

  if (!current) return null;

  // What waits on the other radios. This workspace shows its own unread itself.
  const others = Object.entries(unreads).filter(([id]) => Number(id) !== current.id);
  const otherUnread = others.reduce((sum, [, entry]) => sum + entry.unread, 0);
  const otherAlerting = others.some(([, entry]) => entry.dms > 0 || entry.mentions > 0);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        aria-label={t('gateway_switch_radio')}
        title={t('gateway_switch_radio')}
        className={cn(
          'flex items-center gap-1 px-1.5 py-1 rounded-sm text-muted-foreground hover:text-foreground transition-colors',
          compact && 'h-10'
        )}
      >
        <RadioTower className="h-4 w-4" aria-hidden="true" />
        {!compact && (
          <span className="max-w-32 truncate text-tiny font-medium">{current.name}</span>
        )}
        {otherUnread > 0 && (
          <span
            data-testid="gateway-other-unread"
            aria-label={t('gateway_unread_other_radios', { count: otherUnread })}
            className={badgeClass(otherAlerting)}
          >
            {badgeText(otherUnread)}
          </span>
        )}
        {!compact && <ChevronDown className="h-3 w-3" aria-hidden="true" />}
      </DropdownMenuTrigger>

      <DropdownMenuContent
        className={cn('mt-1 min-w-52 bg-card', align === 'left' ? 'left-0' : 'right-0')}
      >
        {radios === null && (
          <div className="px-2 py-1.5 text-xs text-muted-foreground">{t('common_loading')}</div>
        )}
        {radios?.map((radio) => {
          const isCurrent = radio.id === current.id;
          const href = radioHref(radio);
          const waiting = isCurrent ? undefined : unreads[radio.id];
          const row = (
            <>
              <span
                className={cn('h-2 w-2 shrink-0 rounded-full', RADIO_STATE_DOT[radio.state])}
                title={t(RADIO_STATE_LABEL[radio.state])}
                aria-hidden="true"
              />
              <span className="flex-1 truncate">{radio.name}</span>
              {waiting && waiting.unread > 0 && (
                <span
                  aria-label={t('gateway_radio_unread', { count: waiting.unread })}
                  className={badgeClass(waiting.dms > 0 || waiting.mentions > 0)}
                >
                  {badgeText(waiting.unread)}
                </span>
              )}
              {isCurrent && <Check className="h-3.5 w-3.5 text-primary" aria-hidden="true" />}
            </>
          );
          const rowClass =
            'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-xs text-left transition-colors';
          if (isCurrent || !href) {
            return (
              <div
                key={radio.id}
                role="menuitem"
                aria-disabled="true"
                aria-current={isCurrent ? 'true' : undefined}
                title={isCurrent ? t('gateway_current_radio') : t('gateway_radio_no_url')}
                className={cn(rowClass, isCurrent ? 'text-foreground' : 'text-muted-foreground/60')}
              >
                {row}
              </div>
            );
          }
          // Links load another page: the menu stays as it is until then.
          return (
            <DropdownMenuItem
              key={radio.id}
              asChild
              keepOpen
              className="text-muted-foreground hover:text-foreground"
            >
              <a href={href}>{row}</a>
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild keepOpen className="text-muted-foreground hover:text-foreground">
          <a href={radiosPageHref()}>
            <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('gateway_manage_radios')}</span>
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
