import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

// Matches Input. Height comes from `rows` or the call site, so no min-height.
const textareaVariants = cva(
  'w-full rounded-md border border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive',
  {
    variants: {
      fieldSize: {
        default: 'px-3 py-2 text-sm',
        sm: 'px-2 py-1.5 text-sm',
        xs: 'px-2 py-1 text-xs',
      },
    },
    defaultVariants: { fieldSize: 'default' },
  }
);

export interface TextareaProps
  extends React.ComponentProps<'textarea'>, VariantProps<typeof textareaVariants> {}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, fieldSize, ...props }, ref) => (
    <textarea ref={ref} className={cn(textareaVariants({ fieldSize }), className)} {...props} />
  )
);
Textarea.displayName = 'Textarea';

export { Textarea };
