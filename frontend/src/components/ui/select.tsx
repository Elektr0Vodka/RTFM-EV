import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

// A native <select> on purpose: phones keep their own picker and form handlers
// keep reading e.target.value. Theme CSS that targets bare `select` still applies.
const selectVariants = cva(
  'w-full rounded-md border border-input bg-background ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive',
  {
    variants: {
      // Heights follow Input and Button; xs is for dense tables and toolbars.
      // Named fieldSize because `size` is a native <select> attribute.
      fieldSize: {
        default: 'h-10 px-3 text-sm',
        lg: 'h-11 px-3 text-sm',
        sm: 'h-9 px-2 text-sm',
        xs: 'h-8 px-2 text-xs',
      },
    },
    defaultVariants: { fieldSize: 'default' },
  }
);

export interface SelectProps
  extends React.ComponentProps<'select'>, VariantProps<typeof selectVariants> {}

const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, fieldSize, ...props }, ref) => (
    <select ref={ref} className={cn(selectVariants({ fieldSize }), className)} {...props} />
  )
);
Select.displayName = 'Select';

export { Select };
