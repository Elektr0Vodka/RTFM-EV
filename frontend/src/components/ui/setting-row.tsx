import * as React from 'react';
import { ChevronDown, Info } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useT } from '../../i18n';
import { Button } from './button';
import { Switch } from './switch';

export interface SettingRowProps {
  label: string;
  /** Pass `checked` for an on/off row: the row then draws a Switch. */
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** Any other control at the start of the row (instead of the Switch). */
  control?: React.ReactNode;
  /** Help text, hidden behind an (i) button. */
  hint?: React.ReactNode;
  /** A live line under the row (a count, a warning). */
  status?: React.ReactNode;
  /** Settings for this row, behind a disclosure chevron. */
  children?: React.ReactNode;
  /** Disclosure state; uncontrolled (open) when omitted. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  className?: string;
  'data-testid'?: string;
}

/**
 * One row of a settings list (map layers, preferences): an optional Switch,
 * the name, an (i) button that shows the help text, and a chevron that opens
 * the row's own settings. At least 36px high, 44px on touch.
 */
export function SettingRow({
  label,
  checked,
  onCheckedChange,
  control,
  hint,
  status,
  children,
  open,
  onOpenChange,
  disabled,
  className,
  'data-testid': testId,
}: SettingRowProps) {
  const t = useT();
  const id = React.useId();
  const [ownOpen, setOwnOpen] = React.useState(true);
  const [hintOpen, setHintOpen] = React.useState(false);
  const isOpen = open ?? ownOpen;
  const setOpen = (next: boolean) => {
    if (open === undefined) setOwnOpen(next);
    onOpenChange?.(next);
  };
  const labelId = `${id}-label`;
  const hasSettings = children != null && children !== false;
  return (
    <div data-slot="setting-row" data-testid={testId} className={cn('flex flex-col', className)}>
      <div className="flex min-h-9 items-center gap-2 pointer-coarse:min-h-11">
        {checked !== undefined ? (
          <Switch
            id={`${id}-switch`}
            checked={checked}
            disabled={disabled}
            aria-labelledby={labelId}
            onCheckedChange={onCheckedChange}
          />
        ) : (
          control
        )}
        {checked !== undefined ? (
          <label id={labelId} htmlFor={`${id}-switch`} className="min-w-0 flex-1 text-sm">
            {label}
          </label>
        ) : (
          <span id={labelId} className="min-w-0 flex-1 text-sm">
            {label}
          </span>
        )}
        {hint != null && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground pointer-coarse:h-9 pointer-coarse:w-9"
            aria-expanded={hintOpen}
            aria-controls={`${id}-hint`}
            aria-label={t('setting_row_info', { label: label })}
            title={t('setting_row_info', { label: label })}
            onClick={() => setHintOpen((v) => !v)}
          >
            <Info size={14} aria-hidden />
          </Button>
        )}
        {hasSettings && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground pointer-coarse:h-9 pointer-coarse:w-9"
            aria-expanded={isOpen}
            aria-controls={`${id}-settings`}
            aria-label={t('setting_row_settings', {
              label: label,
            })}
            title={t('setting_row_settings', { label: label })}
            onClick={() => setOpen(!isOpen)}
          >
            <ChevronDown
              size={14}
              aria-hidden
              className={cn('transition-transform', !isOpen && '-rotate-90')}
            />
          </Button>
        )}
      </div>
      {hint != null && hintOpen && (
        <p id={`${id}-hint`} className="pb-1 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {status != null && status !== false && (
        <p className="pb-1 text-xs text-muted-foreground" aria-live="polite">
          {status}
        </p>
      )}
      {hasSettings && isOpen && (
        <div
          id={`${id}-settings`}
          className="mb-2 flex flex-col gap-2 border-l-2 border-border pl-3"
        >
          {children}
        </div>
      )}
    </div>
  );
}
