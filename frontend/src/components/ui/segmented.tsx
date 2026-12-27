import * as React from 'react';
import { cn } from '@/lib/utils';

export type SegmentedUnread = 'none' | 'unread' | 'mention';

export interface SegmentedOption {
  value: string;
  label: string;
  count: number;
  unread: SegmentedUnread;
}

interface SegmentedPillsProps {
  ariaLabel: string;
  options: SegmentedOption[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}

// A wrapping radio group of filter pills. The active pill is the only tab stop;
// arrow keys move the selection (roving). Wraps to multiple rows so every pill
// stays visible inside the 280px mobile drawer. A pill is always one line high:
// a long name (a contact group) is cut off, with all of it in the title.
export function SegmentedPills({
  ariaLabel,
  options,
  value,
  onChange,
  className,
}: SegmentedPillsProps) {
  const move = (delta: number) => {
    const idx = options.findIndex((o) => o.value === value);
    if (idx < 0) return;
    const next = options[(idx + delta + options.length) % options.length];
    onChange(next.value);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      move(1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(-1);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn('flex flex-wrap gap-1 px-2.5 pb-2 pt-0.5', className)}
      onKeyDown={onKeyDown}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(opt.value)}
            className={cn(
              'inline-flex max-w-full shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-tiny transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
              active
                ? 'bg-primary/10 text-primary font-medium'
                : 'bg-secondary text-muted-foreground hover:text-foreground'
            )}
          >
            <span className="min-w-0 max-w-40 truncate" title={opt.label}>
              {opt.label}
            </span>
            <span className="tabular-nums opacity-70">{opt.count}</span>
            {opt.unread !== 'none' && (
              <span
                data-testid="pill-unread-dot"
                className={cn(
                  'h-1.5 w-1.5 shrink-0 rounded-full',
                  opt.unread === 'mention' ? 'bg-badge-mention' : 'bg-badge-unread'
                )}
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface SegmentedControlOption<T extends string> {
  value: T;
  label: React.ReactNode;
  /** Extra content after the label, such as a count. */
  badge?: React.ReactNode;
  title?: string;
  disabled?: boolean;
  'aria-label'?: string;
  'data-testid'?: string;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SegmentedControlOption<T>[];
  'aria-label': string;
  /** xs: 10px text (chart and table toggles); sm: 12px text, like PageTabs. */
  size?: 'xs' | 'sm';
  disabled?: boolean;
  className?: string;
  'data-testid'?: string;
}

const SEGMENT_SIZES = {
  xs: 'px-1.5 py-0.5 text-micro',
  sm: 'px-2.5 py-1 text-xs',
} as const;

/**
 * "Pick one of N" inside a panel: time windows, Count/Share, a type filter.
 * A group of `aria-pressed` buttons on a muted track, the active one filled.
 * Every button is a tab stop; Left/Right (and Home/End) move focus along the
 * group. Content tabs that switch what a page or dialog shows use the tabs in
 * `tabs.tsx` instead.
 */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  'aria-label': ariaLabel,
  size = 'sm',
  disabled,
  className,
  'data-testid': testId,
}: SegmentedControlProps<T>) {
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const buttons = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
    );
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (idx < 0 || buttons.length === 0) return;
    e.preventDefault();
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? buttons.length - 1
          : (idx + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
  };

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-slot="segmented"
      data-testid={testId}
      className={cn('flex w-fit flex-wrap gap-1 rounded-md bg-muted p-0.5', className)}
      onKeyDown={onKeyDown}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            aria-label={opt['aria-label']}
            title={opt.title}
            disabled={disabled || opt.disabled}
            data-testid={opt['data-testid']}
            onClick={() => onValueChange(opt.value)}
            className={cn(
              'rounded font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              SEGMENT_SIZES[size],
              active
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {opt.label}
            {opt.badge}
          </button>
        );
      })}
    </div>
  );
}
