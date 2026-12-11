import * as React from 'react';
import { Check, Minus } from 'lucide-react';

import { cn } from '@/lib/utils';

export type CheckedState = boolean | 'indeterminate';

export interface CheckboxProps extends Omit<
  React.ComponentPropsWithoutRef<'input'>,
  'type' | 'checked' | 'size'
> {
  checked?: CheckedState;
  /** Called with the new state after the native change event. */
  onCheckedChange?: (checked: boolean) => void;
  /** sm is 14px, for dense lists */
  size?: 'default' | 'sm';
  /** Colour of the box: the theme's primary (default) or destructive. */
  tone?: 'primary' | 'destructive';
}

const TONES = {
  primary: 'border-primary checked:bg-primary indeterminate:bg-primary',
  destructive: 'border-destructive checked:bg-destructive indeterminate:bg-destructive',
} as const;

const MARK_TONES = {
  primary: 'text-primary-foreground',
  destructive: 'text-destructive-foreground',
} as const;

/**
 * A themed checkbox with a native `<input type="checkbox">` underneath, so it
 * works inside a `<label>`, with `htmlFor`, in forms and with the native
 * `onChange` event (shift-click and the like). `onCheckedChange` gets the new
 * boolean. `className` goes on the wrapper (margins, alignment); every other
 * prop goes on the input. Focus shows the global `:focus-visible` outline.
 */
const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  (
    {
      className,
      size = 'default',
      tone = 'primary',
      checked,
      onChange,
      onCheckedChange,
      style,
      ...props
    },
    ref
  ) => {
    const innerRef = React.useRef<HTMLInputElement | null>(null);
    const setRefs = React.useCallback(
      (node: HTMLInputElement | null) => {
        innerRef.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      },
      [ref]
    );
    const indeterminate = checked === 'indeterminate';
    React.useEffect(() => {
      if (innerRef.current) innerRef.current.indeterminate = indeterminate;
    }, [indeterminate]);

    const controlled = checked !== undefined;
    const state = indeterminate ? 'indeterminate' : checked ? 'checked' : 'unchecked';
    const mark = size === 'sm' ? 'h-3 w-3' : 'h-4 w-4';

    return (
      <span
        data-slot="checkbox"
        className={cn(
          'relative inline-flex shrink-0 align-middle has-[:disabled]:opacity-50',
          size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4',
          className
        )}
        style={style}
      >
        <input
          ref={setRefs}
          type="checkbox"
          checked={controlled ? checked === true : undefined}
          data-state={controlled ? state : undefined}
          onChange={(e) => {
            onChange?.(e);
            onCheckedChange?.(e.target.checked);
          }}
          className={cn(
            'peer absolute inset-0 m-0 h-full w-full cursor-pointer appearance-none rounded-sm border disabled:cursor-not-allowed',
            TONES[tone]
          )}
          {...props}
        />
        <Check
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-0 m-auto opacity-0 peer-checked:opacity-100',
            mark,
            MARK_TONES[tone]
          )}
        />
        <Minus
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-0 m-auto opacity-0 peer-indeterminate:opacity-100',
            mark,
            MARK_TONES[tone]
          )}
        />
      </span>
    );
  }
);
Checkbox.displayName = 'Checkbox';

export { Checkbox };
