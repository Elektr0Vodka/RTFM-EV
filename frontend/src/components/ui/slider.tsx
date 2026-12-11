import * as React from 'react';

import { cn } from '@/lib/utils';

export interface SliderProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'onChange'
> {
  /** Visible label; also the accessible name. */
  label: string;
  value: number;
  onValueChange: (value: number) => void;
  /** The value as a reader sees it ("1.5x", "30 s"); shown right of the label. */
  valueText?: string;
}

/**
 * A themed range input with its label above and the current value at the
 * right. The thumb and track take the primary colour (`accent-primary`).
 */
const Slider = React.forwardRef<HTMLInputElement, SliderProps>(
  ({ label, value, onValueChange, valueText, className, id, ...props }, ref) => {
    const autoId = React.useId();
    const inputId = id ?? autoId;
    return (
      <div data-slot="slider" className={cn('flex flex-col gap-1', className)}>
        <div className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
          <label htmlFor={inputId}>{label}</label>
          {valueText != null && <span className="tabular-nums text-foreground">{valueText}</span>}
        </div>
        <input
          ref={ref}
          id={inputId}
          type="range"
          value={value}
          aria-valuetext={valueText}
          onChange={(e) => onValueChange(Number(e.target.value))}
          className="h-5 w-full cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:h-8"
          {...props}
        />
      </div>
    );
  }
);
Slider.displayName = 'Slider';

export { Slider };
